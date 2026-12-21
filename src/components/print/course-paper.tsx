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
import { ContentBlockView } from "@/components/blocks/content-block-view";
import { isContentBlockType, splitContentBlockForPrint } from "@/lib/content-blocks";
import {
  createReadingHighlightPlugin,
  markdownImageUrls,
  markdownUrlTransform,
  MarkdownImage,
  MarkdownLink,
  remarkLineBreaks,
} from "@/components/module-markdown";
import {
  examOptionLabel,
  examQuestionLabel,
  paperThemeVars,
  printableAnswer,
  type ExamOptions,
  type ExamPaletteId,
  type ExamTheme,
} from "@/lib/exam-print";
import {
  PrintMeasureCache,
  hashContent,
  measureCacheKey,
  measureWithCache,
  type MeasureParams,
} from "@/lib/print-measure-cache";
import {
  activityDeckId,
  courseStats,
  decksForCourse,
  lessonProgress,
  type CourseStats,
} from "@/lib/courses";
import { CoverOrnament, coverDesign, coverVars } from "@/components/print/cover-designs";
import { readableAccent } from "@/lib/print-colors";
import {
  DEFAULT_DOCUMENT_FONT,
  documentHeadingFont,
  documentThemeStyle,
  getDocumentThemeDesign,
} from "@/lib/document-themes";
import { TYPE_LABELS } from "@/lib/answers";
import { alphaCssColor, mixCssColors } from "@/lib/chromium109-color-mix";
import { shuffleQuestionDisplay } from "@/lib/question-display";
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

/* Print options live in @/lib/print-options (item 106): importing them
 * from here would drag react-markdown into every eager route that only
 * needs a paper size. */
import {
  PAPER_COLUMN_GAP_PX,
  PRINT_MARGIN_HALF_INCH_MM,
  columnWidth,
  columnFlowHeight,
  cssPadding,
  normalizePrintColumns,
  getPaperDims,
  footerBottomOffset,
  footerFloor,
  FOOTER_HEIGHT,
  FOOTER_KEEPCLEAR,
  normalizeSpacing,
  printFontPx,
  printMarginsToPx,
  resolvePrintMargins,
  TYPEFACE_OPTIONS,
  isClassicTheme,
  courseLessonList,
  type PaperCoverStyle,
  type PaperColumns,
  type PaperBreaks,
  type CoursePrintOptions,
} from "@/lib/print-options";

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

/** Ruled lines after open questions: exam print default is 2 (1–8). */
export function normalizeAnswerLines(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(8, Math.max(1, Math.round(value)));
  }
  return 2;
}

/**
 * Question number as it appears in a classic number chip: "1." stays
 * "1", "Q1." becomes "Q1", "(1)" becomes "(1)" — the dot is the
 * chip.
 */
export function questionChipLabel(number: number, numberStyle: ExamOptions["numberStyle"]): string {
  if (numberStyle === "q") return `Q${number}`;
  if (numberStyle === "paren") return `(${number})`;
  return String(number);
}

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
  | { kind: "content-block"; block: CourseBlock }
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

/** Cheap string hash (djb2) for cache keys — the fingerprint, not crypto. */
export function hashString(value: string): number {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return hash;
}

/**
 * Fingerprint of one unit's rendered content, for the measure cache
 * (#116). Deck headers carry a whole Deck — fingerprint its id +
 * question count instead of stringifying every question.
 */
export function unitContentFingerprint(unit: PaperUnit): string {
  const data = unit.data;
  if (data.kind === "deck-header") {
    return `deck-header:${data.deck.id}:${data.deck.questions.length}:${data.index}`;
  }
  return `${data.kind}:${hashString(JSON.stringify(data))}`;
}

/** Two paginations are the same when every page holds the same units in order. */
export function sameCoursePages(a: PaperUnit[][], b: PaperUnit[][]): boolean {
  return (
    a.length === b.length &&
    a.every((page, i) => page.length === b[i].length && page.every((unit, j) => unit === b[i][j]))
  );
}

/** Same pages and same TOC — a re-measure that changes nothing. */
export function sameCourseLayout(
  a: { pages: PaperUnit[][]; toc: Record<string, number> } | null,
  b: { pages: PaperUnit[][]; toc: Record<string, number> },
): boolean {
  if (!a) return false;
  if (!sameCoursePages(a.pages, b.pages)) return false;
  const aKeys = Object.keys(a.toc);
  const bKeys = Object.keys(b.toc);
  return aKeys.length === bKeys.length && aKeys.every((key) => a.toc[key] === b.toc[key]);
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
  "content-block": 12,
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

/**
 * Contents strip for the cover: numbered lesson/section titles in small
 * type. The caller picks the ink tokens — the themed cover uses the cover
 * vars, the white classic cover uses the document ink.
 *
 * Module-print-audit backport: the "Contents" label stays full-width (1
 * column) and the entry list goes 2 columns, the same rule as the course
 * in-flow TOC (toc-header full-width, toc-rows in columns) and the module
 * cover, which shares this strip — module has no contents page, so its
 * contents live here. Entries never split across columns.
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
      <ul
        className="mt-2.5 space-y-[3px]"
        style={{ columnCount: 2, columnGap: PAPER_COLUMN_GAP_PX }}
      >
        {items.map((item) => (
          <li
            key={`${item.number}-${item.title}`}
            className={cn("flex items-baseline gap-2.5 text-[0.82em] leading-snug", inkClass)}
            style={{ breakInside: "avoid" }}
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

/* --------------------------------------------------------------------- *
 * Module-print-audit backport — shared geometry + pure pagination.
 *
 * Course used to paginate by summing measured unit heights against
 * 2 × contentHeight in two-column mode and rendering everything inside
 * one `paper-columns` div. That is exactly the shape that cuts off chunks
 * and lets text cross columns in module-paper: CSS multicol
 * fragmentation (headings with `break-after: avoid`, figures and
 * questions with `break-inside: avoid`, unbreakable units) wastes space
 * the paginator never budgets for, so the rendered columns grow taller
 * than the budget and the content box's max-height / overflow: hidden
 * clips them — and wide content paints across the column gap. The fixes
 * below mirror module-paper's paginator (first-unit pad accounting,
 * heading-orphan rule) plus a two-column fragmentation headroom, and
 * the render split (full-width leading headers) the audit adds there.
 * Everything in this section is pure, so the audit tests can pin it
 * without a browser.
 * --------------------------------------------------------------------- */

/**
 * Running-header band, in px at 96dpi — the same 28px band module-paper
 * reserves (its HEADER_H). The band is always reserved, even when the
 * running header is off, so content height never depends on the option —
 * the same reason module always renders both bands and course always
 * reserves the footer floor.
 */
export const HEADER_BAND_PX = 28;
/**
 * Keep-clear below the running header: 25px of breathing room between
 * the header ink and the first content line — the same value as the
 * footer keep-clear (FOOTER_KEEPCLEAR), so the top and bottom clearances
 * match. With the 9px header text centred in the 28px band the
 * ink-to-content gap is ~33px; the invariant is "at least 25px". These
 * are the same values module-paper landed in the audit
 * (MODULE_HEADER_BAND_PX = 28, MODULE_CONTENT_TOP_CLEAR_PX = 25,
 * MODULE_CONTENT_BOTTOM_CLEAR_PX = 25): the two papers share the
 * clearance VALUES. The reserve arithmetic differs only because the
 * structures differ — module's footer band is an in-flow flex row, so
 * its bottom reserve is padBottom + band + clear, while course's footer
 * is absolutely positioned and its content ends at footerFloor — but
 * both end content exactly 25px above the footer band.
 */
export const HEADER_KEEPCLEAR_PX = FOOTER_KEEPCLEAR;
/** Total top reserve: header band + keep-clear, subtracted from every page. */
export const HEADER_RESERVE_PX = HEADER_BAND_PX + HEADER_KEEPCLEAR_PX;

/**
 * Usable content height of one course sheet: the sheet minus the top
 * margin, the header reserve, and the footer floor (the bottom margin or
 * the footer band + its 25px keep-clears, whichever is taller). The
 * paginator, SheetShell and the print backstop all use this one helper,
 * so they can never disagree about where content ends.
 */
export function coursePaperContentHeight(
  sheetHeight: number,
  padTop: number,
  padBottom: number,
): number {
  return Math.max(
    200,
    sheetHeight - padTop - Math.max(padBottom, footerFloor(padBottom)) - HEADER_RESERVE_PX,
  );
}

/**
 * Fragmentation reserve (px) held back from a two-column sheet's budget
 * — the same `columnFragmentHeadroom` module-paper landed in the audit.
 * The waste one forced move can leave behind is bounded by the height of
 * the unbreakable unit that moved, so the reserve is exactly that:
 * floored at 5% of a column so plain-prose pages still keep slack for a
 * heading hop, capped at 20% so one giant unit cannot starve a page.
 * Single-column pages budget exactly and are untouched.
 */
export function columnFragmentHeadroom(contentHeight: number, largestUnbreakable: number): number {
  if (contentHeight <= 0) return 0;
  const floor = Math.round(contentHeight * 0.05);
  const cap = Math.round(contentHeight * 0.2);
  return Math.min(cap, Math.max(floor, Math.round(largestUnbreakable)));
}

/**
 * Course units that cannot split across a column boundary: questions
 * (QuestionView is break-inside-avoid) and figures (also
 * break-inside-avoid). These are the units whose forced move wastes
 * column space, so the tallest of them sizes the headroom — the course
 * equivalent of module-paper's blurbish units.
 */
export function isCourseUnbreakableUnit(unit: PaperUnit): boolean {
  return (
    unit.data.kind === "question" ||
    unit.data.kind === "image" ||
    unit.data.kind === "content-block"
  );
}

/** Unit kinds that render full-width above the columns when they lead a page. */
export function isColumnSplitHeaderKind(kind: UnitData["kind"]): boolean {
  return kind === "answer-header" || kind === "toc-header";
}

/** Units the heading-orphan rule protects: structural headers, plus a
 *  markdown chunk that is itself a heading. Mirrors module-paper's
 *  isHeading (markdown `#` lines), extended to course's header unit
 *  kinds, which module doesn't have — its headers are markdown. The
 *  answer-sub is a <p>, not an h-tag, so the stylesheet's
 *  `.paper-columns h1–h4 { break-after: avoid }` rule cannot cover it;
 *  it gets the same class directly in UnitView instead. */
const COURSE_HEADING_KINDS: UnitData["kind"][] = [
  "module-header",
  "lesson-header",
  "assessment-header",
  "deck-header",
  "section-header",
  "answer-sub",
  "toc-header",
  "answer-header",
];
export function isCourseHeadingUnit(unit: PaperUnit): boolean {
  if (COURSE_HEADING_KINDS.includes(unit.data.kind)) return true;
  return unit.data.kind === "markdown" && /^#{1,6}\s/.test(unit.data.text);
}

/**
 * Split one paginated page for two-column rendering: the leading run of
 * split-header units (answer-header / toc-header) renders full-width (1
 * column) above the `paper-columns` div; everything else renders inside
 * it (2 columns). In single-column mode nothing splits. The split only
 * applies when a header LEADS the page — a compact-hero page 1 starts
 * with the hero, so its toc-header stays in the columns rather than
 * jumping above the hero and reordering the page. An answer-header always
 * leads its page (it forces a page break in the paginator), and a
 * toc-header leads whenever there is no compact hero (full cover page).
 */
export function splitCoursePageForColumns(
  pageUnits: PaperUnit[],
  columns: PaperColumns,
): { fullWidth: PaperUnit[]; columnUnits: PaperUnit[] } {
  if (columns !== 2) return { fullWidth: [], columnUnits: pageUnits };
  let end = 0;
  while (end < pageUnits.length && isColumnSplitHeaderKind(pageUnits[end].data.kind)) end++;
  return { fullWidth: pageUnits.slice(0, end), columnUnits: pageUnits.slice(end) };
}

export interface CoursePaginateOptions {
  /** Usable content height of one sheet (single column). */
  contentHeight: number;
  /** Total flow one sheet holds (contentHeight, or ×2 in two-column mode). */
  flowHeight: number;
  columns: PaperColumns;
  /** Paper theme — the classic revamp adds leading space to some kinds. */
  theme?: ExamTheme;
  /** Density factor (0.6–1.5) the inter-unit gaps scale by. */
  spacingFactor: number;
  /** Page-break mode: "flow" | "modules" | "lessons". */
  breaks: PaperBreaks;
  /** A full cover sheet precedes the flow, shifting TOC page numbers by 2. */
  coverOnOwnSheet: boolean;
}

/**
 * Pure paginator: flow measured unit heights across pages. Mirrors
 * module-paper's paginator, which course's simpler loop lacked:
 *
 * - first-unit pad accounting: the first unit on a page drops its
 *   leading gap (the renderer passes flush for it), so only its
 *   content height counts — course used to budget the gap too;
 * - heading-orphan rule, page-boundary-only like module's: a heading
 *   whose following unit would not fit beside it moves to the next
 *   page, so `break-after: avoid` can never push a heading onto a page
 *   the paginator didn't budget it for. The paginator outputs pages,
 *   not column assignments, so it cannot express "this heading moves
 *   to column 2 of the same page" — the browser already does that move
 *   via `break-after: avoid`, and the headroom below pays for the gap
 *   it leaves. Extending the rule to column boundaries would instead
 *   break the page early and waste a whole column;
 * - two-column fragmentation headroom (columnFragmentHeadroom, same as
 *   module): two-column pages budget flowHeight minus the tallest
 *   unbreakable unit (floored at 5% of a column, capped at 20%),
 *   because multicol fragmentation wastes space the measured heights
 *   don't show;
 * - full-width leading headers count double: an answer/toc header sits
 *   ABOVE the columns at full width, so it consumes its full height
 *   plus the column flow it displaces (a header inside the columns
 *   would only cost half its height of column area). Module budgets its
 *   answer header singly and lets the headroom absorb the displacement;
 *   course accounts for it directly, so the full headroom stays
 *   available for fragmentation waste. Either way the page cannot clip;
 *   course's version fits slightly less on a two-column key/contents
 *   page and is the conservative one.
 *
 * Forced breaks (answer-header, final exam) and soft breaks (modules /
 * lessons) are unchanged from the old loop.
 */
export function paginateCourseUnits(
  units: PaperUnit[],
  heights: number[],
  opts: CoursePaginateOptions,
): { pages: PaperUnit[][]; toc: Record<string, number> } {
  const pages: PaperUnit[][] = [];
  const toc: Record<string, number> = {};
  // the answer key and the final exam are separate "book parts" — always new pages
  const offset = opts.coverOnOwnSheet ? 2 : 1;
  // two-column pages budget less than the full flow: see columnFragmentHeadroom
  const largestUnbreakable = units.reduce(
    (max, unit, index) =>
      isCourseUnbreakableUnit(unit) ? Math.max(max, heights[index] ?? 0) : max,
    0,
  );
  const budget =
    opts.flowHeight -
    (opts.columns === 2 ? columnFragmentHeadroom(opts.contentHeight, largestUnbreakable) : 0);
  let current: PaperUnit[] = [];
  let cursor = 0;
  for (const [index, unit] of units.entries()) {
    const boxHeight = heights[index] ?? 0;
    const pad = classicUnitSpace(unit.data.kind, opts.theme) * opts.spacingFactor;
    const contentOnly = Math.max(0, boxHeight - pad);
    // exactly what this unit adds to the page it lands on: the first unit
    // on a page drops its leading gap, every later one keeps it — plus a
    // leading split header counts double (see above).
    const leading = current.length === 0;
    const fullWidth = leading && isColumnSplitHeaderKind(unit.data.kind);
    const take = (leading ? contentOnly : boxHeight) + (fullWidth ? contentOnly : 0);
    const forced =
      unit.data.kind === "answer-header" ||
      (unit.data.kind === "assessment-header" && unit.data.prefix === "Final exam");
    const soft =
      opts.breaks === "lessons"
        ? unit.data.kind === "module-header" || unit.data.kind === "lesson-header"
        : opts.breaks === "modules"
          ? unit.data.kind === "module-header"
          : false;
    // never leave a heading stranded at the page floor: if what follows
    // would not fit beside it, the heading moves to the next page too
    const next = units[index + 1];
    const orphan =
      current.length > 0 &&
      isCourseHeadingUnit(unit) &&
      next !== undefined &&
      cursor + take + (heights[index + 1] ?? 0) > budget;
    if (current.length > 0 && (forced || soft || orphan || cursor + take > budget)) {
      pages.push(current);
      current = [];
      cursor = 0;
    }
    if (unit.tocKey) toc[unit.tocKey] = pages.length + offset;
    current.push(unit);
    // the contribution is recomputed after a possible break, so a unit
    // that moved to a fresh page drops its leading gap there too
    const nowLeading = current.length === 1;
    const nowFullWidth = nowLeading && isColumnSplitHeaderKind(unit.data.kind);
    cursor += (nowLeading ? contentOnly : boxHeight) + (nowFullWidth ? contentOnly : 0);
  }
  if (current.length > 0) pages.push(current);
  return { pages, toc };
}

function markdownChunks(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

/**
 * Split markdown into page-breakable units. Blank-line chunks alone are
 * not enough: one long table / code fence / list / paragraph is a
 * single unit taller than a sheet, and the sheet's overflow:hidden
 * then clips the rest SILENTLY. Mirror module-paper's chunking (tables
 * keep their header on every chunk, code fences re-open, list items
 * are individual units) and additionally chop very long prose at
 * sentence/space boundaries, so every unit can fit on one sheet.
 */
export function splitCourseMarkdown(text: string): string[] {
  const out: string[] = [];
  for (const chunk of markdownChunks(text)) {
    const lines = chunk.split("\n");
    const first = lines[0]?.trim() ?? "";
    // Table: header + separator + body rows, 10 body rows per unit.
    if (
      first.startsWith("|") &&
      lines.length > 2 &&
      /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/.test(lines[1] ?? "")
    ) {
      const header = lines.slice(0, 2);
      const body = lines.slice(2);
      if (body.length <= 16) out.push(chunk);
      else
        for (let i = 0; i < body.length; i += 10)
          out.push([...header, ...body.slice(i, i + 10)].join("\n"));
      continue;
    }
    // Code fence: 38 lines per unit, fence re-opened/closed per chunk.
    if (first.startsWith("```")) {
      const hasCloser = lines.length > 2 && lines[lines.length - 1].trim().startsWith("```");
      const body = lines.slice(1, hasCloser ? -1 : undefined);
      if (body.length <= 38) out.push(chunk);
      else
        for (let i = 0; i < body.length; i += 38)
          out.push([lines[0], ...body.slice(i, i + 38), "```"].join("\n"));
      continue;
    }
    // List: each top-level item its own unit (continuations stay with
    // their item); ordered numbering is preserved by the source text.
    if (/^\s*([-*+]|\d+[.)])\s/.test(first) && lines.length > 1) {
      let current: string[] = [];
      for (const line of lines) {
        if (/^([-*+]|\d+[.)])\s/.test(line) && current.length) {
          out.push(current.join("\n"));
          current = [line];
        } else current.push(line);
      }
      if (current.length) out.push(current.join("\n"));
      continue;
    }
    // Long prose: chop at sentence boundaries (then spaces) so no
    // single paragraph unit can exceed a sheet.
    if (chunk.length > 1600 && !first.startsWith("#")) {
      let rest = chunk;
      while (rest.length > 1600) {
        const window = rest.slice(0, 1600);
        const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf(" "));
        const at = cut > 400 ? cut + 1 : 1600;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) out.push(rest);
      continue;
    }
    out.push(chunk);
  }
  return out.filter(Boolean);
}

/** Units whose measured height alone exceeds one sheet's content box:
 *  these would be clipped by the sheet, so they must never be silent. */
export function oversizedCourseUnits(
  units: PaperUnit[],
  heights: number[],
  contentHeight: number,
): PaperUnit[] {
  return units.filter((_, i) => (heights[i] ?? 0) > contentHeight);
}

/**
 * `color-mix(in srgb, <color> <pct>%, transparent)` precomputed to `rgba()`
 * for Chromium 109. Call sites pass the resolved hex accent (`accentHex`,
 * threaded from the paper root); a `var()` colour falls back to the raw
 * `color-mix()` string, which modern browsers still render.
 */
const withAlpha = (color: string, alphaPct: number) =>
  alphaCssColor(color, alphaPct) ?? `color-mix(in srgb, ${color} ${alphaPct}%, transparent)`;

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
    for (let i = 0; i < course.objectives.length; i += 8)
      push({ kind: "course-objectives", items: course.objectives.slice(i, i + 8) });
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
  // Feature 130 — activity decks per module, so the answer key can carry
  // the inline practice sections' answers under their own module.
  const activityDecksByModule = new Map<string, string[]>();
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
    if (module.summary)
      for (const chunk of splitCourseMarkdown(module.summary))
        push({ kind: "markdown", text: chunk });
    for (let i = 0; i < module.objectives.length; i += 8)
      push({
        kind: "objectives",
        title: i === 0 ? "Module objectives" : "Module objectives (continued)",
        items: module.objectives.slice(i, i + 8),
      });

    module.lessons.forEach((lesson, lessonIndex) => {
      push(
        { kind: "lesson-header", lesson, index: lessonIndex, ordinal: ++lessonOrdinal },
        `lesson:${lesson.id}`,
      );
      // Activity squares are numbered within their lesson.
      const activityIndex = 0;
      for (const block of lesson.blocks) {
        if (block.type === "checkpoint") continue;
        if (block.type === "markdown") {
          for (const chunk of splitCourseMarkdown(block.markdown ?? "")) {
            push({ kind: "markdown", text: chunk, suggestedHighlights: block.highlightedText });
          }
        } else if (block.type === "image") {
          push({ kind: "image", block });
        } else if (block.type === "callout" || block.type === "example") {
          const chunks = splitCourseMarkdown(block.markdown ?? "");
          if (chunks.length <= 1) push({ kind: "callout", block });
          else
            chunks.forEach((chunk, i) =>
              push({
                kind: "callout",
                block: {
                  ...block,
                  markdown: chunk,
                  title: i === 0 ? block.title : `${block.title || "Note"} (continued)`,
                },
              }),
            );
        } else if (block.type === "divider") {
          push({ kind: "divider" });
        } else if (block.type === "activity") {
          // Feature 130 — a lesson's practice square no longer vanishes:
          // the linked deck's questions print inline as a
          // "Practice · {deck}" section, so the printed course is
          // self-contained. The deck is marked printed so the linked-deck
          // group below doesn't repeat it, and its answers join the key.
          const activityId = activityDeckId(block);
          const activityDeck = activityId ? deckById.get(activityId) : undefined;
          if (activityDeck?.questions.length) {
            pushQuestionSet(`Practice · ${activityDeck.title}`, activityDeck.questions);
            printedDeckIds.add(activityDeck.id);
            const list = activityDecksByModule.get(module.id) ?? [];
            if (!list.includes(activityDeck.id)) list.push(activityDeck.id);
            activityDecksByModule.set(module.id, list);
          }
        } else if (isContentBlockType(block.type)) {
          // text/graphic content blocks print in revealed form; oversized
          // ones split into continuation units so pagination never clips
          for (const part of splitContentBlockForPrint(block))
            push({ kind: "content-block", block: part });
        }
      }

      const lessonState = lessonProgress(progress, lesson.id);
      if (lessonState.notes && options.includeNotes)
        for (const chunk of splitCourseMarkdown(lessonState.notes))
          push({ kind: "notes", text: chunk });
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
      // Feature 130 — answers for the inline practice sections, under
      // their own module, next to the linked-deck answers.
      pushAnswerDeck(activityDecksByModule.get(module.id) ?? []);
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
    () => getPaperDims(options.paper, options.orientation, options.customPaper),
    [options.paper, options.orientation, options.customPaper],
  );
  // Item 2 — the margins used to be a hardcoded 0.5in on every side; they
  // are now the saved per-side setting (12.7mm each side is the old fixed
  // margin, so a course printed before this change prints identically).
  const pads = printMarginsToPx(
    resolvePrintMargins(options.margins, undefined, PRINT_MARGIN_HALF_INCH_MM),
  );
  const padLeft = pads.left;
  const padRight = pads.right;
  const padTop = pads.top;
  const padBottom = pads.bottom;
  const contentWidth = Math.max(200, dims.width - padLeft - padRight);
  // Module-print-audit backport: the header reserve (28px band + 25px
  // keep-clear) comes off every page, like the footer floor already did.
  const contentHeight = coursePaperContentHeight(dims.height, padTop, padBottom);
  // Two columns: measure each unit at one column's width, and a sheet holds
  // two columns' worth of flow. The cover / title page is unaffected.
  const columns = normalizePrintColumns(options.columns);
  const measureWidth = columnWidth(contentWidth, columns);
  const flowHeight = columnFlowHeight(contentHeight, columns);
  const fontPx = printFontPx(options.fontScale, options.fontSizePt);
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
  // Item 150: measured heights cached by unit id + content hash +
  // measure params, so dragging density/paper options re-measures
  // only units whose content actually changed.
  const measureCacheRef = useRef<PrintMeasureCache | null>(null);
  const [layout, setLayout] = useState<{
    pages: PaperUnit[][];
    toc: Record<string, number>;
    oversized: number;
  } | null>(null);
  const [stageWidth, setStageWidth] = useState<number | null>(null);

  /* paginate by measuring the hidden flow */
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    // The measure context: everything that can change a unit's height.
    // A new context drops the cache — heights from a different width,
    // font or spacing are wrong, not just stale.
    const measureContext = [
      measureWidth,
      fontPx,
      lineHeight,
      fontFamily,
      spacingFactor,
      options.theme,
      options.palette,
      coverStyle,
      options.printStyle,
    ].join("|");
    const run = () => {
      const host = measureRef.current;
      if (!host || cancelled) return;
      const slots = Array.from(host.children) as HTMLElement[];
      if (!slots.length) {
        // Guard the empty layout too — don't re-render on every run.
        setLayout((prev) =>
          prev && prev.pages.length === 0 && Object.keys(prev.toc).length === 0
            ? prev
            : { pages: [], toc: {}, oversized: 0 },
        );
        return;
      }
      // Item 150: only cache misses read the DOM. A density/paper
      // change reuses heights for every unit whose content is
      // unchanged; revisiting an earlier option set is a full hit.
      // The measure context (spacing, theme, palette, cover, print
      // style) is folded into the content hash — those change a
      // unit's height too, so a density change must be a cache miss,
      // not a stale hit (the #116 inline cache this replaces keyed
      // on the same context).
      if (measureCacheRef.current === null) {
        measureCacheRef.current = new PrintMeasureCache();
      }
      const cache = measureCacheRef.current;
      const params: MeasureParams = {
        measureWidth,
        fontPx,
        lineHeight,
        fontFamily: fontFamily ?? "",
      };
      const heights = measureWithCache(
        slots,
        units.map((unit) =>
          measureCacheKey(
            unit.id,
            hashContent(JSON.stringify(unit.data) + "|" + measureContext),
            params,
          ),
        ),
        cache,
        (slot) => (slot as HTMLElement).getBoundingClientRect().height,
      );
      const { pages, toc } = paginateCourseUnits(units, heights, {
        contentHeight,
        flowHeight,
        columns,
        theme: options.theme,
        spacingFactor,
        breaks: options.breaks,
        coverOnOwnSheet,
      });
      // No-op guard, copied from module-paper: an identical pagination
      // must not re-render every page (#116).
      const oversized = oversizedCourseUnits(units, heights, contentHeight).length;
      const next = { pages, toc, oversized };
      setLayout((prev) =>
        prev && prev.oversized === oversized && sameCourseLayout(prev, next) ? prev : next,
      );
    };
    // Debounce (#116): the density slider fires this effect on every
    // tick. Wait for a frame plus a short pause so a drag measures once,
    // not once per tick — the skeleton covers the wait.
    const schedule = () => {
      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(() => {
          timerId = setTimeout(run, 100);
        });
      } else {
        timerId = setTimeout(run, 100);
      }
    };
    schedule();
    document.fonts?.ready.then(schedule).catch(() => undefined);
    // images: wait for them so the first measurement is the real one —
    // an unloaded image measures ~0 tall and the page clips once it
    // loads (mirror module-paper). Same for late typesetting (KaTeX,
    // fonts): re-paginate whenever the hidden flow resizes.
    const urls = units.flatMap((u) => {
      if (u.data.kind === "image") return u.data.block.url ? [u.data.block.url] : [];
      // Inline markdown images too: measuring before they load caches a
      // too-short height and clips the printed page.
      if (u.data.kind === "markdown" || u.data.kind === "notes")
        return markdownImageUrls(u.data.text);
      if (u.data.kind === "callout") return markdownImageUrls(u.data.block.markdown ?? "");
      return [];
    });
    if (urls.length) {
      Promise.all(
        urls.map(
          (src) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => resolve();
              img.onerror = () => resolve();
              img.src = src;
            }),
        ),
      ).then(run);
    }
    const flow = measureRef.current;
    let observer: ResizeObserver | null = null;
    if (flow && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => run());
      observer.observe(flow);
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId !== undefined) clearTimeout(timerId);
      observer?.disconnect();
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
    options.theme,
    options.palette,
    options.printStyle,
    coverStyle,
    spacingFactor,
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
          "--document-heading-font": documentHeadingFont(skin.theme.id), // classic keeps Space Grotesk (Paper & Ink)
          /* Density slider: line and paragraph gaps below scale off this
             var, so the measure pane and the visible flow always agree. */
          "--paper-gap": spacingFactor,
        } as CSSProperties
      }
    >
      <style>{printStylesheet(dims, contentHeight)}</style>

      {/* hidden measuring flow; hidden from screen + print. In two-column
          mode it is one column wide, so measured heights match the columns.
          It also carries measure-two-col in that mode, so the same
          overflow containment the columns get (wrap long words, cap
          images/tables) applies while measuring — otherwise a unit that
          wraps in the column would measure shorter than it renders. */}
      <div
        ref={measureRef}
        aria-hidden
        className={cn(
          "measure-pane pointer-events-none absolute -left-[9999px] top-0",
          columns === 2 && "measure-two-col",
        )}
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
            accentHex={paperAccent ?? skin.accent}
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

      {(layout?.oversized ?? 0) > 0 && (
        <p
          role="alert"
          className="mb-4 border-2 border-black bg-white p-3 text-sm font-semibold text-black print:hidden"
        >
          {layout!.oversized} block{layout!.oversized === 1 ? " is" : "s are"} taller than one
          sheet and will be cut off when printed. Shorten or split{" "}
          {layout!.oversized === 1 ? "it" : "them"} (a very long question, caption or answer),
          or pick a larger paper / smaller margins.
        </p>
      )}

      {/* paper stage */}
      <div ref={stageRef} className="paper-flow flex w-full flex-col items-center gap-7">
        {!layout &&
          Array.from({ length: 3 }).map((_, skeletonIndex) => (
            <SheetShell
              key={`skeleton-${skeletonIndex}`}
              dims={coverDims}
              scale={scale}
              padding={{ padLeft, padRight, padTop, padBottom }}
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
            padding={{ padLeft, padRight, padTop, padBottom }}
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
                padLeft={padLeft}
                padRight={padRight}
                padTop={padTop}
                fontFamily={fontFamily}
                theme={options.theme}
                headerAlign={options.headerAlign ?? "left"}
              />
            ) : (
              <CoverBody
                course={course}
                stats={courseStats(course, progress)}
                padLeft={padLeft}
                padRight={padRight}
                padTop={padTop}
                fontFamily={fontFamily}
                theme={options.theme}
                accentHex={paperAccent ?? skin.accent}
                friendly={options.printStyle === "friendly"}
                headerAlign={options.headerAlign ?? "left"}
              />
            )}
          </SheetShell>
        )}

        {flowPages.map((pageUnits, pageIndex) => {
          // Module-print-audit backport: in two-column mode a page's
          // leading answer/toc header renders full-width above the
          // columns; the rest flows in 2 columns. The paginator budgets
          // the header double for exactly this shape. The first unit of
          // each rendered group drops its leading gap (`flush`): the
          // paginator already budgets the page that way for its first
          // unit, so the column group's flush only ever leaves more room
          // than budgeted (same as module-paper's ModulePageBody).
          const slotFor = (unit: PaperUnit, flush: boolean) => (
            <UnitSlot
              key={unit.id}
              unit={unit}
              course={course}
              courseColor="var(--exam-accent)"
              accentHex={paperAccent ?? skin.accent}
              toc={layout?.toc ?? {}}
              theme={options.theme}
              coverStyle={coverStyle}
              spacingFactor={spacingFactor}
              friendly={options.printStyle === "friendly"}
              numberStyle={options.numberStyle ?? "dot"}
              optionCase={options.optionCase ?? "upper"}
              answerLines={normalizeAnswerLines(options.answerLines)}
              headerAlign={options.headerAlign ?? "left"}
              flush={flush}
            />
          );
          const { fullWidth, columnUnits } = splitCoursePageForColumns(pageUnits, columns);
          return (
            <SheetShell
              key={`page-${pageIndex}`}
              dims={coverDims}
              scale={scale}
              padding={{ padLeft, padRight, padTop, padBottom }}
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
                <>
                  {fullWidth.length > 0 && (
                    <div className="paper-fullwidth">
                      {fullWidth.map((unit, unitIndex) => slotFor(unit, unitIndex === 0))}
                    </div>
                  )}
                  {columnUnits.length > 0 && (
                    <div
                      className="paper-columns"
                      style={{ columnCount: 2, columnGap: PAPER_COLUMN_GAP_PX }}
                    >
                      {columnUnits.map((unit, unitIndex) => slotFor(unit, unitIndex === 0))}
                    </div>
                  )}
                </>
              ) : (
                pageUnits.map((unit, unitIndex) => slotFor(unit, unitIndex === 0))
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
  padding: { padLeft: number; padRight: number; padTop: number; padBottom: number };
  fontSize?: number;
  fontFamily?: string;
  lineHeight?: number;
  headerText?: string | null;
  footer?: { left: string; text: string | null; light?: boolean; rule?: boolean };
  fullBleed?: boolean;
  children: ReactNode;
}) {
  const tone = footer?.light ? "text-white/70" : "text-muted-foreground";
  // Footer clearance: the sheet's footer band sits
  // footerFloor(padding.padBottom) above the sheet edge, so the content
  // box ends there — content taller than the measured flow (a unit that
  // grew after measuring, KaTeX reflow, images) is clipped at this line
  // instead of painting over the footer. The measure pane already sizes
  // units to this same height; this is the backstop when it is wrong.
  // Module-print-audit backport: the same helper the paginator uses, so
  // the header reserve (band + keep-clear) is in the height too — the
  // running header used to be absolutely positioned over the top margin
  // with a margin-dependent gap that vanished (~0px at the default 48px
  // top margin, overlapping content at a 0mm margin) and is now a fixed
  // band row above the content, like module-paper's header band.
  const contentHeight = coursePaperContentHeight(dims.height, padding.padTop, padding.padBottom);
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
            boxShadow: "0 24px 60px -34px rgba(0, 0, 0, 0.42)",
            // Preview chrome only — the foreground-tinted color-mix()
            // ring is replaced with plain black rgba() for Chromium 109,
            // which drops the whole declaration otherwise.
            border: "1px solid rgba(0, 0, 0, 0.12)",
          }}
        >
          {fullBleed ? (
            children
          ) : (
            <div
              style={{
                padding: cssPadding(
                  padding.padTop,
                  padding.padRight,
                  padding.padBottom,
                  padding.padLeft,
                ),
                fontSize,
                fontFamily,
                lineHeight,
                color: INK,
              }}
            >
              {/* Running header: a fixed band row, always reserved even
                  when empty (like module-paper's bands), then the
                  keep-clear gap, then the content. The band sits below
                  the top margin, so the clearance never depends on the
                  margin size — the old absolute header's gap was
                  0.76 × padTop − 36px, i.e. ~0 at default margins. */}
              <div
                aria-hidden
                className="flex items-center justify-center gap-2 text-[9px] font-semibold uppercase tracking-[0.28em] text-muted-foreground"
                style={{ height: HEADER_BAND_PX }}
              >
                {headerText}
              </div>
              <div aria-hidden style={{ height: HEADER_KEEPCLEAR_PX }} />
              <div
                className="paper-content"
                style={{ maxHeight: contentHeight, overflow: "hidden" }}
              >
                {children}
              </div>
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
                    left: padding.padLeft,
                    right: padding.padRight,
                    bottom: footerBottomOffset(padding.padBottom) + FOOTER_HEIGHT + 5,
                    background: "var(--exam-border)",
                  }}
                />
              )}
              <footer
                className="absolute inset-x-0 flex items-center justify-between gap-5"
                style={{
                  bottom: fullBleed ? 40 : footerBottomOffset(padding.padBottom),
                  paddingLeft: padding.padLeft,
                  paddingRight: padding.padRight,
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
  accentHex,
  toc,
  theme,
  coverStyle,
  spacingFactor,
  friendly,
  numberStyle,
  optionCase,
  answerLines,
  headerAlign,
  flush,
}: {
  unit: PaperUnit;
  course: Course;
  courseColor: string;
  /**
   * Resolved hex accent (paperAccent ?? skin.accent): the value --exam-accent
   * is set from, for precomputing color-mix() calls Chromium 109 cannot
   * evaluate. UnitView keeps the var() form for direct styles.
   */
  accentHex: string;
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
  /** first unit on a page: the inter-unit spacing above is dropped */
  flush?: boolean;
}) {
  return (
    <div
      style={{
        paddingTop: flush ? 0 : classicUnitSpace(unit.data.kind, theme) * (spacingFactor ?? 1),
        // min-width: 0 + break-word keeps wide content (long URLs/words,
        // tables, code) inside its own column in two-column mode instead
        // of painting across the column gap into the next column — the
        // same inline containment module-paper's UnitSpace carries, so
        // the measure pane (same component) and the preview agree. (No
        // overflow: hidden here: that would make every unit monolithic
        // in fragmentation and starve the columns — the print stylesheet
        // constrains tables/cells instead.)
        minWidth: 0,
        overflowWrap: "break-word",
        // flow-root contains children's margins so the measured height
        // is the real one (module-paper's UnitSpace does the same).
        // Without it, markdown child margins collapse out of the slot:
        // the paginator sums slot heights that exclude those margins,
        // overfills the sheet, and overflow:hidden clips the tail.
        display: "flow-root",
      }}
    >
      <UnitView
        data={unit.data}
        course={course}
        courseColor={courseColor}
        accentHex={accentHex}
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
  accentHex,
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
  /** Resolved hex accent — see UnitSlot. */
  accentHex: string;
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
          accentHex={accentHex}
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
              referrerPolicy="no-referrer"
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
      // Precomputed from the hex accent for Chromium 109; a var() accent
      // on first paint falls back to the raw color-mix() (modern only).
      const accentInk =
        mixCssColors(accentHex, 78, "#171c26", "oklab") ??
        `color-mix(in oklab, ${accent} 78%, #171c26 22%)`;
      return (
        <div
          className="rounded-xl border border-dashed px-4 py-3.5"
          style={{ borderColor: withAlpha(accentHex, 53), background: withAlpha(accentHex, 3) }}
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
    case "content-block":
      return <ContentBlockView block={data.block} variant="print" />;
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
            // break-after-avoid: an answer subhead is a heading the
            // paginator's orphan rule protects, but it renders as a <p>,
            // so the stylesheet's `.paper-columns h1–h4` rule cannot
            // cover it — this class is its column-boundary enforcement.
            "break-after-avoid",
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
  padLeft,
  padRight,
  padTop,
  fontFamily,
  theme,
  accentHex,
  friendly,
  headerAlign,
}: {
  course: Course;
  stats: CourseStats;
  padLeft: number;
  padRight: number;
  padTop: number;
  fontFamily?: string;
  /** paper theme: it owns the cover's design, surface and ink */
  theme?: string;
  /** Resolved hex accent — see UnitSlot. */
  accentHex: string;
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
  const design = coverDesign(theme ?? "classic", accentHex, friendly);
  const centered = (headerAlign ?? "left") === "center";
  return (
    <div
      className="cover-art relative flex size-full flex-col overflow-hidden"
      style={coverVars(design)}
    >
      <CoverOrnament
        theme={theme}
        padX={Math.min(padLeft, padRight)}
        accent="var(--exam-accent)"
        design={design}
      />

      <div
        className="relative flex size-full flex-col"
        style={{
          padding: cssPadding(
            padTop,
            padRight,
            Math.max(Math.round(padTop * 0.95), footerFloor(40)),
            padLeft,
          ),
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
            className={cn("mt-4 flex flex-wrap gap-x-5 gap-y-1.5", centered && "justify-center")}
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
            <div className={cn("mt-3 flex flex-wrap gap-1.5", centered && "justify-center")}>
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
  padLeft,
  padRight,
  padTop,
  fontFamily,
  theme,
  headerAlign,
}: {
  course: Course;
  stats: CourseStats;
  padLeft: number;
  padRight: number;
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
        padding: cssPadding(
          Math.round(padTop * 1.1),
          padRight,
          Math.max(padTop * 0.95, footerFloor(40)),
          padLeft,
        ),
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
                <span className="min-w-0">
                  +{course.objectives.length - 5} more objectives inside
                </span>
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
  accentHex,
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
  /** Resolved hex accent — see UnitSlot. */
  accentHex: string;
  /** "classic" is the white, text-first cover: the hero follows it too */
  coverStyle?: PaperCoverStyle;
  /** friendly (ink-saving) mode: the hero resets to a white sheet */
  friendly?: boolean;
  /** cover title alignment: left (default) or centred */
  headerAlign?: ExamOptions["headerAlign"];
}) {
  const plain = coverStyle === "classic";
  const centered = (headerAlign ?? "left") === "center";
  const design = coverDesign(theme ?? "classic", accentHex, friendly);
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
            className={cn("mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5", centered && "justify-center")}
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
      <CoverOrnament theme={theme} padX={30} accent="var(--exam-accent)" design={design} compact />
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
          className={cn("mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5", centered && "justify-center")}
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
        remarkPlugins={[remarkGfm, remarkMath, remarkLineBreaks]}
        urlTransform={markdownUrlTransform}
        components={{
          a: MarkdownLink,
          img: ({ src, alt }: { src?: string; alt?: string }) => (
            <MarkdownImage src={src} alt={alt} eager />
          ),
        }}
        rehypePlugins={[
          [rehypeKatex, { maxSize: 20, maxExpand: 500 }],
          createReadingHighlightPlugin([], suggestedHighlights),
        ]}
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
  // Every display list prints in a seeded shuffle (seed = question id) so a
  // re-print shows the same order: MC/MS options, ordering items, matching
  // lefts AND rights, and the word-bank pool. Every question on the paper —
  // lesson checks, quizzes, the final exam and linked decks — renders here.
  // The answer key renders the same answer text (printableAnswer, from the
  // ORIGINAL question) through MathText, so LaTeX typesets there too.
  const display = shuffleQuestionDisplay(question, question.id);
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
                <span className="font-semibold">{examOptionLabel(index, optionCase)}.</span>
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
          {(display.items ?? []).map((item, index) => (
            <p key={`${item}-${index}`} className="flex gap-3">
              <span aria-hidden className="inline-block w-6 border-b border-border" />
              <MathText text={item} className="min-w-0" />
            </p>
          ))}
        </div>
      );
    case "matching": {
      const pairs = display.pairs ?? [];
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
          {!!display.wordBank?.length && (
            <p className="border border-border px-3 py-1.5 text-[0.9em] text-foreground">
              <span className="font-semibold text-foreground">Word bank: </span>
              {(display.wordBank ?? []).map((w, i) => (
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

export function printStylesheet(dims: { width: number; height: number }, contentHeight?: number) {
  return `@media print {
  @page { size: ${dims.width}px ${dims.height}px; margin: 0; }
  html, body { overflow: visible !important; height: auto !important; }
  .preview-stage { padding: 0 !important; background: none !important; }
  /* sheets must sit flush so each one fills its printed page exactly */
  .paper-flow { display: block !important; }
  .paper-flow > * { margin: 0 !important; }
  .preview-scale-wrap { width: auto !important; height: auto !important; }
  .preview-scale { transform: none !important; }
  ${
    /* Hard ceiling, same as module-paper: sheet content can never spill
       into the footer band, even if a unit grew after measuring (KaTeX
       reflow, images) — it is clipped at the footer floor, never
       overprinted. The SheetShell already caps the same box inline; this
       is the print backstop. Only emitted when the caller passes the
       measured content height (course paper); flashcards use their own
       face boxes and call without it. */
    contentHeight === undefined
      ? ""
      : `.course-paper .paper-content {
    max-height: ${contentHeight}px !important;
    overflow: hidden !important;
  }
  `
  }.print-page {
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
    --surface: #ffffff;
    --surface-2: #eef1f5;
    --surface-hover: #e2e8f0;
    --color-surface: #ffffff;
    --color-surface-2: #eef1f5;
    --color-surface-hover: #e2e8f0;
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
  /* Only the actual last sheet skips the forced break. Each sheet is the
     sole div inside its .preview-scale wrapper, so :last-of-type on the
     sheet itself matched every sheet and cancelled break-after: page
     for all of them — pagination survived on break-inside: avoid plus
     the half-pixel height alone. The last sheet is the one inside the
     wrapper with no following sheet sibling (or, if a consumer ever
     renders sheets as direct flow children, the direct sheet with no
     following sheet sibling), so a trailing non-sheet panel cannot
     defeat the match. */
  .paper-flow > .preview-scale-wrap:not(:has(~ .preview-scale-wrap, ~ .print-page)) .print-page,
  .paper-flow > .print-page:not(:has(~ .preview-scale-wrap, ~ .print-page)) { break-after: auto; page-break-after: auto; }
  .measure-pane { display: none !important; }
  /* Two-column flow: never strand a heading at the bottom of a column. */
  .paper-columns h1, .paper-columns h2, .paper-columns h3, .paper-columns h4 { break-after: avoid; }
  /* Two-column flow: content stays inside its own column. Long words and
     URLs wrap instead of painting across the gap, and tables keep a fixed
     layout at the column width (with wrapping cells) instead of overflowing
     it. UnitSlot carries the same min-width/overflow-wrap inline so the
     preview matches the print. The measure-two-col rules exist so the
     measuring flow (same width as a column, only present in two-column
     mode) constrains tables, images and display math exactly like the
     rendered columns — a unit that wraps in the column must measure
     wrapped too. Images and display math are course additions beyond
     module-paper's rules: course figures are max-h-64 object-contain
     with no width cap, so a wide image would otherwise paint across the
     gap (module's figures have the same exposure and no rule — flagged
     in the audit report for the module side). */
  .paper-columns { overflow-wrap: break-word; }
  .paper-columns > * { min-width: 0; overflow-wrap: break-word; }
  .paper-columns table, .measure-two-col table { table-layout: fixed; width: 100%; }
  .paper-columns th, .paper-columns td, .measure-two-col th, .measure-two-col td { overflow-wrap: break-word; }
  .paper-columns img, .measure-two-col img { max-width: 100%; }
  .paper-columns .katex-display, .measure-two-col .katex-display { overflow-x: auto; overflow-y: hidden; }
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
    /* The surfaces flip dark with the ink: the base rule above pins light
       surfaces for friendly printing, and leaving them in design mode put
       near-white flowchart labels on white step fills (~1.10:1,
       CodeRabbit PR #78). Same values as the .paper-skin dark rule in
       styles.css, so preview and print agree. Status/primary tokens flip
       to their dark-safe values for the same reason. */
    --background: #1e293b;
    --card: #1e293b;
    --popover: #1e293b;
    --popover-foreground: #f1f5f9;
    --muted: #273549;
    --surface: #1e293b;
    --surface-2: #273549;
    --surface-hover: #334155;
    --color-background: #1e293b;
    --color-card: #1e293b;
    --color-muted: #273549;
    --color-surface: #1e293b;
    --color-surface-2: #273549;
    --color-surface-hover: #334155;
    --secondary: #273549;
    --secondary-foreground: #f1f5f9;
    --accent: #334155;
    --accent-foreground: #f1f5f9;
    --border: #64748b;
    --input: #64748b;
    --color-border: #64748b;
    --color-input: #64748b;
    --primary: #93c5fd;
    --primary-foreground: #0f172a;
    --color-primary: #93c5fd;
    --color-primary-foreground: #0f172a;
    --success: #5fd3a5;
    --warning: #f2c14e;
    --destructive: #ffa198;
    --color-success: #5fd3a5;
    --color-warning: #f2c14e;
    --color-destructive: #ffa198;
  }
  /* The sheet itself is white under the theme's paper wash, so the art reaches
     the sheet edge while the words keep their chosen margin. */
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
