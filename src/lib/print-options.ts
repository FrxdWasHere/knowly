/**
 * Print options + paper sizes — the dependency-free half of course-paper.
 *
 * Item 106: this used to live at the top of `@/components/print/course-paper`,
 * which statically imports react-markdown / remark / rehype-katex. Every
 * route that only needed a paper size or the default options (notably the
 * cheat-sheets library page) therefore dragged the whole Markdown stack
 * into the initial bundle. These types, constants and pure helpers have no
 * React or Markdown dependency, so they live here and any eager route can
 * import them without paying for the renderer.
 */
import type { ExamOptions, ExamPaletteId, ExamTheme } from "@/lib/exam-print";
import type { Course } from "@/lib/types";

/* --------------------------------------------------------------------- *
 * Print options + paper sizes
 * --------------------------------------------------------------------- */

export type PaperSizeId = "a7" | "a6" | "a5" | "a4" | "a3" | "letter" | "legal" | "b5";
export type PaperOrientation = "portrait" | "landscape";
export type PaperFontScale = "small" | "normal" | "large";
/** Every sheet keeps a fixed 0.5in content margin — 48px at 96dpi. The paper art
 *  runs to the sheet edge, so a no-margin PDF export comes out finished. */
export const PRINT_MARGIN_PX = 48;
export type PaperTypeface = "theme" | "sans" | "serif";
/**
 * Print density, as a percent of the normal rhythm: 100 is the old "normal",
 * lower is denser. The slider runs 60–150 (step 5); 85 is the new default,
 * tighter than the old normal because dense print is the point.
 */
export type PaperSpacing = number;

export const SPACING_MIN = 60;
export const SPACING_MAX = 150;
export const SPACING_STEP = 5;
export const SPACING_DEFAULT = 85;
export type PaperBreaks = "flow" | "modules" | "lessons";
export type PaperFooterStyle = "count" | "of" | "plain" | "none";
export type PaperCoverStyle = "book" | "classic";
/**
 * How much room the hero takes: `page` prints it as a dedicated cover sheet,
 * `compact` keeps it in the flow at the top of page one, about a third of the
 * page area.
 */
export type PaperHeroLayout = "page" | "compact";

/**
 * Column layout of the lesson flow. `1` is the classic single column; `2`
 * flows the same content into two balanced columns per sheet, newspaper-style.
 * The cover / title page always stays single-column, and the Word export
 * ignores this — it stays single-column (a two-column DOCX section would
 * squeeze its cover and wide tables into one column).
 */
export type PaperColumns = 1 | 2;

export const PAPER_COLUMN_OPTIONS: { id: PaperColumns; label: string; sub: string }[] = [
  { id: 1, label: "Single column", sub: "Classic flow" },
  { id: 2, label: "Two columns", sub: "Dense, newspaper-style" },
];

/** Gap between the two columns, in px at 96dpi. */
export const PAPER_COLUMN_GAP_PX = 24;

/** Width of one column inside a sheet whose content area is `contentWidth`. */
export function columnWidth(contentWidth: number, columns: PaperColumns): number {
  return columns === 2 ? Math.max(100, (contentWidth - PAPER_COLUMN_GAP_PX) / 2) : contentWidth;
}

/** How much flow height one sheet holds: two columns hold twice the flow. */
export function columnFlowHeight(contentHeight: number, columns: PaperColumns): number {
  return columns === 2 ? contentHeight * 2 : contentHeight;
}

/** Anything that isn't an explicit `2` prints single-column (old saves, bad values). */
export function normalizePrintColumns(value: unknown): PaperColumns {
  return value === 2 ? 2 : 1;
}

export interface CoursePrintOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  fontScale: PaperFontScale;
  typeface: PaperTypeface;
  spacing: PaperSpacing;
  breaks: PaperBreaks;
  footerStyle: PaperFooterStyle;
  includeCover: boolean;
  coverStyle: PaperCoverStyle;
  heroLayout: PaperHeroLayout;
  includeToc: boolean;
  includeAnswerKey: boolean;
  includeNotes: boolean;
  runningHeader: boolean;
  /** Paper personality, shared with the exam builder themes. */
  theme?: ExamTheme;
  /** Ink palette curated per theme; "theme" keeps the course colour. */
  palette?: ExamPaletteId | "theme";
  /** "design" keeps the full covers and washes; "friendly" saves ink. */
  printStyle?: "design" | "friendly";
  /** Lesson-flow columns; the cover stays single-column either way. */
  columns?: PaperColumns;
  /** Question numbering: "1." / "Q1." / "(1)" — same as exam print. */
  numberStyle?: ExamOptions["numberStyle"];
  /** MC/MS option letters: upper "A." or lower "a." — same as exam print. */
  optionCase?: ExamOptions["optionCase"];
  /** Ruled lines after open questions; exam print default is 2 (1–8). */
  answerLines?: number;
  /** Cover title alignment: left (default) or centred. */
  headerAlign?: ExamOptions["headerAlign"];
}

export const defaultCoursePrintOptions: CoursePrintOptions = {
  paper: "a4",
  orientation: "portrait",
  fontScale: "normal",
  typeface: "theme",
  spacing: SPACING_DEFAULT,
  breaks: "modules",
  footerStyle: "count",
  includeCover: true,
  coverStyle: "book",
  heroLayout: "page",
  includeToc: true,
  includeAnswerKey: true,
  includeNotes: true,
  runningHeader: true,
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  columns: 1,
  numberStyle: "dot",
  optionCase: "upper",
  answerLines: 2,
  headerAlign: "left",
};

export const STORAGE_KEY_COURSE_PRINT = "knowly.course-print.v1";

export const PAPER_SIZE_OPTIONS: { id: PaperSizeId; label: string; sub: string }[] = [
  { id: "a7", label: "A7", sub: "74 × 105 mm" },
  { id: "a6", label: "A6", sub: "105 × 148 mm" },
  { id: "a5", label: "A5", sub: "148 × 210 mm" },
  { id: "a4", label: "A4", sub: "210 × 297 mm" },
  { id: "a3", label: "A3", sub: "297 × 420 mm" },
  { id: "letter", label: "US Letter", sub: "8.5 × 11 in" },
  { id: "legal", label: "Legal", sub: "8.5 × 13 in" },
  { id: "b5", label: "B5", sub: "176 × 250 mm" },
];

/** Sheet size in CSS px at 96dpi — matches the injected @page rules exactly. */
const PAPER_DIMS: Record<PaperSizeId, { w: number; h: number }> = {
  a7: { w: 280, h: 397 },
  a6: { w: 397, h: 559 },
  a5: { w: 559, h: 794 },
  a4: { w: 794, h: 1123 },
  a3: { w: 1123, h: 1587 },
  letter: { w: 816, h: 1056 },
  legal: { w: 816, h: 1248 },
  b5: { w: 665, h: 945 },
};

export function getPaperDims(paper: PaperSizeId, orientation: PaperOrientation) {
  const size = PAPER_DIMS[paper];
  return orientation === "landscape"
    ? { width: size.h, height: size.w }
    : { width: size.w, height: size.h };
}

/** Nothing may sit this close to the bottom footer: 25px above it, the footer's own band, and 25px below it down to the sheet edge. */
export const FOOTER_KEEPCLEAR = 25;
/** Height of the footer line itself — 10px text plus its 3px padding each side. */
export const FOOTER_HEIGHT = 20;
/** Where the footer's bottom edge sits above the sheet edge. */
export function footerBottomOffset(padBottom: number): number {
  return Math.max(FOOTER_KEEPCLEAR, Math.round(padBottom * 0.32));
}
/** Distance from the sheet bottom to the lowest point content may reach, so the footer band keeps a 25px gap on both sides. */
export function footerFloor(padBottom: number): number {
  return footerBottomOffset(padBottom) + FOOTER_HEIGHT + FOOTER_KEEPCLEAR;
}

/**
 * Map a saved spacing value onto the numeric slider scale. Old string saves
 * keep their exact behaviour (compact 90 / normal 100 / relaxed 114);
 * numbers pass through clamped to the slider range; anything else (old or
 * corrupt saves) falls back to the default. Apply at USE, like
 * normalizePrintColumns, so old saves keep working.
 */
export function normalizeSpacing(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(SPACING_MAX, Math.max(SPACING_MIN, Math.round(value)));
  }
  if (value === "compact") return 90;
  if (value === "relaxed") return 114;
  if (value === "normal") return 100;
  return SPACING_DEFAULT;
}

export const FONT_SCALE_OPTIONS: { id: PaperFontScale; label: string }[] = [
  { id: "small", label: "Small" },
  { id: "normal", label: "Normal" },
  { id: "large", label: "Large" },
];

export const TYPEFACE_OPTIONS: { id: PaperTypeface; label: string; sub: string; stack: string }[] =
  [
    {
      id: "theme",
      label: "Theme",
      sub: "Distinctive document type",
      stack: "var(--document-body-font)",
    },
    {
      id: "sans",
      label: "Modern",
      sub: "Clean sans",
      stack: 'var(--font-sans, "Segoe UI"), Arial, sans-serif',
    },
    {
      id: "serif",
      label: "Classic",
      sub: "Book serif",
      stack: 'Georgia, Cambria, "Palatino Linotype", "Times New Roman", serif',
    },
  ];

export const BREAK_OPTIONS: { id: PaperBreaks; label: string; sub: string }[] = [
  { id: "flow", label: "Flow", sub: "Fill every page" },
  { id: "modules", label: "New page · modules", sub: "Each module starts fresh" },
  { id: "lessons", label: "New page · lessons", sub: "Each lesson starts fresh" },
];

export const FOOTER_OPTIONS: { id: PaperFooterStyle; label: string; sub: string }[] = [
  { id: "count", label: "3 / 9", sub: "page · count" },
  { id: "of", label: "Page 3 of 9", sub: "formal" },
  { id: "plain", label: "3", sub: "minimal" },
  { id: "none", label: "None", sub: "no footer" },
];

export const COVER_OPTIONS: { id: PaperCoverStyle; label: string; sub: string }[] = [
  { id: "book", label: "Themed", sub: "Designed by the paper theme" },
  { id: "classic", label: "Plain", sub: "White title page" },
];

export const HERO_LAYOUT_OPTIONS: { id: PaperHeroLayout; label: string; sub: string }[] = [
  { id: "page", label: "Full cover page", sub: "Hero gets sheet 1 to itself" },
  { id: "compact", label: "Compact hero", sub: "Fits its copy, up to a third of p1" },
];

/** Classic is the default theme, so an unset theme is classic too. */
export function isClassicTheme(theme?: string): boolean {
  return (theme ?? "classic") === "classic";
}

/** The course's lessons in order, numbered 01-based regardless of ids. */
export function courseLessonList(course: Course): { number: number; title: string }[] {
  const list: { number: number; title: string }[] = [];
  course.modules.forEach((module) => {
    module.lessons.forEach((lesson) => {
      list.push({ number: list.length + 1, title: lesson.title });
    });
  });
  return list;
}
