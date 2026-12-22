/**
 * Bulk JSON import: classify + validate many Knowly files at once, then
 * import them one by one so a single bad file never blocks the rest.
 *
 * Every file is auto-detected and run through the same validators the
 * single-file import panel uses, so duplicates, warnings and errors behave
 * exactly as they do one file at a time. The one exception is a full
 * library backup: it replaces everything, so it is refused here and must
 * be imported on its own (with its confirmation step).
 *
 * Entries are classified once, when their file is added. Adding or
 * removing files never re-classifies the entries already in the batch, so
 * an entry that already imported (or failed) can never be resurrected as
 * "ready" and imported twice.
 */
import { cheatSheetStats, validateCheatSheetJson, type CheatSheet } from "@/lib/cheat-sheets";
import { examStats, validateExamJson, type Exam } from "@/lib/exams";
import { validateCourseJson } from "@/lib/course-schema";
import { createId } from "@/lib/id";
import { detectImportKind, type ImportKind } from "@/lib/import-detect";
import { validateModuleJson } from "@/lib/module-schema";
import { validateDeckJson, validateQuestionsJson } from "@/lib/schema";
import type { Course, Deck, Module, Question } from "@/lib/types";

export const BULK_IMPORT_MAX_FILES = 100;
export const BULK_IMPORT_MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Whole-batch cap, checked from file sizes before anything is read. */
export const BULK_IMPORT_MAX_TOTAL_BYTES = 200 * 1024 * 1024;

export type BulkPayload =
  | { kind: "deck"; deck: Deck }
  | { kind: "questions"; questions: Question[]; deckTitle: string }
  | { kind: "course"; course: Course }
  | { kind: "module"; module: Module }
  | { kind: "cheat-sheet"; sheet: CheatSheet }
  | { kind: "exam"; exam: Exam }
  | { kind: "notebook"; raw: string };

export type BulkEntryStatus = "ready" | "invalid" | "importing" | "imported" | "failed" | "skipped";

export interface BulkImportEntry {
  /** Stable row id, assigned once when the file joins the batch. */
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
  /** Hash of name + content for duplicate detection — never the raw text. */
  fingerprint: string;
  sizeBytes: number;
}

export interface BulkImporters {
  addDeck: (deck: Deck) => void;
  addQuestions: (deckId: string, questions: Question[]) => void;
  addCourse: (course: Course) => void;
  addModule: (module: Module) => void;
  addCheatSheet: (sheet: CheatSheet) => void;
  addExam: (exam: Exam) => void;
  /** Returns the imported notebook, or null when it could not be read. */
  importNotebook: (raw: string) => Promise<unknown>;
}

export interface BulkFileInput {
  name: string;
  raw: string;
  sizeBytes?: number;
}

const baseTitle = (fileName: string) =>
  fileName
    .replace(/\.json$/i, "")
    .replace(/[-_]+/g, " ")
    .trim() || "Imported questions";

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/**
 * Duplicate fingerprint: two independent 53-bit hashes (cyrb53) over the
 * name and content. The raw text itself is never retained for this.
 */
export function fingerprintBulkFile(name: string, raw: string): string {
  const hash = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    const text = `${name}\n${raw.length}\n${raw}`;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
  };
  return `${hash(1)}.${hash(2)}`;
}

/**
 * Bulk copies always land as new items. Validators preserve some source
 * ids (cheat sheets entirely, course modules/lessons/quizzes), and the
 * store replaces same-id courses/sheets — re-importing a file you already
 * have would silently overwrite the original. Fresh ids everywhere.
 */
function freshCourseIds(course: Course): Course {
  return {
    ...course,
    id: createId(),
    sources: course.sources.map((source) => ({ ...source, id: createId() })),
    modules: course.modules.map((module) => ({
      ...module,
      id: createId(),
      lessons: module.lessons.map((lesson) => ({ ...lesson, id: createId() })),
      quiz: module.quiz ? { ...module.quiz, id: createId() } : module.quiz,
    })),
    finalExam: course.finalExam ? { ...course.finalExam, id: createId() } : course.finalExam,
  };
}

function freshSheetIds(sheet: CheatSheet): CheatSheet {
  return {
    ...sheet,
    id: createId("cs"),
    sections: sheet.sections.map((section) => ({
      ...section,
      id: createId("css"),
      points: section.points.map((point) => ({ ...point, id: createId("csp") })),
    })),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

/**
 * Notebook bundles have no shared validator (the notes DB normalises on
 * import and returns null for anything unusable), so mirror its rules
 * here: exact format tag, a notebook object with a non-empty string
 * title, and a pages list of page objects. A non-string title used to
 * flow straight into the row render and crash the whole batch.
 */
function classifyNotebook(entry: BulkImportEntry, data: unknown, raw: string): BulkImportEntry {
  const record = isRecord(data) ? data : {};
  const errors: string[] = [];
  if (record.format !== "knowly-notebook") {
    errors.push('Notebook files need "format": "knowly-notebook".');
  }
  const notebook = isRecord(record.notebook) ? record.notebook : null;
  if (!notebook) {
    errors.push('Notebook files need a "notebook" object.');
  } else if (typeof notebook.title !== "string" || !notebook.title.trim()) {
    errors.push('The notebook needs a title — "notebook.title" must be non-empty text.');
  }
  const pages = Array.isArray(record.pages) ? record.pages : null;
  if (!pages) {
    errors.push('Notebook files need a "pages" list.');
  } else if (!pages.every((page) => isRecord(page))) {
    errors.push('Every entry in "pages" must be a page object.');
  }
  if (errors.length || !notebook || !pages) {
    entry.errors = errors;
    return entry;
  }
  entry.status = "ready";
  entry.title = (notebook.title as string).trim();
  entry.detail = `${plural(pages.length, "page")} of notes`;
  entry.warnings = ["The copy is renamed “(imported)” so your original notebook stays untouched."];
  entry.payload = { kind: "notebook", raw };
  return entry;
}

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
    id: createId("bulk"),
    fileName,
    kind: null,
    title: baseTitle(fileName),
    detail: "",
    errors: [],
    warnings: [],
    status: "invalid",
    fingerprint: fingerprintBulkFile(fileName, raw),
    sizeBytes,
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
      "We couldn't tell what this file is — it doesn't match a deck, course, module, cheat sheet, exam or notebook.",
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
      entry.detail = `${result.deck.subject} · ${plural(result.deck.questions.length, "question")}`;
      entry.payload = { kind: "deck", deck: { ...result.deck, id: createId() } };
    }
    return entry;
  }

  if (kind === "questions") {
    const result = validateQuestionsJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.questions?.length) {
      // Kept as a pack until import time: with a target deck selected the
      // questions append to it, otherwise the pack becomes its own deck —
      // exactly the single-import choice. Fresh question ids so appending
      // never collides with ids already in the target deck (the store
      // still dedupes by question text).
      const questions = result.questions.map((question) => ({ ...question, id: createId() }));
      entry.status = "ready";
      entry.title = result.deckTitle?.trim() || baseTitle(fileName);
      entry.detail = `Question pack · ${plural(questions.length, "question")}`;
      entry.payload = { kind: "questions", questions, deckTitle: entry.title };
    }
    return entry;
  }

  if (kind === "course") {
    const result = validateCourseJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.course) {
      const course = freshCourseIds(result.course);
      const lessons = course.modules.reduce((sum, item) => sum + item.lessons.length, 0);
      entry.status = "ready";
      entry.title = course.title;
      entry.detail = `${plural(course.modules.length, "module")} · ${plural(lessons, "lesson")}`;
      entry.payload = { kind: "course", course };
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
      entry.detail = `${plural(result.module.blocks.length, "block")} · ${plural(result.module.questions.length, "checkpoint")}`;
      entry.payload = { kind: "module", module: { ...result.module, id: createId() } };
    }
    return entry;
  }

  if (kind === "cheat-sheet") {
    const result = validateCheatSheetJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.sheet) {
      const sheet = freshSheetIds(result.sheet);
      const stats = cheatSheetStats(sheet);
      entry.status = "ready";
      entry.title = sheet.title;
      entry.detail = `${plural(stats.sections, "section")} · ${plural(stats.filledPoints, "key point")}`;
      entry.payload = { kind: "cheat-sheet", sheet };
    }
    return entry;
  }

  if (kind === "exam") {
    const result = validateExamJson(raw);
    entry.errors = result.errors;
    entry.warnings = result.warnings;
    if (result.ok && result.exam) {
      const exam = { ...result.exam, id: createId("exam") };
      const stats = examStats(exam);
      entry.status = "ready";
      entry.title = exam.title;
      entry.detail = `${plural(stats.sections, "section")} · ${plural(stats.questions, "question")} · ${stats.points} marks`;
      entry.payload = { kind: "exam", exam };
    }
    return entry;
  }

  return classifyNotebook(entry, data, raw);
}

/**
 * Add newly-read files to a batch. Existing entries are returned as the
 * exact same objects — status, payload and all — and only the new files
 * are classified. Exact duplicate files (same name and content, the
 * classic double-drop) are marked skipped instead of importing twice,
 * including duplicates of entries already in the batch; same-title files
 * still import as copies, matching single import. Files that would push
 * the batch past the aggregate byte cap come back invalid, unread or not.
 */
export function mergeBulkEntries(
  existing: BulkImportEntry[],
  files: BulkFileInput[],
): BulkImportEntry[] {
  const seenContent = new Map<string, string>();
  const seenTitles = new Set<string>();
  let totalBytes = 0;
  for (const entry of existing) {
    if (!seenContent.has(entry.fingerprint)) seenContent.set(entry.fingerprint, entry.fileName);
    if (entry.status === "ready" || entry.status === "imported") {
      seenTitles.add(`${entry.kind}:${entry.title.trim().toLowerCase()}`);
    }
    totalBytes += Math.min(entry.sizeBytes, BULK_IMPORT_MAX_FILE_BYTES);
  }

  const room = Math.max(0, BULK_IMPORT_MAX_FILES - existing.length);
  // Selection exports ({format:"knowly-selection-export", items:[…]})
  // expand into one entry per item so bulk Export JSON round-trips.
  const expanded: BulkFileInput[] = [];
  for (const file of files) {
    let items: unknown[] | null = null;
    try {
      const data: unknown = JSON.parse(file.raw);
      if (
        isRecord(data) &&
        data.format === "knowly-selection-export" &&
        Array.isArray(data.items)
      ) {
        items = data.items;
      }
    } catch {
      items = null;
    }
    if (items && items.length > 0) {
      items.forEach((item, index) => {
        const raw = JSON.stringify(item);
        expanded.push({
          name: file.name.replace(/\.json$/i, `-${index + 1}.json`),
          raw,
          sizeBytes: raw.length,
        });
      });
    } else {
      // An empty selection export falls through as itself so it lands
      // as an invalid row with an explanation, not silent nothing.
      expanded.push(file);
    }
  }
  const dropped = Math.max(0, expanded.length - room);
  const added = expanded.slice(0, room).map((file) => {
    const sizeBytes = file.sizeBytes ?? file.raw.length;
    const entry = classifyBulkFile(file.name, file.raw, sizeBytes);

    if (
      totalBytes + Math.min(sizeBytes, BULK_IMPORT_MAX_FILE_BYTES) >
      BULK_IMPORT_MAX_TOTAL_BYTES
    ) {
      entry.status = "invalid";
      entry.payload = undefined;
      entry.errors = [
        "This batch is over the 200 MB total cap — import what's here first, then add this file.",
      ];
      return entry;
    }
    totalBytes += Math.min(sizeBytes, BULK_IMPORT_MAX_FILE_BYTES);

    const first = seenContent.get(entry.fingerprint);
    if (first !== undefined) {
      entry.status = "skipped";
      entry.payload = undefined;
      entry.warnings = [`Same file as “${first}” earlier in this batch — skipped.`];
      return entry;
    }
    seenContent.set(entry.fingerprint, file.name);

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

  if (dropped > 0) {
    // One file can expand past the batch cap (a selection export of
    // 150 decks): say so instead of silently importing only the first
    // `room` items.
    added.push({
      id: createId("bulk"),
      fileName: "batch limit",
      kind: null,
      title: "More items than this batch holds",
      detail: "",
      errors: [
        `${dropped} item(s) were left out — a batch holds ${BULK_IMPORT_MAX_FILES} files. Import what's here first, then add the file again for the rest.`,
      ],
      warnings: [],
      status: "invalid",
      fingerprint: fingerprintBulkFile("dropped", String(dropped)),
      sizeBytes: 0,
    });
  }

  return [...existing, ...added];
}

/** Classify a whole batch from scratch. */
export function classifyBulkFiles(files: BulkFileInput[]): BulkImportEntry[] {
  return mergeBulkEntries([], files);
}

export interface BulkImportSummary {
  /** Imported by this run. */
  imported: number;
  failed: number;
  /** Skipped in the batch (duplicates, plus anything cancelled this run). */
  skipped: number;
  /** Invalid files sitting in the batch. */
  invalid: number;
  cancelled: boolean;
}

/** Entries that need no more work — the progress numerator. */
export function bulkProcessedCount(entries: BulkImportEntry[]): number {
  return entries.filter(
    (entry) =>
      entry.status === "imported" ||
      entry.status === "failed" ||
      entry.status === "invalid" ||
      entry.status === "skipped",
  ).length;
}

/**
 * Import every ready entry in order, reporting each status change.
 * A failure (or an abort) never rolls back files already imported —
 * partial success is the point. Aborting stops before the next file.
 * Entries already in a terminal state are left exactly as they are.
 */
export async function runBulkImport(
  entries: BulkImportEntry[],
  importers: BulkImporters,
  options: {
    signal?: AbortSignal;
    onUpdate?: (entry: BulkImportEntry) => void;
    /** When set, question packs append to this deck instead of becoming decks. */
    targetDeckId?: string;
  } = {},
): Promise<BulkImportSummary> {
  const summary: BulkImportSummary = {
    imported: 0,
    failed: 0,
    skipped: 0,
    invalid: 0,
    cancelled: false,
  };

  for (const entry of entries) {
    if (entry.status !== "ready" || !entry.payload) {
      if (entry.status === "skipped") summary.skipped += 1;
      else if (entry.status === "invalid") summary.invalid += 1;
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
    // Cancel can land during that yield: no new write starts after it.
    if (options.signal?.aborted) {
      summary.cancelled = true;
      entry.status = "skipped";
      entry.warnings = [...entry.warnings, "Cancelled before this file was imported."];
      summary.skipped += 1;
      options.onUpdate?.(entry);
      continue;
    }

    try {
      const payload = entry.payload;
      if (payload.kind === "deck") importers.addDeck(payload.deck);
      else if (payload.kind === "questions") {
        if (options.targetDeckId) {
          importers.addQuestions(options.targetDeckId, payload.questions);
        } else {
          const bundled = validateDeckJson(
            JSON.stringify({
              title: payload.deckTitle,
              subject: "General",
              questions: payload.questions,
            }),
          );
          if (!bundled.ok || !bundled.deck) {
            throw new Error(bundled.errors[0] ?? "Those questions couldn't be turned into a deck.");
          }
          importers.addDeck({ ...bundled.deck, id: createId() });
        }
      } else if (payload.kind === "course") importers.addCourse(payload.course);
      else if (payload.kind === "module") importers.addModule(payload.module);
      else if (payload.kind === "cheat-sheet") importers.addCheatSheet(payload.sheet);
      else if (payload.kind === "exam") importers.addExam(payload.exam);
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
    // The notebook payload is the raw file text — drop it once terminal.
    // Other payloads are the very objects now in the store, so keeping the
    // reference costs nothing and preserves entry identity.
    if (entry.payload?.kind === "notebook") entry.payload = undefined;
    options.onUpdate?.(entry);
  }

  return summary;
}
