import type { Question } from "@/lib/types";
import { flashcardBackOmitsExplanation } from "@/lib/flashcard-sheet-layout";
import { downloadOrShare, type DownloadResult } from "@/lib/download-or-share";

/**
 * True vector PDF export for flashcards (print performance pass).
 *
 * Why: browser print of 60 dense sheets spools slowly even with
 * selectable text — Chrome lays out hundreds of DOM nodes per sheet,
 * embeds webfonts, and drivers rasterize complex pages. This path
 * draws text and rules directly with jsPDF core fonts: no DOM, no
 * raster, compressed streams. A 60-sheet deck lands in tens of KB
 * instead of megabytes of page images, and spools in seconds.
 *
 * Honest limits (hires review, 17 Dec 2026):
 * - jsPDF core fonts are WinAnsi-only. Cards with characters outside
 *   that set (math symbols, IPA, CJK, peso sign, emoji) or LaTeX are
 *   REFUSED with a visible explanation — never silently garbled.
 *   Those decks keep the normal print path.
 * - Output is untagged (no structure tree). It is a print-optimized
 *   export, not an accessible PDF; the HTML print path stays.
 * - Print at 100% / actual size, or front/back registration and cut
 *   guides shift. The studio says so next to the button.
 */

export interface VectorPdfSide {
  kind: "front" | "back";
  questionIndex: number;
  question: Question;
  display: Question;
}

export interface VectorPdfSheet {
  kind: "front" | "back" | "mixed";
  cells: (VectorPdfSide | null)[];
  gridCols: number;
  gridRows: number;
  sheetNumber: number;
  totalSheets: number;
  multiCard: boolean;
  layout?: {
    cardsPerPage?: number;
    sheetWmm: number;
    sheetHmm: number;
    renderedCardWmm: number;
    renderedCardHmm: number;
    renderedGapMm: number;
    offsetXmm: number;
    offsetYmm: number;
  };
}

/** WinAnsi (CP1252) printable range check for jsPDF core fonts. */
export function isWinAnsiSafe(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x0a || code === 0x09) continue;
    if (code >= 0x20 && code <= 0x7e) continue;
    if (code >= 0xa0 && code <= 0xff) continue;
    // CP1252 punctuation block jsPDF maps correctly.
    if ([0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022].includes(code)) continue;
    return false;
  }
  return true;
}

const LATEX_RE = /\$[^$]+\$|\\(frac|sqrt|times|div|pi|alpha|beta|theta|sum|int)\b/;

/** Strip light markdown so vector text reads clean. */
export function plainText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}

export interface VectorEligibility {
  ok: boolean;
  blockedCards: number;
  reason?: string;
}

/** Refuse decks the core font would corrupt, instead of garbling. */
export function vectorPdfEligibility(sheets: VectorPdfSheet[]): VectorEligibility {
  const seen = new Set<string>();
  let blocked = 0;
  for (const sheet of sheets) {
    for (const cell of sheet.cells) {
      if (!cell || seen.has(cell.question.id)) continue;
      seen.add(cell.question.id);
      const q = cell.question;
      // At 6+ per page the back is answer-only, so an explanation the
      // core font cannot draw must not block the export — it never
      // reaches the page.
      const omitExplanation = flashcardBackOmitsExplanation(sheet.layout?.cardsPerPage ?? 1);
      const text = [
        q.question,
        q.answer,
        omitExplanation ? "" : (q.explanation ?? ""),
        ...(q.options ?? []),
      ].join("\n");
      if (LATEX_RE.test(text) || !isWinAnsiSafe(text)) blocked += 1;
    }
  }
  if (blocked > 0) {
    return {
      ok: false,
      blockedCards: blocked,
      reason: `${blocked} card${blocked === 1 ? "" : "s"} use symbols, LaTeX, or characters the fast PDF font cannot draw. Use Print / Save as PDF for this deck so nothing is garbled.`,
    };
  }
  return { ok: true, blockedCards: 0 };
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Text lines for one face, from the shuffled display copy. At 6+
 *  cards per page the back is answer-only, matching browser print. */
export function vectorSideLines(
  side: VectorPdfSide,
  options?: { cardsPerPage?: number },
): string[] {
  const q = side.question;
  const d = side.display;
  if (side.kind === "back") {
    const lines = [`Answer: ${plainText(q.answer)}`];
    if (q.correctOptions?.length) lines.push(`Correct: ${q.correctOptions.join(", ")}`);
    if (q.explanation && !flashcardBackOmitsExplanation(options?.cardsPerPage ?? 1)) {
      lines.push("", plainText(q.explanation));
    }
    return lines;
  }
  const lines = [plainText(d.question)];
  if (d.options?.length) {
    lines.push("");
    d.options.forEach((option, i) => lines.push(`${LETTERS[i] ?? i + 1}. ${plainText(option)}`));
  }
  if (d.items?.length) {
    lines.push("");
    d.items.forEach((item, i) => lines.push(`${i + 1}. ${plainText(item)}`));
  }
  if (d.pairs?.length) {
    lines.push("");
    d.pairs.forEach((pair, i) => lines.push(`${i + 1}. ${plainText(pair.left)}`));
    lines.push("");
    d.pairs.forEach((pair, i) => lines.push(`${LETTERS[i] ?? i + 1}. ${plainText(pair.right)}`));
  }
  if (d.wordBank?.length) {
    lines.push("", `Word bank: ${d.wordBank.map(plainText).join("  ·  ")}`);
  }
  return lines;
}

export interface VectorPdfResult {
  pages: number;
  bytes: number;
  download: DownloadResult;
}

const MIN_FONT_PT = 7;
const BATCH_SHEETS = 20;

/**
 * Generate in batches of sheets with progress + cancel, yielding to
 * the main thread between batches so large decks never freeze the UI.
 * One file, one print job: duplex parity is the sheet plan's, batches
 * only chunk generation, never split the print run.
 */
export async function exportFlashcardsVectorPdf(args: {
  deckTitle: string;
  sheets: VectorPdfSheet[];
  sheetWmm: number;
  sheetHmm: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<VectorPdfResult> {
  const { deckTitle, sheets, sheetWmm, sheetHmm, onProgress, signal } = args;
  const { jsPDF } = await import("jspdf");
  const orientation = sheetWmm > sheetHmm ? "landscape" : "portrait";
  const doc = new jsPDF({ orientation, unit: "mm", format: [sheetWmm, sheetHmm], compress: true });
  doc.setProperties({ title: `${deckTitle} flashcards`, creator: "Knowly" });

  for (let start = 0; start < sheets.length; start += BATCH_SHEETS) {
    if (signal?.aborted) throw new DOMException("Vector PDF export cancelled", "AbortError");
    const batch = sheets.slice(start, start + BATCH_SHEETS);
    batch.forEach((sheet, batchIndex) => {
      const sheetIndex = start + batchIndex;
      if (sheetIndex > 0) doc.addPage([sheetWmm, sheetHmm], orientation);
      drawSheet(doc, sheet, sheetWmm, sheetHmm);
    });
    onProgress?.(Math.min(start + BATCH_SHEETS, sheets.length), sheets.length);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  const blob = doc.output("blob");
  const filename = `${deckTitle.replace(/[^a-z0-9-_ ]/gi, "").trim() || "flashcards"}-flashcards.pdf`;
  const download = await downloadOrShare(blob, filename);
  return { pages: sheets.length, bytes: blob.size, download };
}

type Doc = InstanceType<(typeof import("jspdf"))["jsPDF"]>;

function drawSheet(doc: Doc, sheet: VectorPdfSheet, sheetWmm: number, sheetHmm: number) {
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, sheetWmm, sheetHmm, "F");
  sheet.cells.forEach((cell, index) => {
    if (!cell) return;
    const col = index % sheet.gridCols;
    const row = Math.floor(index / sheet.gridCols);
    let x: number, y: number, w: number, h: number;
    if (sheet.multiCard && sheet.layout) {
      const l = sheet.layout;
      w = l.renderedCardWmm;
      h = l.renderedCardHmm;
      x = l.offsetXmm + col * (w + l.renderedGapMm);
      y = l.offsetYmm + row * (h + l.renderedGapMm);
    } else {
      x = 10;
      y = 10;
      w = sheetWmm - 20;
      h = sheetHmm - 20;
    }
    // Cut guide: solid hairline, grayscale-safe.
    doc.setDrawColor(160, 160, 160);
    doc.setLineWidth(0.2);
    doc.rect(x, y, w, h, "S");
    drawFace(doc, cell, x + 4, y + 5, w - 8, h - 10, sheet.layout?.cardsPerPage ?? 1);
  });
  // Footer only where it cannot overprint cards: derived grids tile
  // the whole sheet, so multi-card sheets usually omit it (browser
  // print does the same via multiCardFooterFits).
  const gridBottomMm =
    sheet.multiCard && sheet.layout
      ? sheet.layout.offsetYmm +
        sheet.gridRows * sheet.layout.renderedCardHmm +
        (sheet.gridRows - 1) * sheet.layout.renderedGapMm
      : 0;
  if (gridBottomMm <= sheetHmm - 7) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text(`Page ${sheet.sheetNumber} of ${sheet.totalSheets}`, sheetWmm / 2, sheetHmm - 4, {
      align: "center",
    });
  }
}

function drawFace(
  doc: Doc,
  side: VectorPdfSide,
  x: number,
  y: number,
  w: number,
  h: number,
  cardsPerPage = 1,
) {
  const lines = vectorSideLines(side, { cardsPerPage });
  doc.setTextColor(20, 16, 12);
  // Re-measure with jsPDF's own splitter; shrink to a floor, then clip
  // with an ellipsis marker rather than shrinking to illegibility.
  let fontPt = side.kind === "front" ? 13 : 11;
  let wrapped: string[] = [];
  while (fontPt >= MIN_FONT_PT) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontPt);
    wrapped = lines.flatMap((line) => (line === "" ? [""] : doc.splitTextToSize(line, w)));
    const lineHmm = fontPt * 0.45;
    if (wrapped.length * lineHmm <= h) break;
    fontPt -= 1;
  }
  doc.setFontSize(Math.max(fontPt, MIN_FONT_PT));
  const lineHmm = Math.max(fontPt, MIN_FONT_PT) * 0.45;
  const maxLines = Math.max(1, Math.floor(h / lineHmm));
  const shown = wrapped.slice(0, maxLines);
  if (wrapped.length > maxLines && shown.length) {
    shown[shown.length - 1] = `${shown[shown.length - 1].replace(/\s+\S*$/, "")} …`;
  }
  shown.forEach((line, i) => {
    if (line) doc.text(line, x, y + i * lineHmm + lineHmm * 0.8);
  });
}
