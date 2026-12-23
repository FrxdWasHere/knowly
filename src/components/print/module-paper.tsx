import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { MathText } from "@/components/math/math-text";
import { ContentBlockView } from "@/components/blocks/content-block-view";
import { isContentBlockType, splitContentBlockForPrint } from "@/lib/content-blocks";
import { ModuleMarkdownText } from "@/components/module-markdown";
import { markdownImageUrls } from "@/lib/markdown-helpers";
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
import { TYPE_LABELS } from "@/lib/answers";
import { shuffleQuestionDisplay } from "@/lib/question-display";
import {
  DEFAULT_DOCUMENT_FONT,
  documentHeadingFont,
  documentThemeStyle,
} from "@/lib/document-themes";
import {
  MODULE_PRINT_PAGES_PREFIX,
  notifyCloudLocalContentChanged,
} from "@/lib/cloud-local-content";
import {
  FOOTER_HEIGHT,
  FOOTER_KEEPCLEAR,
  FOOTER_OPTIONS,
  FONT_SCALE_OPTIONS,
  PAPER_SIZE_OPTIONS,
  CUSTOM_PAPER_DEFAULT,
  PRINT_MARGIN_HALF_INCH_MM,
  PAPER_COLUMN_GAP_PX,
  SPACING_DEFAULT,
  columnFlowHeight,
  columnWidth,
  footerFloor,
  getPaperDims,
  isClassicTheme,
  normalizePrintColumns,
  normalizeSpacing,
  printFontPx,
  printMarginsToPx,
  resolvePrintMargins,
  type CustomPaperSize,
  type PaperColumns,
  type PaperFontScale,
  type PaperHeroLayout,
  type PaperFooterStyle,
  type PaperOrientation,
  type PaperSizeId,
  type PaperSpacing,
  type PaperTypeface,
  type PrintMarginsMm,
} from "@/lib/print-options";
import {
  ClassicNumberChip,
  CoverContentsStrip,
  normalizeAnswerLines,
  questionChipLabel,
} from "@/components/print/course-paper";
import { extractModuleHeadings } from "@/lib/module-headings";
import type { CourseBlock, Deck, Module, Question } from "@/lib/types";
import { CoverOrnament, coverDesign, coverVars } from "@/components/print/cover-designs";
import { readableAccent } from "@/lib/print-colors";
import { getColorTheme } from "@/lib/themes";
import { alphaCssColor, mixCssColors } from "@/lib/chromium109-color-mix";
import { cn } from "@/lib/utils";

/* --------------------------------------------------------------------- *
 * Module print options — no cover page, colorful one-flow document.
 * --------------------------------------------------------------------- */

export interface ModulePrintOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  /** Per-side content margins in mm — 12.7 (0.5in) on every side is the
   *  old fixed margin, kept as the default so old prints don't move. */
  margins?: PrintMarginsMm;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
  /**
   * Kept for saved-option compat and the Word export (which still honours
   * it). The printed paper ignores it: every theme renders in the default
   * font (see the --document-body-font override in ModulePaper).
   */
  typeface: PaperTypeface;
  fontScale: PaperFontScale;
  /**
   * Word-style point size that wins over `fontScale` when set. Unset means
   * the old fontScale mapping applies unchanged.
   */
  fontSizePt?: number;
  spacing: PaperSpacing;
  footerStyle: PaperFooterStyle;
  runningHeader: boolean;
  /** show the hero at all */
  includeTitlePage: boolean;
  /** "page": the hero gets sheet 1 to itself; "compact": it sits at the top
   *  of page 1 and takes about a third of the page area */
  heroLayout: PaperHeroLayout;
  /** "module" follows the module accent, otherwise a COLOR_THEMES id */
  coverTheme: string;
  /**
   * Vertical offset of the running header from the top margin, in % of sheet
   * height. Negative lifts it towards the paper edge, positive pushes it in.
   */
  headerInset: number;
  /**
   * Vertical offset of the footer from the bottom margin, in % of sheet height.
   * Positive lifts it up towards the text, negative drops it towards the edge.
   */
  footerInset: number;
  includeAnswerKey: boolean;
  includeNotes: boolean;
  /** Paper personality, shared with the exam builder themes. */
  theme?: ExamTheme;
  /** Ink palette curated per theme; "theme" keeps the module colour. */
  palette?: ExamPaletteId | "theme";
  /** "design" keeps the full covers and washes; "friendly" saves ink. */
  printStyle?: "design" | "friendly";
  /** Lesson-flow columns; the title page stays single-column either way. */
  columns?: PaperColumns;
  /** Question numbering: "1." / "Q1." / "(1)" — same as exam print. */
  numberStyle?: ExamOptions["numberStyle"];
  /** MC/MS option letters: upper "A." or lower "a." — same as exam print. */
  optionCase?: ExamOptions["optionCase"];
  /** Ruled lines after open questions; exam print default is 2 (1–8). */
  answerLines?: number;
  /** preview-only: shows the editor for extra pages. The pages themselves are
   *  always part of the printed flow once they contain text. */
  editMode?: boolean;
}

export const defaultModulePrintOptions: ModulePrintOptions = {
  paper: "a4",
  orientation: "portrait",
  margins: {
    top: PRINT_MARGIN_HALF_INCH_MM,
    right: PRINT_MARGIN_HALF_INCH_MM,
    bottom: PRINT_MARGIN_HALF_INCH_MM,
    left: PRINT_MARGIN_HALF_INCH_MM,
  },
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
  typeface: "sans",
  fontScale: "normal",
  spacing: SPACING_DEFAULT,
  footerStyle: "count",
  runningHeader: true,
  includeTitlePage: true,
  heroLayout: "page",
  coverTheme: "module",
  headerInset: 0,
  footerInset: 0,
  includeAnswerKey: true,
  includeNotes: true,
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  columns: 1,
  numberStyle: "dot",
  optionCase: "upper",
  answerLines: 2,
};

export const STORAGE_KEY_MODULE_PRINT = "knowly.module-print.v1";
const STORAGE_KEY_MODULE_PAGES = MODULE_PRINT_PAGES_PREFIX.slice(0, -1);

const DEFAULT_ACCENT = "#3b5bdb";

/**
 * Header/footer geometry — the shared keep-clear model from print-options,
 * identical to the course paper's values:
 * - the footer band is FOOTER_HEIGHT (20px) tall and sits on the bottom
 *   margin, so the lowest point content may reach is footerFloor(padBottom)
 *   above the sheet edge;
 * - content keeps FOOTER_KEEPCLEAR (25px) of air above the footer band AND
 *   the same 25px below the running header, so it never crowds either band.
 *
 * The module sheet keeps its in-flow header/footer bands (the course sheet
 * positions its header/footer absolutely), so the bottom reserve is the
 * larger of the two formulations: the margin + footer band + keep-clear,
 * or footerFloor — with the default 48px margins the first wins
 * (48 + 20 + 25 = 93px above the edge, vs footerFloor's 70px), and with a
 * tiny bottom margin footerFloor is the floor.
 */
export const MODULE_HEADER_BAND_PX = 28;
/** Footer band height — the shared FOOTER_HEIGHT. */
export const MODULE_FOOTER_BAND_PX = FOOTER_HEIGHT;
/** Air kept below the last line so nothing ever kisses the footer. */
export const MODULE_CONTENT_BOTTOM_CLEAR_PX = FOOTER_KEEPCLEAR;
/** Same air above the first line, so content never crowds the header. */
export const MODULE_CONTENT_TOP_CLEAR_PX = FOOTER_KEEPCLEAR;

/** Height of the flex-1 content area on a sheet, given the sheet and its
 *  margins — the same number the paginator budgets and the print stylesheet
 *  enforces as the content ceiling, so the three can never disagree. */
export function moduleContentHeight(
  sheetHeight: number,
  padTop: number,
  padBottom: number,
  headerInset = 0,
  footerInset = 0,
): number {
  const bottomReserve = Math.max(
    padBottom + MODULE_FOOTER_BAND_PX + MODULE_CONTENT_BOTTOM_CLEAR_PX,
    footerFloor(padBottom),
  );
  return Math.max(
    200,
    sheetHeight -
      padTop -
      bottomReserve -
      MODULE_HEADER_BAND_PX -
      MODULE_CONTENT_TOP_CLEAR_PX -
      headerInset -
      footerInset,
  );
}

/**
 * `color-mix(in srgb, <color> <pct>%, transparent)` precomputed to `rgba()`
 * for Chromium 109. Call sites pass the resolved hex accent (`accentHex`,
 * threaded from the paper root); a `var()` colour falls back to the raw
 * `color-mix()` string, which modern browsers still render.
 */
const withAlpha = (color: string, alphaPct: number) =>
  alphaCssColor(color, alphaPct) ?? `color-mix(in srgb, ${color} ${alphaPct}%, transparent)`;

/* --------------------------------------------------------------------- *
 * Cover palettes
 * --------------------------------------------------------------------- */

interface CoverTone {
  start: string;
  middle: string;
  deep: string;
  glow: string;
}

/**
 * Cover gradient for the title sheet (and the in-flow hero when the title page
 * is off). `"module"` keeps the module's own accent; any other id is one of
 * the built-in Knowly palettes. Light palettes get deepened so the white cover
 * ink keeps its contrast instead of printing pale-on-pale.
 */
function coverTone(moduleColor: string, themeId: string): CoverTone {
  const accent = moduleColor || DEFAULT_ACCENT;
  const theme = themeId === "module" ? undefined : getColorTheme(themeId);
  // Every mix is precomputed to hex for Chromium 109 (see `mix` in
  // cover-designs.tsx). `mixCssColors` falls back to the raw color-mix()
  // when an input is a var() — coverTone only ever receives hex here.
  const mix = (a: string, pct: number, b: string, pct2?: number) =>
    mixCssColors(a, pct, b, "oklab", pct2) ??
    `color-mix(in oklab, ${a} ${pct}%, ${b}${pct2 !== undefined ? ` ${pct2}%` : ""})`;
  if (!theme) {
    return {
      start: accent,
      middle: mix(accent, 52, "#0d131b"),
      deep: "#0d131b",
      glow: mix(accent, 78, "#ffffff", 24),
    };
  }
  const { primary, accent: themeAccent, background } = theme.colors;
  if (theme.mode === "dark") {
    return {
      start: primary,
      middle: mix(primary, 52, background),
      deep: background,
      glow: mix(themeAccent, 74, "#ffffff", 26),
    };
  }
  return {
    start: mix(primary, 78, "#10161f", 22),
    middle: mix(primary, 34, "#0d131b", 66),
    deep: mix(primary, 30, "#0d131b", 70),
    glow: mix(themeAccent, 62, "#ffffff", 38),
  };
}

/* --------------------------------------------------------------------- *
 * Markdown splitting
 * --------------------------------------------------------------------- */

interface Piece {
  text: string;
  blurb: boolean;
  kind: PieceKind;
}

type PieceKind = "para" | "list" | "quote" | "table" | "block";

function splitPieces(
  lines: string[],
  allowFence: boolean,
  allowMath: boolean,
): { pieces: Piece[]; fenceOpen: boolean; mathOpen: boolean } {
  const pieces: Piece[] = [];
  let current: string[] = [];
  let kind: PieceKind | null = null;
  let fence = false;
  let math = false;
  let orderCounter: number | null = null;

  const flush = () => {
    if (current.length) {
      const text = current.join("\n").trim();
      if (text) {
        const first = current[0].trim();
        pieces.push({
          text,
          blurb: first.startsWith("|") || first.startsWith("```") || first.startsWith("$$"),
          kind: kind ?? "para",
        });
      }
    }
    current = [];
    kind = null;
  };
  const start = (k: PieceKind, line: string) => {
    flush();
    kind = k;
    current.push(line);
  };

  for (const line of lines) {
    const t = line.trim();

    // fenced code: blank lines inside stay inside
    if (allowFence && t.startsWith("```")) {
      if (fence) {
        current.push(line);
        flush();
        fence = false;
      } else {
        start("block", line);
        fence = true;
      }
      orderCounter = null;
      continue;
    }
    if (fence) {
      current.push(line);
      continue;
    }

    // display math
    if (allowMath) {
      if (math) {
        current.push(line);
        if (t.endsWith("$$")) {
          flush();
          math = false;
        }
        continue;
      }
      if (t.startsWith("$$")) {
        orderCounter = null;
        if (t.endsWith("$$") && t.length > 4) {
          flush();
          pieces.push({ text: t, blurb: true, kind: "block" });
        } else {
          start("block", line);
          math = true;
        }
        continue;
      }
    }

    if (!t) {
      flush();
      continue;
    }

    // tables: consecutive rows stay one unbreakable blurb
    if (t.startsWith("|")) {
      if (kind !== "table") start("table", line);
      else current.push(line);
      orderCounter = null;
      continue;
    }

    // headings are their own piece
    if (/^#{1,6}\s/.test(line)) {
      flush();
      pieces.push({ text: t, blurb: false, kind: "para" });
      orderCounter = null;
      continue;
    }

    // list items (column zero) — each is its own breakable piece
    const ordered = /^(\d+)[.)]\s/.exec(line);
    if (ordered || /^[-*+]\s/.test(line)) {
      let out = line;
      if (ordered) {
        // keep numbering continuous even though items are split into units
        orderCounter = orderCounter === null ? Number(ordered[1]) : orderCounter + 1;
        out = line.replace(/^\d+/, String(orderCounter));
      } else {
        orderCounter = null;
      }
      start("list", out);
      continue;
    }

    // blockquote: consecutive "> " lines are one piece
    if (t.startsWith(">")) {
      if (kind !== "quote") start("quote", line);
      else current.push(line);
      orderCounter = null;
      continue;
    }

    // indented line: continuation of whatever is open
    if (!/^\S/.test(line)) {
      if (kind) current.push(line);
      else start("para", line);
      continue;
    }

    // plain column-zero text: hard-wrapped continuation of a paragraph,
    // list item or quote; otherwise a fresh paragraph
    if (kind === "para" || kind === "list" || kind === "quote") {
      current.push(line);
    } else {
      start("para", line);
      orderCounter = null;
    }
  }
  flush();
  return { pieces, fenceOpen: fence, mathOpen: math };
}

/**
 * Split markdown into page-breakable pieces so regular text fills pages to the
 * last line. Tables, code fences and display math stay glued and are tagged
 * `blurb` so the paginator gives them clearance. Unclosed ``` or $$ markers
 * are treated as plain text instead of swallowing the rest of the block.
 */
function chunkPieces(source: string): Piece[] {
  const lines = source.split(/\r?\n/);
  let result = splitPieces(lines, true, true);
  if (result.fenceOpen || result.mathOpen) {
    result = splitPieces(lines, !result.fenceOpen, !result.mathOpen);
  }
  const pieces = result.pieces.length
    ? result.pieces
    : [{ text: source.trim(), blurb: false, kind: "para" as PieceKind }];
  // a single table or code block taller than the page would otherwise be
  // clipped (and, before the content row clipped, paint over the footer):
  // chop the long ones into page-sized chunks
  return pieces.flatMap(expandOversizedPiece);
}

/** Long tables keep their header on every chunk; long code fences re-open. */
function expandOversizedPiece(piece: Piece): Piece[] {
  if (piece.text.startsWith("|")) return splitTablePiece(piece);
  if (piece.text.startsWith("```")) return splitCodePiece(piece);
  return [piece];
}

const TABLE_ROWS_PER_CHUNK = 10;
const CODE_LINES_PER_CHUNK = 38;
/** Rows a table needs before it is worth chunking (header plus a full run). */
const TABLE_SPLIT_THRESHOLD = 16;

function splitTablePiece(piece: Piece): Piece[] {
  const rows = piece.text.split("\n");
  const separator = rows[1] ?? "";
  const isTable = rows.length > 2 && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/.test(separator);
  if (!isTable || rows.length - 2 <= TABLE_SPLIT_THRESHOLD) return [piece];

  const header = rows.slice(0, 2);
  const body = rows.slice(2);
  const chunks: Piece[] = [];
  for (let start = 0; start < body.length; start += TABLE_ROWS_PER_CHUNK) {
    chunks.push({
      text: [...header, ...body.slice(start, start + TABLE_ROWS_PER_CHUNK)].join("\n"),
      blurb: true,
      kind: "table",
    });
  }
  return chunks;
}

function splitCodePiece(piece: Piece): Piece[] {
  const lines = piece.text.split("\n");
  const opening = lines[0];
  const hasCloser = lines.length > 2 && lines[lines.length - 1].trim().startsWith("```");
  const body = lines.slice(1, hasCloser ? -1 : undefined);
  if (body.length <= CODE_LINES_PER_CHUNK) return [piece];

  const chunks: Piece[] = [];
  for (let start = 0; start < body.length; start += CODE_LINES_PER_CHUNK) {
    chunks.push({
      text: [opening, ...body.slice(start, start + CODE_LINES_PER_CHUNK), "```"].join("\n"),
      blurb: true,
      kind: "block",
    });
  }
  return chunks;
}

/* --------------------------------------------------------------------- *
 * Content units
 * --------------------------------------------------------------------- */

type ModuleUnitData =
  | { kind: "hero"; height?: number }
  | { kind: "objectives"; items: string[] }
  | {
      kind: "markdown";
      text: string;
      suggestedHighlights?: string[];
      blurb?: boolean;
      list?: boolean;
      listStart?: boolean;
      pageBreak?: boolean;
    }
  | { kind: "callout"; block: CourseBlock; text?: string; first?: boolean }
  | { kind: "example"; block: CourseBlock; text?: string; first?: boolean }
  | { kind: "image"; block: CourseBlock }
  | { kind: "divider" }
  | { kind: "checkpoint"; questionId: string; number: number }
  | { kind: "activity"; block: CourseBlock; index: number }
  | { kind: "content-block"; block: CourseBlock }
  | { kind: "notes"; text: string; first?: boolean }
  | { kind: "answer-header" }
  | { kind: "answer-item"; number: number; questionId: string };

interface ModuleUnit {
  id: string;
  data: ModuleUnitData;
}

/**
 * Spacing above each unit between page content; the first unit on a page
 * drops it (see UnitSpace's `flush`).
 */
const UNIT_SPACE: Partial<Record<ModuleUnitData["kind"], number>> = {
  hero: 0,
  objectives: 14,
  markdown: 8,
  callout: 10,
  example: 10,
  image: 8,
  divider: 12,
  checkpoint: 14,
  activity: 10,
  "content-block": 12,
  notes: 16,
  "answer-header": 22,
  "answer-item": 6,
};

/**
 * Classic revamp rhythm: a touch more air before the big structural breaks,
 * so the paper reads like a textbook chapter. Scales with the density factor
 * like every other gap. Split continuations keep their tight rhythm.
 */
const CLASSIC_MODULE_SPACE_BUMP: Partial<Record<ModuleUnitData["kind"], number>> = {
  objectives: 2,
  checkpoint: 2,
  activity: 2,
  "answer-header": 8,
};

const unitSpacePad = (unit: ModuleUnit, factor = 1, theme?: ExamTheme) => {
  const data = unit.data;
  // list items are one unit each: inside a list the gap is the line rhythm,
  // while the first item keeps the normal paragraph gap from the prose above
  if (data.kind === "markdown" && data.list) return (data.listStart ? 8 : 2) * factor;
  // a split callout/example/notes continues on the same rhythm
  if (data.kind === "callout" || data.kind === "example") {
    return (data.first === false ? 3 : 10) * factor;
  }
  if (data.kind === "notes") return (data.first === false ? 4 : 16) * factor;
  const bump = isClassicTheme(theme) ? (CLASSIC_MODULE_SPACE_BUMP[data.kind] ?? 0) : 0;
  return ((UNIT_SPACE[data.kind] ?? 8) + bump) * factor;
};

const DIFFICULTY_LABEL = ["", "Intro", "Core", "Advanced"] as const;

const TONE_BG: Record<string, { border: string; bg: string; text: string; label: string }> = {
  // The border/bg values were oklch() with alpha; Chromium 109 needs
  // plain rgba() (inline styles never pass through Lightning CSS). Each
  // value is the oklch colour gamut-mapped to sRGB, e.g. info is
  // oklch(0.55 0.17 265) = rgb(63 105 211).
  info: {
    border: "rgba(63, 105, 211, 0.35)",
    bg: "rgba(63, 105, 211, 0.08)",
    text: "#3b5bdb",
    label: "Note",
  },
  tip: {
    border: "rgba(15, 160, 92, 0.4)",
    bg: "rgba(15, 160, 92, 0.1)",
    text: "#127a4a",
    label: "Tip",
  },
  warning: {
    border: "rgba(213, 131, 0, 0.45)",
    bg: "rgba(213, 131, 0, 0.11)",
    text: "#a05e0a",
    label: "Watch out",
  },
  definition: {
    border: "rgba(115, 102, 217, 0.4)",
    bg: "rgba(115, 102, 217, 0.1)",
    text: "#7048c8",
    label: "Key idea",
  },
  example: {
    border: "rgba(15, 160, 92, 0.4)",
    bg: "rgba(15, 160, 92, 0.1)",
    text: "#127a4a",
    label: "Example",
  },
};

function buildUnits(
  module: Module,
  options: ModulePrintOptions,
  extraPages: string[],
  heroHeight: number,
): ModuleUnit[] {
  const units: ModuleUnit[] = [];
  let uid = 0;
  const push = (data: ModuleUnitData) => {
    units.push({ id: `munit-${++uid}`, data });
  };

  // no title page: the small in-flow card. Compact: a taller in-flow hero
  // that shares page 1 with the lesson and fills about a third of it.
  if (!options.includeTitlePage) {
    push({ kind: "hero" });
  } else if ((options.heroLayout ?? "page") === "compact") {
    push({ kind: "hero", height: heroHeight });
  }
  if (module.objectives.length) push({ kind: "objectives", items: module.objectives });

  // number checkpoints in printed order
  let checkpointNumber = 0;
  const checkpointOrdering = new Map<string, number>();
  for (const block of module.blocks) {
    if (block.type === "checkpoint" && block.questionId) {
      checkpointNumber += 1;
      checkpointOrdering.set(block.questionId, checkpointNumber);
    }
  }
  // questions without a checkpoint block get appended at the end
  for (const question of module.questions) {
    if (!checkpointOrdering.has(question.id)) {
      checkpointNumber += 1;
      checkpointOrdering.set(question.id, checkpointNumber);
    }
  }

  let activityIndex = 0;
  for (const block of module.blocks) {
    switch (block.type) {
      case "markdown": {
        let previousKind: PieceKind | null = null;
        for (const piece of chunkPieces(block.markdown ?? "")) {
          push({
            kind: "markdown",
            text: piece.text,
            suggestedHighlights: block.highlightedText,
            blurb: piece.blurb,
            list: piece.kind === "list",
            listStart: piece.kind === "list" && previousKind !== "list",
          });
          previousKind = piece.kind;
        }
        break;
      }
      case "callout": {
        chunkPieces(block.markdown ?? "").forEach((piece, index) => {
          push({ kind: "callout", block, text: piece.text, first: index === 0 });
        });
        break;
      }
      case "example": {
        chunkPieces(block.markdown ?? "").forEach((piece, index) => {
          push({ kind: "example", block, text: piece.text, first: index === 0 });
        });
        break;
      }
      case "image":
        push({ kind: "image", block });
        break;
      case "divider":
        push({ kind: "divider" });
        break;
      case "checkpoint":
        if (block.questionId)
          push({
            kind: "checkpoint",
            questionId: block.questionId,
            number: checkpointOrdering.get(block.questionId) ?? 0,
          });
        break;
      case "activity":
        activityIndex += 1;
        push({ kind: "activity", block, index: activityIndex });
        break;
      default:
        // text/graphic content blocks print in revealed form; oversized
        // ones split into continuation units so pagination never clips
        if (isContentBlockType(block.type))
          for (const part of splitContentBlockForPrint(block))
            push({ kind: "content-block", block: part });
        break;
    }
  }

  if (options.includeNotes && module.notes?.trim()) {
    chunkPieces(module.notes).forEach((piece, index) => {
      push({ kind: "notes", text: piece.text, first: index === 0 });
    });
  }

  if (options.includeAnswerKey && module.questions.length) {
    push({ kind: "answer-header" });
    for (const question of module.questions) {
      push({
        kind: "answer-item",
        number: checkpointOrdering.get(question.id) ?? 0,
        questionId: question.id,
      });
    }
  }

  // user-typed pages: each starts on a fresh sheet and is paginated like
  // everything else, so long text never gets clipped
  for (const text of extraPages) {
    if (!text.trim()) continue;
    push({ kind: "markdown", text: "", blurb: false, pageBreak: true });
    let previousKind: PieceKind | null = null;
    for (const piece of chunkPieces(text)) {
      push({
        kind: "markdown",
        text: piece.text,
        blurb: piece.blurb,
        list: piece.kind === "list",
        listStart: piece.kind === "list" && previousKind !== "list",
      });
      previousKind = piece.kind;
    }
  }

  return units;
}

const samePages = (a: ModuleUnit[][], b: ModuleUnit[][]) =>
  a.length === b.length &&
  a.every((page, i) => page.length === b[i].length && page.every((u, j) => u === b[i][j]));

/* --------------------------------------------------------------------- *
 * Two-column fragmentation headroom (module print audit, Dec 2026).
 *
 * Root cause, verified in the code: the paginator measures every unit in a
 * hidden flow one column wide and budgets exactly `contentHeight * 2` of
 * flow per two-column sheet — zero slack — while the rendered sheet is a
 * balanced CSS multicol flow whose break rules force waste:
 *  - headings carry `break-after: avoid` (print stylesheet), so a heading
 *    whose following unit does not fit in the column moves wholesale to
 *    the next column, leaving the rest of the first column empty;
 *  - figures carry `break-inside: avoid`;
 *  - `pre` (overflow-auto) and the table wrapper (overflow-x-auto) are
 *    monolithic scroll containers: they cannot split across columns, so
 *    one that straddles the balance point lands whole in one column and
 *    leaves a gap in the other.
 * The tallest column then exceeds `contentHeight` and the excess is cut
 * off by `.paper-content`'s `max-height: contentHeight; overflow: hidden`
 * hard ceiling — "cuts off chunks". The ceiling itself is the PR #50
 * footer-overflow fix and stays: it clips, never overprints the footer.
 *
 * The waste one forced move can leave behind is bounded by the height of
 * the unbreakable unit that moved, so the paginator reserves exactly that
 * (floored at 5% of a column so plain-prose pages still keep slack for a
 * heading hop, capped at 20% so one giant table chunk cannot starve a
 * page). Single-column pages budget exactly and are untouched.
 *
 * The heading-orphan rule deliberately stays page-boundary-only: the
 * paginator outputs pages, not column assignments, so it cannot express
 * "this heading moves to column 2 of the same page" — the browser already
 * does that move via `break-after: avoid`, and the headroom above pays for
 * the gap it leaves. Extending the JS rule to column boundaries would
 * instead break the page early and waste a whole column.
 * --------------------------------------------------------------------- */

/** Fragmentation reserve (px) held back from a two-column sheet's budget. */
export function columnFragmentHeadroom(contentHeight: number, largestUnbreakable: number): number {
  if (contentHeight <= 0) return 0;
  const floor = Math.round(contentHeight * 0.05);
  const cap = Math.round(contentHeight * 0.2);
  return Math.min(cap, Math.max(floor, Math.round(largestUnbreakable)));
}

export interface ModulePaginateArgs {
  units: ModuleUnit[];
  /** Measured box heights (leading pad included), parallel to `units`. */
  heights: readonly number[];
  contentHeight: number;
  /** Sheet flow budget: `contentHeight` (1 col) or `contentHeight * 2`. */
  flowHeight: number;
  columns: PaperColumns;
  theme?: ExamTheme;
}

/** Pure paginator: the same loop the measure effect runs, without the DOM. */
export function paginateModuleUnits({
  units,
  heights,
  contentHeight,
  flowHeight,
  columns,
  theme,
}: ModulePaginateArgs): ModuleUnit[][] {
  const built: ModuleUnit[][] = [];
  // when a blurb would sit tighter than this above the page floor, it
  // moves to the next page instead of being forced to fit
  const clearance = Math.round(contentHeight * 0.075);
  const blurbish = (unit: ModuleUnit) => {
    const data = unit.data;
    if (data.kind === "markdown") return data.blurb === true;
    // split bodies flow like regular text; only the opening card keeps the
    // whole-blurb bottom clearance
    if (data.kind === "callout" || data.kind === "example" || data.kind === "notes") {
      return data.first !== false;
    }
    return ["image", "objectives", "checkpoint", "activity"].includes(data.kind);
  };
  const isHeading = (unit: ModuleUnit) =>
    unit.data.kind === "markdown" && /^#{1,6}\s/.test(unit.data.text);
  // two-column pages budget less than the full flow: see columnFragmentHeadroom
  const largestUnbreakable = units.reduce(
    (max, unit, index) => (blurbish(unit) ? Math.max(max, heights[index] ?? 0) : max),
    0,
  );
  const budget =
    flowHeight - (columns === 2 ? columnFragmentHeadroom(contentHeight, largestUnbreakable) : 0);
  let current: ModuleUnit[] = [];
  let cursor = 0;
  for (const [index, unit] of units.entries()) {
    const boxHeight = heights[index] ?? 0;
    const pad = unitSpacePad(unit, 1, theme);
    const contentOnly = Math.max(0, boxHeight - pad);
    const reserve = blurbish(unit) ? clearance : 0;
    const forced =
      unit.data.kind === "answer-header" ||
      (unit.data.kind === "markdown" && unit.data.pageBreak === true);
    // exactly what this unit adds to the page it lands on: the first unit
    // on a page drops its leading gap, every later one keeps it.
    const take = current.length === 0 ? contentOnly : boxHeight;
    // never leave a heading stranded at the page floor: if what follows
    // would not fit beside it, the heading moves to the next page too
    const next = units[index + 1];
    const orphan =
      current.length > 0 &&
      isHeading(unit) &&
      next !== undefined &&
      cursor + take + (heights[index + 1] ?? 0) + (blurbish(next) ? clearance : 0) > budget;
    if (current.length > 0 && (forced || orphan || cursor + take + reserve > budget)) {
      built.push(current);
      current = [];
      cursor = 0;
    }
    current.push(unit);
    cursor += current.length === 1 ? contentOnly : boxHeight;
  }
  if (current.length > 0) built.push(current);
  return built;
}

/**
 * Answer-key page partition: the leading `answer-header` unit(s) render
 * full-width above the columns; everything else renders inside them. The
 * header is measured at column width by the paginator but renders at full
 * width — wider, so shorter — which is conservative (the page ends up with
 * slightly more room than budgeted); that is intentional, not a bug.
 */
export function partitionAnswerKeyUnits(pageUnits: ModuleUnit[]): {
  header: ModuleUnit[];
  rest: ModuleUnit[];
} {
  let split = 0;
  while (split < pageUnits.length && pageUnits[split].data.kind === "answer-header") {
    split += 1;
  }
  return { header: pageUnits.slice(0, split), rest: pageUnits.slice(split) };
}

function parseExtraPages(raw: string | null): string[] {
  if (raw) {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((p) => typeof p === "string") && parsed.length) {
      return parsed as string[];
    }
  }
  return [""];
}

const hasTypedPage = (pages: string[]) => pages.some((p) => p.trim());

/** Stored typed pages from the storage layer (IndexedDB). */
export async function loadExtraPages(key: string): Promise<string[]> {
  try {
    const storage = await import("@/lib/storage");
    return parseExtraPages(await storage.getItem(key));
  } catch {
    /* storage unavailable or corrupt — start empty */
    return [""];
  }
}

// Sync version for useState initializer. Exported for the round-trip tests.
export function loadModuleExtraPagesSync(key: string): string[] {
  try {
    return parseExtraPages(window.localStorage.getItem(key));
  } catch {
    /* storage unavailable or corrupt — start empty */
    return [""];
  }
}

/**
 * Persist typed extra pages. The localStorage mirror is what the sync
 * load reads on the next mount — the storage layer writes IndexedDB,
 * which a sync load cannot see — so without it typed pages vanished
 * on reload and the mount-time persist then deleted the IndexedDB
 * copy too. Blank pages remove the key from both stores.
 * Exported for the round-trip tests.
 */
export async function persistModuleExtraPages(key: string, pages: string[]): Promise<void> {
  const blank = !hasTypedPage(pages);
  try {
    if (blank) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(pages));
  } catch {
    /* ignore quota / privacy-mode errors */
  }
  try {
    const storage = await import("@/lib/storage");
    if (blank) await storage.removeItem(key);
    else await storage.setItem(key, JSON.stringify(pages));
    notifyCloudLocalContentChanged();
  } catch {
    /* ignore quota / privacy-mode errors */
  }
}

/**
 * One-time rescue for pages typed before the localStorage mirror
 * existed: they live only in IndexedDB, invisible to the sync load.
 * Returns the stored pages when the sync load came back blank and
 * IndexedDB holds typed text; null when there is nothing to rescue.
 * The component gates its persist effect until this settles, so a
 * blank mount can never delete the stored copy before it is read.
 * Exported for the round-trip tests.
 */
export async function loadModuleExtraPagesForHydration(key: string): Promise<string[] | null> {
  if (hasTypedPage(loadModuleExtraPagesSync(key))) return null;
  const stored = await loadExtraPages(key);
  return hasTypedPage(stored) ? stored : null;
}

/**
 * Adopt rescued pages only if the user has not typed anything in the
 * meantime; text typed while hydration was in flight always wins.
 * Exported for the round-trip tests.
 */
export function adoptHydratedExtraPages(current: string[], rescued: string[]): string[] {
  return hasTypedPage(current) ? current : rescued;
}

/* --------------------------------------------------------------------- *
 * ModulePaper — measured paginator + preview + print stylesheet.
 * --------------------------------------------------------------------- */

export function ModulePaper({
  module,
  decks,
  options,
}: {
  module: Module;
  decks: Deck[];
  options: ModulePrintOptions;
}) {
  const dims = useMemo(
    () => getPaperDims(options.paper, options.orientation, options.customPaper),
    [options.paper, options.orientation, options.customPaper],
  );
  // Item 2 — the margins used to be a hardcoded 0.5in on every side; they
  // are now the saved per-side setting (12.7mm each side is the old fixed
  // margin, so a module printed before this change prints identically).
  const pads = printMarginsToPx(
    resolvePrintMargins(options.margins, undefined, PRINT_MARGIN_HALF_INCH_MM),
  );
  const padLeft = pads.left;
  const padRight = pads.right;
  const padTop = pads.top;
  const padBottom = pads.bottom;
  const contentWidth = Math.max(200, dims.width - padLeft - padRight);
  // header/footer can be nudged either way from their margin; the content area
  // gives up exactly that much room so the bands never overlap the flow. The
  // clamp keeps both bands on the sheet at extreme values or small papers.
  const headerInset = Math.max(
    4 - padTop,
    Math.round((options.headerInset ?? 0) * dims.height * 0.01),
  );
  const footerInset = Math.max(
    4 - padBottom,
    Math.round((options.footerInset ?? 0) * dims.height * 0.01),
  );
  // header and footer are fixed bands inside the padding, always reserved, so
  // this is exactly the height of the flex-1 content area on every page.
  // The top/bottom keep-clear (25px each) is part of it: content starts a
  // full keep-clear below the header band and ends a keep-clear above the
  // footer band, and the print stylesheet clips at this same height.
  const contentHeight = moduleContentHeight(
    dims.height,
    padTop,
    padBottom,
    headerInset,
    footerInset,
  );
  // Two columns: measure each unit at one column's width, and a sheet holds
  // two columns' worth of flow. The title page is unaffected.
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
  const skin = paperThemeVars(options.theme, options.palette, module.color || DEFAULT_ACCENT);

  /* White paper, but the module colour may arrive as a pale theme token
     (`var(--deck-1)`); deepen it only when it would be illegible.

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

  const pagesKey = `${STORAGE_KEY_MODULE_PAGES}.${module.id}`;
  const [editPages, setEditPages] = useState<string[]>(() => loadModuleExtraPagesSync(pagesKey));
  const [activeTextareaIndex, setActiveTextareaIndex] = useState<number>(0);
  const deferredEditPages = useDeferredValue(editPages);

  // reload when switching modules
  const loadedKey = useRef(pagesKey);
  useEffect(() => {
    if (loadedKey.current !== pagesKey) {
      loadedKey.current = pagesKey;
      setEditPages(loadModuleExtraPagesSync(pagesKey));
      setActiveTextareaIndex(0);
    }
  }, [pagesKey]);

  // Rescue pages typed before the localStorage mirror existed (they
  // live only in IndexedDB). The persist effect below stays gated
  // until hydration settles for this key, so a blank mount — or a
  // module switch — can never delete the stored copy before it has
  // been read.
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const rescued = await loadModuleExtraPagesForHydration(pagesKey);
      if (cancelled) return;
      if (rescued) {
        setEditPages((current) => adoptHydratedExtraPages(current, rescued));
      }
      setHydratedKey(pagesKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [pagesKey]);

  // persist typed pages so a remount or option change never loses them
  useEffect(() => {
    if (loadedKey.current !== pagesKey) return;
    if (hydratedKey !== pagesKey) return;
    void persistModuleExtraPages(pagesKey, editPages);
  }, [editPages, pagesKey, hydratedKey]);

  const units = useMemo(
    () => buildUnits(module, options, deferredEditPages, Math.round(contentHeight / 3)),
    [module, options, deferredEditPages, contentHeight],
  );

  const measureRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  // Item 150: measured heights cached by unit id + content hash +
  // measure params, so dragging density/paper options re-measures
  // only units whose content actually changed.
  const measureCacheRef = useRef<PrintMeasureCache | null>(null);
  const [pages, setPages] = useState<ModuleUnit[][] | null>(null);
  const [stageWidth, setStageWidth] = useState<number | null>(null);

  /* paginate by measuring the hidden flow (reads the DOM, writes only `pages`) */
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      const host = measureRef.current;
      if (!host || cancelled) return;
      const slots = Array.from(host.children) as HTMLElement[];
      if (!slots.length) {
        setPages((prev) => (prev && prev.length === 0 ? prev : []));
        return;
      }
      // Item 150: only cache misses read the DOM — see course-paper.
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
          measureCacheKey(unit.id, hashContent(JSON.stringify(unit.data)), params),
        ),
        cache,
        (slot) => (slot as HTMLElement).getBoundingClientRect().height,
      );
      const built = paginateModuleUnits({
        units,
        heights,
        contentHeight,
        flowHeight,
        columns,
        theme: options.theme,
      });
      // skip no-op updates so observer callbacks don't re-render every page
      setPages((prev) => (prev && samePages(prev, built) ? prev : built));
    };

    run();
    // fonts: a failure in run() itself must not be swallowed
    document.fonts?.ready.then(run, () => undefined);
    // images: wait for them so the first measurement is the real one
    const urls = units.flatMap((u) => {
      if (u.data.kind === "image") return u.data.block.url ? [u.data.block.url] : [];
      // Inline markdown images too: measuring before they load caches a
      // too-short height and clips the printed page.
      if (u.data.kind === "markdown" || u.data.kind === "notes")
        return markdownImageUrls(u.data.text);
      if (u.data.kind === "callout" || u.data.kind === "example")
        return markdownImageUrls(u.data.text ?? u.data.block.markdown ?? "");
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
    // late typesetting (KaTeX, fonts) resizes the hidden flow after the first
    // pass; re-paginate whenever it changes
    const flow = measureRef.current;
    let observer: ResizeObserver | null = null;
    if (flow && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => run());
      observer.observe(flow);
    }
    return () => {
      cancelled = true;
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
  // only a full hero is its own sheet; a compact hero is part of page 1
  const titlePage = options.includeTitlePage && (options.heroLayout ?? "page") === "page";
  // the title page counts as page 1; typed pages are part of `pages`, so the
  // total is identical with edit mode on or off
  const totalPages = (pages?.length ?? 0) + (titlePage ? 1 : 0);
  const footerPageText = (page: number) => {
    if (options.footerStyle === "of") return `Page ${page} of ${totalPages}`;
    if (options.footerStyle === "plain") return String(page);
    return `${page} / ${totalPages}`;
  };

  const padding = { padLeft, padRight, padTop, padBottom };
  const accent = "var(--exam-accent)";
  const documentStyle = documentThemeStyle(skin.theme.id, "paper", paperAccent ?? skin.accent);

  const focusTextarea = (index: number) =>
    requestAnimationFrame(() => document.getElementById(`edit-textarea-${index}`)?.focus());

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
      <style>{modulePrintStylesheet(dims, contentHeight)}</style>
      {/* hidden measuring flow. In two-column mode it is one column wide,
          so measured heights match the columns. It also carries
          measure-two-col in that mode, so the same overflow containment
          the columns get (wrap long words, cap images/tables) applies
          while measuring — otherwise a unit that wraps in the column
          would measure shorter than it renders. */}{" "}
      <div
        ref={measureRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute -left-[9999px] top-0",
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
          <UnitSpace
            key={unit.id}
            unit={unit}
            module={module}
            decks={decks}
            coverTheme={options.coverTheme}
            theme={options.theme}
            accentHex={paperAccent ?? skin.accent}
            spacingFactor={spacingFactor}
            friendly={options.printStyle === "friendly"}
            numberStyle={options.numberStyle ?? "dot"}
            optionCase={options.optionCase ?? "upper"}
            answerLines={normalizeAnswerLines(options.answerLines)}
          />
        ))}
      </div>
      {/* paper stage */}
      <div ref={stageRef} className="paper-flow flex w-full flex-col items-center gap-7">
        {!pages &&
          Array.from({ length: 2 }).map((_, skeletonIndex) => (
            <ModuleSheet
              key={`skeleton-${skeletonIndex}`}
              dims={dims}
              scale={scale}
              padding={padding}
              fontSize={fontPx}
              fontFamily={fontFamily}
              lineHeight={lineHeight}
              headerInset={headerInset}
              footerInset={footerInset}
            >
              <div className="grid h-full place-items-center rounded-lg text-muted-foreground">
                Preparing print preview…
              </div>
            </ModuleSheet>
          ))}

        {titlePage && (
          <ModuleSheet key="title-page" dims={dims} scale={scale} padding={padding} fullBleed>
            <TitlePageBody
              module={module}
              padX={Math.min(padLeft, padRight)}
              accent={accent}
              accentHex={paperAccent ?? skin.accent}
              coverTheme={options.coverTheme}
              theme={options.theme}
              friendly={options.printStyle === "friendly"}
            />
          </ModuleSheet>
        )}

        {pages?.map((pageUnits, pageIndex) => (
          <ModuleSheet
            key={`page-${pageIndex}`}
            dims={dims}
            scale={scale}
            padding={padding}
            fontSize={fontPx}
            fontFamily={fontFamily}
            lineHeight={lineHeight}
            headerInset={headerInset}
            footerInset={footerInset}
            // no running header over the in-flow hero when there is no title page
            headerText={options.runningHeader && (titlePage || pageIndex > 0) ? module.title : null}
            footer={{
              left: module.title,
              text:
                options.footerStyle === "none"
                  ? null
                  : footerPageText(pageIndex + (titlePage ? 2 : 1)),
              // classic revamp: hairline above the footer on content pages
              rule: isClassicTheme(options.theme),
            }}
          >
            <ModulePageBody
              pageUnits={pageUnits}
              module={module}
              decks={decks}
              options={options}
              accentHex={paperAccent ?? skin.accent}
              spacingFactor={spacingFactor}
            />
          </ModuleSheet>
        ))}

        {options.editMode && (
          <div className="edit-panel w-full space-y-3">
            <div className="flex flex-wrap items-center gap-2 pb-2">
              <span className="text-[0.72em] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Your pages
              </span>
              <span className="text-[11px] text-muted-foreground">
                Each box starts a new sheet; more text continues on additional sheets. Enter starts
                a new page at the cursor; Shift+Enter inserts a line break.
              </span>
              <button
                type="button"
                className="ml-auto rounded-md border border-border bg-surface-2/60 px-3 py-1 text-xs text-foreground/70 hover:border-primary/40"
                onClick={() => {
                  const target = editPages.length;
                  setEditPages((prev) => [...prev, ""]);
                  setActiveTextareaIndex(target);
                  focusTextarea(target);
                }}
              >
                + Add page
              </button>
            </div>
            {editPages.map((text, i) => (
              <div key={i} className="edit-page-group flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`edit-textarea-${i}`}
                    className="text-[0.68em] font-medium text-muted-foreground"
                  >
                    Your page {i + 1}
                  </label>
                  {editPages.length > 1 && (
                    <button
                      type="button"
                      className="text-[11px] text-muted-foreground hover:text-foreground/80"
                      onClick={() => {
                        const target = Math.max(0, Math.min(i, editPages.length - 2));
                        setEditPages((prev) => prev.filter((_, idx) => idx !== i));
                        setActiveTextareaIndex(target);
                        focusTextarea(target);
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <textarea
                  id={`edit-textarea-${i}`}
                  aria-label={`Your page ${i + 1} (markdown)`}
                  className={cn(
                    "edit-textarea w-full resize-y rounded-md border bg-surface-2/70 px-3 py-2 text-sm leading-relaxed text-foreground outline-none transition-colors",
                    i === activeTextareaIndex
                      ? "border-primary/60 bg-surface-2 focus:border-primary/60"
                      : "border-border hover:border-border/80",
                  )}
                  style={{ fontFamily, fontSize: 13, lineHeight: 1.6 }}
                  value={text}
                  onFocus={() => setActiveTextareaIndex(i)}
                  onChange={(e) =>
                    setEditPages((prev) => {
                      const next = [...prev];
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      const val = e.currentTarget.value;
                      const caret = e.currentTarget.selectionStart;
                      const before = val.slice(0, caret);
                      const after = val.slice(e.currentTarget.selectionEnd);
                      setEditPages((prev) => {
                        const next = [...prev];
                        next[i] = before;
                        next.splice(i + 1, 0, after);
                        return next;
                      });
                      setActiveTextareaIndex(i + 1);
                      focusTextarea(i + 1);
                    }
                  }}
                  placeholder={"Type your markdown here — LaTeX: $E=mc^2$ or $$...$$"}
                  rows={3}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * One paginated sheet's body.
 *
 * Single column: the units render in order, unchanged. Two columns: the
 * units flow inside `.paper-columns` — except the answer key page, whose
 * leading `answer-header` unit(s) render full-width ABOVE the columns and
 * only the `answer-item`s flow in two columns. That is the default for the
 * answer key whether the main content `columns` option is 1 or 2 (with
 * columns=1 the whole page is already one column, so nothing changes).
 * The header is always first on its page: the paginator forces a page break
 * on every `answer-header` (see paginateModuleUnits).
 *
 * The first unit of each rendered group drops its leading gap (`flush`):
 * the paginator already budgets the page that way for its first unit, so
 * the column group's flush only ever leaves more room than budgeted.
 */
export function ModulePageBody({
  pageUnits,
  module,
  decks,
  options,
  accentHex,
  spacingFactor,
}: {
  pageUnits: ModuleUnit[];
  module: Module;
  decks: Deck[];
  options: ModulePrintOptions;
  /**
   * Resolved hex accent (paperAccent ?? skin.accent) for the Chromium 109
   * precomputed color-mix() values. Optional so tests can render the body
   * without a live paper probe; falls back to the module colour.
   */
  accentHex?: string;
  spacingFactor: number;
}) {
  const columns = normalizePrintColumns(options.columns);
  const renderUnit = (unit: ModuleUnit, flush: boolean) => (
    <UnitSpace
      key={unit.id}
      unit={unit}
      module={module}
      decks={decks}
      coverTheme={options.coverTheme}
      theme={options.theme}
      accentHex={accentHex ?? module.color ?? DEFAULT_ACCENT}
      flush={flush}
      spacingFactor={spacingFactor}
      friendly={options.printStyle === "friendly"}
      numberStyle={options.numberStyle ?? "dot"}
      optionCase={options.optionCase ?? "upper"}
      answerLines={normalizeAnswerLines(options.answerLines)}
    />
  );
  const columnsDiv = (units: ModuleUnit[]) => (
    <div className="paper-columns" style={{ columnCount: 2, columnGap: PAPER_COLUMN_GAP_PX }}>
      {units.map((unit, index) => renderUnit(unit, index === 0))}
    </div>
  );
  if (columns === 2) {
    const { header, rest } = partitionAnswerKeyUnits(pageUnits);
    if (header.length > 0) {
      return (
        <>
          {header.map((unit, index) => renderUnit(unit, index === 0))}
          {columnsDiv(rest)}
        </>
      );
    }
    return columnsDiv(pageUnits);
  }
  return <>{pageUnits.map((unit, index) => renderUnit(unit, index === 0))}</>;
}

function UnitSpace({
  unit,
  module,
  decks,
  coverTheme,
  theme,
  accentHex,
  flush,
  spacingFactor,
  friendly,
  numberStyle,
  optionCase,
  answerLines,
}: {
  unit: ModuleUnit;
  module: Module;
  decks: Deck[];
  coverTheme?: string;
  /** paper theme, so the in-flow hero matches the cover */
  theme?: ExamTheme;
  /**
   * Resolved hex accent (paperAccent ?? skin.accent): the value --exam-accent
   * is set from, for precomputing color-mix() calls Chromium 109 cannot
   * evaluate. UnitView keeps the var() form for direct styles.
   */
  accentHex: string;
  /** first unit on a page: the inter-unit spacing above is dropped */
  flush?: boolean;
  /** density factor (0.6–1.5) the inter-unit gap scales by */
  spacingFactor?: number;
  /** friendly (ink-saving) mode: the in-flow hero resets like the cover */
  friendly?: boolean;
  /** exam-style question numbering ("1." / "Q1." / "(1)") */
  numberStyle: ExamOptions["numberStyle"];
  /** exam-style option letters (upper "A." / lower "a.") */
  optionCase: ExamOptions["optionCase"];
  /** ruled lines after open questions */
  answerLines: number;
}) {
  // flow-root contains children's margins so the measured height is the real one.
  // min-width: 0 + break-word keeps wide content (long URLs/words, tables,
  // code) inside its own column in two-column mode instead of painting
  // across the column gap into the next column. (No overflow: hidden here:
  // that would make every unit monolithic in fragmentation and starve the
  // columns — the print stylesheet constrains tables/cells instead.)
  return (
    <div
      style={{
        paddingTop: flush ? 0 : unitSpacePad(unit, spacingFactor ?? 1, theme),
        display: "flow-root",
        minWidth: 0,
        overflowWrap: "break-word",
      }}
    >
      <UnitView
        unit={unit}
        module={module}
        decks={decks}
        coverTheme={coverTheme}
        theme={theme}
        accentHex={accentHex}
        friendly={friendly}
        numberStyle={numberStyle}
        optionCase={optionCase}
        answerLines={answerLines}
      />
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Unit renderers — the colorful part
 * --------------------------------------------------------------------- */

function UnitView({
  unit,
  module,
  decks,
  coverTheme,
  theme,
  accentHex,
  friendly,
  numberStyle,
  optionCase,
  answerLines,
}: {
  unit: ModuleUnit;
  module: Module;
  decks: Deck[];
  coverTheme?: string;
  theme?: ExamTheme;
  /** Resolved hex accent — see UnitSpace. */
  accentHex: string;
  /** friendly (ink-saving) mode: the in-flow hero resets like the cover */
  friendly?: boolean;
  numberStyle: ExamOptions["numberStyle"];
  optionCase: ExamOptions["optionCase"];
  answerLines: number;
}) {
  const data = unit.data;
  const accent = "var(--exam-accent)";
  // Precomputed from the hex accent for Chromium 109; a var() accent on
  // first paint (before the paperAccent probe resolves) falls back to the
  // raw color-mix(), which modern browsers still render.
  const accentInk =
    mixCssColors(accentHex, 78, "#171c26", "oklab") ??
    `color-mix(in oklab, ${accent} 78%, #171c26 22%)`;

  switch (data.kind) {
    case "hero": {
      // the in-flow hero wears the same design as the cover
      const heroDesign = coverDesign(
        theme ?? "classic",
        coverTone(accentHex, coverTheme ?? "module").start,
        friendly,
      );
      // `height` marks the compact hero and caps it at about a third of the
      // page; the block sizes itself to its copy so a short hero stays short
      const compact = typeof data.height === "number";
      return (
        <div
          className={cn(
            "module-hero relative overflow-hidden rounded-2xl",
            compact ? "flex flex-col px-8 pb-6 pt-7" : "px-6 pb-5 pt-6",
          )}
          style={{
            ...coverVars(heroDesign),
            ...(compact ? { maxHeight: data.height } : null),
          }}
        >
          {/* every paper theme keeps its ornament in the compact hero too */}
          {compact && (
            <CoverOrnament theme={theme} padX={32} accent={accent} design={heroDesign} compact />
          )}
          {/* faint oversized emoji ornament, top-right */}
          <span
            aria-hidden
            className="pointer-events-none absolute -right-3 -top-4 select-none text-[4.6em] leading-none opacity-[0.13]"
          >
            {module.emoji || "📘"}
          </span>

          <div className="relative flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-xl border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] text-2xl">
              {module.emoji || "📘"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3 text-[0.66em] font-semibold uppercase tracking-[0.32em] text-[color:var(--cover-muted)]">
                <span className="min-w-0 truncate">Knowly module · {module.subject}</span>
                <span className="shrink-0 tracking-[0.26em]">KNOWLY</span>
              </p>
              <h1
                className={cn(
                  "mt-1.5 font-bold leading-[1.18] tracking-tight text-[color:var(--cover-ink)]",
                  compact ? "line-clamp-3 text-[2.1em]" : "text-[1.68em]",
                )}
              >
                {module.title}
              </h1>
            </div>
          </div>

          <div aria-hidden className="relative mt-4 flex items-center gap-2">
            <span className="h-px w-7 bg-[color:var(--cover-line)]" />
            <span className="size-1.5 rotate-45 rounded-[0.1em] bg-[color:var(--cover-ink)]" />
            <span className="h-px w-4 bg-[color:var(--cover-line)]" />
          </div>
          <div className="relative mt-3 flex flex-wrap items-center gap-1.5">
            {[
              `${module.estimatedMinutes} min`,
              DIFFICULTY_LABEL[module.difficulty],
              module.questions.length ? `${module.questions.length} checkpoints` : null,
            ]
              .filter(Boolean)
              .map((chip, index) => (
                <span
                  key={index}
                  className="rounded-full border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] px-2.5 py-1 text-[0.7em] font-semibold uppercase tracking-[0.12em] text-[color:var(--cover-ink)]"
                >
                  {chip}
                </span>
              ))}
          </div>
        </div>
      );
    }
    case "objectives":
      return (
        <div
          className="rounded-xl px-4 py-3.5"
          style={{ borderLeft: `3px solid ${accent}`, background: withAlpha(accentHex, 5) }}
        >
          <p
            className="text-[0.74em] font-bold uppercase tracking-[0.2em]"
            style={{ color: accentInk }}
          >
            What you'll learn
          </p>
          <ul className="mt-[calc(0.625rem*var(--paper-gap,1))] space-y-[calc(0.45em*var(--paper-gap,1))] pl-[1.1em]">
            {data.items.map((objective) => (
              <li key={objective} className="flex gap-2.5">
                <span
                  aria-hidden
                  className="mt-[0.52em] size-1.5 shrink-0 rotate-45 rounded-[0.08em]"
                  style={{ background: accent }}
                />
                <span className="min-w-0 text-pretty">{objective}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    case "markdown":
      return (
        <ModuleMarkdownText
          variant="paper"
          accent={accentHex}
          theme={theme ?? "classic"}
          markdown={data.text}
          suggestedHighlights={data.suggestedHighlights}
          className={
            data.list
              ? "[&_ul]:my-0 [&_ol]:my-0 [&_li]:my-[0.12em] [&_li>ul]:mt-[0.15em] [&_li>ol]:mt-[0.15em]"
              : undefined
          }
        />
      );
    case "callout": {
      const tone = TONE_BG[data.block.tone ?? "info"] ?? TONE_BG.info;
      const body = data.text ?? data.block.markdown ?? "";
      if (data.first === false) {
        // continuation of a callout split across pages: keep the colored rule,
        // drop the card chrome and the repeated label
        return (
          <div
            className="document-reading-callout pl-3.5"
            style={{ borderLeft: `3px solid ${tone.border}` }}
          >
            <ModuleMarkdownText
              variant="paper"
              accent={accentHex}
              theme={theme ?? "classic"}
              markdown={body}
              suggestedHighlights={data.block.highlightedText}
            />
          </div>
        );
      }
      return (
        <div
          className="document-reading-callout rounded-xl px-4 py-3.5"
          style={{ borderLeft: `3px solid ${tone.border}`, background: tone.bg }}
        >
          <p
            className="text-[0.74em] font-bold uppercase tracking-[0.18em]"
            style={{ color: tone.text }}
          >
            {data.block.title || tone.label}
          </p>
          <div className="mt-1">
            <ModuleMarkdownText
              variant="paper"
              accent={accentHex}
              theme={theme ?? "classic"}
              markdown={body}
              suggestedHighlights={data.block.highlightedText}
            />
          </div>
        </div>
      );
    }
    case "example": {
      const tone = TONE_BG.example;
      const body = data.text ?? data.block.markdown ?? "";
      if (data.first === false) {
        return (
          <div
            className="document-reading-callout pl-3.5"
            style={{ borderLeft: `3px solid ${tone.border}` }}
          >
            <ModuleMarkdownText
              variant="paper"
              accent={accentHex}
              theme={theme ?? "classic"}
              markdown={body}
              suggestedHighlights={data.block.highlightedText}
            />
          </div>
        );
      }
      return (
        <div
          className="document-reading-callout rounded-xl px-4 py-3.5"
          style={{ borderLeft: `3px solid ${tone.border}`, background: tone.bg }}
        >
          <p
            className="text-[0.74em] font-bold uppercase tracking-[0.18em]"
            style={{ color: tone.text }}
          >
            {data.block.title || "Worked example"}
          </p>
          <div className="mt-1">
            <ModuleMarkdownText
              variant="paper"
              accent={accentHex}
              theme={theme ?? "classic"}
              markdown={body}
              suggestedHighlights={data.block.highlightedText}
            />
          </div>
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
              loading="eager"
              decoding="sync"
              className="mx-auto max-h-64 rounded-xl object-contain"
              style={{ border: `1px solid ${withAlpha(accentHex, 27)}` }}
            />
          )}
          {data.block.caption && (
            <figcaption className="mt-1.5 text-[0.84em] italic text-muted-foreground">
              {data.block.caption}
            </figcaption>
          )}
        </figure>
      );
    case "divider":
      return (
        <div aria-hidden className="flex items-center justify-center gap-2">
          <span className="h-px flex-1 bg-foreground/25" />
          <span className="size-[0.5em] rotate-45 rounded-[0.1em]" style={{ background: accent }} />
          <span className="h-px flex-1 bg-foreground/25" />
        </div>
      );
    case "checkpoint": {
      const question = module.questions.find((q) => q.id === data.questionId);
      // A checkpoint pointing at a deleted question used to vanish
      // silently from the printout. Render a marker instead, like the
      // DOCX exporter does, so the gap is visible.
      if (!question) {
        return (
          <div
            className="rounded-xl px-4 py-3.5"
            style={{ borderLeft: `3px solid ${accent}`, background: withAlpha(accentHex, 6) }}
          >
            <p className="flex items-center gap-2.5">
              {isClassicTheme(theme) ? (
                <ClassicNumberChip number={data.number} />
              ) : (
                <span
                  className="grid size-[1.5em] shrink-0 place-items-center rounded-full text-[0.82em] font-bold text-white"
                  style={{ background: accent }}
                >
                  {data.number}
                </span>
              )}
              <span
                className="text-[0.72em] font-bold uppercase tracking-[0.22em]"
                style={{ color: accentInk }}
              >
                Checkpoint {data.number}
              </span>
            </p>
            <p className="mt-[calc(0.625rem*var(--paper-gap,1))] font-medium italic text-muted-foreground">
              ◆ Checkpoint — question not found in this lesson
            </p>
          </div>
        );
      }
      return (
        <div
          className="rounded-xl px-4 py-3.5"
          style={{ borderLeft: `3px solid ${accent}`, background: withAlpha(accentHex, 6) }}
        >
          <p className="flex items-center gap-2.5">
            {isClassicTheme(theme) ? (
              /* Classic revamp: the same restrained number chip as the
                 course paper, instead of the filled accent badge. */
              <ClassicNumberChip number={questionChipLabel(data.number, numberStyle)} />
            ) : (
              <span
                className="grid size-[1.5em] shrink-0 place-items-center rounded-full text-[0.82em] font-bold text-white"
                style={{ background: accent }}
              >
                {questionChipLabel(data.number, numberStyle)}
              </span>
            )}
            <span
              className="text-[0.72em] font-bold uppercase tracking-[0.22em]"
              style={{ color: accentInk }}
            >
              Checkpoint {data.number}
            </span>
            <span
              aria-hidden
              className="ml-auto inline-block h-2 w-8 shrink-0 rounded-full"
              style={{
                background: `repeating-linear-gradient(90deg, ${withAlpha(accentHex, 40)} 0 3px, transparent 3px 6px)`,
              }}
            />
          </p>
          {/* No fixed leading here: the question inherits the sheet's
              1.55 × density line height, so the slider moves it like the
              paragraphs around it (a fixed leading-relaxed pinned it at
              1.625 whatever the slider said). */}
          <p className="mt-[calc(0.625rem*var(--paper-gap,1))] font-medium text-pretty">
            <MathText text={question.question} />
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.68em] uppercase tracking-[0.16em] text-muted-foreground">
            <span style={{ color: accentInk }}>{TYPE_LABELS[question.type]}</span>
            {question.difficulty && <span>{question.difficulty}</span>}
            {question.concept && (
              <span>
                <MathText text={question.concept} />
              </span>
            )}
          </p>
          <div className="mt-1">
            <QuestionBody question={question} optionCase={optionCase} answerLines={answerLines} />
          </div>
        </div>
      );
    }
    case "activity": {
      const deck = decks.find((d) => d.id === data.block.markdown);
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
        <div className="pl-3.5" style={{ borderLeft: `3px solid ${withAlpha(accentHex, 33)}` }}>
          {data.first !== false && (
            <p
              className="text-[0.72em] font-bold uppercase tracking-[0.2em]"
              style={{ color: accentInk }}
            >
              My notes
            </p>
          )}
          <ModuleMarkdownText
            variant="paper"
            accent={accentHex}
            theme={theme ?? "classic"}
            markdown={data.text}
          />
        </div>
      );
    case "answer-header":
      return (
        <div className="flex items-end justify-between gap-4 border-b-2 border-foreground pb-2.5">
          <div>
            <p
              className="text-[0.72em] font-bold uppercase tracking-[0.24em]"
              style={{ color: accentInk }}
            >
              Check yourself
            </p>
            <h2 className="mt-1 text-[1.32em] font-bold tracking-tight">Answer key</h2>
          </div>
          <p className="pb-0.5 text-[0.8em] italic text-muted-foreground">
            Score your checkpoints against these answers.
          </p>
        </div>
      );
    case "answer-item": {
      const question = module.questions.find((q) => q.id === data.questionId);
      if (!question) return null;
      return (
        <div className="flex gap-2.5">
          {isClassicTheme(theme) ? (
            /* Classic revamp: the same number chip as the lesson flow, so the
               eye can scan the key. */
            <span className="mt-[0.1em] shrink-0">
              <ClassicNumberChip number={questionChipLabel(data.number, numberStyle)} />
            </span>
          ) : (
            <span
              className="mt-[0.1em] grid size-[1.2em] shrink-0 place-items-center rounded-full text-[0.7em] font-bold text-white"
              style={{ background: accent }}
            >
              {questionChipLabel(data.number, numberStyle)}
            </span>
          )}
          {/* No fixed leading here either: the key line inherits the sheet's
              1.55 × density line height, like the course paper's answer key. */}
          <p className="min-w-0 text-[0.95em] text-pretty">
            <span className="font-semibold">{examQuestionLabel(data.number - 1, numberStyle)}</span>{" "}
            <MathText text={question.question} /> <span className="text-muted-foreground">—</span>{" "}
            {/* The answer and its explanation go through MathText like the
                question does, so LaTeX in an answer ($x^2$) typesets
                instead of printing raw. */}
            <span className="font-medium">
              <MathText text={printableAnswer(question)} />
            </span>
            {question.explanation && (
              <span className="text-muted-foreground">
                {" "}
                <span className="italic">
                  (<MathText text={question.explanation} />)
                </span>
              </span>
            )}
          </p>
        </div>
      );
    }
    default:
      return null;
  }
}

/* --------------------------------------------------------------------- *
 * Question body: write-on invitations
 * --------------------------------------------------------------------- */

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
  // lefts AND rights, and the word-bank pool. The answer key renders the
  // same answer text (printableAnswer, from the ORIGINAL question) through
  // MathText, so LaTeX typesets there too.
  const display = shuffleQuestionDisplay(question, question.id);
  switch (display.type) {
    case "multiple-choice":
    case "multiple-select":
      return (
        <ol className="mt-[calc(0.5rem*var(--paper-gap,1))] space-y-[calc(0.25rem*var(--paper-gap,1))] pl-[1.1em]">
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
        <p className="mt-[calc(0.5rem*var(--paper-gap,1))]">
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
        <div className="mt-[calc(0.5rem*var(--paper-gap,1))] grid grid-cols-2 gap-5">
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
            <p className="border border-border px-3 py-1.5">
              <span className="font-semibold">Word bank: </span>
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
 * Title page — the hero takes all of sheet 1
 * --------------------------------------------------------------------- */

/**
 * Classic revamp: the module's sections, in order, for the title-page
 * contents strip. Top-level headings first; level-2 headings only when the
 * module has no level-1 headings; nothing when it has no headings at all.
 * Numbered 01-based in document order.
 */
export function moduleSectionList(module: Module): { number: number; title: string }[] {
  const headings = module.blocks
    .filter((block) => block.type === "markdown")
    .flatMap((block) => extractModuleHeadings(block.markdown ?? "", `contents-${block.id}`));
  const sections = headings.some((heading) => heading.level === 1)
    ? headings.filter((heading) => heading.level === 1)
    : headings.filter((heading) => heading.level === 2);
  return sections
    .map((heading, index) => ({ number: index + 1, title: heading.text }))
    .filter((item) => item.title.length > 0);
}

function TitlePageBody({
  module,
  padX,
  accent,
  accentHex,
  coverTheme,
  theme,
  friendly,
}: {
  module: Module;
  padX: number;
  accent: string;
  /** Resolved hex accent — see UnitSpace. */
  accentHex: string;
  coverTheme: string;
  /** paper theme: it owns the cover's design, surface and ink */
  theme?: string;
  /** friendly (ink-saving) mode: the title page resets to a white sheet */
  friendly?: boolean;
}) {
  const objectives = module.objectives.slice(0, 4);
  // the cover palette control still chooses the hue; the theme chooses the design
  const design = coverDesign(theme ?? "classic", coverTone(accentHex, coverTheme).start, friendly);
  return (
    <div
      className="module-hero relative flex size-full flex-col overflow-hidden px-[13%] py-[9%]"
      style={coverVars(design)}
    >
      <CoverOrnament theme={theme} padX={padX} accent={accent} design={design} />

      {/* ghost emoji ornament */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-8 top-8 select-none text-[9em] leading-none opacity-[0.12]"
      >
        {module.emoji || "📘"}
      </span>

      {/* head */}
      <div className="relative flex items-center justify-between text-[0.72em] font-semibold uppercase tracking-[0.3em] text-[color:var(--cover-muted)]">
        <span>KNOWLY</span>
        <span>Module · {module.subject}</span>
      </div>

      {/* centered title block */}
      <div className="relative my-auto py-8 text-center">
        <span className="mx-auto grid size-20 place-items-center rounded-[1.1em] border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] text-3xl">
          {module.emoji || "📘"}
        </span>
        {isClassicTheme(theme) && (
          /* Classic revamp: small-caps eyebrow kicker over the chapter title
             — the textbook opener treatment. */
          <p className="mt-6 text-[0.72em] font-semibold uppercase tracking-[0.32em] text-[color:var(--cover-muted)]">
            Module
          </p>
        )}
        <h1
          className={cn(
            "mx-auto max-w-[92%] text-[2.5em] font-bold leading-[1.14] tracking-tight text-[color:var(--cover-ink)]",
            isClassicTheme(theme) ? "mt-2" : "mt-7",
          )}
        >
          {module.title}
        </h1>
        <div aria-hidden className="mt-7 flex items-center justify-center gap-2.5">
          <span className="h-px w-12 bg-[color:var(--cover-line)]" />
          <span className="size-1.5 rotate-45 rounded-[0.1em] bg-[color:var(--cover-ink)]" />
          <span className="h-px w-6 bg-[color:var(--cover-line)]" />
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {[
            `${module.estimatedMinutes} min`,
            DIFFICULTY_LABEL[module.difficulty],
            module.questions.length ? `${module.questions.length} checkpoints` : null,
          ]
            .filter(Boolean)
            .map((chip, index) => (
              <span
                key={index}
                className="rounded-full border border-[color:var(--cover-line)] bg-[color:var(--cover-fill)] px-3 py-1.5 text-[0.75em] font-semibold uppercase tracking-[0.14em] text-[color:var(--cover-ink)]"
              >
                {chip}
              </span>
            ))}
        </div>
        {objectives.length > 0 && (
          <ul className="mx-auto mt-8 max-w-[80%] space-y-[0.55em] pl-[1em] text-left">
            {objectives.map((objective) => (
              <li
                key={objective}
                className="flex gap-2.5 text-[0.9em] text-[color:var(--cover-muted)]"
              >
                <span
                  aria-hidden
                  className="mt-[0.55em] size-1.5 shrink-0 rotate-45 rounded-[0.08em] bg-[color:var(--cover-line)]"
                />
                <span className="min-w-0 text-pretty">{objective}</span>
              </li>
            ))}
            {module.objectives.length > 4 && (
              <li className="flex gap-2.5 text-[0.9em] italic text-[color:var(--cover-muted)]">
                <span className="min-w-0 text-pretty">
                  +{module.objectives.length - 4} more objectives inside
                </span>
              </li>
            )}
          </ul>
        )}
        {/* Classic revamp: contents strip — the module's sections, numbered
            in order. Cover only; no separate contents page. */}
        {isClassicTheme(theme) && (
          <div className="mx-auto mt-8 max-w-[80%] text-left">
            <CoverContentsStrip
              items={moduleSectionList(module)}
              inkClass="text-[color:var(--cover-ink)]"
              mutedClass="text-[color:var(--cover-muted)]"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Sheet shell
 *
 * Layout inside the margins is fixed/flex rows:
 *   header band (MODULE_HEADER_BAND_PX) · top keep-clear (25px) ·
 *   content (flex-1) · footer band (MODULE_FOOTER_BAND_PX)
 * Both bands are always rendered, so content height never depends on which
 * header/footer options are on. The keep-clear rows are the shared 25px
 * from print-options (same values as the course paper); the content box
 * itself runs 25px taller than the paginator's budget on the bottom side,
 * and the print stylesheet clips at the budget, so the last line always
 * stops a full keep-clear above the footer band (the PR #50 backstop).
 * --------------------------------------------------------------------- */

export function ModuleSheet({
  dims,
  scale,
  padding,
  fontSize,
  fontFamily,
  lineHeight,
  headerInset = 0,
  footerInset = 0,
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
  /** px between the top margin and the header band */
  headerInset?: number;
  /** px between the footer band and the bottom margin */
  footerInset?: number;
  headerText?: string | null;
  footer?: { left: string; text: string | null; rule?: boolean };
  fullBleed?: boolean;
  children: ReactNode;
}) {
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
          className="print-page module-paper relative flex flex-col overflow-hidden bg-card"
          style={{
            width: dims.width,
            height: dims.height,
            boxSizing: "border-box",
            // ring + shadow instead of a border: the content box is the same
            // size on screen and in print. Preview chrome only — the old
            // foreground-tinted color-mix() is replaced with plain black
            // rgba() because Chromium 109 drops the whole declaration.
            boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.12), 0 24px 60px -34px rgba(0, 0, 0, 0.42)",
          }}
        >
          {fullBleed ? (
            <div className="h-full">{children}</div>
          ) : (
            <div
              className="flex h-full flex-col"
              style={{
                boxSizing: "border-box",
                paddingLeft: padding.padLeft,
                paddingRight: padding.padRight,
                paddingTop: padding.padTop,
                paddingBottom: padding.padBottom,
                fontSize,
                fontFamily,
                lineHeight,
                color: "var(--foreground)",
              }}
            >
              <div
                aria-hidden
                className="flex shrink-0 items-center justify-center text-[9px] font-semibold uppercase tracking-[0.28em] text-muted-foreground"
                style={{ height: MODULE_HEADER_BAND_PX, marginTop: headerInset }}
              >
                {headerText}
              </div>
              {/* top keep-clear: content never crowds the running header */}
              <div aria-hidden style={{ height: MODULE_CONTENT_TOP_CLEAR_PX, flexShrink: 0 }} />
              <div className="paper-content min-h-0 flex-1 overflow-hidden">{children}</div>
              <footer
                className={cn(
                  "flex shrink-0 items-center justify-between gap-5 text-muted-foreground",
                  footer?.rule && footer?.text && "classic-footer-rule",
                )}
                style={{
                  height: MODULE_FOOTER_BAND_PX,
                  marginTop: "auto",
                  marginBottom: footerInset,
                  /* Classic revamp: hairline above the footer — title left,
                     page number right — on content pages only. The title
                     page is full-bleed with no footer band, and the rule
                     never draws when there is no footer text. */
                  ...(footer?.rule && footer?.text
                    ? { borderTop: "1px solid var(--exam-border)", boxSizing: "border-box" }
                    : null),
                }}
              >
                {footer?.text && (
                  <>
                    <span className="min-w-0 truncate text-[10px]">{footer.left}</span>
                    <span className="shrink-0 text-[10px] font-medium tabular-nums">
                      {footer.text}
                    </span>
                  </>
                )}
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Print stylesheet
 *
 * Instead of forcing every element gray, pin the theme variables to a light
 * palette so theme-colored text/borders print dark on white, while inline
 * accent colors (labels, callout borders, badges) and white-on-color text
 * keep their colors.
 * --------------------------------------------------------------------- */

export function modulePrintStylesheet(
  dims: { width: number; height: number },
  contentHeight: number,
) {
  return `@media print {
  @page { size: ${dims.width}px ${dims.height}px; margin: 0; }
  html, body { overflow: visible !important; height: auto !important; }
  .preview-stage { padding: 0 !important; background: none !important; }
  .paper-flow { display: block !important; }
  .paper-flow > * { margin: 0 !important; }
  .preview-scale-wrap { width: auto !important; height: auto !important; }
  .preview-scale { transform: none !important; }
  .print-page {
    display: block !important;
    width: ${dims.width}px !important;
    height: ${dims.height - 0.5}px !important;
    break-after: page;
    page-break-after: always;
    break-inside: avoid;
    box-shadow: none !important;
    /* the sheet is white, so body ink is pinned — a dark theme's near-white
       foreground must never reach paper */
    --foreground: #1f2937;
    --muted: #eef1f5;
    --muted-foreground: #6b7280;
    --surface: #ffffff;
    --surface-2: #eef1f5;
    --surface-hover: #e2e8f0;
    --color-surface: #ffffff;
    --color-surface-2: #eef1f5;
    --color-surface-hover: #e2e8f0;
    --border: #9ca3af;
    --card: #ffffff;
    --card-foreground: #1f2937;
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
     defeat the match. Same fix as printStylesheet
     in course-paper.tsx — keep the two in sync. */
  .paper-flow > .preview-scale-wrap:not(:has(~ .preview-scale-wrap, ~ .print-page)) .print-page,
  .paper-flow > .print-page:not(:has(~ .preview-scale-wrap, ~ .print-page)) { break-after: auto; page-break-after: auto; }
  .module-paper { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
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
  /* Two-column flow: never strand a heading at the bottom of a column. */
  .paper-columns h1, .paper-columns h2, .paper-columns h3, .paper-columns h4 { break-after: avoid; }
  /* Two-column flow: content stays inside its own column. Long words and
     URLs wrap instead of painting across the gap, and tables keep a fixed
     layout at the column width (with wrapping cells) instead of overflowing
     it. UnitSpace carries the same min-width/overflow-wrap inline so the
     preview matches the print. The measure-two-col rules exist so the
     measuring flow (same width as a column, only present in two-column
     mode) constrains tables, images and display math exactly like the
     rendered columns — a unit that wraps in the column must measure
     wrapped too. Images and display math are ported from course-paper:
     module figures are max-h-64 object-contain with no width cap, so a
     wide image would otherwise paint across the gap. */
  .paper-columns { overflow-wrap: break-word; }
  .paper-columns > * { min-width: 0; overflow-wrap: break-word; }
  .paper-columns table, .measure-two-col table { table-layout: fixed; width: 100%; }
  .paper-columns th, .paper-columns td, .measure-two-col th, .measure-two-col td { overflow-wrap: break-word; }
  .paper-columns img, .measure-two-col img { max-width: 100%; }
  .paper-columns .katex-display, .measure-two-col .katex-display { overflow-x: auto; overflow-y: hidden; }
  /* hard ceiling: content can never spill into the footer band, even if a
     single unit is taller than a page (it is clipped, never overprinted) */
  .print-page .paper-content {
    max-height: ${contentHeight}px !important;
    overflow: hidden !important;
  }
  .paper-flow .print-page { background-color: var(--document-page, #ffffff) !important; color: var(--document-ink, #1f2937) !important; }
  .paper-flow .print-page .text-foreground { color: var(--document-ink, #1f2937) !important; }
  .paper-flow .print-page .text-card-foreground { color: var(--document-ink, #1f2937) !important; }
  .paper-flow .print-page .text-muted-foreground { color: var(--document-muted, #5b6472) !important; }
  /* Cover/hero titles carry the design's own ink, not the document ink:
     white on a dark cover, dark on a light one. --cover-ink is the design's
     ink in design mode and is reset to dark by the print-friendly cover
     reset, so this one rule stays correct in both modes. */
  .paper-flow .print-page .module-hero h1 { color: var(--cover-ink, #ffffff) !important; }
  .paper-flow .print-page .border-border { border-color: #9ca3af !important; }
  .paper-flow .print-page .border-foreground { border-color: #1f2937 !important; }
  /* …except on the dark washes, where that dark border would vanish into
     the dark surface (flowchart start/end outlines). */
  .paper-skin.paper-theme-neon:not(.print-friendly) .paper-flow .print-page .border-foreground,
  .paper-skin.paper-theme-sunset:not(.print-friendly) .paper-flow .print-page .border-foreground { border-color: #cbd5e1 !important; }
  .paper-flow .print-page img { filter: none !important; }
  .edit-panel { display: none !important; }
}`;
}

export { FONT_SCALE_OPTIONS, FOOTER_OPTIONS, PAPER_SIZE_OPTIONS };
// Re-exported from course-paper: the module paper no longer reads the
// saved typeface (it prints in the default font), but the constant stays
// importable from here for saved-option / Word-export compat.
export { TYPEFACE_OPTIONS } from "@/lib/print-options";
