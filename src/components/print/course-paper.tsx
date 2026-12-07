import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { MathText } from "@/components/math/math-text";
import { createReadingHighlightPlugin } from "@/components/module-markdown";
import {
  examOptionLabel,
  examQuestionLabel,
  paperThemeVars,
  printableAnswer,
  type ExamOptions,
  type ExamPaletteId,
  type ExamTheme,
} from "@/lib/exam-print";
import { courseStats, decksForCourse, lessonProgress, type CourseStats } from "@/lib/courses";
import { CoverOrnament, coverDesign, coverVars } from "@/components/print/cover-designs";
import { readableAccent } from "@/lib/print-colors";
import {
  DEFAULT_DOCUMENT_FONT,
  documentThemeStyle,
  getDocumentThemeDesign,
} from "@/lib/document-themes";
import { TYPE_LABELS } from "@/lib/answers";
import { shuffleQuestionChoices } from "@/lib/question-display";
import {
  type Course,
  type CourseBlock,
  type CourseLesson,
  type CourseModule,
  type CourseProgress,
  type Deck,
  type Question,
} from "@/lib/types";
import { cn } from "@/lib/utils";

/* --------------------------------------------------------------------- *
 * Print options + paper sizes
 * --------------------------------------------------------------------- */

export type PaperSizeId = "a7" | "a6" | "a5" | "a4" | "a3" | "letter" | "legal" | "b5";
export type PaperOrientation = "portrait" | "landscape";
export type PaperFontScale = "small" | "normal" | "large";
/** Every sheet keeps a fixed 0.5in content margin — 48px at 96dpi. The paper art
 *  runs to the sheet edge, so a no-margin PDF export comes out finished. */
export const PRINT_MARGIN_PX = 48;

/* --------------------------------------------------------------------- *
 * Settable print margins (flashcards, cheat sheets) — millimetres.
 * --------------------------------------------------------------------- */

/** Margin presets: Small is the default — more words fit on each card. */
export const PRINT_MARGIN_PRESETS: { id: PrintMarginPreset; label: string; mm: number }[] = [
  { id: "small", label: "Small", mm: 6 },
  { id: "normal", label: "Normal", mm: 12 },
  { id: "large", label: "Large", mm: 19 },
];
export type PrintMarginPreset = "small" | "normal" | "large" | "custom";
export const PRINT_MARGIN_DEFAULT_MM = 6;
export const PRINT_MARGIN_MIN_MM = 0;
export const PRINT_MARGIN_MAX_MM = 25;

/** Millimetres → px at 96dpi, rounded; clamped to 0–25mm. */
export function marginMmToPx(mm: number): number {
  const clamped = Math.min(
    PRINT_MARGIN_MAX_MM,
    Math.max(PRINT_MARGIN_MIN_MM, Number.isFinite(mm) ? mm : PRINT_MARGIN_DEFAULT_MM),
  );
  return Math.round((clamped * 96) / 25.4);
}

/** Which preset a mm value matches, or "custom" when it matches none. */
export function printMarginPresetId(mm: number): PrintMarginPreset {
  const preset = PRINT_MARGIN_PRESETS.find((p) => p.mm === Math.round(mm));
  return preset ? preset.id : "custom";
}

/** Old, missing or corrupt saved margins fall back to Small (6mm). */
export function normalizePrintMarginMm(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return PRINT_MARGIN_DEFAULT_MM;
  return Math.min(PRINT_MARGIN_MAX_MM, Math.max(PRINT_MARGIN_MIN_MM, Math.round(value)));
}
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
  return columns === 2
    ? Math.max(100, (contentWidth - PAPER_COLUMN_GAP_PX) / 2)
    : contentWidth;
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
  /**
   * Kept for saved-option compat and the Word export (which still honours
   * it). The printed paper ignores it: every theme renders in the default
   * font (see the --document-body-font override in CoursePaper).
   */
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
const FOOTER_HEIGHT = 20;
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

/**
 * Ruled lines after an open question (fill-blank / short-answer /
 * flashcard) — the exam print default is 2, on a 1–8 slider. Old or corrupt
 * saves fall back to 2, like normalizePrintColumns does for columns.
 */
export function normalizeAnswerLines(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(8, Math.max(1, Math.round(value)));
  }
  return 2;
}

/**
 * What a number chip shows for a question number: the bare number for the
 * "1." style, "Q1" for the "Q1." style, "(1)" for the "(1)" style. The
 * trailing dot lives in the text label (examQuestionLabel), never in the
 * chip.
 */
export function questionChipLabel(
  number: number,
  numberStyle: ExamOptions["numberStyle"],
): string {
  if (numberStyle === "q") return `Q${number}`;
  if (numberStyle === "paren") return `(${number})`;
  return String(number);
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

const SERIF_HEADINGS_STACK = '"Book Antiqua", "Palatino Linotype", Georgia, serif';

/* --------------------------------------------------------------------- *
 * Content units — the atomic blocks the paginator flows across pages.
 * --------------------------------------------------------------------- */

interface TocRowData {
  label: string;
  meta?: string;
  indent?: boolean;
  strong?: boolean;
  tocKey?: string;
}

type UnitData =
  | { kind: "hero"; height: number; stats: CourseStats }
  | { kind: "toc-header" }
  | { kind: "toc-row"; row: TocRowData }
  | { kind: "course-objectives"; items: string[] }
  | { kind: "module-header"; module: CourseModule; index: number }
  | { kind: "objectives"; title: string; items: string[] }
  | { kind: "lesson-header"; lesson: CourseLesson; index: number; ordinal: number }
  | { kind: "markdown"; text: string; suggestedHighlights?: string[] }
  | { kind: "callout"; block: CourseBlock }
  | { kind: "image"; block: CourseBlock }
  | { kind: "divider" }
  | { kind: "activity"; block: CourseBlock; index: number; deck?: Deck }
  | { kind: "notes"; text: string }
  | { kind: "section-header"; label: string }
  | { kind: "question"; question: Question; number: number; context?: string }
  | { kind: "assessment-header"; prefix: string; title: string; meta: string }
  | { kind: "deck-header"; deck: Deck; index: number }
  | { kind: "answer-header" }
  | { kind: "answer-sub"; label: string; tone: "one" | "two" }
  | { kind: "answer-item"; label: string; value: string; explanation?: string };

interface PaperUnit {
  id: string;
  data: UnitData;
  tocKey?: string;
}

const UNIT_SPACE: Partial<Record<UnitData["kind"], number>> = {
  hero: 0,
  "toc-header": 0,
  "toc-row": 6,
  "course-objectives": 18,
  "module-header": 30,
  objectives: 12,
  "lesson-header": 28,
  markdown: 8,
  callout: 10,
  image: 10,
  divider: 14,
  activity: 10,
  notes: 18,
  "section-header": 24,
  question: 14,
  "assessment-header": 28,
  "deck-header": 26,
  "answer-header": 28,
  "answer-sub": 14,
  "answer-item": 6,
};

/* --------------------------------------------------------------------- *
 * Classic revamp (Dec 2026) — professional, textbook-like structure for
 * the classic theme only. Everything here is gated on the theme being
 * classic (undefined counts as classic, matching the rest of the paper);
 * other themes render exactly as before. No colours change — the classic
 * palette is untouched; structure and typography do the work.
 * --------------------------------------------------------------------- */

/** Classic is the default theme, so an unset theme is classic too. */
export function isClassicTheme(theme?: string): boolean {
  return (theme ?? "classic") === "classic";
}

/**
 * Small textbook number chip: soft fill, accent number, hairline border.
 * Used for question numbers in the lesson flow and the answer key, classic
 * only. It lives inside the unit, so the measure pane and the visible flow
 * always agree on its height.
 */
export function ClassicNumberChip({ number }: { number: number | string }) {
  return (
    <span
      className="classic-number-chip grid size-[1.45em] shrink-0 place-items-center rounded-md border text-[0.8em] font-bold tabular-nums"
      style={{
        borderColor: "var(--exam-border)",
        background: "var(--exam-soft)",
        color: "var(--exam-accent)",
      }}
    >
      {number}
    </span>
  );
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

/**
 * Contents strip for the cover: numbered lesson/section titles in small
 * type. The caller picks the ink tokens — the themed cover uses the cover
 * vars, the white classic cover uses the document ink.
 */
export function CoverContentsStrip({
  items,
  inkClass,
  mutedClass,
}: {
  items: { number: number; title: string }[];
  inkClass: string;
  mutedClass: string;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className={cn("text-[0.72em] font-semibold uppercase tracking-[0.28em]", mutedClass)}>
        Contents
      </p>
      <ul className="mt-2.5 space-y-[3px]">
        {items.map((item) => (
          <li
            key={`${item.number}-${item.title}`}
            className={cn("flex items-baseline gap-2.5 text-[0.82em] leading-snug", inkClass)}
          >
            <span className={cn("shrink-0 font-semibold tabular-nums", mutedClass)}>
              {String(item.number).padStart(2, "0")}
            </span>
            <span className="min-w-0">{item.title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Classic revamp rhythm: a touch more air before the big structural breaks,
 * so the paper reads like a textbook chapter. The bump scales with the
 * density factor like every other gap (UnitSlot multiplies by it), so the
 * slider keeps working.
 */
const CLASSIC_SPACE_BUMP: Partial<Record<UnitData["kind"], number>> = {
  "module-header": 6,
  "lesson-header": 8,
  "assessment-header": 6,
  "section-header": 4,
  question: 2,
  "answer-header": 8,
};

export function classicUnitSpace(kind: UnitData["kind"], theme?: ExamTheme): number {
  const base = UNIT_SPACE[kind] ?? 8;
  return isClassicTheme(theme) ? base + (CLASSIC_SPACE_BUMP[kind] ?? 0) : base;
}

function markdownChunks(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

/** Works for any CSS color (hex of any length, rgb(), hsl(), names). */
const withAlpha = (color: string, alphaPct: number) =>
  `color-mix(in srgb, ${color} ${alphaPct}%, transparent)`;

/**
 * Activity squares carry the deck id in `block.markdown` (module-schema).
 * Mirrors `activityDeckId` in docx-export.ts — kept local because that
 * module imports this one, so importing it back would be a cycle.
 */
function activityDeckId(block: CourseBlock): string | undefined {
  if (!block || block.type !== "activity") return undefined;
  const id = typeof block.markdown === "string" ? block.markdown.trim() : "";
  return id ? id : undefined;
}

function activityDeckIds(blocks: CourseBlock[]): string[] {
  return [...new Set(blocks.flatMap((b) => activityDeckId(b) ?? []))];
}

function buildUnits(
  course: Course,
  progress: CourseProgress | undefined,
  decks: Deck[],
  options: CoursePrintOptions,
  contentHeight: number,
): PaperUnit[] {
  const units: PaperUnit[] = [];
  let uid = 0;
  const push = (data: UnitData, tocKey?: string) => {
    units.push({ id: `unit-${++uid}`, data, tocKey });
  };

  /* ---------------------------- hero ---------------------------- */
  // a compact hero shares page 1 with the contents instead of owning a sheet;
  // it stands as tall as its own copy needs, up to about a third of the page
  if (options.includeCover && options.heroLayout === "compact") {
    push({
      kind: "hero",
      height: Math.round(contentHeight / 3),
      stats: courseStats(course, progress),
    });
  }

  /* ---------------------------- TOC ---------------------------- */
  if (options.includeToc) {
    push({ kind: "toc-header" });
    course.modules.forEach((module, moduleIndex) => {
      push({
        kind: "toc-row",
        row: {
          label: `${moduleIndex + 1}. ${module.title}`,
          meta: `${module.lessons.length} lessons`,
          strong: true,
          tocKey: `module:${module.id}`,
        },
      });
      module.lessons.forEach((lesson, lessonIndex) => {
        push({
          kind: "toc-row",
          row: {
            label: lesson.title,
            meta: lesson.estimatedMinutes ? `${lesson.estimatedMinutes} min` : undefined,
            indent: true,
            tocKey: `lesson:${lesson.id}`,
          },
        });
      });
      if (module.quiz?.questions.length) {
        push({
          kind: "toc-row",
          row: {
            label: module.quiz.title,
            meta: `${module.quiz.questions.length} questions`,
            indent: true,
            tocKey: `quiz:${module.quiz.id}`,
          },
        });
      }
    });
    if (course.finalExam?.questions.length) {
      push({
        kind: "toc-row",
        row: {
          label: `Final exam · ${course.finalExam.title}`,
          meta: `${course.finalExam.questions.length} questions`,
          strong: true,
          tocKey: `quiz:${course.finalExam.id}`,
        },
      });
    }
    // Practice decks are the linked decks plus any deck an activity
    // square points at — an activity-only deck still prints, so the
    // contents must count it too.
    const practiceDeckIds = new Set([
      ...decksForCourse(course, decks).map((deck) => deck.id),
      ...course.modules.flatMap((module) =>
        module.lessons.flatMap((lesson) => activityDeckIds(lesson.blocks ?? [])),
      ),
    ]);
    const practiceDeckCount = decks.filter(
      (deck) => practiceDeckIds.has(deck.id) && deck.questions.length > 0,
    ).length;
    if (practiceDeckCount > 0) {
      push({
        kind: "toc-row",
        row: {
          label: "Linked practice decks",
          meta: `${practiceDeckCount} decks`,
          strong: true,
          tocKey: "practice",
        },
      });
    }
    if (options.includeAnswerKey) {
      push({
        kind: "toc-row",
        row: { label: "Answer key", strong: true, tocKey: "answer-key" },
      });
    }
    if (course.objectives.length > 0) {
      push({ kind: "course-objectives", items: course.objectives });
    }
  }

  /* ---------------------------- helpers ---------------------------- */
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  const printedDeckIds = new Set<string>();
  let deckIndex = 0;
  let practiceKeyAssigned = false;

  const pushDeckGroup = (ids: string[]) => {
    for (const id of ids) {
      const deck = deckById.get(id);
      if (!deck || !deck.questions.length || printedDeckIds.has(id)) continue;
      printedDeckIds.add(id);
      deckIndex += 1;
      let tocKey: string | undefined;
      if (!practiceKeyAssigned) {
        tocKey = "practice";
        practiceKeyAssigned = true;
      }
      push({ kind: "deck-header", deck, index: deckIndex }, tocKey);
      deck.questions.forEach((question, questionIndex) =>
        push({
          kind: "question",
          question,
          number: questionIndex + 1,
          context: deck.title,
        }),
      );
    }
  };

  const pushQuestionSet = (label: string, questions: Question[]) => {
    if (!questions.length) return;
    push({ kind: "section-header", label });
    questions.forEach((question, questionIndex) =>
      push({ kind: "question", question, number: questionIndex + 1, context: label }),
    );
  };

  const answerDeckIds = new Set<string>();
  const pushAnswerDeck = (ids: string[]) => {
    // Check-and-add per id, not filter-then-add: a deck referenced twice
    // in one call (linked AND an activity square) must print once.
    for (const id of ids) {
      const deck = deckById.get(id);
      if (!deck || answerDeckIds.has(deck.id)) continue;
      answerDeckIds.add(deck.id);
      push({ kind: "answer-sub", label: deck.title, tone: "two" });
      deck.questions.forEach((question, questionIndex) =>
        push({
          kind: "answer-item",
          label: `${questionIndex + 1}.`,
          value: printableAnswer(question),
          explanation: question.explanation,
        }),
      );
    }
  };

  /* ---------------------------- modules ---------------------------- */
  // Classic revamp: lessons are numbered globally in paper order (01-based)
  // for the kicker and the cover contents strip, so both agree.
  let lessonOrdinal = 0;
  course.modules.forEach((module, moduleIndex) => {
    const completed = module.lessons.filter(
      (lesson) => lessonProgress(progress, lesson.id).status === "completed",
    ).length;
    const percent = module.lessons.length
      ? Math.round((completed / module.lessons.length) * 100)
      : 0;

    push(
      {
        kind: "module-header",
        module,
        index: moduleIndex,
        // extra percent is carried on the data below
      },
      `module:${module.id}`,
    );
    // module percent is rendered from progress inside ModuleHeader via module data; recompute there
    if (module.summary) push({ kind: "markdown", text: module.summary });
    if (module.objectives.length > 0) {
      push({ kind: "objectives", title: "Module objectives", items: module.objectives });
    }

    module.lessons.forEach((lesson, lessonIndex) => {
      push(
        { kind: "lesson-header", lesson, index: lessonIndex, ordinal: ++lessonOrdinal },
        `lesson:${lesson.id}`,
      );
      // Activity squares are numbered within their lesson.
      let activityIndex = 0;
      for (const block of lesson.blocks) {
        if (block.type === "checkpoint") continue;
        if (block.type === "markdown") {
          for (const chunk of markdownChunks(block.markdown ?? "")) {
            push({ kind: "markdown", text: chunk, suggestedHighlights: block.highlightedText });
          }
        } else if (block.type === "image") {
          push({ kind: "image", block });
        } else if (block.type === "callout" || block.type === "example") {
          push({ kind: "callout", block });
        } else if (block.type === "divider") {
          push({ kind: "divider" });
        } else if (block.type === "activity") {
          // Activity squares used to vanish here — module print and the
          // DOCX both render them, so course print does too, numbered
          // within the lesson like module print numbers them per module.
          activityIndex += 1;
          push({
            kind: "activity",
            block,
            index: activityIndex,
            deck: deckById.get(activityDeckId(block) ?? ""),
          });
        }
      }

      const lessonState = lessonProgress(progress, lesson.id);
      if (lessonState.notes && options.includeNotes)
        push({ kind: "notes", text: lessonState.notes });
      pushQuestionSet("Check your understanding", lesson.questions);
      // The lesson's practice decks: its linked decks plus any deck an
      // activity square points at, so their questions reach the practice
      // section instead of disappearing with the square.
      pushDeckGroup([...lesson.linkedDeckIds, ...activityDeckIds(lesson.blocks)]);
    });

    if (module.quiz?.questions.length) {
      push(
        {
          kind: "assessment-header",
          prefix: "Module quiz",
          title: module.quiz.title,
          meta: `${module.quiz.questions.length} questions · pass at ${module.quiz.passingScore}%${
            module.quiz.timeLimitMinutes ? ` · ${module.quiz.timeLimitMinutes} min` : ""
          }`,
        },
        `quiz:${module.quiz.id}`,
      );
      module.quiz.questions.forEach((question, questionIndex) =>
        push({ kind: "question", question, number: questionIndex + 1 }),
      );
    }

    pushDeckGroup(module.linkedDeckIds);
  });

  /* ---------------------------- final exam ---------------------------- */
  if (course.finalExam?.questions.length) {
    push(
      {
        kind: "assessment-header",
        prefix: "Final exam",
        title: course.finalExam.title,
        meta: `${course.finalExam.questions.length} questions · pass at ${course.finalExam.passingScore}%${
          course.finalExam.timeLimitMinutes ? ` · ${course.finalExam.timeLimitMinutes} min` : ""
        }`,
      },
      `quiz:${course.finalExam.id}`,
    );
    course.finalExam.questions.forEach((question, questionIndex) =>
      push({ kind: "question", question, number: questionIndex + 1 }),
    );
  }

  /* ---------------------------- course practice ---------------------------- */
  pushDeckGroup(course.linkedDeckIds);

  /* ---------------------------- answer key ---------------------------- */
  if (options.includeAnswerKey) {
    push({ kind: "answer-header" }, "answer-key");

    course.modules.forEach((module, moduleIndex) => {
      push({
        kind: "answer-sub",
        label: `Module ${moduleIndex + 1} · ${module.title}`,
        tone: "one",
      });
      module.lessons.forEach((lesson) => {
        if (lesson.questions.length) {
          push({ kind: "answer-sub", label: `Lesson · ${lesson.title}`, tone: "two" });
          lesson.questions.forEach((question, questionIndex) =>
            push({
              kind: "answer-item",
              label: `${questionIndex + 1}.`,
              value: printableAnswer(question),
              explanation: question.explanation,
            }),
          );
        }
        // The lesson's practice decks — linked decks and activity decks
        // alike — print their answers here too. (Lesson linked decks were
        // missing from the key entirely: their questions print in the
        // body but their answers never reached the key.)
        pushAnswerDeck([...lesson.linkedDeckIds, ...activityDeckIds(lesson.blocks)]);
      });
      if (module.quiz?.questions.length) {
        push({ kind: "answer-sub", label: `Module quiz · ${module.quiz.title}`, tone: "two" });
        module.quiz.questions.forEach((question, questionIndex) =>
          push({
            kind: "answer-item",
            label: `${questionIndex + 1}.`,
            value: printableAnswer(question),
            explanation: question.explanation,
          }),
        );
      }
      pushAnswerDeck(module.linkedDeckIds);
    });

    if (course.finalExam?.questions.length) {
      push({ kind: "answer-sub", label: `Final exam · ${course.finalExam.title}`, tone: "one" });
      course.finalExam.questions.forEach((question, questionIndex) =>
        push({
          kind: "answer-item",
          label: `${questionIndex + 1}.`,
          value: printableAnswer(question),
          explanation: question.explanation,
        }),
      );
    }
    pushAnswerDeck(course.linkedDeckIds);
  }

  return units;
}

/* --------------------------------------------------------------------- *
 * CoursePaper — measured paginator + paper preview + print stylesheet.
 * --------------------------------------------------------------------- */

const INK = "var(--foreground)";
const INK_MUTED = "var(--muted-foreground)";

export function CoursePaper({
  course,
  progress,
  decks,
  options,
}: {
  course: Course;
  progress: CourseProgress | undefined;
  decks: Deck[];
  options: CoursePrintOptions;
}) {
  const dims = useMemo(
    () => getPaperDims(options.paper, options.orientation),
    [options.paper, options.orientation],
  );
  const padX = PRINT_MARGIN_PX;
  const padTop = PRINT_MARGIN_PX;
  const padBottom = PRINT_MARGIN_PX;
  const contentWidth = Math.max(200, dims.width - padX * 2);
  const contentHeight = Math.max(
    200,
    dims.height - padTop - Math.max(padBottom, footerFloor(padBottom)),
  );
  // Two columns: measure each unit at one column's width, and a sheet holds
  // two columns' worth of flow. The cover / title page is unaffected.
  const columns = normalizePrintColumns(options.columns);
  const measureWidth = columnWidth(contentWidth, columns);
  const flowHeight = columnFlowHeight(contentHeight, columns);
  const fontPx = options.fontScale === "small" ? 11.5 : options.fontScale === "large" ? 13.5 : 12.5;
  const spacing = normalizeSpacing(options.spacing);
  const spacingFactor = spacing / 100;
  const lineHeight = 1.55 * spacingFactor;
  // One font: the paper always renders in the default Knowly font, whatever
  // theme is picked or typeface is saved — the theme still owns colours,
  // accents and ornaments. options.typeface is ignored here (kept for
  // saved-option compat and the Word export, which still honours it).
  const fontFamily = DEFAULT_DOCUMENT_FONT;
  const skin = paperThemeVars(options.theme, options.palette, course.color || "#3b5bdb");

  /* The sheet is white paper, but a dark theme hands the identity colour over
     as a light token (`var(--deck-1)` → a pale primary). Measure it against
     white and deepen it only when it would be illegible.

     The probe lives on <body>, not inside the sheet: `.paper-skin` maps
     --primary to the accent, so resolving a token like var(--deck-1) inside it
     would walk a var() cycle. useLayoutEffect keeps that token value off the
     screen. */
  const [paperAccent, setPaperAccent] = useState<string | null>(null);
  useLayoutEffect(() => {
    const probe = document.createElement("span");
    probe.style.display = "none";
    probe.style.color = skin.accent;
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    setPaperAccent(readableAccent(resolved));
  }, [skin.accent]);

  const units = useMemo(
    () => buildUnits(course, progress, decks, options, contentHeight),
    [course, progress, decks, options, contentHeight],
  );
  const coverStyle = options.coverStyle;
  // only a full cover gets its own sheet; a compact hero stays in the flow
  const coverOnOwnSheet = options.includeCover && options.heroLayout === "page";

  const measureRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<{
    pages: PaperUnit[][];
    toc: Record<string, number>;
  } | null>(null);
  const [stageWidth, setStageWidth] = useState<number | null>(null);

  /* paginate by measuring the hidden flow */
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      const host = measureRef.current;
      if (!host || cancelled) return;
      const slots = Array.from(host.children) as HTMLElement[];
      if (!slots.length) {
        setLayout({ pages: [], toc: {} });
        return;
      }
      const heights = slots.map((slot) => slot.getBoundingClientRect().height);
      const pages: PaperUnit[][] = [];
      const toc: Record<string, number> = {};
      let current: PaperUnit[] = [];
      let cursor = 0;
      let index = 0;
      // the answer key and the final exam are separate "book parts" — always new pages
      const offset = coverOnOwnSheet ? 2 : 1;
      for (const unit of units) {
        const height = heights[index++] ?? 0;
        const forced =
          unit.data.kind === "answer-header" ||
          (unit.data.kind === "assessment-header" && unit.data.prefix === "Final exam");
        const soft =
          options.breaks === "lessons"
            ? unit.data.kind === "module-header" || unit.data.kind === "lesson-header"
            : options.breaks === "modules"
              ? unit.data.kind === "module-header"
              : false;
        if (current.length > 0 && (forced || soft || cursor + height > flowHeight)) {
          pages.push(current);
          current = [];
          cursor = 0;
        }
        if (unit.tocKey) toc[unit.tocKey] = pages.length + offset;
        current.push(unit);
        cursor += height;
      }
      if (current.length > 0) pages.push(current);
      setLayout({ pages, toc });
    };
    run();
    document.fonts?.ready.then(run).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    units,
    contentWidth,
    contentHeight,
    measureWidth,
    flowHeight,
    fontPx,
    lineHeight,
    fontFamily,
    options.paper,
    options.orientation,
    options.breaks,
    coverOnOwnSheet,
  ]);

  /* responsive preview scale */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const scale = stageWidth ? Math.max(0.05, Math.min(1, stageWidth / dims.width)) : 1;

  const totalPages = (layout?.pages.length ?? 0) + (coverOnOwnSheet ? 1 : 0);
  const coverDims = dims;
  const flowPages = layout?.pages ?? [];
  const footerPageText = (page: number) => {
    if (options.footerStyle === "of") return `Page ${page} of ${totalPages}`;
    if (options.footerStyle === "plain") return String(page);
    return `${page} / ${totalPages}`;
  };
  const documentStyle = documentThemeStyle(skin.theme.id, "paper", paperAccent ?? skin.accent);

  return (
    <div
      className={cn(
        "paper-skin max-w-full",
        `paper-theme-${skin.theme.id}`,
        options.printStyle === "friendly" && "print-friendly",
      )}
      data-document-theme={skin.theme.id}
      style={
        {
          ...documentStyle,
          /* The sheet is white paper in both media (see .paper-skin), so the
             identity colour is the one measured against white: the preview and
             the printer use the same value. */
          "--exam-accent": paperAccent ?? skin.accent,
          "--exam-accent-print": paperAccent ?? skin.accent,
          "--exam-soft": skin.soft,
          "--exam-border": skin.border,
          /* One font: pin the theme's body/heading fonts to the default, so
             picking a theme never changes the typeface. */
          "--document-body-font": DEFAULT_DOCUMENT_FONT,
          "--document-heading-font": DEFAULT_DOCUMENT_FONT,
          /* Density slider: line and paragraph gaps below scale off this
             var, so the measure pane and the visible flow always agree. */
          "--paper-gap": spacingFactor,
        } as CSSProperties
      }
    >
      <style>{printStylesheet(dims)}</style>

      {/* hidden measuring flow; hidden from screen + print. In two-column
          mode it is one column wide, so measured heights match the columns. */}
      <div
        ref={measureRef}
        aria-hidden
        className="measure-pane pointer-events-none absolute -left-[9999px] top-0"
        style={{
          width: measureWidth,
          fontSize: fontPx,
          fontFamily,
          lineHeight,
          visibility: "hidden",
        }}
      >
        {units.map((unit) => (
          <UnitSlot
            key={unit.id}
            unit={unit}
            course={course}
            courseColor="var(--exam-accent)"
            toc={{}}
            theme={options.theme}
            coverStyle={coverStyle}
            spacingFactor={spacingFactor}
            friendly={options.printStyle === "friendly"}
            numberStyle={options.numberStyle ?? "dot"}
            optionCase={options.optionCase ?? "upper"}
            answerLines={normalizeAnswerLines(options.answerLines)}
            headerAlign={options.headerAlign ?? "left"}
          />
        ))}
      </div>

      {/* paper stage */}
      <div ref={stageRef} className="paper-flow flex w-full flex-col items-center gap-7">
        {!layout &&
          Array.from({ length: 3 }).map((_, skeletonIndex) => (
            <SheetShell
              key={`skeleton-${skeletonIndex}`}
              dims={coverDims}
              scale={scale}
              padding={{ padX, padTop, padBottom }}
              fontSize={fontPx}
              fontFamily={fontFamily}
              lineHeight={lineHeight}
            >
              <div className="grid h-full place-items-center rounded-lg text-muted-foreground">
                Preparing print preview…
              </div>
            </SheetShell>
          ))}

        {coverOnOwnSheet && (
          <SheetShell
            dims={coverDims}
            scale={scale}
            padding={{ padX, padTop, padBottom }}
            footer={{
              left: course.title,
              text: options.footerStyle === "none" ? null : footerPageText(1),
              // the footer overlays the cover, so its ink follows the cover: a
              // newspaper cover gets dark meta type, a navy one gets light.
              // Friendly mode resets the cover to white, so the footer is
              // dark there too.
              light:
                options.printStyle !== "friendly" &&
                options.coverStyle !== "classic" &&
                coverDesign(options.theme ?? "classic", "var(--exam-accent)").dark,
            }}
            fullBleed
          >
            {options.coverStyle === "classic" ? (
              <CoverBodyClassic
                course={course}
                stats={courseStats(course, progress)}
                padX={padX}
                padTop={padTop}
                fontFamily={fontFamily}
                theme={options.theme}
                headerAlign={options.headerAlign ?? "left"}
              />
            ) : (
              <CoverBody
                course={course}
                stats={courseStats(course, progress)}
                padX={padX}
                padTop={padTop}
                fontFamily={fontFamily}
                theme={options.theme}
                friendly={options.printStyle === "friendly"}
                headerAlign={options.headerAlign ?? "left"}
              />
            )}
          </SheetShell>
        )}

        {flowPages.map((pageUnits, pageIndex) => {
          const body = pageUnits.map((unit) => (
            <UnitSlot
              key={unit.id}
              unit={unit}
              course={course}
              courseColor="var(--exam-accent)"
              toc={layout?.toc ?? {}}
              theme={options.theme}
              coverStyle={coverStyle}
              spacingFactor={spacingFactor}
              friendly={options.printStyle === "friendly"}
              numberStyle={options.numberStyle ?? "dot"}
              optionCase={options.optionCase ?? "upper"}
              answerLines={normalizeAnswerLines(options.answerLines)}
              headerAlign={options.headerAlign ?? "left"}
            />
          ));
          return (
            <SheetShell
              key={`page-${pageIndex}`}
              dims={coverDims}
              scale={scale}
              padding={{ padX, padTop, padBottom }}
              fontSize={fontPx}
              fontFamily={fontFamily}
              lineHeight={lineHeight}
              headerText={options.runningHeader ? course.title : null}
              footer={{
                left: course.title,
                text:
                  options.footerStyle === "none"
                    ? null
                    : footerPageText(pageIndex + (coverOnOwnSheet ? 2 : 1)),
                // classic revamp: hairline above the footer on content pages
                rule: isClassicTheme(options.theme),
              }}
            >
              {columns === 2 ? (
                <div
                  className="paper-columns"
                  style={{ columnCount: 2, columnGap: PAPER_COLUMN_GAP_PX }}
                >
                  {body}
                </div>
              ) : (
                body
              )}
            </SheetShell>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Sheet shell (white paper with footer) + responsive scaling wrapper
 * --------------------------------------------------------------------- */

export function SheetShell({
  dims,
  scale,
  padding,
  fontSize,
  fontFamily,
  lineHeight,
  headerText,
  footer,
  fullBleed,
  children,
}: {
  dims: { width: number; height: number };
  scale: number;
  padding: { padX: number; padTop: number; padBottom: number };
  fontSize?: number;
  fontFamily?: string;
  lineHeight?: number;
  headerText?: string | null;
  footer?: { left: string; text: string | null; light?: boolean; rule?: boolean };
  fullBleed?: boolean;
  children: ReactNode;
}) {
  const tone = footer?.light ? "text-white/70" : "text-muted-foreground";
  return (
    <div
      className="preview-scale-wrap"
      style={{ width: dims.width * scale, height: dims.height * scale }}
    >
      <div
        className="preview-scale"
        style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
      >
        <div
          className="print-page course-paper relative overflow-hidden bg-card"
          style={{
            width: dims.width,
            height: dims.height,
            boxShadow: "0 24px 60px -34px color-mix(in oklab, var(--foreground) 42%, transparent)",
            border: "1px solid color-mix(in oklab, var(--foreground) 12%, transparent)",
          }}
        >
          {fullBleed ? (
            children
          ) : (
            <div
              style={{
                padding: `${padding.padTop}px ${padding.padX}px ${padding.padBottom}px`,
                fontSize,
                fontFamily,
                lineHeight,
                color: INK,
              }}
            >
              {children}
            </div>
          )}
          {headerText && (
            <div
              aria-hidden
              className="absolute inset-x-0 flex items-center justify-center gap-2 text-[9px] font-semibold uppercase tracking-[0.28em] text-muted-foreground"
              style={{
                top: Math.round(padding.padTop * 0.24),
                paddingLeft: padding.padX,
                paddingRight: padding.padX,
                paddingTop: 25,
                paddingBottom: 25,
              }}
            >
              {headerText}
            </div>
          )}
          {footer && footer.text && (
            <>
              {footer.rule && (
                /* Classic revamp: hairline above the footer — title left,
                   page number right — on content pages only. The cover keeps
                   its own treatment (its footer never sets rule). */
                <div
                  aria-hidden
                  className="classic-footer-rule absolute h-px"
                  style={{
                    left: padding.padX,
                    right: padding.padX,
                    bottom: footerBottomOffset(padding.padBottom) + FOOTER_HEIGHT + 5,
                    background: "var(--exam-border)",
                  }}
                />
              )}
              <footer
                className="absolute inset-x-0 flex items-center justify-between gap-5"
                style={{
                  bottom: fullBleed ? 40 : footerBottomOffset(padding.padBottom),
                  paddingLeft: padding.padX,
                  paddingRight: padding.padX,
                  paddingTop: 3,
                  paddingBottom: 3,
                }}
              >
              <span className={cn("min-w-0 truncate text-[10px]", tone)}>{footer.left}</span>
              <span className={cn("shrink-0 text-[10px] font-medium tabular-nums", tone)}>
                {footer.text}
              </span>
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Unit wrappers + renderers
 * --------------------------------------------------------------------- */

function UnitSlot({
  unit,
  course,
  courseColor,
  toc,
  theme,
  coverStyle,
  spacingFactor,
  friendly,
  numberStyle,
  optionCase,
  answerLines,
  headerAlign,
}: {
  unit: PaperUnit;
  course: Course;
  courseColor: string;
  toc: Record<string, number>;
  /** paper theme, so a compact hero matches the cover design */
  theme?: ExamTheme;
  /** cover style, so a plain cover also gets a plain compact hero */
  coverStyle?: PaperCoverStyle;
  /** density factor (0.6–1.5) the inter-unit gaps scale by */
  spacingFactor?: number;
  /** friendly (ink-saving) mode: the compact hero resets like the cover */
  friendly?: boolean;
  /** exam-style question numbering ("1." / "Q1." / "(1)") */
  numberStyle: ExamOptions["numberStyle"];
  /** exam-style option letters (upper "A." / lower "a.") */
  optionCase: ExamOptions["optionCase"];
  /** ruled lines after open questions */
  answerLines: number;
  /** cover title alignment (left / centred) */
  headerAlign: ExamOptions["headerAlign"];
}) {
  return (
    <div style={{ paddingTop: classicUnitSpace(unit.data.kind, theme) * (spacingFactor ?? 1) }}>
      <UnitView
        data={unit.data}
        course={course}
        courseColor={courseColor}
        toc={toc}
        theme={theme}
        coverStyle={coverStyle}
        friendly={friendly}
        numberStyle={numberStyle}
        optionCase={optionCase}
        answerLines={answerLines}
        headerAlign={headerAlign}
      />
    </div>
  );
}

function UnitView({
  data,
  course,
  courseColor,
  toc,
  theme,
  coverStyle,
  friendly,
  numberStyle,
  optionCase,
  answerLines,
  headerAlign,
}: {
  data: UnitData;
  course: Course;
  courseColor: string;
  toc: Record<string, number>;
  theme?: ExamTheme;
  coverStyle?: PaperCoverStyle;
  friendly?: boolean;
  numberStyle: ExamOptions["numberStyle"];
  optionCase: ExamOptions["optionCase"];
  answerLines: number;
  headerAlign: ExamOptions["headerAlign"];
}) {
  switch (data.kind) {
    case "hero":
      return (
        <CompactHero
          course={course}
          stats={data.stats}
          height={data.height}
          theme={theme}
          coverStyle={coverStyle}
          friendly={friendly}
          headerAlign={headerAlign}
        />
      );
    case "toc-header":
      return (
        <header className="border-b-2 border-foreground pb-3">
          <p className="text-[0.72em] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
            Course overview · modules · assessments
          </p>
          <h2 className="mt-1 text-[1.35em] font-bold">Contents</h2>
        </header>
      );
    case "toc-row": {
      const pageNum = data.row.tocKey ? toc[data.row.tocKey] : undefined;
      return (
        <div className={cn("flex items-baseline gap-3", data.row.indent && "pl-6")}>
          <span
            className={cn(
              "min-w-0 truncate",
              data.row.strong ? "font-semibold text-foreground" : "text-foreground",
            )}
          >
            {data.row.label}
          </span>
          <span aria-hidden className="min-w-4 flex-1 border-b border-dotted border-border" />
          {data.row.meta && (
            <span className="min-w-12 shrink-0 text-right text-[0.8em] text-muted-foreground">
              {data.row.meta}
            </span>
          )}
          <span className="w-9 shrink-0 text-right text-[0.9em] font-semibold tabular-nums text-foreground">
            {pageNum ?? "—"}
          </span>
        </div>
      );
    }
    case "course-objectives":
      return <ObjectivesList title="What you'll learn" items={data.items} accent={courseColor} />;
    case "module-header":
      return (
        <div>
          <div className="flex items-start gap-3">
            <span
              className="paper-accent grid size-9 shrink-0 place-items-center rounded-lg text-[0.95em] font-bold text-white"
              style={{ background: courseColor }}
            >
              {data.index + 1}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Module {data.index + 1} · {data.module.lessons.length} lessons
              </p>
              <h2 className="mt-1 text-[1.5em] font-bold leading-snug">{data.module.title}</h2>
            </div>
          </div>
        </div>
      );
    case "objectives":
      return <ObjectivesList title={data.title} items={data.items} accent={courseColor} />;
    case "lesson-header": {
      const state = data.lesson.summary ?? "";
      const classic = isClassicTheme(theme);
      return (
        <div>
          {classic ? (
            /* Classic revamp: small-caps eyebrow kicker in the accent, then
               the title, then a hairline rule in the border colour — the
               textbook chapter-heading treatment. */
            <p
              className="text-[10px] font-semibold uppercase tracking-[0.22em]"
              style={{ color: "var(--exam-accent)" }}
            >
              Lesson {String(data.ordinal).padStart(2, "0")}
              {data.lesson.estimatedMinutes ? ` · ${data.lesson.estimatedMinutes} min` : ""}
            </p>
          ) : (
            <p className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <span
                aria-hidden
                className="inline-block size-1.5 rounded-full"
                style={{ background: courseColor }}
              />
              Lesson {data.index + 1}
              {data.lesson.estimatedMinutes ? ` · ${data.lesson.estimatedMinutes} min` : ""}
            </p>
          )}
          <h3 className="mt-1 text-[1.25em] font-semibold leading-snug">{data.lesson.title}</h3>
          {classic && (
            <div
              aria-hidden
              className="mt-2 h-px w-full"
              style={{ background: "var(--exam-border)" }}
            />
          )}
          {state && <p className="mt-[calc(0.5rem*var(--paper-gap,1))] text-foreground">{state}</p>}
          {data.lesson.objectives.length > 0 && (
            <ul className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(0.25rem*var(--paper-gap,1))] text-[0.92em] text-foreground">
              {data.lesson.objectives.map((objective) => (
                <li key={objective} className="flex gap-2">
                  <span
                    aria-hidden
                    className="mt-[0.5em] size-1 shrink-0 rounded-full bg-muted-foreground"
                  />
                  <span className="min-w-0">{objective}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    case "markdown":
      return (
        <PaperMarkdown
          markdown={data.text}
          theme={theme ?? "classic"}
          suggestedHighlights={data.suggestedHighlights}
        />
      );
    case "callout": {
      const tone = data.block.type === "example" ? "example" : (data.block.tone ?? "info");
      return (
        <div
          className={cn(
            "document-reading-callout rounded-xl border px-4 py-3",
            tone === "example" && "border-success/45 bg-success/10",
            tone === "warning" && "border-warning/45 bg-warning/10",
            tone === "definition" && "border-primary/45 bg-primary/10",
            tone === "info" && "border-primary/30 bg-primary/5",
          )}
        >
          <p
            className={cn(
              "text-[0.95em] font-semibold",
              tone === "example" && "text-success",
              tone === "warning" && "text-warning",
              tone === "definition" && "text-primary",
            )}
          >
            {data.block.title || (data.block.type === "example" ? "Example" : "Note")}
          </p>
          <PaperMarkdown
            markdown={data.block.markdown ?? ""}
            theme={theme ?? "classic"}
            suggestedHighlights={data.block.highlightedText}
          />
        </div>
      );
    }
    case "image":
      return (
        <figure className="break-inside-avoid text-center">
          {data.block.url && (
            <img
              src={data.block.url}
              alt={data.block.alt ?? ""}
              className="mx-auto max-h-64 rounded-lg border border-border object-contain"
            />
          )}
          {data.block.caption && (
            <figcaption className="mt-1.5 text-[0.85em] text-muted-foreground">
              {data.block.caption}
            </figcaption>
          )}
        </figure>
      );
    case "divider":
      return <hr className="border-border" />;
    case "activity": {
      const deck = data.deck;
      const accent = "var(--exam-accent)";
      const accentInk = `color-mix(in oklab, ${accent} 78%, #171c26 22%)`;
      return (
        <div
          className="rounded-xl border border-dashed px-4 py-3.5"
          style={{ borderColor: withAlpha(accent, 53), background: withAlpha(accent, 3) }}
        >
          <p className="flex items-center gap-2.5">
            <span
              className="grid size-[1.35em] shrink-0 place-items-center rounded-md text-[0.78em] font-bold text-white"
              style={{ background: accent }}
            >
              {data.index}
            </span>
            <span
              className="text-[0.72em] font-bold uppercase tracking-[0.22em]"
              style={{ color: accentInk }}
            >
              Practice · on this device
            </span>
          </p>
          <p className="mt-[calc(0.5rem*var(--paper-gap,1))] font-semibold">
            {data.block.title || deck?.title || "Linked deck"}
          </p>
          {deck && (
            <p className="mt-0.5 text-[0.88em] text-muted-foreground">
              {deck.subject} · {deck.questions.length} cards ready to study
            </p>
          )}
          {!deck && (
            <p className="mt-0.5 text-[0.88em] text-muted-foreground">
              Relink this activity to a deck in the module editor.
            </p>
          )}
        </div>
      );
    }
    case "notes":
      return (
        <div className="border-l-4 border-border pl-3">
          <p className="text-[0.8em] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Lesson notes
          </p>
          <PaperMarkdown markdown={data.text} theme={theme ?? "classic"} />
        </div>
      );
    case "section-header":
      return (
        <div className="border-b border-border pb-2">
          <h4 className="text-[1.05em] font-bold">{data.label}</h4>
        </div>
      );
    case "question":
      return (
        <QuestionView
          question={data.question}
          number={data.number}
          context={data.context}
          theme={theme}
          numberStyle={numberStyle}
          optionCase={optionCase}
          answerLines={answerLines}
        />
      );
    case "assessment-header":
      return (
        <div className="border-b-2 border-foreground pb-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {data.prefix}
          </p>
          <h2 className="mt-1 text-[1.3em] font-bold">{data.title}</h2>
          <p className="mt-1 text-[0.9em] text-foreground">{data.meta}</p>
        </div>
      );
    case "deck-header":
      return (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Practice deck {data.index} · {data.deck.subject}
          </p>
          <h3 className="mt-1 text-[1.2em] font-semibold">{data.deck.title}</h3>
          {data.deck.description && (
            <p className="mt-1 text-[0.95em] text-foreground">{data.deck.description}</p>
          )}
        </div>
      );
    case "answer-header":
      return (
        <div className="border-b-2 border-foreground pb-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Answers
          </p>
          <h2 className="mt-1 text-[1.3em] font-bold">Answer key</h2>
          <p className="mt-1 text-[0.9em] text-foreground">
            Check your checkpoints and practice attempts against these answers.
          </p>
        </div>
      );
    case "answer-sub":
      return (
        <p
          className={cn(
            data.tone === "one" ? "text-[1.05em] font-bold" : "text-[0.95em] font-semibold",
            data.tone === "two" && "text-muted-foreground",
          )}
        >
          {data.label}
        </p>
      );
    case "answer-item": {
      // Labels are built as "N." everywhere; the number is re-derived here
      // so the exam numbering style (1. / Q1. / (1)) applies to the key too.
      const answerNumber = Number(data.label.replace(/[^0-9]/g, "")) || 1;
      return (
        <p className="flex gap-2 text-[0.95em]">
          {isClassicTheme(theme) ? (
            /* Classic revamp: the same number chip as the lesson flow, so
               the eye can scan the key. Labels are built as "N." everywhere. */
            <span className="mt-[0.1em] shrink-0">
              <ClassicNumberChip number={questionChipLabel(answerNumber, numberStyle)} />
            </span>
          ) : (
            <span className="font-semibold">
              {examQuestionLabel(answerNumber - 1, numberStyle)}
            </span>
          )}
          <span className="min-w-0">
            {/* Answers and explanations go through MathText like the
                question does, so LaTeX in an answer ($x^2$) typesets
                instead of printing raw. */}
            <MathText text={data.value} />
            {data.explanation && (
              <span className="italic text-muted-foreground">
                {" "}
                — <MathText text={data.explanation} />
              </span>
            )}
          </span>
        </p>
      );
    }
    default:
      return null;
  }
}

/* --------------------------------------------------------------------- *
 * Cover page
 * --------------------------------------------------------------------- */

function CoverBody({
  course,
  stats,
  padX,
  padTop,
  fontFamily,
  theme,
  friendly,
  headerAlign,
}: {
  course: Course;
  stats: CourseStats;
  padX: number;
  padTop: number;
  fontFamily?: string;
  /** paper theme: it owns the cover's design, surface and ink */
  theme?: string;
  /** friendly (ink-saving) mode: the cover resets to a white sheet */
  friendly?: boolean;
  /** cover title alignment: left (default) or centred */
  headerAlign?: ExamOptions["headerAlign"];
}) {
  const statPairs: [string, string | number][] = [
    ["Modules", course.modules.length],
    ["Lessons", stats.lessons],
    ["Questions", stats.questions],
    ["Assessments", stats.assessments],
    ["Minutes", course.estimatedMinutes ?? "—"],
    ["Progress", `${stats.percent}%`],
  ];
  const design = coverDesign(theme ?? "classic", "var(--exam-accent)", friendly);
  const centered = (headerAlign ?? "left") === "center";
  return (
    <div
      className="cover-art relative flex size-full flex-col overflow-hidden"
      style={coverVars(design)}
    >
      <CoverOrnament theme={theme} padX={padX} accent="var(--exam-accent)" design={design} />

      <div
        className="relative flex size-full flex-col"
        style={{
          padding: `${padTop}px ${padX}px ${Math.max(
            Math.round(padTop * 0.95),
            footerFloor(40),
          )}px`,
          fontFamily,
        }}
      >
        {/* head */}
        <div className={cn("flex items-center gap-3.5", centered && "justify-center")}>
          <span className="grid size-14 shrink-0 place-items-center rounded-xl border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] text-[1.9em]">
            {course.emoji || "📘"}
          </span>
          <div>
            <p className="text-[0.72em] font-semibold uppercase tracking-[0.32em] text-[color:var(--cover-ink)]">
              {course.subject}
              {course.level ? ` · ${course.level}` : ""}
            </p>
            <p className="mt-1 text-[0.72em] uppercase tracking-[0.24em] text-[color:var(--cover-muted)]">
              Knowly study pack
            </p>
          </div>
        </div>

        {/* title block, vertically centered like a book cover */}
        <div className={cn("my-auto py-10", centered && "text-center")}>
          <div aria-hidden className={cn("flex items-center gap-3", centered && "justify-center")}>
            <span className="h-px w-10 bg-[color:var(--cover-line)]" />
            <span className="size-1.5 rounded-full bg-[color:var(--cover-ink)]" />
            <span className="h-px w-4 bg-[color:var(--cover-line)]" />
          </div>
          <h1
            className="mt-5 font-display text-[3em] font-bold leading-[1.04] tracking-tight text-[color:var(--cover-ink)]"
            style={fontFamily ? { fontFamily } : undefined}
          >
            {course.title}
          </h1>
          {course.description && (
            <p
              className={cn(
                "mt-5 max-w-md text-[1.08em] italic text-[color:var(--cover-muted)]",
                centered && "mx-auto",
              )}
            >
              {course.description}
            </p>
          )}
        </div>

        {/* Classic revamp: contents strip — the lessons, numbered in order.
            Cover only; no separate contents page. */}
        {isClassicTheme(theme) && (
          <div className={cn("mb-8", centered && "mx-auto max-w-md")}>
            <CoverContentsStrip
              items={courseLessonList(course)}
              inkClass="text-[color:var(--cover-ink)]"
              mutedClass="text-[color:var(--cover-muted)]"
            />
          </div>
        )}

        {/* foot meta */}
        <div>
          <div aria-hidden className="h-px w-full bg-[color:var(--cover-line)]" />
          <div
            className={cn(
              "mt-4 flex flex-wrap gap-x-5 gap-y-1.5",
              centered && "justify-center",
            )}
          >
            {statPairs.map(([label, value]) => (
              <p key={label} className="flex items-baseline gap-1.5">
                {/* the value pins the cover ink explicitly instead of
                    inheriting it from the wrapper, like every other cover
                    line — so the whole cover is white by default, not just
                    the title */}
                <span className="text-[1.05em] font-bold tabular-nums text-[color:var(--cover-ink)]">
                  {value}
                </span>
                <span className="text-[0.78em] uppercase tracking-[0.18em] text-[color:var(--cover-muted)]">
                  {label}
                </span>
              </p>
            ))}
          </div>
          {course.tags.length > 0 && (
            <div
              className={cn("mt-3 flex flex-wrap gap-1.5", centered && "justify-center")}
            >
              {course.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-[color:var(--cover-line)] px-2.5 py-1 text-[0.8em] text-[color:var(--cover-ink)]"
                >
                  <MathText text={tag} />
                </span>
              ))}
            </div>
          )}
          <p
            className={cn(
              "mt-4 text-[0.78em] uppercase tracking-[0.2em] text-[color:var(--cover-muted)]",
              centered && "text-center",
            )}
          >
            Printed study pack · generated with Knowly
          </p>
        </div>
      </div>
    </div>
  );
}

/** White, text-first cover — the restrained "classic book" alternative. */
function CoverBodyClassic({
  course,
  stats,
  padX,
  padTop,
  fontFamily,
  theme,
  headerAlign,
}: {
  course: Course;
  stats: CourseStats;
  padX: number;
  padTop: number;
  fontFamily?: string;
  /** paper theme: the revamp's contents strip is classic-only */
  theme?: string;
  /** cover title alignment: left (default) or centred */
  headerAlign?: ExamOptions["headerAlign"];
}) {
  const centered = (headerAlign ?? "left") === "center";
  const statLine = [
    `${course.modules.length} modules`,
    `${stats.lessons} lessons`,
    `${stats.questions} questions`,
    course.estimatedMinutes ? `${course.estimatedMinutes} min` : null,
    `${stats.percent}% complete`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  return (
    <div
      className="relative flex size-full flex-col"
      style={{
        padding: `${padTop * 1.1}px ${padX}px ${Math.max(padTop * 0.95, footerFloor(40))}px`,
        color: INK,
        fontFamily,
      }}
    >
      {/* top rule + imprint */}
      <div aria-hidden className="h-1 w-14" style={{ background: "var(--exam-accent)" }} />
      <p className="mt-4 text-[0.78em] font-semibold uppercase tracking-[0.32em] text-muted-foreground">
        {course.subject}
        {course.level ? ` · ${course.level}` : ""}
      </p>
      <p className="mt-1 text-[0.78em] uppercase tracking-[0.24em] text-muted-foreground">
        Knowly study pack
      </p>

      {/* centre title block */}
      <div
        className={cn(
          "my-auto flex flex-col py-12",
          centered ? "items-center text-center" : "items-start",
        )}
      >
        <h1 className="text-[2.7em] font-bold leading-[1.06] tracking-tight">{course.title}</h1>
        {course.description && (
          <p
            className={cn(
              "mt-5 max-w-md text-[1.05em] leading-[1.6] text-foreground",
              centered && "mx-auto",
            )}
          >
            {course.description}
          </p>
        )}
        {course.objectives.length > 0 && (
          <ul className={cn("mt-6 max-w-md space-y-1.5", centered && "mx-auto")}>
            {course.objectives.slice(0, 5).map((objective) => (
              <li key={objective} className="flex gap-2 text-[0.95em] text-foreground">
                <span
                  aria-hidden
                  className="mt-[0.52em] size-1.5 shrink-0 rounded-full"
                  style={{ background: "var(--exam-accent)" }}
                />
                <span className="min-w-0">{objective}</span>
              </li>
            ))}
            {course.objectives.length > 5 && (
              <li className="flex gap-2 text-[0.95em] italic text-muted-foreground">
                <span className="min-w-0">+{course.objectives.length - 5} more objectives inside</span>
              </li>
            )}
          </ul>
        )}
      </div>

      {/* Classic revamp: contents strip — the lessons, numbered in order.
          Cover only; no separate contents page. */}
      {isClassicTheme(theme) && (
        <div className={cn("mb-8 max-w-md", centered && "mx-auto")}>
          <CoverContentsStrip
            items={courseLessonList(course)}
            inkClass="text-foreground"
            mutedClass="text-muted-foreground"
          />
        </div>
      )}

      {/* bottom meta */}
      <div aria-hidden className="h-px w-full bg-border" />
      <p
        className={cn(
          "mt-4 text-[0.85em] font-medium tabular-nums text-foreground",
          centered && "text-center",
        )}
      >
        {statLine}
      </p>
      {course.tags.length > 0 && (
        <div className={cn("mt-3 flex flex-wrap gap-1.5", centered && "justify-center")}>
          {course.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-border px-2.5 py-1 text-[0.8em] text-foreground"
            >
              <MathText text={tag} />
            </span>
          ))}
        </div>
      )}
      <p
        className={cn(
          "mt-4 text-[0.78em] uppercase tracking-[0.2em] text-muted-foreground",
          centered && "text-center",
        )}
      >
        Printed study pack · generated with Knowly
      </p>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Compact hero — the cover's identity in about a third of a page, in flow.
 * --------------------------------------------------------------------- */

function CompactHero({
  course,
  stats,
  height,
  theme,
  coverStyle,
  friendly,
  headerAlign,
}: {
  course: Course;
  stats: CourseStats;
  /** ceiling: about a third of the content area. The hero sizes itself to its
   *  copy, so a short hero stays short instead of padding out a whole block */
  height: number;
  theme?: string;
  /** "classic" is the white, text-first cover: the hero follows it too */
  coverStyle?: PaperCoverStyle;
  /** friendly (ink-saving) mode: the hero resets to a white sheet */
  friendly?: boolean;
  /** cover title alignment: left (default) or centred */
  headerAlign?: ExamOptions["headerAlign"];
}) {
  const plain = coverStyle === "classic";
  const centered = (headerAlign ?? "left") === "center";
  const design = coverDesign(theme ?? "classic", "var(--exam-accent)", friendly);
  const statPairs: [string, string | number][] = [
    ["Modules", course.modules.length],
    ["Lessons", stats.lessons],
    ["Questions", stats.questions],
    ["Minutes", course.estimatedMinutes ?? "—"],
  ];
  if (plain) {
    return (
      <div
        className="relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border"
        style={{
          maxHeight: height,
          padding: "26px 30px",
          color: INK,
          background: "#fff",
        }}
      >
        <div>
          <div aria-hidden className="h-1 w-12" style={{ background: "var(--exam-accent)" }} />
          <p className="mt-3 text-[0.66em] font-semibold uppercase tracking-[0.3em] text-muted-foreground">
            {course.subject}
            {course.level ? ` · ${course.level}` : ""}
          </p>
          <p className="mt-0.5 text-[0.62em] uppercase tracking-[0.22em] text-muted-foreground">
            Knowly study pack
          </p>
        </div>
        <div>
          <h1
            className={cn(
              "line-clamp-3 text-[1.85em] font-bold leading-[1.1] tracking-tight",
              centered && "text-center",
            )}
          >
            {course.title}
          </h1>
          {course.description && (
            <p
              className={cn(
                "mt-2 line-clamp-2 max-w-lg text-[0.9em] leading-snug text-foreground",
                centered && "mx-auto text-center",
              )}
            >
              {course.description}
            </p>
          )}
        </div>
        <div>
          <div aria-hidden className="h-px w-full bg-border" />
          <div
            className={cn(
              "mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5",
              centered && "justify-center",
            )}
          >
            {statPairs.map(([label, value]) => (
              <p key={label} className="flex items-baseline gap-1.5">
                <span className="text-[0.95em] font-bold tabular-nums">{value}</span>
                <span className="text-[0.68em] uppercase tracking-[0.16em] text-muted-foreground">
                  {label}
                </span>
              </p>
            ))}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="cover-art relative flex flex-col gap-4 overflow-hidden rounded-xl"
      style={{ ...coverVars(design), maxHeight: height, padding: "26px 30px" }}
    >
      <CoverOrnament theme={theme} padX={30} accent="var(--exam-accent)" design={design} />
      <div className="relative flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] text-[1.4em]">
            {course.emoji || "📘"}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[0.66em] font-semibold uppercase tracking-[0.3em] text-[color:var(--cover-muted)]">
              {course.subject}
              {course.level ? ` · ${course.level}` : ""}
            </p>
            <p className="mt-0.5 text-[0.62em] uppercase tracking-[0.22em] text-[color:var(--cover-muted)]">
              Knowly study pack
            </p>
          </div>
        </div>
        <span className="shrink-0 text-[0.62em] font-semibold uppercase tracking-[0.26em] text-[color:var(--cover-muted)]">
          KNOWLY
        </span>
      </div>

      <div className="relative py-1">
        <h1
          className={cn(
            "line-clamp-3 font-display text-[1.85em] font-bold leading-[1.1] tracking-tight text-[color:var(--cover-ink)]",
            centered && "text-center",
          )}
        >
          {course.title}
        </h1>
        {course.description && (
          <p
            className={cn(
              "mt-2 line-clamp-2 max-w-lg text-[0.9em] italic leading-snug text-[color:var(--cover-muted)]",
              centered && "mx-auto text-center",
            )}
          >
            {course.description}
          </p>
        )}
      </div>

      <div className="relative">
        <div aria-hidden className="h-px w-full bg-[color:var(--cover-line)]" />
        <div
          className={cn(
            "mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5",
            centered && "justify-center",
          )}
        >
          {statPairs.map(([label, value]) => (
            <p key={label} className="flex items-baseline gap-1.5 text-[color:var(--cover-ink)]">
              <span className="text-[0.95em] font-bold tabular-nums">{value}</span>
              <span className="text-[0.68em] uppercase tracking-[0.16em] text-[color:var(--cover-muted)]">
                {label}
              </span>
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Content atoms
 * --------------------------------------------------------------------- */

function ObjectivesList({
  title,
  items,
  accent,
}: {
  title: string;
  items: string[];
  accent: string;
}) {
  return (
    <div>
      <p className="text-[0.8em] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {title}
      </p>
      <ul className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(0.25rem*var(--paper-gap,1))]">
        {items.map((objective) => (
          <li key={objective} className="flex gap-2">
            <span
              aria-hidden
              className="mt-[0.55em] size-1.5 shrink-0 rounded-full"
              style={{ background: accent }}
            />
            <span className="min-w-0">{objective}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PaperMarkdown({
  markdown,
  theme,
  suggestedHighlights = [],
}: {
  markdown: string;
  theme: ExamTheme;
  suggestedHighlights?: string[];
}) {
  return (
    <div
      data-document-theme={theme}
      data-document-table-style={getDocumentThemeDesign(theme).tableStyle}
      data-document-heading-style={getDocumentThemeDesign(theme).titleRule}
      className="paper-markdown text-[0.98em] text-foreground [&_a]:text-foreground [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:text-[0.9em] [&_h1]:mb-[calc(0.5rem*var(--paper-gap,1))] [&_h1]:mt-[calc(1rem*var(--paper-gap,1))] [&_h1]:text-[1.25em] [&_h1]:font-bold [&_h2]:mb-[calc(0.5rem*var(--paper-gap,1))] [&_h2]:mt-[calc(1rem*var(--paper-gap,1))] [&_h2]:text-[1.15em] [&_h2]:font-bold [&_h3]:mb-[calc(0.5rem*var(--paper-gap,1))] [&_h3]:mt-[calc(0.75rem*var(--paper-gap,1))] [&_h3]:font-semibold [&_li]:my-[calc(0.125rem*var(--paper-gap,1))] [&_ol]:my-[calc(0.5rem*var(--paper-gap,1))] [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-[calc(0.5rem*var(--paper-gap,1))] [&_pre]:my-[calc(0.5rem*var(--paper-gap,1))] [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:text-[0.9em] [&_strong]:font-bold [&_table]:my-[calc(0.75rem*var(--paper-gap,1))] [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:p-1.5 [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:p-1.5 [&_ul]:my-[calc(0.5rem*var(--paper-gap,1))] [&_ul]:list-disc [&_ul]:pl-5"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, createReadingHighlightPlugin([], suggestedHighlights)]}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

function QuestionView({
  question,
  number,
  context,
  theme,
  numberStyle,
  optionCase,
  answerLines,
}: {
  question: Question;
  number: number;
  context?: string;
  theme?: ExamTheme;
  numberStyle: ExamOptions["numberStyle"];
  optionCase: ExamOptions["optionCase"];
  answerLines: number;
}) {
  return (
    <div className="break-inside-avoid">
      <div className="flex gap-3">
        {isClassicTheme(theme) ? (
          <span className="mt-0.5 shrink-0">
            <ClassicNumberChip number={questionChipLabel(number, numberStyle)} />
          </span>
        ) : (
          <span className="mt-0.5 min-w-0 shrink-0 font-bold">
            {examQuestionLabel(number - 1, numberStyle)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            <MathText text={question.question} />
          </p>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            <span style={{ color: INK_MUTED }}>{TYPE_LABELS[question.type]}</span>
            {question.difficulty && <span>{question.difficulty}</span>}
            {question.concept && (
              <span>
                <MathText text={question.concept} />
              </span>
            )}
            {context && <span>{context}</span>}
          </p>
          <QuestionBody question={question} optionCase={optionCase} answerLines={answerLines} />
        </div>
      </div>
    </div>
  );
}

function QuestionBody({
  question,
  optionCase,
  answerLines,
}: {
  question: Question;
  optionCase: ExamOptions["optionCase"];
  answerLines: number;
}) {
  // MC/MS options print in a seeded shuffle (seed = question id) so a
  // re-print shows the same order. Every question on the paper — lesson
  // checks, quizzes, the final exam and linked decks — renders here.
  // The answer key renders the same answer text (printableAnswer) through
  // MathText, so LaTeX typesets there too. Other types are returned
  // unchanged by the helper.
  const display = shuffleQuestionChoices(question, question.id);
  switch (display.type) {
    case "multiple-choice":
    case "multiple-select":
      return (
        <ol className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(0.25rem*var(--paper-gap,1))]">
          {(display.options ?? []).map((option, index) => (
            <li key={`${option}-${index}`} className="flex gap-2">
              {display.type === "multiple-select" ? (
                <span
                  aria-hidden
                  className="mt-0.5 inline-block size-3 shrink-0 border border-foreground/60"
                />
              ) : (
                <span className="font-semibold">
                  {examOptionLabel(index, optionCase)}.
                </span>
              )}
              <MathText text={option} className="min-w-0" />
            </li>
          ))}
        </ol>
      );
    case "true-false":
      return (
        <p className="mt-[calc(0.5rem*var(--paper-gap,1))] text-foreground">
          <span className="mr-6">☐ True</span>
          <span>☐ False</span>
        </p>
      );
    case "ordering":
      return (
        <div className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(0.25rem*var(--paper-gap,1))]">
          {(question.items ?? []).map((item, index) => (
            <p key={`${item}-${index}`} className="flex gap-3">
              <span aria-hidden className="inline-block w-6 border-b border-border" />
              <MathText text={item} className="min-w-0" />
            </p>
          ))}
        </div>
      );
    case "matching": {
      const pairs = question.pairs ?? [];
      return (
        <div className="mt-[calc(0.5rem*var(--paper-gap,1))] grid gap-5 sm:grid-cols-2">
          <div className="space-y-[calc(0.25rem*var(--paper-gap,1))]">
            {pairs.map((pair, index) => (
              <p key={`${pair.left}-${index}`}>
                <span aria-hidden className="mr-2 inline-block w-6 border-b border-border" />
                <MathText text={pair.left} className="min-w-0" />
              </p>
            ))}
          </div>
          <div className="space-y-[calc(0.25rem*var(--paper-gap,1))]">
            {pairs.map((pair, index) => (
              <p key={`${pair.right}-${index}`}>
                <span className="mr-2 font-semibold">{examOptionLabel(index, optionCase)}.</span>
                <MathText text={pair.right} className="min-w-0" />
              </p>
            ))}
          </div>
        </div>
      );
    }
    case "word-bank":
      return (
        <div className="mt-[calc(0.5rem*var(--paper-gap,1))]">
          {!!question.wordBank?.length && (
            <p className="border border-border px-3 py-1.5 text-[0.9em] text-foreground">
              <span className="font-semibold text-foreground">Word bank: </span>
              {(question.wordBank ?? []).map((w, i) => (
                <span key={`${w}-${i}`}>
                  {i > 0 && " · "}
                  <MathText text={w} />
                </span>
              ))}
            </p>
          )}
          <PaperLines count={Math.max(1, question.blanks?.length ?? 1)} />
        </div>
      );
    case "fill-blank":
    case "short-answer":
    case "flashcard":
    default:
      // Exam print's answer-lines slider: the same count of ruled lines
      // after every open question (word-bank above keeps its blank count).
      return <PaperLines count={answerLines} />;
  }
}

function PaperLines({ count }: { count: number }) {
  return (
    <div className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(1rem*var(--paper-gap,1))]">
      {Array.from({ length: Math.max(1, count) }).map((_, lineIndex) => (
        <div key={lineIndex} className="border-b border-border" />
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Print stylesheet injected per paper (overrides the app's default @page)
 * --------------------------------------------------------------------- */

export function printStylesheet(dims: { width: number; height: number }) {
  return `@media print {
  @page { size: ${dims.width}px ${dims.height}px; margin: 0; }
  html, body { overflow: visible !important; height: auto !important; }
  .preview-stage { padding: 0 !important; background: none !important; }
  /* sheets must sit flush so each one fills its printed page exactly */
  .paper-flow { display: block !important; }
  .paper-flow > * { margin: 0 !important; }
  .preview-scale-wrap { width: auto !important; height: auto !important; }
  .preview-scale { transform: none !important; }
  .print-page {
    display: block !important;
    width: ${dims.width}px !important;
    /* half a pixel under the @page height avoids subpixel spill-over pages */
    height: ${dims.height - 0.5}px !important;
    break-after: page;
    page-break-after: always;
    break-inside: avoid;
    box-shadow: none !important;
    border: 0 !important;
    /* The sheet is physically white, so the reading palette is pinned in both
       styles: body ink can never inherit a dark theme's near-white foreground.
       The identity colour is separate (--exam-accent) and is deepened by the
       component when it would not be legible on white. */
    --foreground: #1f2937;
    --card: #ffffff;
    --card-foreground: #1f2937;
    --muted: #eef1f5;
    --muted-foreground: #6b7280;
    --border: #9ca3af;
    --input: #9ca3af;
    --primary: #3b5bdb;
    --primary-foreground: #ffffff;
    --success: #127a4a;
    --warning: #a05e0a;
    --destructive: #b3261e;
    /* the deepened identity colour, measured against white paper (see
       readableAccent); the fallback is the default accent */
    --exam-accent: var(--exam-accent-print, #3b5bdb);
  }
  .print-page:last-of-type { break-after: auto; page-break-after: auto; }
  .measure-pane { display: none !important; }
  /* Two-column flow: never strand a heading at the bottom of a column. */
  .paper-columns h1, .paper-columns h2, .paper-columns h3, .paper-columns h4 { break-after: avoid; }
  .course-paper { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  /* Flashcards print through this same stylesheet: their sheets carry the
     .deck-flashcards class so the theme wash prints instead of dropping
     to white like an unstyled background. */
  .deck-flashcards { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  /* Dark washes (neon, sunset) print dark, so the ink flips light for
     those themes — the default dark ink would vanish into the wash. The
     vars are redefined on the sheet itself so they win over the values
     inherited from the .paper-skin wrapper. Design mode only: friendly
     strips the wash, so it keeps the dark ink. */
  .paper-skin.paper-theme-neon:not(.print-friendly) .paper-flow .print-page,
  .paper-skin.paper-theme-sunset:not(.print-friendly) .paper-flow .print-page {
    --foreground: #f1f5f9;
    --card-foreground: #f1f5f9;
    --muted-foreground: #cbd5e1;
    --document-ink: #f1f5f9;
    --document-muted: #cbd5e1;
  }
  /* The sheet itself is white under the theme's paper wash, so the art reaches
     the sheet edge while the words keep their 0.5in margin. */
  .paper-flow .print-page { background-color: var(--document-page, #ffffff) !important; color: var(--document-ink, #1f2937) !important; }
  /* Theme ink classes are pinned as well as the variables, so a utility class
     can never hand the printer a pale colour. */
  .paper-flow .print-page .text-foreground { color: var(--document-ink, #1f2937) !important; }
  .paper-flow .print-page .text-card-foreground { color: var(--document-ink, #1f2937) !important; }
  .paper-flow .print-page .text-muted-foreground { color: var(--document-muted, #5b6472) !important; }
  .paper-flow .print-page .border-border { border-color: #9ca3af !important; }
  /* Print friendly drops the ink-heavy palette: neutral ink on white, so the
     page costs a fraction of the toner. Full design keeps the theme colours. */
  .print-friendly .paper-flow .print-page * { color: #1f2937 !important; border-color: #9ca3af !important; }
  /* Surfaces that carry their own fill keep white type in both styles. */
  .paper-flow .print-page .paper-accent { color: #ffffff !important; }
  /* The cover brings its own ink tokens (--cover-ink / -muted / -line), which
     are already measured against the surface it paints, so nothing is forced
     white here — a light cover prints dark type. */
  .paper-flow .print-page .cover-art { color: var(--cover-ink, #1f2937) !important; }
  /* Cover titles carry the design's own ink too, not just the wrapper: white
     on a dark cover, dark on a light one. --cover-ink is the design's ink in
     design mode and is reset to dark by the print-friendly cover reset, so
     this one rule stays correct in both modes. Without it the title relies
     on inheritance and the dark-forcing rules above can reach it. */
  .paper-flow .print-page .cover-art h1 { color: var(--cover-ink, #ffffff) !important; }
}`;
}
