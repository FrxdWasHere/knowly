export type NoteTool =
  | "pen"
  | "pencil"
  | "highlighter"
  | "eraser"
  | "select"
  | "move"
  | "text"
  | "sticky"
  | "tape"
  | "shape"
  | "image"
  | "pan";

export type PageTemplate =
  "blank" | "lined" | "grid" | "dotted" | "cornell" | "checklist" | "graph" | "music";

export interface StrokeElement {
  id: string;
  type: "stroke";
  tool: "pen" | "pencil" | "highlighter";
  /** flat [x, y, pressure] triples in page coordinates */
  points: number[];
  color: string;
  width: number;
  opacity: number;
}

export interface TextElement {
  id: string;
  type: "text";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
}

export interface StickyElement {
  id: string;
  type: "sticky";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
}

export interface TapeElement {
  id: string;
  type: "tape";
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  revealed: boolean;
  label?: string;
}

export interface ShapeElement {
  id: string;
  type: "shape";
  shape: "rect" | "ellipse" | "line" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  fill?: string;
  strokeWidth: number;
}

export interface ImageElement {
  id: string;
  type: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  alt?: string;
}

export interface AudioElement {
  id: string;
  type: "audio";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  label: string;
  /** Feature 132: finished length in ms (10-minute cap, auto-stop). */
  durationMs?: number;
  /** Feature 132: downsampled analyser peaks, 0–1, rendered as bars. */
  waveform?: number[];
  /**
   * Feature 132: manual transcript for the recording. Typed (or pasted
   * from OS dictation) by the owner — browsers have no reliable
   * built-in speech-to-text — and it feeds the notes study-prompt flow
   * like any written note.
   */
  transcript?: string;
}

export type NoteElement =
  | StrokeElement
  | TextElement
  | StickyElement
  | TapeElement
  | ShapeElement
  | ImageElement
  | AudioElement;

export interface NotePage {
  id: string;
  notebookId: string;
  template: PageTemplate;
  width: number;
  height: number;
  elements: NoteElement[];
  /**
   * Paper the page was written on. Recorded at creation; legacy pages
   * carry no field and render light — every note written before dark
   * mode existed was written on light paper, and no bulk rewrite of
   * stored ink is safe (a #1f2937 stroke could be intentional black on
   * light paper or invisible ink on a dark page).
   */
  paperMode?: NotePaperMode;
  /** section this page lives in (OneNote-style tabs); falls back to the default section */
  sectionId?: string;
  /** optional PDF/image page background as a data URL */
  background?: string;
  /** strength of the selected paper pattern, 0 (hidden) to 100 (pure black) */
  templateOpacity?: number;
  /** extracted text for search (PDF text, typed text is indexed separately) */
  searchText?: string;
  createdAt: number;
  updatedAt: number;
}

export interface NotebookSection {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface NotebookMeta {
  id: string;
  title: string;
  subject: string;
  color: string;
  emoji: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  pageIds: string[];
  bookmarkedPageIds: string[];
  defaultTemplate: PageTemplate;
  width: number;
  height: number;
  /** OneNote-style section tabs. Missing on older notebooks — repaired on open. */
  sections?: NotebookSection[];
  /** Textbook notebooks host modules alongside canvas pages. */
  type?: "notebook" | "textbook";
  /** Module ids living inside this textbook. */
  moduleIds?: string[];
  linkedCourseId?: string;
  linkedLessonId?: string;
  linkedDeckId?: string;
}

export const DEFAULT_SECTION_NAME = "Notes";

/** Guarantee a notebook has at least one section; pages shown there by default. */
export function withDefaultSection(meta: NotebookMeta): { meta: NotebookMeta; changed: boolean } {
  if (Array.isArray(meta.sections) && meta.sections.length) {
    return { meta, changed: false };
  }
  const section: NotebookSection = {
    id: `sc_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`,
    name: DEFAULT_SECTION_NAME,
    color: meta.color,
    createdAt: meta.createdAt,
  };
  return { meta: { ...meta, sections: [section] }, changed: true };
}

export interface NotebookBundle {
  format: "knowly-notebook";
  version: 1;
  notebook: NotebookMeta;
  pages: NotePage[];
  exportedAt: number;
}

export const PAGE_SIZES = {
  a4: { label: "A4", width: 794, height: 1123 },
  letter: { label: "Letter", width: 816, height: 1056 },
  square: { label: "Square", width: 900, height: 900 },
  wide: { label: "Wide", width: 1280, height: 800 },
} as const;

export const PAGE_TEMPLATES: { id: PageTemplate; label: string }[] = [
  { id: "blank", label: "Blank" },
  { id: "lined", label: "Lined" },
  { id: "grid", label: "Grid" },
  { id: "dotted", label: "Dotted" },
  { id: "cornell", label: "Cornell" },
  { id: "checklist", label: "Checklist" },
  { id: "graph", label: "Graph" },
  { id: "music", label: "Music" },
];

export const NOTE_COLORS = [
  "#6d8cff",
  "#35c2a1",
  "#f2a65a",
  "#e06c9f",
  "#9b7bf7",
  "#e35d6a",
  "#42a5f5",
  "#8aa35a",
];

export const PEN_COLORS = [
  "#1f2937",
  "#2563eb",
  "#dc2626",
  "#059669",
  "#7c3aed",
  "#d97706",
  "#f8fafc",
  "#cbd5e1",
];
export const HIGHLIGHTER_COLORS = ["#fde68a", "#bbf7d0", "#bfdbfe", "#fecdd3", "#e9d5ff"];

/** Paper a note page was written on. */
export type NotePaperMode = "light" | "dark";

/**
 * Explicit paper/ink pair per mode. Dark paper matches the app's dark
 * --card and dark ink matches dark --foreground, so a dark page blends
 * with the dark canvas around it; light is the long-standing paper.
 * Measured: ink-on-paper 14.6:1 light, 13.1:1 dark.
 */
export const NOTE_PAPER_PAIR: Record<NotePaperMode, { paper: string; ink: string }> = {
  light: { paper: "#fffefa", ink: "#1f2937" },
  dark: { paper: "#201e1a", ink: "#e7e4de" },
};

/** The mode a page renders in. Legacy pages (no field) render light. */
export function pagePaperMode(page: Pick<NotePage, "paperMode">): NotePaperMode {
  return page.paperMode === "dark" ? "dark" : "light";
}

/** Relative luminance of a #rgb / #rrggbb hex colour (0–1), or null. */
export function hexLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const raw = match[1]!;
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const channels = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

/**
 * True for near-black ink: the default pen (#1f2937, 1.1:1 on dark
 * paper) is invisible on a dark page. Every other pen colour reads
 * 2.9:1 or better there, so only this one earns the dark-mode nudge.
 */
export function isDarkHex(hex: string): boolean {
  const luminance = hexLuminance(hex);
  return luminance !== null && luminance < 0.05;
}

export function clampTemplateOpacity(value: number | undefined): number {
  const numeric = value ?? 100;
  if (!Number.isFinite(numeric)) return 100;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}

export function emptyPage(
  notebookId: string,
  template: PageTemplate,
  width: number,
  height: number,
  paperMode: NotePaperMode = "light",
): NotePage {
  const now = Date.now();
  return {
    id: `pg_${Math.random().toString(36).slice(2, 10)}_${now.toString(36)}`,
    notebookId,
    template,
    width,
    height,
    paperMode,
    templateOpacity: 100,
    elements: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function textFromPage(page: NotePage): string {
  const parts: string[] = [];
  if (page.searchText) parts.push(page.searchText);
  for (const element of page.elements) {
    if (element.type === "text" || element.type === "sticky") parts.push(element.text);
    if (element.type === "tape" && element.label) parts.push(element.label);
    // Feature 132: a transcribed voice note is study text too — it feeds
    // the summary / quiz prompt flow like any written note.
    if (element.type === "audio" && element.transcript) parts.push(element.transcript);
  }
  return parts.join("\n");
}
