import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { AUDIO_MAX_DURATION_MS, normalizeTranscript, normalizeWaveform } from "./audio";
import {
  PAGE_SIZES,
  PAGE_TEMPLATES,
  type NoteElement,
  type NotePage,
  type NotebookBundle,
  type NotebookMeta,
  type NotebookSection,
  type PageTemplate,
} from "./types";

const DB_NAME = "knowly.notes";
const DB_VERSION = 1;

interface NotesDB extends DBSchema {
  notebooks: {
    key: string;
    value: NotebookMeta;
    indexes: { "by-updated": number; "by-favorite": string };
  };
  pages: {
    key: string;
    value: NotePage;
    indexes: { "by-notebook": string };
  };
}

let dbPromise: Promise<IDBPDatabase<NotesDB>> | null = null;

/** Everything a notebook needs to move between devices. */
export interface NotesBackup {
  notebooks: NotebookMeta[];
  pages: NotePage[];
}

const changeListeners = new Set<() => void>();

/** Told when any notebook or page is written, so cloud sync can pick it up. */
export function subscribeNotesChanges(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function notifyNotesChanged(): void {
  for (const listener of changeListeners) listener();
}

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<NotesDB>(DB_NAME, DB_VERSION, {
      // Another tab upgrading must not hang behind this connection, and
      // a failed open must not be cached forever (every later call
      // rethrowing the same rejection until reload).
      blocking() {
        void dbPromise?.then((db) => db.close()).catch(() => {});
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
      upgrade(db) {
        const notebooks = db.createObjectStore("notebooks", { keyPath: "id" });
        notebooks.createIndex("by-updated", "updatedAt");
        notebooks.createIndex("by-favorite", "favorite");
        const pages = db.createObjectStore("pages", { keyPath: "id" });
        pages.createIndex("by-notebook", "notebookId");
      },
    }).catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

export class NotesUnavailableError extends Error {
  constructor() {
    super(
      "Notebooks could not be read on this device (local database unavailable), so sync was paused instead of uploading an incomplete copy.",
    );
    this.name = "NotesUnavailableError";
  }
}

const available = () => typeof window !== "undefined" && typeof indexedDB !== "undefined";

export async function listNotebooks(): Promise<NotebookMeta[]> {
  if (!available()) return [];
  const db = await getDb();
  const notebooks = await db.getAll("notebooks");
  return notebooks.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getNotebook(id: string): Promise<NotebookMeta | undefined> {
  if (!available()) return undefined;
  return (await getDb()).get("notebooks", id);
}

export async function putNotebook(notebook: NotebookMeta, retries = 3): Promise<void> {
  // Fail closed: a silent no-op made the editor believe a notebook was
  // saved when nothing was written.
  if (!available()) throw new NotesUnavailableError();
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      await (await getDb()).put("notebooks", notebook);
      notifyNotesChanged();
      return;
    } catch (error) {
      if (attempt === retries - 1) throw error;
      // Exponential backoff: 100ms, 200ms, 400ms
      await new Promise((resolve) => setTimeout(resolve, 100 * Math.pow(2, attempt)));
    }
  }
}

export async function deleteNotebook(id: string): Promise<void> {
  if (!available()) return;
  const db = await getDb();
  const pages = await db.getAllFromIndex("pages", "by-notebook", id);
  const tx = db.transaction(["notebooks", "pages"], "readwrite");
  await Promise.all([
    tx.objectStore("notebooks").delete(id),
    ...pages.map((page) => tx.objectStore("pages").delete(page.id)),
    tx.done,
  ]);
  notifyNotesChanged();
}

export async function listPages(notebookId: string): Promise<NotePage[]> {
  if (!available()) return [];
  const db = await getDb();
  const pages = await db.getAllFromIndex("pages", "by-notebook", notebookId);
  return pages.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getPage(id: string): Promise<NotePage | undefined> {
  if (!available()) return undefined;
  return (await getDb()).get("pages", id);
}

export async function putPage(page: NotePage, retries = 3): Promise<void> {
  if (!available()) throw new NotesUnavailableError();
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      await (await getDb()).put("pages", page);
      notifyNotesChanged();
      return;
    } catch (error) {
      if (attempt === retries - 1) throw error;
      // Exponential backoff: 100ms, 200ms, 400ms
      await new Promise((resolve) => setTimeout(resolve, 100 * Math.pow(2, attempt)));
    }
  }
}

export async function deletePage(id: string): Promise<void> {
  if (!available()) return;
  await (await getDb()).delete("pages", id);
  notifyNotesChanged();
}

/**
 * Reads every notebook and page, for the account snapshot.
 * Fail closed when IndexedDB is unavailable: returning an empty backup
 * let a transient local failure CAS-push that emptiness over the cloud
 * copy's notebooks. Callers must abort the push/backup instead.
 */
export async function exportAllNotes(): Promise<NotesBackup> {
  if (!available()) throw new NotesUnavailableError();
  const db = await getDb();
  const [notebooks, pages] = await Promise.all([db.getAll("notebooks"), db.getAll("pages")]);
  return { notebooks, pages };
}

/** Replaces every local notebook and page with the given snapshot. */
export async function replaceAllNotes(backup: NotesBackup): Promise<void> {
  // Fail closed: silently skipping the replace let a snapshot apply
  // report success (and mark synced) with the old notebooks still live.
  if (!available()) throw new NotesUnavailableError();
  const db = await getDb();
  const tx = db.transaction(["notebooks", "pages"], "readwrite");
  await Promise.all([tx.objectStore("notebooks").clear(), tx.objectStore("pages").clear()]);
  for (const notebook of backup.notebooks) await tx.objectStore("notebooks").put(notebook);
  for (const page of backup.pages) await tx.objectStore("pages").put(page);
  await tx.done;
  notifyNotesChanged();
}

/**
 * Erase-everywhere: empties both notebook stores and verifies by
 * re-reading, so a success report never leaves notebooks behind for
 * the next cloud capture to re-upload into the erased cloud copy.
 * With no IndexedDB there is nowhere notebooks could be stored, so
 * that case is already empty rather than an error.
 */
export async function clearAllNotes(): Promise<void> {
  if (!available()) return;
  const db = await getDb();
  const tx = db.transaction(["notebooks", "pages"], "readwrite");
  await Promise.all([
    tx.objectStore("notebooks").clear(),
    tx.objectStore("pages").clear(),
    tx.done,
  ]);
  const [notebooks, pages] = await Promise.all([db.getAll("notebooks"), db.getAll("pages")]);
  if (notebooks.length > 0 || pages.length > 0) {
    throw new Error("Notebooks could not be erased from this device.");
  }
  notifyNotesChanged();
}

export interface NoteSearchHit {
  notebook: NotebookMeta;
  page: NotePage;
  snippet: string;
}

/**
 * Pure page matching for search, kept out of IndexedDB so it can be tested.
 * Only the page's own text is matched — notebook title/subject/tags are NOT
 * part of the haystack: including them used to return every page of a
 * notebook whose title matched, flooding "Inside your notes" with pages
 * that do not contain the term. Title matches are already shown by the
 * library's own notebook filter.
 */
export function searchNotesInMemory(
  notebooks: NotebookMeta[],
  pages: NotePage[],
  query: string,
  limit = 80,
  offset = 0,
): { hits: NoteSearchHit[]; total: number } {
  const term = query.trim().toLowerCase();
  if (!term) return { hits: [], total: 0 };
  const notebookById = new Map(notebooks.map((notebook) => [notebook.id, notebook]));

  const hits: NoteSearchHit[] = [];
  let total = 0;

  for (const page of pages) {
    const notebook = notebookById.get(page.notebookId);
    if (!notebook) continue;

    const parts: string[] = [];
    if (page.searchText) parts.push(page.searchText);

    // Every text-bearing element is searched: stopping at the first ten used
    // to hide typed notes further down the page.
    for (const element of page.elements) {
      if (element.type === "text" || element.type === "sticky") parts.push(element.text);
      else if (element.type === "tape" && element.label) parts.push(element.label);
    }

    const haystack = parts.join("\n");
    const index = haystack.toLowerCase().indexOf(term);
    if (index === -1) continue;

    total += 1;
    if (total > offset && hits.length < limit) {
      hits.push({
        notebook,
        page,
        snippet: haystack.slice(Math.max(0, index - 45), index + term.length + 75).trim(),
      });
    }
  }

  return { hits, total };
}

export async function searchNotes(
  query: string,
  limit = 80,
  offset = 0,
): Promise<{ hits: NoteSearchHit[]; total: number }> {
  const term = query.trim().toLowerCase();
  if (!term || !available()) return { hits: [], total: 0 };

  const db = await getDb();
  const [notebooks, pages] = await Promise.all([db.getAll("notebooks"), db.getAll("pages")]);
  return searchNotesInMemory(notebooks, pages, query, limit, offset);
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const estimate = await navigator.storage.estimate();
  return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
}

export async function exportNotebookBundle(notebookId: string): Promise<string | null> {
  const notebook = await getNotebook(notebookId);
  if (!notebook) return null;
  const pages = await listPages(notebookId);
  const bundle: NotebookBundle = {
    format: "knowly-notebook",
    version: 1,
    notebook,
    pages,
    exportedAt: Date.now(),
  };
  return JSON.stringify(bundle, null, 2);
}

function newId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

const ELEMENT_TYPES = new Set<NoteElement["type"]>([
  "stroke",
  "text",
  "sticky",
  "tape",
  "shape",
  "image",
  "audio",
]);

/**
 * Validates one imported page element against the shape the editor itself
 * constructs, repairing missing styling with editor defaults and dropping
 * anything whose payload is missing — a bare `{"type":"stroke"}` or a text
 * element without `text` used to crash the editor's draw/hit-test code.
 * Returns the repaired element, or `null` when it cannot be saved.
 */
export function sanitizeNoteElement(raw: unknown): NoteElement | null {
  if (!raw || typeof raw !== "object") return null;
  const element = raw as Partial<NoteElement> & Record<string, unknown>;
  if (!ELEMENT_TYPES.has(element.type as NoteElement["type"])) return null;
  const id = typeof element.id === "string" && element.id ? element.id : newId("el");
  const finite = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const stringOr = (value: unknown, fallback: string): string =>
    typeof value === "string" ? value : fallback;
  // Boxed elements all need a finite x/y/width/height; without one the
  // editor cannot place, select or resize them, so they are dropped.
  const box =
    element.type === "stroke"
      ? null
      : {
          x: finite(element.x),
          y: finite(element.y),
          width: finite(element.width),
          height: finite(element.height),
        };
  if (
    box &&
    (box.x === undefined ||
      box.y === undefined ||
      box.width === undefined ||
      box.height === undefined)
  ) {
    return null;
  }

  switch (element.type) {
    case "stroke": {
      const points = element.points;
      // A stroke needs at least two points (6 numbers): a single-point
      // stroke renders nothing (drawStroke bails below 6) and can never be
      // hit-tested, so it would sit in the data invisible and undeletable.
      if (
        !Array.isArray(points) ||
        points.length < 6 ||
        points.length % 3 !== 0 ||
        points.some((point) => typeof point !== "number" || !Number.isFinite(point))
      ) {
        return null;
      }
      const tool =
        element.tool === "pencil" || element.tool === "highlighter" ? element.tool : "pen";
      return {
        id,
        type: "stroke",
        tool,
        points: [...points],
        color: stringOr(element.color, "#1f2937"),
        width: finite(element.width) ?? 4,
        opacity: finite(element.opacity) ?? 1,
      };
    }
    case "text":
      return {
        id,
        type: "text",
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        text: typeof element.text === "string" ? element.text : "",
        fontSize: finite(element.fontSize) ?? 18,
        color: stringOr(element.color, "#1f2937"),
        // Formatting survives the round-trip: an export carries these and
        // dropping them here silently un-bolded/un-aligned imported text.
        bold: element.bold === true ? true : undefined,
        italic: element.italic === true ? true : undefined,
        align: element.align === "center" || element.align === "right" ? element.align : undefined,
      };
    case "sticky":
      return {
        id,
        type: "sticky",
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        text: typeof element.text === "string" ? element.text : "",
        color: stringOr(element.color, "#fef3a5"),
      };
    case "tape":
      return {
        id,
        type: "tape",
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        color: stringOr(element.color, "#f8d477"),
        revealed: typeof element.revealed === "boolean" ? element.revealed : false,
        label: typeof element.label === "string" ? element.label : undefined,
      };
    case "shape": {
      const shape = element.shape;
      if (shape !== "rect" && shape !== "ellipse" && shape !== "line" && shape !== "arrow") {
        return null;
      }
      return {
        id,
        type: "shape",
        shape,
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        stroke: stringOr(element.stroke, "#1f2937"),
        fill: typeof element.fill === "string" ? element.fill : undefined,
        strokeWidth: finite(element.strokeWidth) ?? 2,
      };
    }
    case "image": {
      const src = typeof element.src === "string" && element.src ? element.src : undefined;
      if (!src) return null;
      return {
        id,
        type: "image",
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        src,
        alt: typeof element.alt === "string" ? element.alt : undefined,
      };
    }
    case "audio": {
      const src = typeof element.src === "string" && element.src ? element.src : undefined;
      if (!src) return null;
      return {
        id,
        type: "audio",
        x: box!.x!,
        y: box!.y!,
        width: box!.width!,
        height: box!.height!,
        src,
        label: stringOr(element.label, "Recording"),
        // Feature 132: duration + waveform + transcript survive a reload.
        durationMs:
          typeof element.durationMs === "number" && element.durationMs > 0
            ? Math.min(element.durationMs, AUDIO_MAX_DURATION_MS)
            : undefined,
        waveform: normalizeWaveform(element.waveform),
        transcript: normalizeTranscript(element.transcript),
      };
    }
    default:
      return null;
  }
}

export async function importNotebookBundle(raw: string): Promise<NotebookMeta | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const built = normalizeImportedBundle(parsed, Date.now());
  if (!built) return null;
  const { notebook, pages } = built;
  // Pages first, then the notebook that lists them: if a write fails
  // halfway, the notebook meta never claims pages that were never saved.
  // (Orphaned pages left behind are adopted by the editor on next open.)
  for (const page of pages) await putPage(page);
  await putNotebook(notebook);
  return notebook;
}

/**
 * Pure bundle → notebook + pages mapping, kept out of IndexedDB so the
 * import rules can be tested. Returns null for anything that is not a
 * Knowly notebook bundle, or a bundle with no usable title.
 */
export function normalizeImportedBundle(
  parsed: unknown,
  now: number,
): { notebook: NotebookMeta; pages: NotePage[] } | null {
  if (!parsed || typeof parsed !== "object") return null;
  const bundle = parsed as Partial<NotebookBundle>;
  if (bundle.format !== "knowly-notebook" || !bundle.notebook || !Array.isArray(bundle.pages)) {
    return null;
  }

  const rawNotebook = bundle.notebook as Partial<NotebookMeta>;
  if (typeof rawNotebook.title !== "string" || !rawNotebook.title.trim()) return null;

  // Sections carry over; unknown/garbage entries fall back to one default tab.
  const sections: NotebookSection[] | undefined = Array.isArray(rawNotebook.sections)
    ? rawNotebook.sections
        .filter(
          (s): s is NotebookSection =>
            Boolean(s) &&
            typeof s === "object" &&
            typeof (s as NotebookSection).id === "string" &&
            typeof (s as NotebookSection).name === "string" &&
            Boolean((s as NotebookSection).name.trim()),
        )
        .map((s) => ({
          id: s.id,
          name: s.name.trim().slice(0, 40),
          color: typeof s.color === "string" ? s.color : (rawNotebook.color ?? "#6d8cff"),
          createdAt: typeof s.createdAt === "number" ? s.createdAt : now,
        }))
    : undefined;

  const notebookId = newId("nb");
  const pageIdMap = new Map<string, string>();
  const templateIds = new Set<PageTemplate>(PAGE_TEMPLATES.map((template) => template.id));
  const numberOr = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
  // Pattern strength survives the round-trip (the editor's default is 100,
  // and a 0 — hidden pattern — is a deliberate choice, not a missing value).
  const opacityOr = (value: unknown): number | undefined => {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    return Math.min(100, Math.max(0, Math.round(value)));
  };

  const pages: NotePage[] = bundle.pages
    .filter((page): page is NotePage => Boolean(page) && typeof page === "object")
    .map((page, index) => {
      const id = newId("pg");
      if (typeof page.id === "string") pageIdMap.set(page.id, id);
      const width = numberOr(page.width, PAGE_SIZES.a4.width);
      const height = numberOr(page.height, PAGE_SIZES.a4.height);
      return {
        id,
        notebookId,
        template: templateIds.has(page.template) ? page.template : "lined",
        width,
        height,
        // Imported pages keep the paper they were written on; a missing
        // or invalid value renders light (the legacy default).
        paperMode:
          page.paperMode === "dark" || page.paperMode === "light" ? page.paperMode : undefined,
        templateOpacity: opacityOr(page.templateOpacity),
        elements: Array.isArray(page.elements)
          ? page.elements
              .map((element) => sanitizeNoteElement(element))
              .filter((element): element is NoteElement => element !== null)
          : [],
        sectionId:
          sections?.some((s) => s.id === page.sectionId) && typeof page.sectionId === "string"
            ? page.sectionId
            : undefined,
        background: typeof page.background === "string" ? page.background : undefined,
        searchText: typeof page.searchText === "string" ? page.searchText : undefined,
        createdAt: typeof page.createdAt === "number" ? page.createdAt : now + index,
        updatedAt: typeof page.updatedAt === "number" ? page.updatedAt : now + index,
      };
    });

  const width = numberOr(rawNotebook.width, pages[0]?.width ?? PAGE_SIZES.a4.width);
  const height = numberOr(rawNotebook.height, pages[0]?.height ?? PAGE_SIZES.a4.height);
  const notebook: NotebookMeta = {
    id: notebookId,
    title: `${rawNotebook.title.trim()} (imported)`,
    subject: typeof rawNotebook.subject === "string" ? rawNotebook.subject : "General",
    color: typeof rawNotebook.color === "string" ? rawNotebook.color : "#6d8cff",
    emoji: typeof rawNotebook.emoji === "string" ? rawNotebook.emoji : "📓",
    tags: Array.isArray(rawNotebook.tags)
      ? rawNotebook.tags.filter((tag): tag is string => typeof tag === "string")
      : [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    pageIds: pages.map((page) => page.id),
    bookmarkedPageIds: (Array.isArray(rawNotebook.bookmarkedPageIds)
      ? rawNotebook.bookmarkedPageIds
      : []
    )
      .map((id) => pageIdMap.get(id))
      .filter((id): id is string => Boolean(id)),
    defaultTemplate: templateIds.has(rawNotebook.defaultTemplate as PageTemplate)
      ? (rawNotebook.defaultTemplate as PageTemplate)
      : "lined",
    sections,
    type: rawNotebook.type === "textbook" ? "textbook" : "notebook",
    moduleIds: Array.isArray(rawNotebook.moduleIds)
      ? rawNotebook.moduleIds.filter((x): x is string => typeof x === "string")
      : undefined,
    width,
    height,
    linkedCourseId:
      typeof rawNotebook.linkedCourseId === "string" ? rawNotebook.linkedCourseId : undefined,
    linkedLessonId:
      typeof rawNotebook.linkedLessonId === "string" ? rawNotebook.linkedLessonId : undefined,
    linkedDeckId:
      typeof rawNotebook.linkedDeckId === "string" ? rawNotebook.linkedDeckId : undefined,
  };

  return { notebook, pages };
}
