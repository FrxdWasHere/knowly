import type { NotePage, NotebookMeta } from "./types";

import { ensurePromiseWithResolvers } from "../pdfjs-polyfills";

/** Maximum file size for PDF import (50 MB). */
export const PDF_MAX_FILE_SIZE = 50 * 1024 * 1024;
/** Maximum number of pages to import from a single PDF. */
export const PDF_MAX_PAGES = 100;
/** Default render scale for PDF pages (1.5x for balance of quality/size). */
export const PDF_RENDER_SCALE = 1.5;

/**
 * Persist an imported PDF's pages plus its notebook record. Pages are
 * written first, then the notebook that lists them — but if a `putPage`
 * fails halfway (quota), the pages already written would sit in IndexedDB
 * with no notebook pointing at them: invisible, un-deletable, wasting
 * quota. So on any failure the pages written so far are deleted again
 * (best-effort — a failing delete must not mask the original error) and
 * the error carries the counts, so the caller can say how many pages
 * landed and how many could not be saved.
 */
export async function saveImportedPdfNotebook(
  pages: NotePage[],
  notebook: NotebookMeta,
  deps: {
    putPage: (page: NotePage) => Promise<void>;
    putNotebook: (notebook: NotebookMeta) => Promise<void>;
    deletePage: (id: string) => Promise<void>;
  },
): Promise<void> {
  const savedIds: string[] = [];
  try {
    for (const page of pages) {
      await deps.putPage(page);
      savedIds.push(page.id);
    }
    await deps.putNotebook(notebook);
  } catch (error) {
    await Promise.allSettled(savedIds.map((id) => deps.deletePage(id)));
    throw new Error(
      `Imported ${savedIds.length} of ${pages.length} pages — ${pages.length - savedIds.length} page(s) could not be saved.`,
      { cause: error },
    );
  }
}

export interface ImportPdfProgress {
  page: number;
  total: number;
}

export type ImportPdfProgressCallback = (progress: ImportPdfProgress) => void;

/** Reported once when the PDF holds more pages than the import cap. */
export interface PdfTruncatedInfo {
  /** Pages actually imported (the cap). */
  imported: number;
  /** Pages the PDF actually holds. */
  total: number;
}

/**
 * Pure cap math for a PDF import (feature 131): how many pages an import
 * of `totalPages` will take under `maxPages`, and whether anything was
 * left out. The importer and its tests share this, so the "first N of M"
 * note can never disagree with the pages actually imported.
 */
export function pdfImportPlan(
  totalPages: number,
  maxPages: number,
): { imported: number; total: number; truncated: boolean } {
  const total = Math.max(0, Math.floor(totalPages));
  const imported = Math.min(total, Math.max(0, Math.floor(maxPages)));
  return { imported, total, truncated: total > imported };
}

/**
 * Renders each PDF page to a high-resolution image and turns it into a
 * notebook page. Annotations are stored as normal note elements on top.
 *
 * @param file - The PDF file to import
 * @param notebookId - ID of the notebook to import into
 * @param options - Optional configuration
 * @param options.maxPages - Maximum pages to import (default: 100)
 * @param options.maxFileSize - Maximum file size in bytes (default: 50 MB)
 * @param options.onProgress - Callback for progress updates
 * @param options.onTruncated - Called once when the PDF holds more pages
 *   than maxPages, so the caller can tell the user only the first N pages
 *   were imported
 * @returns Array of imported NotePage objects
 * @throws Error if file exceeds size limit
 */
export async function importPdfPages(
  file: File,
  notebookId: string,
  options?: {
    maxPages?: number;
    maxFileSize?: number;
    onProgress?: ImportPdfProgressCallback;
    onTruncated?: (info: PdfTruncatedInfo) => void;
  },
): Promise<NotePage[]> {
  const maxPages = options?.maxPages ?? PDF_MAX_PAGES;
  const maxFileSize = options?.maxFileSize ?? PDF_MAX_FILE_SIZE;
  const onProgress = options?.onProgress;
  const onTruncated = options?.onTruncated;

  // Check file size before processing
  if (file.size > maxFileSize) {
    throw new Error(`PDF file exceeds ${maxFileSize / 1024 / 1024} MB limit`);
  }

  // pdf.js needs Promise.withResolvers (Chrome 119+); Chromium 109 does
  // not have it — see src/lib/pdfjs-polyfills.ts.
  ensurePromiseWithResolvers();
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;

  const data = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;
  const pages: NotePage[] = [];
  const now = Date.now();

  const plan = pdfImportPlan(pdf.numPages, maxPages);
  const totalPages = plan.imported;
  let importedCount = 0;

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const pdfPage = await pdf.getPage(pageNumber);
      const baseViewport = pdfPage.getViewport({ scale: 1 });
      const renderViewport = pdfPage.getViewport({ scale: PDF_RENDER_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(renderViewport.width);
      canvas.height = Math.ceil(renderViewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      // JPEG has no alpha: paint white first, or a PDF page that never
      // paints its own background comes out black instead of white.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pdfPage.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;

      let searchText = "";
      try {
        const text = await pdfPage.getTextContent();
        searchText = text.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
      } catch {
        // text extraction is best-effort
      }
      pdfPage.cleanup();

      pages.push({
        id: `pg_${Math.random().toString(36).slice(2, 10)}_${now.toString(36)}_${pageNumber}`,
        notebookId,
        template: "blank",
        width: Math.round(baseViewport.width),
        height: Math.round(baseViewport.height),
        elements: [],
        background: canvas.toDataURL("image/jpeg", 0.86),
        searchText,
        createdAt: now + pageNumber,
        updatedAt: now + pageNumber,
      });

      importedCount++;
      onProgress?.({ page: importedCount, total: totalPages });
    }
  } finally {
    await loadingTask.destroy();
  }

  if (plan.truncated) {
    onTruncated?.({ imported: plan.imported, total: plan.total });
  }

  return pages;
}
