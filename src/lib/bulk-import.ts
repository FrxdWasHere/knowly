/**
 * Bulk JSON import: classify + validate many Knowly files at once, then
 * import them one by one so a single bad file never blocks the rest.
 *
 * Every file is auto-detected and run through the same validators the
 * single-file import panel uses, so duplicates, warnings and errors behave
 * exactly as they do one file at a time. The one exception is a full
 * library backup: it replaces everything, so it is refused here and must
 * be imported on its own (with its confirmation step).
 */
import { cheatSheetStats, validateCheatSheetJson, type CheatSheet } from "@/lib/cheat-sheets";
import { validateCourseJson } from "@/lib/course-schema";
import { detectImportKind, type ImportKind } from "@/lib/import-detect";
import { validateModuleJson } from "@/lib/module-schema";
import { validateDeckJson, validateQuestionsJson } from "@/lib/schema";
import type { Course, Deck, Module } from "@/lib/types";

export const BULK_IMPORT_MAX_FILES = 100;
export const BULK_IMPORT_MAX_FILE_BYTES = 50 * 1024 * 1024;

export type BulkPayload =
  | { kind: "deck"; deck: Deck }
  | { kind: "course"; course: Course }
  | { kind: "module"; module: Module }
  | { kind: "cheat-sheet"; sheet: CheatSheet }
  | { kind: "notebook"; raw: string };

export type BulkEntryStatus = "ready" | "invalid" | "importing" | "imported" | "failed" | "skipped";

export interface BulkImportEntry {
  /** Stable row id (file name + batch position). */
  id: string;
  fileName: string;
  /** Detected format, or null when the file could not be placed. */
  kind: ImportKind | null;
  /** Human title of the thing inside the file, when known. */
  title: string;
  /** One-line summary, e.g. "500 questions" or "8 modules · 28 lessons". */
  detail: string;
  errors: string[];
  warnings: string[];
  status: BulkEntryStatus;
  payload?: BulkPayload;
}

export interface BulkImporters {
  addDeck: (deck: Deck) => void;
  addCourse: (course: Course) => void;
  addModule: (module: Module) => void;
  addCheatSheet: (sheet: CheatSheet) => void;
  /** Returns the imported notebook, or null when it could not be read. */
  importNotebook: (raw: string) => Promise<unknown>;
}

const baseTitle = (fileName: string) =>
  fileName
    .replace(/\.json$/i, "")
    .replace(/[-_]+/g, " ")
    .trim() || "Imported questions";

/**
 * Validate one file's text and describe what would be imported.
 * Never throws; a bad file comes back `invalid` with its errors.
 */
export function classifyBulkFile(
  fileName: string,
  raw: string,
  sizeBytes = raw.length,
): BulkImportEntry {
  const entry: BulkImportEntry = {
    id: fileName,
    fileName,
    kind: null,
    title: baseTitle(fileName),
    detail: "",
    errors: [],
    warnings: [],
    status: "invalid",
  };

  if (!/\.json$/i.test(fileName)) {
    entry.errors = ["Only .json files can be bulk imported."];
    return entry;
  }
  if (sizeBytes > BULK_IMPORT_MAX_FILE_BYTES) {
    entry.errors = ["That file is too big to import — imports are capped at 50 MB."];
    return entry;
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    entry.errors = [`That text isn't valid JSON — ${(error as Error).message}`];
    return entry;
  }

  const kind = detectImportKind(data);
  entry.kind = kind;
  if (!kind) {
    entry.errors = [
      "We couldn't tell what this file is — it doesn't match a deck, course, module, cheat sheet or notebook.",
    ];
    return entry;
  }

  if (kind === "backup") {
    entry.title = "Knowly backup";
    entry.detail = "Replaces your whole library";
    entry.errors = [
      "Full backups replace your whole library, so they can't ride along in a bulk import. Import this file on its own.",
    ];
    return entry;
  }

  if (kind === "deck") {
    const result = validateDeckJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.deck) {
      entry.status = "ready";
      entry.title = result.deck.title;
      entry.detail = `${result.deck.subject} · ${result.deck.questions.length} questions`;
      entry.payload = { kind: "deck", deck: result.deck };
    }
    return entry;
  }

  if (kind === "questions") {
    const result = validateQuestionsJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.questions?.length) {
      // Same as single import with no target deck: the pack becomes a deck.
      const bundled = validateDeckJson(
        JSON.stringify({
          title: result.deckTitle?.trim() || baseTitle(fileName),
          subject: "General",
          questions: result.questions,
        }),
      );
      if (bundled.ok && bundled.deck) {
        entry.status = "ready";
        entry.title = bundled.deck.title;
        entry.detail = `Question pack · ${bundled.deck.questions.length} questions`;
        entry.payload = { kind: "deck", deck: bundled.deck };
      } else {
        entry.errors = bundled.errors;
      }
    }
    return entry;
  }

  if (kind === "course") {
    const result = validateCourseJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.course) {
      const lessons = result.course.modules.reduce((sum, item) => sum + item.lessons.length, 0);
      entry.status = "ready";
      entry.title = result.course.title;
      entry.detail = `${result.course.modules.length} modules · ${lessons} lessons`;
      entry.payload = { kind: "course", course: result.course };
    }
    return entry;
  }

  if (kind === "module") {
    const result = validateModuleJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.module) {
      entry.status = "ready";
      entry.title = result.module.title;
      entry.detail = `${result.module.blocks.length} blocks · ${result.module.questions.length} checkpoints`;
      entry.payload = { kind: "module", module: result.module };
    }
    return entry;
  }

  if (kind === "cheat-sheet") {
    const result = validateCheatSheetJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.sheet) {
      const stats = cheatSheetStats(result.sheet);
      entry.status = "ready";
      entry.title = result.sheet.title;
      entry.detail = `${stats.sections} sections · ${stats.filledPoints} key points`;
      entry.payload = { kind: "cheat-sheet", sheet: result.sheet };
    }
    return entry;
  }

  // Notebook bundle.
  const record = data as Record<string, unknown>;
  const notebook = record.notebook as { title?: string } | undefined;
  const pages = Array.isArray(record.pages) ? record.pages : null;
  if (!notebook || !pages) {
    entry.errors = ['Notebook files need a "notebook" object and a "pages" list.'];
    return entry;
  }
  entry.status = "ready";
  entry.title = notebook.title ?? "Notebook";
  entry.detail = `${pages.length} page${pages.length === 1 ? "" : "s"} of notes`;
  entry.warnings = ["The copy is renamed “(imported)” so your original notebook stays untouched."];
  entry.payload = { kind: "notebook", raw };
  return entry;
}

/**
 * Classify a whole batch. Exact duplicate files (same name and content,
 * the classic double-drop) are marked skipped instead of importing twice;
 * same-title files still import as copies, matching single import.
 */
export function classifyBulkFiles(
  files: { name: string; raw: string; sizeBytes?: number }[],
): BulkImportEntry[] {
  const seenContent = new Map<string, string>();
  const seenTitles = new Set<string>();
  return files.slice(0, BULK_IMPORT_MAX_FILES).map((file, index) => {
    const entry = classifyBulkFile(file.name, file.raw, file.sizeBytes);
    entry.id = `${index}:${file.name}`;

    const fingerprint = `${file.name}\n${file.raw}`;
    const first = seenContent.get(fingerprint);
    if (first !== undefined) {
      entry.status = "skipped";
      entry.payload = undefined;
      entry.warnings = [`Same file as “${first}” earlier in this batch — skipped.`];
      return entry;
    }
    seenContent.set(fingerprint, file.name);

    if (entry.status === "ready") {
      const titleKey = `${entry.kind}:${entry.title.trim().toLowerCase()}`;
      if (seenTitles.has(titleKey)) {
        entry.warnings = [
          ...entry.warnings,
          `Another file in this batch is also titled “${entry.title}” — both will be imported as separate copies.`,
        ];
      }
      seenTitles.add(titleKey);
    }
    return entry;
  });
}

export interface BulkImportSummary {
  imported: number;
  failed: number;
  skipped: number;
  cancelled: boolean;
}

/**
 * Import every ready entry in order, reporting each status change.
 * A failure (or an abort) never rolls back files already imported —
 * partial success is the point. Aborting stops before the next file.
 */
export async function runBulkImport(
  entries: BulkImportEntry[],
  importers: BulkImporters,
  options: {
    signal?: AbortSignal;
    onUpdate?: (entry: BulkImportEntry) => void;
  } = {},
): Promise<BulkImportSummary> {
  const summary: BulkImportSummary = { imported: 0, failed: 0, skipped: 0, cancelled: false };

  for (const entry of entries) {
    if (entry.status !== "ready" || !entry.payload) {
      if (entry.status === "skipped" || entry.status === "invalid") summary.skipped += 1;
      continue;
    }
    if (options.signal?.aborted) {
      summary.cancelled = true;
      entry.status = "skipped";
      entry.warnings = [...entry.warnings, "Cancelled before this file was imported."];
      summary.skipped += 1;
      options.onUpdate?.(entry);
      continue;
    }

    entry.status = "importing";
    options.onUpdate?.(entry);
    // Yield so the panel can paint progress (and the cancel button can
    // land) between files, even when the importers themselves are sync.
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const payload = entry.payload;
      if (payload.kind === "deck") importers.addDeck(payload.deck);
      else if (payload.kind === "course") importers.addCourse(payload.course);
      else if (payload.kind === "module") importers.addModule(payload.module);
      else if (payload.kind === "cheat-sheet") importers.addCheatSheet(payload.sheet);
      else {
        const notebook = await importers.importNotebook(payload.raw);
        if (!notebook) throw new Error("That notebook couldn't be read.");
      }
      entry.status = "imported";
      summary.imported += 1;
    } catch (error) {
      entry.status = "failed";
      entry.errors = [...entry.errors, (error as Error).message || "Import failed."];
      summary.failed += 1;
    }
    options.onUpdate?.(entry);
  }

  return summary;
}
