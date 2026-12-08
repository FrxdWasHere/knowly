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
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { MathText } from "@/components/math/math-text";
import { LETTERS, paperThemeVars, type ExamPaletteId, type ExamTheme } from "@/lib/exam-print";
import { DEFAULT_DOCUMENT_FONT, documentThemeStyle } from "@/lib/document-themes";
import { readableAccent } from "@/lib/print-colors";
import { displayAnswerLetter, seededShuffle, shuffleQuestionChoices } from "@/lib/question-display";
import { isCardActive, isDue } from "@/lib/srs";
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
  printMarginsToPx,
  resolvePrintMargins,
  type CustomPaperSize,
  type PaperFontScale,
  type PaperOrientation,
  type PaperSizeId,
  type PrintMarginsMm,
} from "@/lib/print-options";
import {
  PRINT_MARGIN_DEFAULT_MM,
  printStylesheet,
} from "@/components/print/course-paper";
import type { Deck, Question, QuestionType } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Which cards print: everything, only what's due, only missed cards, only bookmarked ones. */
export type FlashcardSubset = "all" | "due" | "missed" | "bookmarked";
/** Which faces print: both, or just the fronts / backs. */
export type FlashcardSidesOption = "both" | "front" | "back";

export interface DeckFlashcardsOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: "design" | "friendly";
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
  /** Feature 124 — front-only or back-only printing. */
  sides?: FlashcardSidesOption;
  /** Feature 124 — dashed cut lines plus a scissors marker on card edges. */
  cutGuides?: boolean;
  /** Feature 124 — cards per sheet, A7/A6 only (larger paper stays 1). */
  cardsPerSheet?: 1 | 2 | 4;
  /** Content margin inside each sheet, in millimetres (0–25, Small = 6).
   *  Legacy uniform margin — kept for old saves; `margins` wins when set. */
  marginMm?: number;
  /** Per-side content margins in mm (6 on every side is the old default). */
  margins?: PrintMarginsMm;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
}

export const STORAGE_KEY_DECK_FLASHCARDS_PRINT = "knowly.deck-flashcards-print.v1";

export const defaultDeckFlashcardsOptions: DeckFlashcardsOptions = {
  paper: "a6",
  orientation: "portrait",
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  fontScale: "normal",
  subset: "all",
  typeFilter: "all",
  sides: "both",
  cutGuides: false,
  cardsPerSheet: 1,
  marginMm: 6,
  // No `margins` here on purpose: the studio loads saved options by
  // spreading them over these defaults, and a per-side setting in the
  // defaults would outrank an old save's `marginMm` — the exact
  // margin-dropped-on-reload bug item 2 is about. With `margins`
  // absent, the resolver falls through to `marginMm` (6mm); once the
  // user picks margins in the studio, `margins` is set and wins.
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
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
 * id as seed; ordering items shuffled; matching rights shuffled (lefts stay
 * in stored order); word-bank pool shuffled. Every other type is returned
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
      const rights = seededShuffle(
        pairs.map((pair) => pair.right),
        `${question.id}-match`,
      );
      return {
        ...question,
        pairs: pairs.map((pair, index) => ({
          left: pair.left,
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

/** Two sides per question, front then back. An empty deck yields zero sides. Paused cards are not printed: the sides are built over the active questions only, so numbering ("Card N of M") counts printed cards. */
export function buildFlashcardSides(
  deck: Deck,
  subset: FlashcardSubset = "all",
  typeFilter: QuestionType | "all" = "all",
  now = Date.now(),
): FlashcardSide[] {
  const sides: FlashcardSide[] = [];
  deck.questions
    .filter((question) => isCardActive(deck, question.id))
    .filter((question) => (typeFilter === "all" ? true : question.type === typeFilter))
    .filter((question) => {
      if (subset === "all") return true;
      if (subset === "bookmarked") return deck.bookmarks.includes(question.id);
      const card = deck.srs?.[question.id];
      if (subset === "due") return isDue(card, now);
      if (subset === "missed") return (card?.lapses ?? 0) > 0;
      return true;
    })
    .forEach((question, questionIndex) => {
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
 * Sheets respect the per-sheet cap (A7/A6 only); `cards` counts distinct
 * questions, `sheets` counts printed faces after the face filter.
 */
export function flashcardSheetCount(
  deck: Deck,
  options: DeckFlashcardsOptions,
  now = Date.now(),
): { cards: number; sheets: number } {
  const sides = filterFlashcardFaces(
    buildFlashcardSides(deck, options.subset ?? "all", options.typeFilter ?? "all", now),
    options.sides ?? "both",
  );
  const perSheet = effectiveCardsPerSheet(options);
  return {
    cards: new Set(sides.map((side) => side.question.id)).size,
    sheets: Math.ceil(sides.length / perSheet),
  };
}

/** Feature 124 — "N per sheet" only applies to A7/A6; larger paper stays 1-up. */
export function effectiveCardsPerSheet(options: DeckFlashcardsOptions): 1 | 2 | 4 {
  const paper = normalizeFlashcardsPaper(options.paper);
  if (paper !== "a7" && paper !== "a6") return 1;
  return options.cardsPerSheet === 2 || options.cardsPerSheet === 4
    ? options.cardsPerSheet
    : 1;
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
  const parts = question.answer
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
  const safeCut = (cut: number) =>
    ranges.every((range) => range.end <= cut || range.start >= cut);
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
    const containing = ranges.find(
      (range) => range.start < maxLength && range.end > maxLength,
    );
    cut = containing ? containing.start : maxLength;
  }
  return `${text.slice(0, cut).trimEnd()}…`;
}

/** Smallest a sheet's font auto-shrinks to before the card is flagged as
    clipped instead (#36). */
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
    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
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
  const text = displayAnswer(question);
  return (
    <p className="text-[1.05em] font-medium leading-snug">
      <MathText text={text.trim() ? text : "—"} />
    </p>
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

function BackBody({ side }: { side: FlashcardSide }) {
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
            const raw = question.answer.trim();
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

      {question.explanation && (
        <div className="mt-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Explanation
          </p>
          <p className="mt-1 leading-relaxed">
            <MathText text={question.explanation} />
          </p>
        </div>
      )}
      {question.tutor?.whyCorrect && (
        <div className="mt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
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

/** One card face: header, question, front/back body. With cut guides on,
 * the face wears a dashed border and a scissors marker on its edge. */
function FlashcardFace({
  deck,
  side,
  totalCards,
  fontPx,
  cutGuides,
}: {
  deck: Deck;
  side: FlashcardSide;
  totalCards: number;
  fontPx: number;
  cutGuides: boolean;
}) {
  const isFront = side.kind === "front";
  return (
    <div
      data-flashcard-face
      className={cn(
        "relative h-full overflow-hidden",
        cutGuides && "rounded-sm border border-dashed border-foreground/50 p-2",
      )}
      style={{
        fontSize: fontPx,
        fontFamily: "var(--document-body-font)",
        lineHeight: 1.55,
        color: "var(--document-ink, #1f2937)",
      }}
    >
      {cutGuides && (
        <span aria-hidden className="absolute right-1 top-0.5 text-[10px] text-muted-foreground">
          ✂
        </span>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <p
          className="text-[10px] font-semibold uppercase tracking-[0.2em]"
          style={{ color: "var(--exam-accent)" }}
        >
          Card {side.questionIndex + 1} of {totalCards} · {isFront ? "Front" : "Back"}
        </p>
        <p className="min-w-0 truncate text-[10px] text-muted-foreground">{deck.title}</p>
      </div>
      <div
        className="mb-4 mt-2"
        style={{ borderTop: "1px solid var(--exam-accent)" }}
        aria-hidden
      />
      <span
        className="paper-accent inline-block rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em]"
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
      {isFront ? <FrontBody side={side} /> : <BackBody side={side} />}
    </div>
  );
}

function FlashcardSheet({
  deck,
  sides,
  sheetNumber,
  totalCards,
  totalSheets,
  dims,
  fontPx,
  scale,
  cutGuides,
  margins,
}: {
  deck: Deck;
  /** one face, or 2/4 faces when "N per sheet" is on (A7/A6 only) */
  sides: FlashcardSide[];
  sheetNumber: number;
  totalCards: number;
  totalSheets: number;
  dims: { width: number; height: number };
  fontPx: number;
  scale: number;
  cutGuides: boolean;
  /** Per-side content margins, already resolved to four sides in mm. */
  margins: PrintMarginsMm;
}) {
  // Item 2 — the margin used to be one uniform number; it is now the
  // saved per-side setting (6mm each side is the old default).
  const pads = printMarginsToPx(margins);
  const padLeft = pads.left;
  const padRight = pads.right;
  const padTop = pads.top;
  // Footer clearance: the sheet's footer band sits footerFloor(pad) above
  // the sheet edge, so the card faces end there — the old bottom padding
  // was just `pad` (23px at the default 6mm margin), while the footer band
  // reaches 45px up the sheet, so long card content painted 22px into the
  // footer. The faces are overflow-hidden, so anything past this line is
  // clipped at the footer floor, never overprinted.
  const padBottom = Math.max(pads.bottom, footerFloor(pads.bottom));
  // Overflow detection (#36): the sheet is fixed-size with overflow-hidden,
  // so long content used to be cut off silently — worst on A7. Measure the
  // sheet in the preview and auto-shrink the font for this sheet until it
  // fits; if it still overflows at the floor, flag it instead of printing
  // a cut-off card. The sheet ref reads layout pixels, which the preview
  // scale transform doesn't change.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState(fontPx);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    setFontSize(fontPx);
    setClipped(false);
  }, [fontPx]);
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
    if (!faces.length || contentHeight <= availableHeight + 1) {
      if (clipped) setClipped(false);
      return;
    }
    if (fontSize > MIN_FLASHCARD_FONT_PX) {
      const next = fitFlashcardFontPx(fontSize, contentHeight, availableHeight);
      if (next < fontSize) setFontSize(next);
      else if (!clipped) setClipped(true);
    } else if (!clipped) {
      setClipped(true);
    }
    // Runs after every render of this sheet: the measured content is the
    // side itself, and the font steps above re-render until it fits.
  }, [fontSize, clipped, sides]);
  const perSheet = sides.length;
  // Smaller faces read smaller: a 2-up face at 85%, a 4-up face at 70%.
  const faceFontPx = perSheet === 1 ? fontPx : perSheet === 2 ? fontPx * 0.85 : fontPx * 0.7;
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
          data-overflow={clipped ? "clipped" : undefined}
          className="print-page deck-flashcards relative overflow-hidden bg-card"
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
          {perSheet === 1 ? (
            <div
              style={{
                padding: cssPadding(padTop, padRight, padBottom, padLeft),
                height: "100%",
              }}
            >
              <FlashcardFace
                deck={deck}
                side={sides[0]!}
                totalCards={totalCards}
                fontPx={faceFontPx * shrink}
                cutGuides={cutGuides}
              />
            </div>
          ) : (
            <div
              className={cn(
                "grid h-full gap-2",
                perSheet === 2 ? "grid-cols-1 grid-rows-2" : "grid-cols-2 grid-rows-2",
              )}
              style={{
                // padBottom already reserves the footer floor (see above);
                // the old extra 22px here was a partial allowance for the
                // same band, now subsumed.
                padding: cssPadding(padTop, padRight, padBottom, padLeft),
              }}
            >
              {sides.map((side) => (
                <FlashcardFace
                  key={`${side.question.id}-${side.kind}`}
                  deck={deck}
                  side={side}
                  totalCards={totalCards}
                  fontPx={faceFontPx * shrink}
                  cutGuides={cutGuides}
                />
              ))}
            </div>
          )}
          {clipped && (
            <div
              className="absolute inset-x-0"
              style={{
                bottom: footerBottomOffset(padBottom) + 26,
                paddingLeft: padLeft,
                paddingRight: padRight,
              }}
            >
              <p className="rounded-md border border-warning/50 bg-warning/10 px-2.5 py-1 text-[10px] font-semibold text-warning">
                Content clipped — use a larger paper size
              </p>
            </div>
          )}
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
                page {sheetNumber} of {totalSheets}
              </span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export function DeckFlashcardsPaper({
  deck,
  options,
}: {
  deck: Deck;
  options: DeckFlashcardsOptions;
}) {
  const paper = normalizeFlashcardsPaper(options.paper);
  const dims = getPaperDims(paper, options.orientation, options.customPaper);
  const fontPx = flashcardFontPx(paper, options.fontScale, options.fontSizePt);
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

  const sides = filterFlashcardFaces(
    buildFlashcardSides(deck, options.subset ?? "all", options.typeFilter ?? "all"),
    options.sides ?? "both",
  );
  // Feature 124 — 2 or 4 faces per sheet on A7/A6; fronts and backs stay
  // in matching grid order so double-sided printing still lines up.
  const perSheet = effectiveCardsPerSheet(options);
  const chunks: FlashcardSide[][] = [];
  for (let i = 0; i < sides.length; i += perSheet) chunks.push(sides.slice(i, i + perSheet));
  const totalSheets = chunks.length;
  const totalCards = new Set(sides.map((side) => side.question.id)).size;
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
          /* Every theme prints flashcards in the default Knowly body font
             (DM Sans) — the theme still supplies colours and accents. */
          "--document-body-font": DEFAULT_DOCUMENT_FONT,
          "--document-heading-font": DEFAULT_DOCUMENT_FONT,
          "--exam-accent": paperAccent ?? skin.accent,
          "--exam-accent-print": paperAccent ?? skin.accent,
          "--exam-soft": skin.soft,
          "--exam-border": skin.border,
        } as CSSProperties
      }
    >
      <style>{printStylesheet(dims)}</style>
      <div ref={stageRef} className="paper-flow flex w-full flex-col items-center gap-7">
        {chunks.map((chunk, chunkIndex) => (
          <FlashcardSheet
            key={`sheet-${chunkIndex}`}
            deck={deck}
            sides={chunk}
            sheetNumber={chunkIndex + 1}
            totalCards={totalCards}
            totalSheets={totalSheets}
            dims={dims}
            fontPx={fontPx}
            scale={scale}
            margins={resolvePrintMargins(
              options.margins,
              options.marginMm,
              PRINT_MARGIN_DEFAULT_MM,
            )}
            cutGuides={options.cutGuides ?? false}
          />
        ))}
      </div>
    </div>
  );
}
