/**
 * Deck flashcards print — one card per question, front then back.
 *
 * Every question becomes TWO fixed `.print-page` sheets: the front carries
 * the question (plus choices when the type has them) and the back carries
 * the correct answer with the explanation. No cover sheet, no measure pane
 * — every page is a fixed sheet, so nothing is measured and nothing can
 * mis-measure. The print stylesheet is reused from course-paper
 * (`printStylesheet`), so the same class names keep the same rules.
 *
 * Determinism: every shuffle on a front uses the question id as seed, so
 * front and back agree and a re-print is identical.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { MathText } from "@/components/math/math-text";
import { LETTERS, paperThemeVars, type ExamPaletteId, type ExamTheme } from "@/lib/exam-print";
import {
  DEFAULT_DOCUMENT_FONT,
  documentHeadingFont,
  documentThemeStyle,
} from "@/lib/document-themes";
import { readableAccent } from "@/lib/print-colors";
import { alphaCssColor } from "@/lib/chromium109-color-mix";
import { displayAnswerLetter, seededShuffle, shuffleQuestionChoices } from "@/lib/question-display";
import { isCardActive, isDue } from "@/lib/srs";
import {
  FLASHCARD_ATTEMPT_CODES,
  FLASHCARD_ATTEMPT_NUMBERS,
} from "@/lib/flashcard-attempt-tracker";
import { mathRanges } from "@/lib/math";
import {
  BLANK_TOKEN,
  countBlanks,
  displayAnswer,
  ITEM_SEP,
  parseMultipleSelect,
  wordBankPool,
} from "@/lib/interactive";
import { TYPE_LABELS } from "@/lib/answers";
import {
  CUSTOM_PAPER_DEFAULT,
  cssPadding,
  fontPtToPx,
  footerBottomOffset,
  footerFloor,
  getPaperDims,
  normalizeFontSizePt,
  normalizePrintMargins,
  printMarginsToPx,
  resolvePrintMargins,
  type CustomPaperSize,
  type PaperFontScale,
  type PaperOrientation,
  type PaperSizeId,
  type PrintMarginsMm,
} from "@/lib/print-options";
import {
  availableCardsPerPage,
  clampCardsPerPage,
  computeNUpLayout,
  computeSheetLayout,
  cutLinePositions,
  derivedMaxCardsPerPage,
  flashcardBackOmitsExplanation,
  mirrorCellIndex,
  mmToPx,
  multiCardAllowedCounts,
  normalizeMultiCardCount,
  paperDimsMm,
  sheetOrientationForDims,
  type CutLinePositions,
  type DuplexFlip,
  type MultiCardSheetLayout,
} from "@/lib/flashcard-sheet-layout";
import { PRINT_MARGIN_DEFAULT_MM, printStylesheet } from "@/components/print/course-paper";
import type { Deck, Question, QuestionType } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Which cards print: everything, only what's due, only missed cards, only bookmarked ones. */
export type FlashcardSubset = "all" | "due" | "missed" | "bookmarked";
/** Which faces print: both, or just the fronts / backs. */
export type FlashcardSidesOption = "both" | "front" | "back";
/**
 * How many of the filtered cards print: all of them, N randomly drawn,
 * or the N-through-N range. Positions and the draw pool are the cards
 * left after the subset / type filter, in deck order.
 */
export type FlashcardSelectionMode = "all" | "random" | "range";

/** The selection slice of the options, as the pure builders take it. */
export interface FlashcardSelection {
  mode?: FlashcardSelectionMode;
  /** Random mode: how many cards to draw. */
  count?: number;
  /** Range mode: first position, 1-based. */
  start?: number;
  /** Range mode: last position, 1-based, inclusive. */
  end?: number;
  /**
   * Random mode: the draw seed. The same seed always draws the same
   * cards in the same order, so preview, browser print, vector PDF
   * and Word all print the set on screen; the studio's Redraw button
   * mints a fresh seed for a new draw.
   */
  seed?: string;
}

export interface DeckFlashcardsOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: "design" | "friendly";
  /** Use preset counts or a custom count on multi-card sheets. */
  cardCountMode?: "preset" | "custom";
  fontScale?: PaperFontScale;
  /**
   * Word-style point size that wins over `fontScale` (and the paper base
   * size) when set. Unset means the old paper + fontScale mapping applies
   * unchanged.
   */
  fontSizePt?: number;
  /** Feature 124 — print only a subset of the deck. */
  subset?: FlashcardSubset;
  /** Feature 124 — only one question type (or "all"). */
  typeFilter?: QuestionType | "all";
  /** Print all filtered cards, N randomly drawn, or cards N through N. */
  selectionMode?: FlashcardSelectionMode;
  /** Random selection: how many cards to draw (clamped to the pool). */
  selectionCount?: number;
  /** Range selection: first position in the filtered list, 1-based. */
  selectionStart?: number;
  /** Range selection: last position, 1-based, inclusive. */
  selectionEnd?: number;
  /** Random selection: draw seed, so every output prints the same set. */
  selectionSeed?: string;
  /** Feature 124 — front-only or back-only printing. */
  sides?: FlashcardSidesOption;
  /** Feature 124 — dashed cut lines plus a scissors marker on card edges. */
  cutGuides?: boolean;
  /**
   * Multi-card sheets — several cards imposed on one sheet. Off
   * (undefined/false) means single-card mode: one face per sheet at
   * true size.
   */
  multiCard?: boolean;
  /**
   * Legacy saved card-size mode. Parsing maps old custom-size saves to
   * `cardCountMode: "custom"`; new controls no longer expose card sizing.
   */
  cardSizeMode?: "derived" | "custom";
  /**
   * Set only for a custom layout migrated from a pre-N-up v1 save.
   * It retains that era's squarest-first grid packing, so migration
   * does not move fronts, backs, or cut boundaries. Any later
   * geometry pick in the studio clears it and returns the layout to
   * the current waste-first ranking.
   */
  legacyPackGrid?: boolean;
  /** Sheet paper in multi-card mode (A4 default). */
  sheetPaper?: PaperSizeId;
  /** Legacy saved target size; retained only to read old custom-size saves. */
  cardPaper?: PaperSizeId;
  /** Legacy saved custom card dimensions. */
  customCardPaper?: CustomPaperSize;
  /** Legacy saved card orientation (landscape default). */
  cardOrientation?: PaperOrientation;
  /** Cards on one sheet (4 default). Preset mode normalises it onto
   *  the sheet's preset counts; custom count mode accepts any typed
   *  count up to the sheet's ceiling (`customCardsPerSheetLimit`).
   *  At 6+ backs print the answer only (explanation omitted). */
  cardsPerPage?: number;
  /** Gap between cards on a multi-card sheet, in millimetres
   *  (0 default = edge-to-edge tiling; cut lines run down the centre
   *  of the gap). */
  cardGapMm?: number;
  /** Duplex flip in multi-card mode; unset means long edge, the
   *  printer duplex default, in either orientation (see
   *  `defaultDuplexFlipFor`). */
  duplexFlip?: DuplexFlip;
  /** Content margin inside each sheet, in millimetres (0–25, Small = 6).
   *  Legacy uniform margin — kept for old saves; `margins` wins when set. */
  marginMm?: number;
  /** Per-side content margins in mm (6 on every side is the old default). */
  margins?: PrintMarginsMm;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
  /**
   * Print-as-image (flattened): flatten each sheet to a PNG and send the
   * pictures to the printer instead of raw HTML, for printers that refuse
   * the text version. Off by default; see `src/lib/print-rasterize.ts`.
   */
  printAsImage?: boolean;
  /** PNG resolution for print-as-image (150/200/300 DPI, default 200). */
  imageDpi?: 150 | 200 | 300;
}

export const STORAGE_KEY_DECK_FLASHCARDS_PRINT = "knowly.deck-flashcards-print.v2";
/** The pre-N-up save key, kept only so the studio can migrate old saves. */
export const STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1 = "knowly.deck-flashcards-print.v1";

export const defaultDeckFlashcardsOptions: DeckFlashcardsOptions = {
  paper: "a6",
  orientation: "portrait",
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  cardCountMode: "preset",
  fontScale: "normal",
  subset: "all",
  typeFilter: "all",
  selectionMode: "all",
  selectionCount: 20,
  selectionStart: 1,
  selectionEnd: 20,
  sides: "both",
  cutGuides: false,
  // Multi-card mode is off by default: old saves (no new fields) load
  // exactly as today. Turning it on applies the preset below (A4 sheet,
  // 4-up derived cards) — see `multiCardPreset` in the studio.
  multiCard: false,
  cardSizeMode: "derived",
  sheetPaper: "a4",
  cardPaper: "a6",
  cardOrientation: "landscape",
  cardsPerPage: 4,
  cardGapMm: 0,
  // No `duplexFlip` here on purpose: unset means the long-edge
  // default in either orientation (see `defaultDuplexFlipFor`).
  marginMm: 6,
  // No `margins` here on purpose: the studio loads saved options by
  // spreading them over these defaults, and a per-side setting in the
  // defaults would outrank an old save's `marginMm` — the exact
  // margin-dropped-on-reload bug item 2 is about. With `margins`
  // absent, the resolver falls through to `marginMm` (6mm); once the
  // user picks margins in the studio, `margins` is set and wins.
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
  printAsImage: false,
  imageDpi: 200,
};

/** Known paper id passes through; anything else (old or corrupt saves) → A6. */
export function normalizeFlashcardsPaper(value: unknown): PaperSizeId {
  const known: PaperSizeId[] = ["a7", "a6", "a5", "a4", "a3", "letter", "legal", "b5", "custom"];
  return typeof value === "string" && (known as string[]).includes(value)
    ? (value as PaperSizeId)
    : "a6";
}

/**
 * Body size follows the sheet: A7 cards read at 11px, A6 at 11.5px, A5 and
 * up at 12.5px (landscape keeps its portrait paper's size). The font-scale
 * option then nudges it one point either way. A chosen point size wins
 * outright over both — and an old save with no point size reads exactly
 * as it always did.
 */
export function flashcardFontPx(
  paper: PaperSizeId,
  fontScale?: PaperFontScale,
  fontSizePt?: number,
): number {
  const pt = normalizeFontSizePt(fontSizePt);
  if (pt !== undefined) return fontPtToPx(pt);
  const base = paper === "a7" ? 11 : paper === "a6" ? 11.5 : 12.5;
  if (fontScale === "small") return base - 1;
  if (fontScale === "large") return base + 1;
  return base;
}

/**
 * The same body-size ladder for a derived N-up card, whose size is a
 * pair of millimetres rather than a named paper: the shorter side
 * decides, mirroring the named sizes (an A7-ish card reads at 11px,
 * A6-ish at 11.5px, A5-ish and up at 12.5px), the font-scale option
 * nudges it one point either way, and a chosen point size wins
 * outright — exactly as `flashcardFontPx` resolves. The studio's
 * font-size dropdown reads this too, so the size it shows is the size
 * that prints.
 */
export function flashcardFontPxForCardMm(
  cardWmm: number,
  cardHmm: number,
  fontScale?: PaperFontScale,
  fontSizePt?: number,
): number {
  const pt = normalizeFontSizePt(fontSizePt);
  if (pt !== undefined) return fontPtToPx(pt);
  const shorter = Math.min(cardWmm, cardHmm);
  const base = shorter <= 80 ? 11 : shorter <= 120 ? 11.5 : 12.5;
  if (fontScale === "small") return base - 1;
  if (fontScale === "large") return base + 1;
  return base;
}

/* --------------------------------------------------------------------- *
 * Pure builders — exported for tests; the component renders from these.
 * --------------------------------------------------------------------- */

export interface FlashcardSide {
  kind: "front" | "back";
  questionIndex: number; // 0-based
  question: Question;
  /** the shuffled display copy actually shown on the front (MC/MS options,
      ordering items, matching rights, word-bank pool) */
  display: Question;
}

/**
 * The display copy for a front: MC/MS options shuffled with the question
 * id as seed; ordering items shuffled; matching lefts AND rights each
 * shuffled with their own id-seeded shuffle (the two lists are
 * independent — the back still reads the original pairs and shows each
 * true right's letter in this display, so the key always follows the
 * shuffle); word-bank pool shuffled. Every other type is returned
 * unchanged. The input is never mutated.
 */
export function flashcardDisplay(question: Question): Question {
  switch (question.type) {
    case "multiple-choice":
    case "multiple-select":
      return shuffleQuestionChoices(question, question.id);
    case "ordering": {
      const items = question.items ?? [];
      return { ...question, items: seededShuffle(items, `${question.id}-order`) };
    }
    case "matching": {
      const pairs = question.pairs ?? [];
      // Both lists are shuffled, each with its own seed on the question
      // id, so the front and the back still agree and a re-print is
      // identical. The rights keep their old `${id}-match` seed, so an
      // existing print's right-hand order does not move — only the lefts,
      // which used to sit in stored (answer-giving) order, now shuffle
      // too, under `${id}-match-left`. The two lists are independent:
      // the display "pairs" are just the two lists zipped for layout,
      // not the true mapping — the back still reads the ORIGINAL pairs
      // and shows each true right's letter in this display (see
      // BackBody), so the shuffled front never prints a wrong answer.
      const lefts = seededShuffle(
        pairs.map((pair) => pair.left),
        `${question.id}-match-left`,
      );
      const rights = seededShuffle(
        pairs.map((pair) => pair.right),
        `${question.id}-match`,
      );
      return {
        ...question,
        pairs: pairs.map((pair, index) => ({
          left: lefts[index] ?? pair.left,
          right: rights[index] ?? pair.right,
        })),
      };
    }
    case "word-bank":
      return {
        ...question,
        wordBank: seededShuffle(wordBankPool(question), `${question.id}-bank`),
      };
    default:
      return question;
  }
}

/**
 * The pool a selection draws from: active cards passing the subset /
 * type filter, in deck order. Range positions count into this list.
 */
export function flashcardSelectionPool(
  deck: Deck,
  subset: FlashcardSubset = "all",
  typeFilter: QuestionType | "all" = "all",
  now = Date.now(),
): Question[] {
  return deck.questions
    .filter((question) => isCardActive(deck, question.id))
    .filter((question) => (typeFilter === "all" ? true : question.type === typeFilter))
    .filter((question) => {
      if (subset === "all") return true;
      if (subset === "bookmarked") return (deck.bookmarks ?? []).includes(question.id);
      const card = deck.srs?.[question.id];
      if (subset === "due") return isDue(card, now);
      if (subset === "missed") return (card?.lapses ?? 0) > 0;
      return true;
    });
}

function clampSelectionValue(value: number | undefined, fallback: number, max: number): number {
  const raw = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(Math.max(1, raw), Math.max(1, max));
}

/**
 * A selection with every number validated against the pool it will
 * draw from: counts and positions clamp into 1..poolSize, and a range
 * given backwards (From 10, To 5) reads as the same span forwards
 * instead of printing nothing — which also keeps typing a new To
 * value from dragging From along mid-keystroke. Corrupt saves land
 * on the defaults.
 */
export function normalizeFlashcardSelection(
  selection: FlashcardSelection | undefined,
  poolSize: number,
): Required<FlashcardSelection> {
  const mode = selection?.mode === "random" || selection?.mode === "range" ? selection.mode : "all";
  const from = clampSelectionValue(selection?.start, 1, poolSize);
  const to = clampSelectionValue(selection?.end, 20, poolSize);
  return {
    mode,
    count: clampSelectionValue(selection?.count, 20, poolSize),
    start: Math.min(from, to),
    end: Math.max(from, to),
    seed:
      typeof selection?.seed === "string" && selection.seed.length > 0
        ? selection.seed
        : "flashcard-print",
  };
}

/** The selection slice of a full options object. */
export function flashcardSelectionFromOptions(options: DeckFlashcardsOptions): FlashcardSelection {
  return {
    mode: options.selectionMode,
    count: options.selectionCount,
    start: options.selectionStart,
    end: options.selectionEnd,
    seed: options.selectionSeed,
  };
}

/**
 * Apply a selection to the filtered pool. Random draws without
 * replacement under the seed (same seed, same cards, same order —
 * preview and every export agree); range takes positions start..end
 * in deck order. The pool is never mutated.
 */
export function selectFlashcardQuestions(
  pool: readonly Question[],
  selection: FlashcardSelection | undefined,
): Question[] {
  if (pool.length === 0) return [];
  const normalized = normalizeFlashcardSelection(selection, pool.length);
  if (normalized.mode === "random") {
    return seededShuffle(pool, normalized.seed).slice(0, normalized.count);
  }
  if (normalized.mode === "range") {
    return pool.slice(normalized.start - 1, normalized.end);
  }
  return [...pool];
}

/** Two sides per question, front then back. An empty deck yields zero sides. Paused cards are not printed: the sides are built over the active questions only, so numbering ("Card N of M") counts printed cards. */
export function buildFlashcardSides(
  deck: Deck,
  subset: FlashcardSubset = "all",
  typeFilter: QuestionType | "all" = "all",
  now = Date.now(),
  selection?: FlashcardSelection,
): FlashcardSide[] {
  const sides: FlashcardSide[] = [];
  selectFlashcardQuestions(
    flashcardSelectionPool(deck, subset, typeFilter, now),
    selection,
  ).forEach((question, questionIndex) => {
    const display = flashcardDisplay(question);
    sides.push({ kind: "front", questionIndex, question, display });
    sides.push({ kind: "back", questionIndex, question, display });
  });
  return sides;
}

/**
 * Feature 124 — filter an already-built side list to one face kind
 * ("front" / "back") or keep both. The studio and the DOCX export share
 * this so print and Word agree on what "front-only" means.
 */
export function filterFlashcardFaces(
  sides: FlashcardSide[],
  faces: FlashcardSidesOption,
): FlashcardSide[] {
  if (faces === "both") return sides;
  return sides.filter((side) => side.kind === faces);
}

/**
 * Feature 124 — how many cards and sheets a set of options produces.
 * Sheets count (front, back) sheet pairs in multi-card mode and one
 * face per sheet in single-card mode; `cards` counts distinct
 * questions, `sheets` counts printed sheets after the face filter.
 */
export function flashcardSheetCount(
  deck: Deck,
  options: DeckFlashcardsOptions,
  now = Date.now(),
): { cards: number; sheets: number } {
  const plans = buildFlashcardSheets(deck, options, now);
  const cards = new Set(
    plans
      .flatMap((plan) => plan.cells)
      .filter(Boolean)
      .map((side) => side!.question.id),
  ).size;
  return { cards, sheets: plans.length };
}

/* --------------------------------------------------------------------- *
 * Multi-card sheets use the sheet and selected count to derive card
 * dimensions. Independent card-size geometry remains for legacy saves.
 * --------------------------------------------------------------------- */

/** True when the new sheet/card mode is on; old saves (no flag) stay single-card. */
export function isMultiCard(options: DeckFlashcardsOptions): boolean {
  return options.multiCard === true;
}

/**
 * The duplex flip assumed when the user has not picked one: long edge
 * in both orientations, because that is what printer duplex defaults
 * to ("flip on long edge" is the out-of-the-box setting for portrait
 * and landscape alike). Portrait used to default to short edge here,
 * which — combined with mirroring that ignored orientation — put
 * every portrait back behind the wrong front. The orientation is
 * still taken so callers (and a future per-orientation default) do
 * not have to change shape.
 */
export function defaultDuplexFlipFor(_orientation: PaperOrientation): DuplexFlip {
  return "long";
}

/** The flip in force: the user's pick, else the orientation default. */
export function resolveDuplexFlip(options: DeckFlashcardsOptions): DuplexFlip {
  return options.duplexFlip === "long" || options.duplexFlip === "short"
    ? options.duplexFlip
    : defaultDuplexFlipFor(options.orientation ?? "portrait");
}

/**
 * Effective margins in multi-card mode: an explicit per-side setting
 * wins, otherwise None (0mm) — the default, so cards print at true
 * physical size. The legacy uniform `marginMm` is deliberately NOT
 * consulted here: a legacy 6mm margin would silently shrink every
 * multi-card sheet, and the mode's whole point is true size.
 *
 * These margins inset each card's content inside its own cell — they
 * are a per-card zone, never a sheet inset: they do not move the grid,
 * do not shrink the cards, and do not change the face font. See
 * `FlashcardSheet`'s multi-card branch, which applies them per cell.
 */
export function resolveMultiCardMargins(options: DeckFlashcardsOptions): PrintMarginsMm {
  if (options.margins !== undefined) return normalizePrintMargins(options.margins, 0);
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

/**
 * The N-up counts a preset-mode save may offer, or null when it uses
 * a custom count or a legacy custom-card-size save.
 */
function derivedMultiCardCounts(options: DeckFlashcardsOptions): number[] | null {
  if (
    !isMultiCard(options) ||
    options.cardCountMode === "custom" ||
    options.cardSizeMode === "custom"
  )
    return null;
  return multiCardAllowedCounts(
    normalizeFlashcardsPaper(options.sheetPaper ?? "a4"),
    options.customPaper,
  );
}

/**
 * Highest custom (typed) count offered for a sheet: the sheet-area
 * ceiling on a sheet eligible to divide (A5 ≈ 11, A4/Letter ≈ 23,
 * A3/Legal hit the 24 cap); tiny sheets allow one card.
 */
export function customCardsPerSheetLimit(options: DeckFlashcardsOptions): number {
  const sheetPaper = normalizeFlashcardsPaper(options.sheetPaper ?? "a4");
  if (multiCardAllowedCounts(sheetPaper, options.customPaper).length === 0) return 1;
  const sheet = paperDimsMm(sheetPaper, options.orientation ?? "portrait", options.customPaper);
  return derivedMaxCardsPerPage(sheet.widthMm, sheet.heightMm);
}

/** Custom counts divide the sheet evenly; odd counts may leave one empty cell. */
function resolveCustomCountLayout(options: DeckFlashcardsOptions): MultiCardSheetLayout {
  const sheet = paperDimsMm(
    normalizeFlashcardsPaper(options.sheetPaper ?? "a4"),
    options.orientation ?? "portrait",
    options.customPaper,
  );
  return computeNUpLayout({
    sheetWmm: sheet.widthMm,
    sheetHmm: sheet.heightMm,
    count: clampCardsPerPage(options.cardsPerPage, customCardsPerSheetLimit(options)),
    gapMm: options.cardGapMm ?? 0,
  });
}

/**
 * Legacy custom-size geometry: sheet and card are independent sizes,
 * and the requested count is clamped to what fits at true size. Kept
 * for saved options that explicitly request the old layout.
 */
function resolveCustomCardLayout(options: DeckFlashcardsOptions): MultiCardSheetLayout {
  const sheet = paperDimsMm(
    normalizeFlashcardsPaper(options.sheetPaper ?? "a4"),
    options.orientation ?? "portrait",
    options.customPaper,
  );
  const card = paperDimsMm(
    normalizeFlashcardsPaper(options.cardPaper ?? "a6"),
    options.cardOrientation ?? "landscape",
    // A custom card has its own dims — the sheet's custom dims are not
    // reused here, or a custom sheet would force a custom card too.
    options.customCardPaper,
  );
  // Margins are deliberately NOT passed here: they inset each card's
  // content inside its own cell, they never move or shrink the grid.
  return computeSheetLayout({
    sheetWmm: sheet.widthMm,
    sheetHmm: sheet.heightMm,
    cardWmm: card.widthMm,
    cardHmm: card.heightMm,
    cardsPerPage: clampCardsPerPage(options.cardsPerPage ?? 4),
    gapMm: options.cardGapMm ?? 0,
    packGridRanking: options.legacyPackGrid ? "legacy-squarest" : "waste-first",
  });
}

/**
 * The sheet/card geometry for a multi-card save, or null in single-card mode.
 * Normalises at use, so a save missing any new field still resolves to
 * the preset (A4 sheet, 4-up). Preset counts are normalised to the
 * counts allowed by the selected sheet; custom count mode divides it
 * by the entered count. A legacy custom-size save keeps its previous
 * independent-card geometry.
 */
export function resolveMultiCardLayout(
  options: DeckFlashcardsOptions,
): MultiCardSheetLayout | null {
  if (!isMultiCard(options)) return null;
  if (options.cardCountMode === "custom") return resolveCustomCountLayout(options);
  const allowed = derivedMultiCardCounts(options);
  if (allowed !== null && allowed.length > 0) {
    const sheet = paperDimsMm(
      normalizeFlashcardsPaper(options.sheetPaper ?? "a4"),
      options.orientation ?? "portrait",
      options.customPaper,
    );
    return computeNUpLayout({
      sheetWmm: sheet.widthMm,
      sheetHmm: sheet.heightMm,
      count: normalizeMultiCardCount(options.cardsPerPage, allowed),
      gapMm: options.cardGapMm ?? 0,
    });
  }
  return resolveCustomCardLayout(options);
}

/**
 * Per-page counts the sheet can actually offer. Preset mode offers
 * the sheet's preset chips, custom count mode offers every typed
 * count from one through the sheet's ceiling, and a legacy
 * custom-size save offers what fits its independent card size.
 */
export function availableMultiCardCounts(options: DeckFlashcardsOptions): number[] {
  if (!isMultiCard(options)) return [];
  if (options.cardCountMode === "custom") {
    return Array.from({ length: customCardsPerSheetLimit(options) }, (_, index) => index + 1);
  }
  const allowed = derivedMultiCardCounts(options);
  if (allowed !== null) return allowed;
  const layout = resolveMultiCardLayout(options);
  return layout ? availableCardsPerPage(layout.maxFit) : [];
}

/** The per-page count in force in multi-card mode; 1 in single-card mode. */
export function effectiveCardsPerPage(options: DeckFlashcardsOptions): number {
  const layout = resolveMultiCardLayout(options);
  return layout ? layout.cardsPerPage : 1;
}

/**
 * True when a requested custom count exceeded the sheet's ceiling,
 * or a legacy independent-card count had to be clamped to fit.
 * Preset counts are normalised onto the sheet's preset options and
 * never report a clamp.
 */
export function multiCardCountWasClamped(options: DeckFlashcardsOptions): boolean {
  if (options.cardCountMode === "custom") {
    const requested =
      typeof options.cardsPerPage === "number" && Number.isFinite(options.cardsPerPage)
        ? Math.floor(options.cardsPerPage)
        : 4;
    return requested > customCardsPerSheetLimit(options);
  }
  if (derivedMultiCardCounts(options) !== null) return false;
  const layout = resolveMultiCardLayout(options);
  if (!layout) return false;
  const requested =
    typeof options.cardsPerPage === "number" && Number.isFinite(options.cardsPerPage)
      ? Math.floor(options.cardsPerPage)
      : 4;
  return requested > layout.maxFit;
}

/** Sheet paper dimensions in px (for @page + preview) in multi-card mode. */
export function multiCardSheetDims(options: DeckFlashcardsOptions): {
  width: number;
  height: number;
} {
  return getPaperDims(
    normalizeFlashcardsPaper(options.sheetPaper ?? "a4"),
    options.orientation ?? "portrait",
    options.customPaper,
  );
}

/**
 * Font scale for a multi-card face: always 1. A tile renders exactly
 * like a single card — same component, same font — so the grid never
 * shrinks the type: the old count-based 70% shrink was sized for
 * tiling small faces on one small sheet and is wrong here, and the
 * margin-driven shrink is gone with the margins-as-sheet-inset model
 * (margins now inset each card's content instead). The only scale in
 * the model is the card-larger-than-sheet fit guard in the layout, and
 * even there the face keeps the single-card font and clips like a
 * single card would.
 */
export function multiCardFaceFontScale(_layout: MultiCardSheetLayout): number {
  return 1;
}

export interface FlashcardSheetPlan {
  /** Front sheet, back sheet, or a mixed-face sheet. */
  kind: "front" | "back" | "mixed";
  /** One entry per grid cell, reading order; null is an empty cell. */
  cells: (FlashcardSide | null)[];
  gridCols: number;
  gridRows: number;
  sheetNumber: number;
  totalSheets: number;
  multiCard: boolean;
  /** Multi-card only: geometry, cut lines and face font scale. */
  layout?: MultiCardSheetLayout;
  cutLines?: CutLinePositions;
  faceFontScale?: number;
}

/**
 * The sheets to print, in order, for either mode.
 *
 * Single-card: one face per sheet at true size, in the filtered
 * interleaved [F1,B1,F2,B2…] order — front and back of one card sit on
 * consecutive sheets, exactly as old saves always printed. (The old
 * 2-up/4-up tiling is gone: it was broken, and multi-card sheets
 * replace it. An old save that asked for 2 or 4 per sheet loads here
 * as 1-up — every card still prints, nothing is lost, and the save
 * itself is untouched.)
 *
 * Multi-card: fronts and backs are built separately and emitted as
 * (front sheet, back sheet) pairs. Front sheet i holds fronts
 * N·i+1…N·i+N; back sheet i holds the backs of those same cards, each
 * placed at the mirror of its front cell across the flip axis — so a
 * flipped sheet lands every back behind its front. Partial last sheets
 * mirror only their occupied cells. Fronts-only prints front sheets
 * only, backs-only prints back sheets only, still in mirrored
 * positions, so a separately printed backs run aligns with a fronts run.
 */
export function buildFlashcardSheets(
  deck: Deck,
  options: DeckFlashcardsOptions,
  now = Date.now(),
): FlashcardSheetPlan[] {
  const sides = filterFlashcardFaces(
    buildFlashcardSides(
      deck,
      options.subset ?? "all",
      options.typeFilter ?? "all",
      now,
      flashcardSelectionFromOptions(options),
    ),
    options.sides ?? "both",
  );
  const layout = resolveMultiCardLayout(options);
  if (!layout) {
    // Single-card mode: one face per sheet, at full size. The old
    // 2-up/4-up tiling is gone (see the header comment) — a saved
    // per-sheet flag is simply ignored, so old saves fall back to
    // 1-up on their saved paper.
    return sides.map((side, index) => ({
      kind: side.kind,
      cells: [side],
      gridCols: 1,
      gridRows: 1,
      sheetNumber: index + 1,
      totalSheets: sides.length,
      multiCard: false,
      faceFontScale: 1,
    }));
  }

  const flip = resolveDuplexFlip(options);
  const perPage = layout.cardsPerPage;
  const fronts = sides.filter((side) => side.kind === "front");
  const backs = sides.filter((side) => side.kind === "back");
  const chunk = <T,>(list: T[]): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < list.length; i += perPage) out.push(list.slice(i, i + perPage));
    return out;
  };
  const frontGroups = chunk(fronts);
  const backGroups = chunk(backs);
  const pairCount = Math.max(frontGroups.length, backGroups.length);
  const plans: FlashcardSheetPlan[] = [];
  const totalSheets = frontGroups.length + backGroups.length;
  let sheetNumber = 0;
  for (let pair = 0; pair < pairCount; pair++) {
    const frontGroup = frontGroups[pair];
    if (frontGroup) {
      const cells: (FlashcardSide | null)[] = Array.from(
        { length: layout.gridCols * layout.gridRows },
        () => null,
      );
      frontGroup.forEach((side, i) => {
        cells[i] = side;
      });
      plans.push({
        kind: "front",
        cells,
        gridCols: layout.gridCols,
        gridRows: layout.gridRows,
        sheetNumber: ++sheetNumber,
        totalSheets,
        multiCard: true,
        layout,
        cutLines: cutLinePositions(
          cells.map((cell) => cell !== null),
          layout,
        ),
        faceFontScale: multiCardFaceFontScale(layout),
      });
    }
    const backGroup = backGroups[pair];
    if (backGroup) {
      const cells: (FlashcardSide | null)[] = Array.from(
        { length: layout.gridCols * layout.gridRows },
        () => null,
      );
      // Each back goes to the mirror of the front cell its card held in
      // this pair's front sheet — reading-order position i mirrors to
      // mirrorCellIndex(i), even on a partial sheet.
      backGroup.forEach((side, i) => {
        const mirrored = mirrorCellIndex(
          i,
          layout.gridCols,
          layout.gridRows,
          flip,
          sheetOrientationForDims(
            layout.sheetWmm,
            layout.sheetHmm,
            options.orientation ?? "portrait",
          ),
        );
        cells[mirrored] = side;
      });
      plans.push({
        kind: "back",
        cells,
        gridCols: layout.gridCols,
        gridRows: layout.gridRows,
        sheetNumber: ++sheetNumber,
        totalSheets,
        multiCard: true,
        layout,
        cutLines: cutLinePositions(
          cells.map((cell) => cell !== null),
          layout,
        ),
        faceFontScale: multiCardFaceFontScale(layout),
      });
    }
  }
  return plans;
}

/**
 * Whether the per-sheet "page X of Y" footer may print on a multi-card
 * sheet: only when the grid stops above the footer band. A grid that
 * tiles to the sheet edge (A4 + 4× A6 at 0 margins) would have the
 * footer overprinted on the bottom cards, so the footer is omitted
 * there instead — the studio footer line still carries the counts.
 * Single-card sheets always keep their footer (their faces already end at
 * the footer floor).
 */
export function multiCardFooterFits(layout: MultiCardSheetLayout, padBottomPx: number): boolean {
  const gridBottomMm = layout.offsetYmm + layout.gridHmm;
  // footerFloor is in px (96dpi) — convert to mm before comparing.
  const footerTopMm = layout.sheetHmm - footerFloor(padBottomPx) * (25.4 / 96);
  return gridBottomMm <= footerTopMm + 0.01;
}

/**
 * Print CSS for the print-as-image view (see `src/lib/print-rasterize.ts`).
 * Each flattened sheet is one `.flashcard-image-page` exactly the size of
 * the sheet, so it fills its printed page like the HTML sheets do; the
 * HTML sheets that were flattened successfully are hidden by their
 * `data-sheet-index`, while sheets that fell back to HTML (not in
 * `hiddenSheetIndexes`) print as normal. The image pages sit inside
 * `.paper-flow` at their own sheet's position — right after that
 * sheet's (print-hidden) HTML — so a sheet that fell back to HTML
 * prints in plan order between its flattened neighbours instead of
 * after every image, which is what keeps duplex front/back pairing
 * intact in a mixed run.
 */
export function flashcardImagePrintStylesheet(
  dims: { width: number; height: number },
  hiddenSheetIndexes: readonly number[],
): string {
  const hidden = hiddenSheetIndexes
    .map(
      (index) =>
        `  .flashcard-image-print .print-page[data-sheet-index="${index}"] { display: none !important; }`,
    )
    .join("\n");
  return `@media print {
  .flashcard-image-page {
    display: block !important;
    width: ${dims.width}px !important;
    height: ${dims.height - 0.5}px !important;
    break-after: page;
    page-break-after: always;
    break-inside: avoid;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  /* Only an image page that is truly the last thing in the flow drops
     its trailing break; one followed by a fallback HTML sheet must
     keep it, or the two would share a printed page. (:last-of-type
     cannot say that here — the flow's children are all divs, image
     pages and sheet wrappers alike.) */
  .paper-flow > .flashcard-image-page:last-child { break-after: auto; page-break-after: auto; }
  .flashcard-image-page img { display: block; width: 100%; height: 100%; }
${hidden ? `${hidden}\n` : ""}}`;
}

export interface CorrectLetter {
  letter?: string;
  text: string;
}

/**
 * Every correct multiple-select option mapped to its letter in the shuffled
 * display order (same trimmed, case-insensitive match as
 * `displayAnswerLetter`). An option missing from the display keeps its text
 * with no letter, so nothing is silently dropped.
 */
export function displayCorrectLetters(question: Question, display: Question): CorrectLetter[] {
  const correct = question.correctOptions ?? parseMultipleSelect(question.answer);
  const options = display.options ?? [];
  const norm = (value: string) => value.trim().toLowerCase();
  return correct.map((text) => {
    const index = options.findIndex((option) => norm(option) === norm(text));
    return {
      letter: index >= 0 && index < LETTERS.length ? LETTERS[index] : undefined,
      text,
    };
  });
}

/** The letter of a right-hand text in the shuffled matching order, or "?". */
export function matchingRightLetter(right: string, display: Question): string {
  const rights = (display.pairs ?? []).map((pair) => pair.right);
  const norm = (value: string) => value.trim().toLowerCase();
  const index = rights.findIndex((candidate) => norm(candidate) === norm(right));
  return index >= 0 && index < LETTERS.length ? (LETTERS[index] ?? "?") : "?";
}

export interface BlankSegment {
  text: string;
  bold: boolean;
}

/**
 * Split a prompt on its `___` blanks and interleave the fills in order.
 * A blank with no fill left keeps its `___`; fills beyond the blanks are
 * ignored here (the caller shows them on their own line).
 */
export function fillBlankSegments(text: string, fills: string[]): BlankSegment[] {
  const parts = text.split(/(___+)/);
  const segments: BlankSegment[] = [];
  let fillIndex = 0;
  for (const part of parts) {
    if (/^___+$/.test(part)) {
      const fill = fills[fillIndex++];
      segments.push({ text: fill ?? BLANK_TOKEN, bold: fill !== undefined });
    } else if (part) {
      segments.push({ text: part, bold: false });
    }
  }
  return segments;
}

/** A prompt with its blanks filled in bold; plain segments stay plain. */
export function FilledBlanksText({ text, fills }: { text: string; fills: string[] }) {
  const segments = fillBlankSegments(text, fills);
  return (
    <span>
      {segments.map((segment, index) =>
        segment.bold ? (
          <strong key={index}>
            <MathText text={segment.text} />
          </strong>
        ) : (
          <MathText key={index} text={segment.text} />
        ),
      )}
    </span>
  );
}

/**
 * One fill per blank for a fill-blank back (#37). A multi-blank answer is
 * stored as one string, so the fills are the answer split on the
 * serialiser separator — but only when that yields exactly one fill per
 * blank. Anything else returns null, and the back shows the prompt
 * unfilled plus the whole answer on its own line instead of stuffing the
 * whole answer into the first blank and leaving the rest blank.
 */
export function splitFillBlankAnswer(question: Question): string[] | null {
  const blankCount = countBlanks(question.question);
  if (blankCount === 0) return null;
  const parts = (question.answer ?? "")
    .split(ITEM_SEP)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length === blankCount ? parts : null;
}

/**
 * Short prompt shown at the top of a card back instead of the full
 * question (#37): the answer and explanation need the room, and the front
 * already carries the whole question. Truncated at a word boundary.
 *
 * Math-aware: the cut never lands inside a `$…$`, `$$…$$`, `\(…\)` or
 * `\[…\]` span. The front renders the whole question, so an equation that
 * straddles the 140-char limit used to be sliced in half on the back —
 * `splitMath` then saw an unterminated opener, demoted the span to plain
 * text, and the answer side showed a literal `$…` where the front typeset
 * the same equation. A straddling span is now dropped whole (cut at the
 * word boundary before it, or at its start), so the back either typesets
 * the equation or omits it — never half of it.
 */
export function backPrompt(question: string, maxLength = 140): string {
  const text = question.trim().replace(/\s+/g, " ");
  if (text.length <= maxLength) return text;
  const ranges = mathRanges(text);
  // A cut is safe when it falls outside every math span: the span ends at
  // or before the cut (kept whole, still typesets) or starts at or after
  // it (dropped whole).
  const safeCut = (cut: number) => ranges.every((range) => range.end <= cut || range.start >= cut);
  // Last word boundary at or before maxLength that is safe.
  let cut = -1;
  for (let i = maxLength; i > 40; i--) {
    if (text[i] === " " && safeCut(i)) {
      cut = i;
      break;
    }
  }
  if (cut === -1) {
    // No safe word boundary: cut at the start of the span containing the
    // limit (dropping it whole), or at the limit itself when it is outside
    // every span — the same fallback as before for math-free text.
    const containing = ranges.find((range) => range.start < maxLength && range.end > maxLength);
    cut = containing ? containing.start : maxLength;
  }
  return `${text.slice(0, cut).trimEnd()}…`;
}

/** Smallest a sheet's font auto-shrinks to (#36). */
export const MIN_FLASHCARD_FONT_PX = 8;

/**
 * One auto-shrink step for a sheet whose content is taller than the sheet
 * (#36): scale the font by the overflow ratio, floored at the minimum and
 * rounded down to a half point. The caller re-measures after applying it.
 */
export function fitFlashcardFontPx(
  fontPx: number,
  contentHeight: number,
  availableHeight: number,
): number {
  if (contentHeight <= availableHeight + 1) return fontPx;
  return Math.max(
    MIN_FLASHCARD_FONT_PX,
    Math.floor(((fontPx * availableHeight) / contentHeight) * 2) / 2,
  );
}

function FlashcardLines({ count }: { count: number }) {
  return (
    <div className="mt-3 space-y-4">
      {Array.from({ length: Math.max(1, count) }).map((_, lineIndex) => (
        <div key={lineIndex} className="border-b border-border" />
      ))}
    </div>
  );
}

function MetaLine({ question }: { question: Question }) {
  return (
    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.83em] uppercase tracking-[0.14em] text-muted-foreground">
      <span style={{ color: "var(--exam-accent)" }}>{TYPE_LABELS[question.type]}</span>
      {question.difficulty && <span>{question.difficulty}</span>}
      {question.concept && (
        <span>
          <MathText text={question.concept} />
        </span>
      )}
    </p>
  );
}

function NoOptionsNote() {
  return <p className="mt-3 text-[0.95em] italic text-muted-foreground">No options provided</p>;
}

function AnswerFallback({ question }: { question: Question }) {
  const text = displayAnswer(question) ?? "";
  return (
    <p className="text-[1.05em] font-medium leading-snug">
      <MathText text={text.trim() ? text : "—"} />
    </p>
  );
}

function RecallTracker() {
  return (
    <section
      aria-label="Five-attempt recall tracker"
      className="mt-2 shrink-0 flex flex-wrap items-center gap-2 border-t border-border pt-1"
    >
      <table
        aria-label="Five numbered attempts with a box for each rating code"
        className="shrink-0 border-collapse text-center text-[0.7em] leading-none"
      >
        <thead>
          <tr>
            {FLASHCARD_ATTEMPT_NUMBERS.map((attempt) => (
              <th key={attempt} scope="col" className="h-5 w-7 border border-border font-semibold">
                {attempt}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {FLASHCARD_ATTEMPT_NUMBERS.map((attempt) => (
              <td
                key={attempt}
                aria-label={`Attempt ${attempt} rating code`}
                className="h-5 w-7 border border-border"
              />
            ))}
          </tr>
        </tbody>
      </table>
      <p className="min-w-0 flex-1 text-[0.61em] leading-tight text-muted-foreground">
        <span className="font-semibold">Recall codes:</span>{" "}
        {FLASHCARD_ATTEMPT_CODES.map(({ code, label, detail }, index) => (
          <Fragment key={code}>
            {index > 0 && " · "}
            <span className="font-semibold">{code}</span> {label}
            {detail && ` (${detail})`}
          </Fragment>
        ))}
      </p>
    </section>
  );
}

/* --------------------------------------------------------------------- *
 * Front / back bodies — every type renders sensibly, never blank.
 * --------------------------------------------------------------------- */

function FrontBody({ side }: { side: FlashcardSide }) {
  const { question, display } = side;
  switch (display.type) {
    case "multiple-choice":
    case "multiple-select": {
      const options = display.options ?? [];
      if (!options.length) return <NoOptionsNote />;
      return (
        <ol className="mt-3 space-y-2">
          {options.map((option, index) => (
            <li key={`${option}-${index}`} className="flex gap-2">
              {display.type === "multiple-select" ? (
                <span
                  aria-hidden
                  className="mt-0.5 inline-block size-3 shrink-0 border border-foreground/60"
                />
              ) : (
                <span className="font-semibold">{LETTERS[index] ?? index + 1}.</span>
              )}
              <MathText text={option} className="min-w-0" />
            </li>
          ))}
        </ol>
      );
    }
    case "true-false":
      return (
        <p className="mt-3 text-foreground">
          <span className="mr-6">☐ True</span>
          <span>☐ False</span>
        </p>
      );
    case "ordering": {
      const items = display.items ?? [];
      if (!items.length) return <AnswerFallback question={question} />;
      return (
        <div className="mt-3">
          <p className="text-[0.95em] italic text-muted-foreground">
            Put these in the correct order.
          </p>
          <ol className="mt-2 space-y-2">
            {items.map((item, index) => (
              <li key={`${item}-${index}`} className="flex gap-2">
                <span className="font-semibold">{index + 1}.</span>
                <MathText text={item} className="min-w-0" />
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "matching": {
      const pairs = display.pairs ?? [];
      if (!pairs.length) return <AnswerFallback question={question} />;
      return (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            {pairs.map((pair, index) => (
              <p key={`${pair.left}-${index}`}>
                <span className="mr-2 font-semibold">{index + 1}.</span>
                <MathText text={pair.left} className="min-w-0" />
              </p>
            ))}
          </div>
          <div className="space-y-2">
            {pairs.map((pair, index) => (
              <p key={`${pair.right}-${index}`}>
                <span className="mr-2 font-semibold">{LETTERS[index] ?? index + 1}.</span>
                <MathText text={pair.right} className="min-w-0" />
              </p>
            ))}
          </div>
        </div>
      );
    }
    case "word-bank": {
      const pool = display.wordBank ?? [];
      const blankCount = (question.blanks?.length ?? 0) || countBlanks(question.question) || 1;
      return (
        <div className="mt-3">
          {pool.length > 0 ? (
            <p className="border border-border px-3 py-1.5 text-[0.9em] text-foreground">
              <span className="font-semibold text-foreground">Word bank: </span>
              {pool.map((word, index) => (
                <span key={`${word}-${index}`}>
                  {index > 0 && " · "}
                  <MathText text={word} />
                </span>
              ))}
            </p>
          ) : (
            <NoOptionsNote />
          )}
          <FlashcardLines count={blankCount} />
        </div>
      );
    }
    case "fill-blank":
      return <FlashcardLines count={3} />;
    case "short-answer":
      return <FlashcardLines count={3} />;
    case "flashcard":
    default:
      return <FlashcardLines count={2} />;
  }
}

function BackBody({
  side,
  omitExplanation = false,
}: {
  side: FlashcardSide;
  omitExplanation?: boolean;
}) {
  const { question, display } = side;
  const answer = question.answer?.trim() ? question.answer : "—";
  return (
    <div className="mt-3">
      {(() => {
        switch (question.type) {
          case "multiple-choice": {
            const letter = displayAnswerLetter(question, display);
            return (
              <p className="text-[1.1em] font-medium leading-snug">
                {letter ? (
                  <>
                    <span className="font-bold" style={{ color: "var(--exam-accent)" }}>
                      {letter}.
                    </span>{" "}
                    <MathText text={answer} />
                  </>
                ) : (
                  <MathText text={answer} />
                )}
              </p>
            );
          }
          case "multiple-select": {
            const correct = displayCorrectLetters(question, display);
            if (!correct.length) return <AnswerFallback question={question} />;
            return (
              <ol className="space-y-2">
                {correct.map((entry, index) => (
                  <li key={`${entry.text}-${index}`} className="flex gap-2">
                    {entry.letter ? (
                      <span className="font-bold" style={{ color: "var(--exam-accent)" }}>
                        {entry.letter}.
                      </span>
                    ) : null}
                    <MathText text={entry.text} className="min-w-0" />
                  </li>
                ))}
              </ol>
            );
          }
          case "true-false": {
            // Never default an invalid stored answer to "False" — a typo
            // would print as a confident wrong answer. Show the raw answer
            // (or an em dash) so bad data is visible instead of wrong.
            const raw = question.answer?.trim() ?? "";
            const norm = raw.toLowerCase();
            if (norm === "true" || norm === "false") {
              return (
                <p className="text-[1.1em] font-medium leading-snug">
                  {norm === "true" ? "True" : "False"}
                </p>
              );
            }
            return (
              <p className="text-[1.1em] font-medium leading-snug">
                <MathText text={raw || "—"} />
              </p>
            );
          }
          case "ordering": {
            const items = question.items ?? [];
            if (!items.length) return <AnswerFallback question={question} />;
            return (
              <ol className="space-y-2">
                {items.map((item, index) => (
                  <li key={`${item}-${index}`} className="flex gap-2">
                    <span className="font-semibold">{index + 1}.</span>
                    <MathText text={item} className="min-w-0" />
                  </li>
                ))}
              </ol>
            );
          }
          case "matching": {
            // The back lists the ORIGINAL pairs, not the display pairs:
            // the display zips two independently shuffled lists, so a
            // display "pair" is an arbitrary left next to an arbitrary
            // right — only the stored pairs are the true mapping. Each
            // true left is shown with the letter its true right carries
            // in the shuffled display, so the key always follows the
            // shuffle and never prints a wrong answer.
            const pairs = question.pairs ?? [];
            if (!pairs.length) return <AnswerFallback question={question} />;
            return (
              <ol className="space-y-2">
                {pairs.map((pair, index) => {
                  const letter = matchingRightLetter(pair.right, display);
                  return (
                    <li key={`${pair.left}-${index}`} className="flex gap-2">
                      <span className="font-semibold">{index + 1}.</span>
                      <span className="min-w-0">
                        <MathText text={pair.left} /> {" → "}
                        <span className="font-bold" style={{ color: "var(--exam-accent)" }}>
                          {letter}.
                        </span>{" "}
                        <MathText text={pair.right} />
                      </span>
                    </li>
                  );
                })}
              </ol>
            );
          }
          case "word-bank": {
            const blanks = question.blanks ?? [];
            if (!question.question.includes(BLANK_TOKEN)) {
              return (
                <div>
                  <p className="text-[1.05em] font-medium leading-snug">
                    <MathText text={question.question} />
                  </p>
                  <p className="mt-2 text-[1.05em] leading-snug">
                    <MathText text={blanks.length ? blanks.join(", ") : answer} />
                  </p>
                </div>
              );
            }
            return (
              <p className="text-[1.05em] leading-snug">
                <FilledBlanksText text={question.question} fills={blanks} />
              </p>
            );
          }
          case "fill-blank": {
            const fills = splitFillBlankAnswer(question);
            if (fills) {
              return (
                <p className="text-[1.05em] leading-snug">
                  <FilledBlanksText text={question.question} fills={fills} />
                </p>
              );
            }
            // The stored answer can't be split one fill per blank: show
            // the prompt unfilled plus the whole answer on its own line,
            // instead of filling the first blank with the whole answer
            // and leaving the rest as blank lines.
            return (
              <div>
                <p className="text-[1.05em] leading-snug">
                  <FilledBlanksText text={question.question} fills={[]} />
                </p>
                <p className="mt-2 text-[1.05em] font-medium leading-snug">
                  <span className="text-muted-foreground">Answer: </span>
                  <MathText text={answer} />
                </p>
              </div>
            );
          }
          case "flashcard":
          case "short-answer":
          default:
            return (
              <p className="text-[1.05em] font-medium leading-snug">
                <MathText text={answer} />
              </p>
            );
        }
      })()}

      {!omitExplanation && question.explanation && (
        <div className="mt-4">
          <p className="text-[0.87em] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Explanation
          </p>
          <p className="mt-1 leading-relaxed">
            <MathText text={question.explanation} />
          </p>
        </div>
      )}
      {!omitExplanation && question.tutor?.whyCorrect && (
        <div className="mt-3">
          <p className="text-[0.87em] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Why this is right
          </p>
          <p className="mt-1 leading-relaxed">
            <MathText text={question.tutor.whyCorrect} />
          </p>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------- *
 * Sheet + paper
 * --------------------------------------------------------------------- */

/** One card face: header, question, front/back body. The cut-guide
 * outline is NOT painted here — it belongs on the card edge, and the
 * face sits inside the card's margin inset, so the sheet paints it on
 * the tile/sheet wrapper instead (see `CutGuideOverlay`). */
function FlashcardFace({
  deck,
  side,
  totalCards,
  fontPx,
  cardsPerPage = 1,
}: {
  deck: Deck;
  side: FlashcardSide;
  totalCards: number;
  fontPx: number;
  /** Cards on this sheet; at 6+ the back is answer-only. */
  cardsPerPage?: number;
}) {
  const isFront = side.kind === "front";
  return (
    <div
      data-flashcard-face
      className="relative flex h-full flex-col overflow-hidden"
      style={{
        fontSize: fontPx,
        fontFamily: "var(--document-body-font)",
        lineHeight: 1.55,
        color: "var(--document-ink, #1f2937)",
        // Reserve the accent bar's height: the sheet's ::before (and
        // each tile's bar) is a 5px overlay across the card's top
        // edge in both print styles, so at 0 margins the header used
        // to sit underneath it. Reserving it in the face — identically
        // for a single card and a tile — keeps the two byte-identical
        // and the header clear of the bar at every margin. (The
        // terminal theme's bar is 3px; the extra 2px is invisible.)
        paddingTop: 5,
      }}
    >
      <section className="min-h-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p
            className="text-[0.87em] font-semibold uppercase tracking-[0.2em]"
            style={{ color: "var(--exam-accent)" }}
          >
            Card {side.questionIndex + 1} of {totalCards} · {isFront ? "Front" : "Back"}
          </p>
          <p className="min-w-0 truncate text-[0.87em] text-muted-foreground">{deck.title}</p>
        </div>
        <div
          className="mb-4 mt-2"
          style={{ borderTop: "1px solid var(--exam-accent)" }}
          aria-hidden
        />
        <span
          className="paper-accent inline-block rounded-full px-2.5 py-1 text-[0.87em] font-bold uppercase tracking-[0.14em]"
          style={{ backgroundColor: "var(--exam-accent)", color: "#ffffff" }}
        >
          {isFront ? "Front" : "Answer"}
        </span>
        {isFront ? (
          <p className="mt-3 text-[1.15em] font-medium leading-snug">
            <MathText text={side.question.question} />
          </p>
        ) : side.question.type === "fill-blank" || side.question.type === "word-bank" ? (
          // The back body already renders the prompt with its blanks
          // filled, so the full question above it would just duplicate
          // it and squeeze the explanation.
          <></>
        ) : (
          // Backs carry a short prompt line, not the full question —
          // the answer and explanation need the room (#37).
          <p className="mt-3 text-[0.95em] leading-snug text-muted-foreground">
            <MathText text={backPrompt(side.question.question)} />
          </p>
        )}
        <MetaLine question={side.question} />
        {isFront ? (
          <FrontBody side={side} />
        ) : (
          <BackBody side={side} omitExplanation={flashcardBackOmitsExplanation(cardsPerPage)} />
        )}
      </section>
      {isFront && <RecallTracker />}
    </div>
  );
}

/**
 * The cut-guide outline and scissors marker for one card, painted on
 * the card's own wrapper (a multi-card tile, or the single-card sheet
 * wrapper) so the dashed line runs down the card edge itself — on the
 * face it sat on the content box, inset by whatever margin was set,
 * which is not where anyone cuts. Both nodes are absolute overlays,
 * never border or padding: toggling the guides must not move or
 * resize anything (the old `p-2` + border on the face itself inset
 * the content by 9px a side whenever the guides were on).
 */
function CutGuideOverlay() {
  return (
    <>
      <div
        data-cut-guide-overlay
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-sm border border-dashed border-foreground/50"
      />
      <span aria-hidden className="absolute right-1 top-0.5 text-[10px] text-muted-foreground">
        ✂
      </span>
    </>
  );
}

function FlashcardSheet({
  deck,
  plan,
  sheetIndex,
  totalCards,
  dims,
  fontPx,
  scale,
  cutGuides,
  margins,
  accentHex,
  brandStripe,
}: {
  deck: Deck;
  /** The sheet plan: grid cells in reading order (null = empty cell). */
  plan: FlashcardSheetPlan;
  /** 0-based sheet position — printed as `data-sheet-index` so the
   *  print-as-image view can hide exactly the sheets it flattened. */
  sheetIndex: number;
  totalCards: number;
  dims: { width: number; height: number };
  fontPx: number;
  scale: number;
  cutGuides: boolean;
  /**
   * The resolved accent colour, threaded down so the tile bar's fade
   * can be precomputed to rgba(): the color-mix() form is dropped
   * whole by Chromium 109 (the WebView2 floor), taking the bar with
   * it. The var(--exam-accent) end of the gradient stays a var so
   * print pinning still applies.
   */
  accentHex: string;
  brandStripe: boolean;
  /**
   * Per-side content margins, already resolved to four sides in mm.
   * Legacy sheets apply them as sheet padding; multi-card sheets
   * apply them per cell, as each card's own inset — never as sheet
   * padding, so they can never double-apply.
   */
  margins: PrintMarginsMm;
}) {
  const sides = plan.cells.filter((cell): cell is FlashcardSide => cell !== null);
  // Item 2 — the margin used to be one uniform number; it is now the
  // saved per-side setting (6mm each side is the old default).
  const pads = printMarginsToPx(margins);
  // Multi-card sheets carry no sheet-level padding at all: the margins
  // are a per-card inset applied inside each grid cell (see the grid
  // branch below), so a sheet margin can never double-apply, move the
  // grid, or shrink the cards. Legacy sheets keep their sheet padding.
  const sheetPads = plan.multiCard ? { top: 0, right: 0, bottom: 0, left: 0 } : pads;
  const padLeft = sheetPads.left;
  const padRight = sheetPads.right;
  const padTop = sheetPads.top;
  // Footer clearance (single-card only): the sheet's footer band sits
  // footerFloor(pad) above the sheet edge, so the card faces end there —
  // the old bottom padding was just `pad` (23px at the default 6mm
  // margin), while the footer band reaches 45px up the sheet, so long
  // card content painted 22px into the footer. The faces are
  // overflow-hidden, so anything past this line is clipped at the footer
  // floor, never overprinted. Multi-card sheets do NOT reserve the
  // footer floor: the grid fills the sheet at true size, and the footer
  // is omitted when the grid reaches into the footer band
  // (see multiCardFooterFits) instead of shrinking the cards.
  const padBottom = plan.multiCard ? 0 : Math.max(pads.bottom, footerFloor(pads.bottom));
  // Overflow detection (#36): the sheet is fixed-size with overflow-hidden,
  // so long content used to be cut off silently — worst on A7. Measure the
  // sheet in the preview and auto-shrink the font for this sheet until it
  // fits. The sheet ref reads layout pixels, which the preview
  // scale transform doesn't change.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState(fontPx);
  // What the fit measurement actually depends on, as one stable string:
  // the faces' content, the card/sheet geometry they are poured into,
  // and the margins. Keying the reset on this (not just `fontPx`)
  // means a sheet whose content, margins or layout changed starts
  // measuring again from the full size instead of keeping a shrink
  // earned by different content. A string, not
  // the plan object: plans are rebuilt on every paper render, so
  // object identity would reset (and re-shrink) on unrelated renders,
  // while identical content keeps an identical key and never loops.
  const fitKey = JSON.stringify([
    dims.width,
    dims.height,
    plan.gridCols,
    plan.gridRows,
    plan.layout?.renderedCardWmm ?? null,
    plan.layout?.renderedCardHmm ?? null,
    plan.layout?.renderedGapMm ?? null,
    margins,
    totalCards,
    sides.map((side) => [side.kind, side.question, side.display]),
  ]);
  useEffect(() => {
    setFontSize(fontPx);
  }, [fontPx, fitKey]);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    // Measure the faces, not the sheet: each face is a fixed-height
    // overflow-hidden box, so its own scrollHeight is what grows when its
    // content overflows — the sheet's scrollHeight stays at the sheet
    // height no matter how much a face clips, so measuring the sheet never
    // saw the overflow and the shrink never fired.
    const faces = sheet.querySelectorAll("[data-flashcard-face]");
    let contentHeight = 0;
    let availableHeight = 0;
    faces.forEach((face) => {
      const el = face as HTMLElement;
      contentHeight = Math.max(contentHeight, el.scrollHeight);
      availableHeight = Math.max(availableHeight, el.clientHeight);
    });
    if (!faces.length || contentHeight <= availableHeight + 1) return;
    if (fontSize > MIN_FLASHCARD_FONT_PX) {
      const next = fitFlashcardFontPx(fontSize, contentHeight, availableHeight);
      if (next < fontSize) setFontSize(next);
    }
    // Runs after every render of this sheet: the measured content is the
    // side itself, and the font steps above re-render until it fits.
  }, [fontSize, plan]);
  // Face size follows the plan: single-card faces at full size, and
  // multi-card faces at the grid's uniform scale (1.0 at true size —
  // a full A6 face on A4 must NOT take the old 70% shrink).
  const faceFontPx = fontPx * (plan.faceFontScale ?? 1);
  // Multi-card footer: shown only when the grid stops above the footer
  // band (see multiCardFooterFits) — a full-bleed grid must not have
  // the footer overprinted on its bottom cards. The band is measured
  // from the sheet edge (0): card margins are per-card insets and
  // reserve no footer space on the sheet. Single-card sheets always
  // keep theirs; their faces already end at the footer floor.
  const showFooter = !plan.multiCard || (plan.layout ? multiCardFooterFits(plan.layout, 0) : true);
  // Overflow auto-shrink (#36): the measured fontSize shrinks when the
  // sheet overflows, so scale the faces by the same factor.
  const shrink = fontPx > 0 ? fontSize / fontPx : 1;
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
          ref={sheetRef}
          data-sheet-index={sheetIndex}
          className={cn(
            "print-page deck-flashcards relative overflow-hidden bg-card",
            plan.multiCard && "multi-card-sheet",
          )}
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
          {plan.multiCard && plan.layout ? (
            // Multi-card grid: absolute, centred on the sheet at the
            // layout's mm offsets, with the card gap between cells —
            // the cards tile at true size and the cut lines mark the
            // joins (or the centres of the gaps). Each cell is the
            // single-card layout, tiled: the same padded wrapper a
            // single card renders in, with the margin as this card's
            // own inset — the cell itself stays the true card size, so
            // a tile renders exactly like a single card.
            <div
              className="absolute grid"
              style={{
                left: mmToPx(plan.layout.offsetXmm),
                top: mmToPx(plan.layout.offsetYmm),
                width: mmToPx(plan.layout.gridWmm),
                height: mmToPx(plan.layout.gridHmm),
                gridTemplateColumns: `repeat(${plan.gridCols}, ${mmToPx(plan.layout.renderedCardWmm)}px)`,
                gridTemplateRows: `repeat(${plan.gridRows}, ${mmToPx(plan.layout.renderedCardHmm)}px)`,
                gap: mmToPx(plan.layout.renderedGapMm),
              }}
            >
              {plan.cells.map((side, cellIndex) =>
                side ? (
                  <div
                    key={`${side.question.id}-${side.kind}`}
                    className="deck-flashcard-tile"
                    style={{
                      position: "relative",
                      padding: cssPadding(pads.top, pads.right, pads.bottom, pads.left),
                      height: "100%",
                      // The tile carries the sheet design a single card
                      // gets from its own sheet: the theme wash behind
                      // it (the --paper-wash variable is set per theme
                      // on the sheet and inherits down to the tile).
                      backgroundImage: "var(--paper-wash, none)",
                      backgroundSize: "var(--paper-wash-size, auto)",
                    }}
                  >
                    {/* The sheet's accent bar, tiled: the same gradient
                        the sheet's ::before paints across its top
                        (keep in sync with `.paper-skin .print-page::before`
                        in styles.css) — every tile gets one, so the
                        design is identical on the top and bottom rows. */}
                    <div
                      data-tile-bar
                      aria-hidden
                      className="deck-flashcard-tile-bar pointer-events-none absolute inset-x-0 top-0"
                      style={{
                        zIndex: 2,
                        // Fade precomputed to rgba() for Chromium 109,
                        // which drops color-mix() declarations whole;
                        // the raw mix remains the fallback when the
                        // accent cannot be parsed.
                        background: brandStripe
                          ? "var(--document-brand-stripe)"
                          : `linear-gradient(90deg, var(--exam-accent), ${
                              alphaCssColor(accentHex, 28) ??
                              "color-mix(in srgb, var(--exam-accent) 28%, transparent)"
                            })`,
                      }}
                    />
                    {cutGuides && <CutGuideOverlay />}
                    <FlashcardFace
                      deck={deck}
                      side={side}
                      totalCards={totalCards}
                      fontPx={faceFontPx * shrink}
                      cardsPerPage={plan.layout?.cardsPerPage ?? 1}
                    />
                  </div>
                ) : (
                  <div key={`empty-${cellIndex}`} aria-hidden />
                ),
              )}
            </div>
          ) : (
            // Single-card mode: one face per sheet, at full size.
            <div
              style={{
                // Relative in both guide states, so toggling the
                // guides changes nothing but the overlay nodes. The
                // wrapper fills the sheet, so the overlay's inset-0
                // is the card (sheet) edge, outside the margins.
                position: "relative",
                padding: cssPadding(padTop, padRight, padBottom, padLeft),
                height: "100%",
              }}
            >
              {cutGuides && <CutGuideOverlay />}
              <FlashcardFace
                deck={deck}
                side={sides[0]!}
                totalCards={totalCards}
                fontPx={faceFontPx * shrink}
              />
            </div>
          )}
          {cutGuides && plan.multiCard && plan.layout && plan.cutLines && (
            <>
              {plan.cutLines.verticalMm.map((x) => (
                <div
                  key={`cut-v-${x}`}
                  data-cut-line="vertical"
                  data-cut-mm={x}
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 top-0"
                  style={{ left: mmToPx(x), borderLeft: "1px dashed rgba(0, 0, 0, 0.45)" }}
                />
              ))}
              {plan.cutLines.horizontalMm.map((y) => (
                <div
                  key={`cut-h-${y}`}
                  data-cut-line="horizontal"
                  data-cut-mm={y}
                  aria-hidden
                  className="pointer-events-none absolute left-0 right-0"
                  style={{ top: mmToPx(y), borderTop: "1px dashed rgba(0, 0, 0, 0.45)" }}
                />
              ))}
            </>
          )}
          {showFooter && (
            <footer
              className="absolute inset-x-0"
              style={{
                bottom: footerBottomOffset(padBottom),
                paddingLeft: padLeft,
                paddingRight: padRight,
              }}
            >
              <div
                className="flex items-center justify-between gap-5 pt-1.5"
                style={{ borderTop: "1px solid var(--exam-accent)" }}
              >
                <span className="min-w-0 truncate text-[10px] text-muted-foreground">
                  {deck.title}
                </span>
                <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                  page {plan.sheetNumber} of {plan.totalSheets}
                </span>
              </div>
            </footer>
          )}
        </div>
      </div>
    </div>
  );
}

export function DeckFlashcardsPaper({
  deck,
  options,
  printImagePages,
  now,
}: {
  deck: Deck;
  options: DeckFlashcardsOptions;
  /**
   * Print-as-image view: one PNG data URL per sheet (null = that sheet
   * fell back to HTML), set by the studio after rasterizing. Null means
   * the normal HTML print — the sheets print exactly as before.
   */
  printImagePages?: readonly (string | null)[] | null;
  /**
   * The instant the "due" subset is judged at. The studio passes the
   * same `now` it gave `flashcardSheetCount`, so the counts it shows
   * and the sheets below can never disagree about a card that came
   * due between the two reads. Unset reads the clock at render.
   */
  now?: number;
}) {
  // Multi-card mode prints on the SHEET paper; type size follows the
  // actual card dimensions produced by its selected count and layout.
  const multi = isMultiCard(options);
  const paper = normalizeFlashcardsPaper(options.paper);
  const dims = multi
    ? multiCardSheetDims(options)
    : getPaperDims(paper, options.orientation, options.customPaper);
  const layout = multi ? resolveMultiCardLayout(options) : null;
  const fontPx = layout
    ? flashcardFontPxForCardMm(
        layout.renderedCardWmm,
        layout.renderedCardHmm,
        options.fontScale,
        options.fontSizePt,
      )
    : flashcardFontPx(paper, options.fontScale, options.fontSizePt);
  const skin = paperThemeVars(options.theme, options.palette, deck.color);

  /* Same legibility probe as CoursePaper: measure the accent against white
     and deepen it only when it would be illegible on the sheet. */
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

  // One plan per printed sheet — (front, back) pairs in multi-card
  // mode, one face per sheet in single-card mode — so the sheet count,
  // the footer numbering and the studio counts all read the same list.
  const plans = buildFlashcardSheets(deck, options, now);
  const totalCards = new Set(
    plans
      .flatMap((plan) => plan.cells)
      .filter(Boolean)
      .map((side) => side!.question.id),
  ).size;
  const documentStyle = documentThemeStyle(skin.theme.id, "paper", paperAccent ?? skin.accent);

  /* responsive preview scale */
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number | null>(null);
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

  // Print-as-image: the sheets that flattened get an <img> page each and
  // their HTML sheet is hidden in print; sheets that fell back (null)
  // keep their HTML sheet. Each image page is emitted inside the flow
  // at its own sheet's position, right after that sheet's HTML — the
  // HTML stays for the preview (and is print-hidden when flattened),
  // the image page is `print-only hidden` (invisible on screen, shown
  // in print, like the exam route's print-only copies), and the
  // printed sequence is plan order either way. Emitting every image
  // after the whole flow instead would print a fallback sheet before
  // all the images and break duplex front/back pairing.
  const imageMode = printImagePages != null;
  const flattenedIndexes = imageMode
    ? printImagePages.map((dataUrl, index) => (dataUrl ? index : -1)).filter((index) => index >= 0)
    : [];
  // Image pages beyond the plan list are stale (options changed after
  // rasterizing): they must not print — appended sheets break duplex
  // front/back pairing. The studio invalidates on change; this is the
  // belt to that braces.

  return (
    <div
      className={cn(
        "paper-skin max-w-full",
        `paper-theme-${skin.theme.id}`,
        options.printStyle === "friendly" && "print-friendly",
        imageMode && "flashcard-image-print",
      )}
      data-document-theme={skin.theme.id}
      style={
        {
          ...documentStyle,
          /* Every theme prints flashcards in the default Knowly body font
             (DM Sans) — the theme still supplies colours and accents. */
          "--document-body-font": DEFAULT_DOCUMENT_FONT,
          "--document-heading-font": documentHeadingFont(skin.theme.id), // classic keeps Space Grotesk (Paper & Ink)
          "--exam-accent": paperAccent ?? skin.accent,
          "--exam-accent-print": paperAccent ?? skin.accent,
          "--exam-soft": skin.soft,
          "--exam-border": skin.border,
        } as CSSProperties
      }
    >
      <style>{printStylesheet(dims)}</style>
      {imageMode && <style>{flashcardImagePrintStylesheet(dims, flattenedIndexes)}</style>}
      <div ref={stageRef} className="paper-flow flex w-full flex-col items-center gap-7">
        {plans.map((plan, planIndex) => {
          const dataUrl = imageMode ? printImagePages[planIndex] : null;
          return (
            <Fragment key={`sheet-${planIndex}`}>
              <FlashcardSheet
                deck={deck}
                plan={plan}
                sheetIndex={planIndex}
                totalCards={totalCards}
                dims={dims}
                fontPx={fontPx}
                scale={scale}
                margins={
                  multi
                    ? resolveMultiCardMargins(options)
                    : resolvePrintMargins(
                        options.margins,
                        options.marginMm,
                        PRINT_MARGIN_DEFAULT_MM,
                      )
                }
                cutGuides={options.cutGuides ?? false}
                accentHex={paperAccent ?? skin.accent}
                brandStripe={skin.theme.id === "classic" && options.printStyle !== "friendly"}
              />
              {dataUrl ? (
                <div
                  key={`image-sheet-${planIndex}`}
                  className="print-only hidden flashcard-image-page"
                  aria-hidden
                >
                  <img src={dataUrl} alt="" />
                </div>
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
