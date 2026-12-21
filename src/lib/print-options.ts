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

export type PaperSizeId = "a7" | "a6" | "a5" | "a4" | "a3" | "letter" | "legal" | "b5" | "custom";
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

/**
 * A user-defined sheet: width × height in millimetres or inches, used
 * whenever a print mode's `paper` is "custom". Every print mode stores
 * one — course, module, flashcards, cheat sheet and exam all read it
 * through getPaperDims, so a custom size works the same everywhere.
 */
export type CustomPaperUnit = "mm" | "in";
export interface CustomPaperSize {
  width: number;
  height: number;
  unit: CustomPaperUnit;
}
/** A4, until the user types their own size. */
export const CUSTOM_PAPER_DEFAULT: CustomPaperSize = { width: 210, height: 297, unit: "mm" };
/** The old fixed margin on course / module / exam papers: 48px at 96dpi. */
export const PRINT_MARGIN_HALF_INCH_MM = 12.7;

export interface CoursePrintOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  fontScale: PaperFontScale;
  /**
   * Word-style point size that wins over `fontScale` when set. Unset means
   * the old fontScale mapping applies unchanged, so an old save renders
   * byte-identically to before — no migration, no behaviour change until
   * the user picks a point size in the dropdown.
   */
  fontSizePt?: number;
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
  /** Per-side content margins in millimetres — 12.7 (0.5in) on every side
   *  is the old fixed margin, kept as the default so old prints don't move. */
  margins?: PrintMarginsMm;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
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
  margins: {
    top: PRINT_MARGIN_HALF_INCH_MM,
    right: PRINT_MARGIN_HALF_INCH_MM,
    bottom: PRINT_MARGIN_HALF_INCH_MM,
    left: PRINT_MARGIN_HALF_INCH_MM,
  },
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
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
  { id: "legal", label: "Legal", sub: "8.5 × 14 in" },
  { id: "b5", label: "B5", sub: "176 × 250 mm" },
  { id: "custom", label: "Custom", sub: "Your size" },
];

/**
 * Nominal portrait size in mm — the single source of truth for paper
 * geometry. Letter/legal/B5 in exact mm. The px table below is derived
 * from this rather than kept as a second hand-written table, because
 * two tables drift: Legal's px height once read 1248 (13in) while its
 * mm height correctly said 355.6 (14in), so px and mm consumers
 * disagreed about how tall the sheet was.
 */
export const PAPER_MM: Record<Exclude<PaperSizeId, "custom">, { w: number; h: number }> = {
  a7: { w: 74, h: 105 },
  a6: { w: 105, h: 148 },
  a5: { w: 148, h: 210 },
  a4: { w: 210, h: 297 },
  a3: { w: 297, h: 420 },
  letter: { w: 215.9, h: 279.4 },
  legal: { w: 215.9, h: 355.6 },
  b5: { w: 176, h: 250 },
};

/** Sheet size in CSS px at 96dpi, derived from PAPER_MM so the two can
 *  never disagree — matches the injected @page rules exactly. */
const PAPER_DIMS: Record<
  Exclude<PaperSizeId, "custom">,
  { w: number; h: number }
> = Object.fromEntries(
  Object.entries(PAPER_MM).map(([id, { w, h }]) => [
    id,
    { w: Math.round((w * 96) / 25.4), h: Math.round((h * 96) / 25.4) },
  ]),
) as Record<Exclude<PaperSizeId, "custom">, { w: number; h: number }>;

/* Custom-sheet limits live with the normaliser below; the type and the
 * default size are declared up top so the default options can use them. */
/** Custom sheets stay printable: 50–1200 mm (about 2–47 in) a side. */
export const CUSTOM_PAPER_MIN_MM = 50;
export const CUSTOM_PAPER_MAX_MM = 1200;
export const CUSTOM_PAPER_MIN_IN = 2;
export const CUSTOM_PAPER_MAX_IN = 47;

/** Old, missing or corrupt saved custom sizes fall back to A4. */
export function normalizeCustomPaperSize(value: unknown): CustomPaperSize {
  const fallback = { ...CUSTOM_PAPER_DEFAULT };
  if (typeof value !== "object" || value === null) return fallback;
  const raw = value as Partial<CustomPaperSize>;
  const unit: CustomPaperUnit = raw.unit === "in" ? "in" : "mm";
  const min = unit === "in" ? CUSTOM_PAPER_MIN_IN : CUSTOM_PAPER_MIN_MM;
  const max = unit === "in" ? CUSTOM_PAPER_MAX_IN : CUSTOM_PAPER_MAX_MM;
  const round = (n: unknown, fallbackN: number) => {
    // Non-finite or non-positive sides are not a size at all — fall back
    // to the default side; positive sides clamp into the printable range.
    if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return fallbackN;
    const rounded = unit === "in" ? Math.round(n * 100) / 100 : Math.round(n);
    return Math.min(max, Math.max(min, rounded));
  };
  // The default size is declared in millimetres; a corrupt side in an
  // inch save must fall back to the same physical side in inches, not
  // to the raw millimetre number read as inches (210in of sheet).
  const fallbackSide = (mm: number) =>
    unit === "in" ? Math.round((mm / 25.4) * 100) / 100 : mm;
  return {
    width: round(raw.width, fallbackSide(fallback.width)),
    height: round(raw.height, fallbackSide(fallback.height)),
    unit,
  };
}

/** A custom size as sheet size in CSS px at 96dpi. */
export function customPaperDimsPx(custom: CustomPaperSize): { width: number; height: number } {
  const size = normalizeCustomPaperSize(custom);
  const toPx = (n: number) => Math.round(((size.unit === "in" ? n * 25.4 : n) * 96) / 25.4);
  return { width: toPx(size.width), height: toPx(size.height) };
}

export function getPaperDims(
  paper: PaperSizeId,
  orientation: PaperOrientation,
  customPaper?: CustomPaperSize,
) {
  // "custom" with no usable size is A4. Callers that let the user pick
  // a custom sheet must pass it (the Word export does, via
  // docxPageGeometry) or the pick is silently ignored.
  const dims =
    paper === "custom"
      ? customPaperDimsPx(customPaper ?? CUSTOM_PAPER_DEFAULT)
      : (() => {
          const size = PAPER_DIMS[paper] ?? PAPER_DIMS.a4;
          return { width: size.w, height: size.h };
        })();
  return orientation === "landscape"
    ? { width: dims.height, height: dims.width }
    : dims;
}

/**
 * Per-side content margins, in millimetres. Course, module and exam
 * papers used to hardcode 0.5in (12.7mm) on every side, and flashcards /
 * cheat sheets a single uniform value; every mode now stores all four
 * sides, so a margin picked in any studio is the margin that prints.
 */
export interface PrintMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
/** One side may run 0–50mm: enough for a binding edge, still a margin. */
export const PRINT_MARGIN_SIDE_MIN_MM = 0;
export const PRINT_MARGIN_SIDE_MAX_MM = 50;

export function normalizePrintMarginSideMm(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  // Tenths of a millimetre: the 12.7mm half-inch default must survive
  // exactly (12.7mm is 48px — whole-millimetre rounding would make it
  // 13mm / 49px and shift every old print by a pixel).
  const rounded = Math.round(value * 10) / 10;
  return Math.min(
    PRINT_MARGIN_SIDE_MAX_MM,
    Math.max(PRINT_MARGIN_SIDE_MIN_MM, rounded),
  );
}

/**
 * A saved margins value as four sides. A bare number is the old uniform
 * margin (flashcards / cheat sheets); a partial object fills missing sides
 * from the fallback; anything else is the fallback on all four sides.
 */
export function normalizePrintMargins(value: unknown, fallbackMm: number): PrintMarginsMm {
  if (typeof value === "number") {
    const side = normalizePrintMarginSideMm(value, fallbackMm);
    return { top: side, right: side, bottom: side, left: side };
  }
  if (typeof value === "object" && value !== null) {
    const raw = value as Partial<PrintMarginsMm>;
    return {
      top: normalizePrintMarginSideMm(raw.top, fallbackMm),
      right: normalizePrintMarginSideMm(raw.right, fallbackMm),
      bottom: normalizePrintMarginSideMm(raw.bottom, fallbackMm),
      left: normalizePrintMarginSideMm(raw.left, fallbackMm),
    };
  }
  return { top: fallbackMm, right: fallbackMm, bottom: fallbackMm, left: fallbackMm };
}

/**
 * Resolve the margins a paper actually prints with: an explicit per-side
 * setting wins, then the mode's old uniform margin (flashcards / cheat
 * sheets), then the mode's default. Nothing silently resets — a reload
 * restores exactly what was picked.
 */
export function resolvePrintMargins(
  margins: PrintMarginsMm | undefined,
  uniformMm: number | undefined,
  fallbackMm: number,
): PrintMarginsMm {
  if (margins !== undefined) return normalizePrintMargins(margins, fallbackMm);
  if (typeof uniformMm === "number") return normalizePrintMargins(uniformMm, fallbackMm);
  return { top: fallbackMm, right: fallbackMm, bottom: fallbackMm, left: fallbackMm };
}

/** The single value when all four sides agree, else null (mixed). */
export function marginsAreUniform(margins: PrintMarginsMm): number | null {
  return margins.top === margins.right &&
    margins.top === margins.bottom &&
    margins.top === margins.left
    ? margins.top
    : null;
}

/** Millimetres → px at 96dpi, per side. */
export function printMarginsToPx(margins: PrintMarginsMm): PrintMarginsMm {
  const toPx = (mm: number) => Math.round((mm * 96) / 25.4);
  return {
    top: toPx(margins.top),
    right: toPx(margins.right),
    bottom: toPx(margins.bottom),
    left: toPx(margins.left),
  };
}

/**
 * CSS padding shorthand: three values while the sides match (what the
 * papers always emitted), four once left and right differ.
 */
export function cssPadding(top: number, right: number, bottom: number, left: number): string {
  return left === right
    ? `${top}px ${right}px ${bottom}px`
    : `${top}px ${right}px ${bottom}px ${left}px`;
}

/* --------------------------------------------------------------------- *
 * Exam builder paper choices — persisted apart from any saved paper
 * --------------------------------------------------------------------- */

export const STORAGE_KEY_EXAM_PRINT = "knowly.exam-print.v1";

/**
 * The exam builder's paper choices. The builder itself keeps nothing in
 * localStorage, so these live under their own key: a reload restores the
 * paper size and margins, while titles and subjects still start fresh.
 * A saved paper's own options always win over these when one is opened.
 */
export interface ExamPrintPrefs {
  paper?: PaperSizeId;
  orientation?: PaperOrientation;
  margins?: PrintMarginsMm;
  customPaper?: CustomPaperSize;
  /** Word-style point size, restored like the paper choices above. */
  fontSizePt?: number;
}

export function loadExamPrintPrefs(): ExamPrintPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_EXAM_PRINT);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<ExamPrintPrefs>;
    const prefs: ExamPrintPrefs = {};
    if (
      typeof parsed.paper === "string" &&
      PAPER_SIZE_OPTIONS.some((item) => item.id === parsed.paper)
    ) {
      prefs.paper = parsed.paper as PaperSizeId;
    }
    if (parsed.orientation === "landscape" || parsed.orientation === "portrait") {
      prefs.orientation = parsed.orientation;
    }
    if (parsed.margins !== undefined) {
      prefs.margins = normalizePrintMargins(parsed.margins, PRINT_MARGIN_HALF_INCH_MM);
    }
    if (parsed.customPaper !== undefined) {
      prefs.customPaper = normalizeCustomPaperSize(parsed.customPaper);
    }
    if (parsed.fontSizePt !== undefined) {
      const pt = normalizeFontSizePt(parsed.fontSizePt);
      if (pt !== undefined) prefs.fontSizePt = pt;
    }
    return prefs;
  } catch {
    return {};
  }
}

export function saveExamPrintPrefs(prefs: ExamPrintPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY_EXAM_PRINT, JSON.stringify(prefs));
  } catch {
    // storage may be unavailable; the paper choices simply don't persist
  }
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

/* --------------------------------------------------------------------- *
 * Font size in points — the Word-style dropdown (item: font-size dropdown)
 * --------------------------------------------------------------------- */

/**
 * The point sizes the font-size dropdown offers, Word-style: 8–12 in
 * single points, then the usual jumps to 72. Anything between 6 and 72
 * (half-point steps) is still accepted through the custom entry.
 */
export const FONT_SIZE_PT_OPTIONS: readonly number[] = [
  8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72,
];
/** A typed point size stays readable and printable: 6–72pt. */
export const FONT_SIZE_PT_MIN = 6;
export const FONT_SIZE_PT_MAX = 72;

/** Points → CSS px at 96dpi (1pt = 96/72 px), rounded to a whole pixel. */
export function fontPtToPx(pt: number): number {
  return Math.round((pt * 96) / 72);
}

/**
 * CSS px → points, rounded to the nearest half point — for displaying the
 * effective size of an old fontScale-only save (12.5px reads as 9.5pt).
 */
export function fontPxToPt(px: number): number {
  return Math.round(((px * 72) / 96) * 2) / 2;
}

/** A point size for display: "12", never "12.0"; "9.5" stays "9.5". */
export function formatFontSizePt(pt: number): string {
  return Number.isInteger(pt) ? String(pt) : String(Math.round(pt * 10) / 10);
}

/**
 * A saved point size as a usable value: finite numbers clamp into 6–72pt
 * and round to the nearest half point; anything else falls back to the
 * given fallback (itself normalised), or undefined when there is none —
 * which means "no point size chosen, use the fontScale mapping".
 */
export function normalizeFontSizePt(value: unknown, fallback?: number): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const clamped = Math.min(
      FONT_SIZE_PT_MAX,
      Math.max(FONT_SIZE_PT_MIN, Math.round(value * 2) / 2),
    );
    return clamped;
  }
  if (typeof fallback === "number" && Number.isFinite(fallback)) {
    return normalizeFontSizePt(fallback);
  }
  return undefined;
}

/**
 * Course / module body size in px: a chosen point size wins outright,
 * otherwise the historic fontScale mapping (11.5 / 12.5 / 13.5px) applies
 * unchanged — an old save renders identically to before.
 */
export function printFontPx(fontScale: PaperFontScale, fontSizePt?: number): number {
  const pt = normalizeFontSizePt(fontSizePt);
  if (pt !== undefined) return fontPtToPx(pt);
  if (fontScale === "small") return 11.5;
  if (fontScale === "large") return 13.5;
  return 12.5;
}

/**
 * Exam body size in px: a chosen point size wins outright, otherwise the
 * historic mapping (12 / 13 / 15px) applies unchanged.
 */
export function examFontPx(
  fontSize: ExamOptions["fontSize"],
  fontSizePt?: number,
): number {
  const pt = normalizeFontSizePt(fontSizePt);
  if (pt !== undefined) return fontPtToPx(pt);
  if (fontSize === "small") return 12;
  if (fontSize === "large") return 15;
  return 13;
}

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
