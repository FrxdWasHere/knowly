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
import { documentThemeStyle } from "@/lib/document-themes";
import { readableAccent } from "@/lib/print-colors";
import { displayAnswerLetter, seededShuffle, shuffleQuestionChoices } from "@/lib/question-display";
import { isCardActive, isDue } from "@/lib/srs";
import {
  BLANK_TOKEN,
  countBlanks,
  displayAnswer,
  parseMultipleSelect,
  wordBankPool,
} from "@/lib/interactive";
import { TYPE_LABELS } from "@/lib/answers";
import {
  footerBottomOffset,
  getPaperDims,
  printStylesheet,
  PRINT_MARGIN_PX,
  type PaperFontScale,
  type PaperOrientation,
  type PaperSizeId,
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
};

/** Known paper id passes through; anything else (old or corrupt saves) → A6. */
export function normalizeFlashcardsPaper(value: unknown): PaperSizeId {
  const known: PaperSizeId[] = ["a7", "a6", "a5", "a4", "a3", "letter", "legal", "b5"];
  return typeof value === "string" && (known as string[]).includes(value)
    ? (value as PaperSizeId)
    : "a6";
}

/**
 * Body size follows the sheet: A7 cards read at 11px, A6 at 11.5px, A5 and
 * up at 12.5px (landscape keeps its portrait paper's size). The font-scale
 * option then nudges it one point either way.
 */
export function flashcardFontPx(paper: PaperSizeId, fontScale?: PaperFontScale): number {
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
          case "true-false":
            return (
              <p className="text-[1.1em] font-medium leading-snug">
                {question.answer.trim().toLowerCase() === "true" ? "True" : "False"}
              </p>
            );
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
            if (!question.question.includes(BLANK_TOKEN)) {
              return (
                <p className="text-[1.05em] font-medium leading-snug">
                  <MathText text={answer} />
                </p>
              );
            }
            return (
              <p className="text-[1.05em] leading-snug">
                <FilledBlanksText text={question.question} fills={[answer]} />
              </p>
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
      <p className="mt-3 text-[1.15em] font-medium leading-snug">
        <MathText text={side.question.question} />
      </p>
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
}) {
  const padX = PRINT_MARGIN_PX;
  const padTop = PRINT_MARGIN_PX;
  const padBottom = PRINT_MARGIN_PX;
  const perSheet = sides.length;
  // Smaller faces read smaller: a 2-up face at 85%, a 4-up face at 70%.
  const faceFontPx = perSheet === 1 ? fontPx : perSheet === 2 ? fontPx * 0.85 : fontPx * 0.7;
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
          className="print-page deck-flashcards relative overflow-hidden bg-card"
          style={{
            width: dims.width,
            height: dims.height,
            boxShadow: "0 24px 60px -34px color-mix(in oklab, var(--foreground) 42%, transparent)",
            border: "1px solid color-mix(in oklab, var(--foreground) 12%, transparent)",
          }}
        >
          {perSheet === 1 ? (
            <div
              style={{
                padding: `${padTop}px ${padX}px ${padBottom}px`,
                height: "100%",
              }}
            >
              <FlashcardFace
                deck={deck}
                side={sides[0]!}
                totalCards={totalCards}
                fontPx={faceFontPx}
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
                padding: `${padTop}px ${padX}px ${padBottom + 22}px`,
              }}
            >
              {sides.map((side) => (
                <FlashcardFace
                  key={`${side.question.id}-${side.kind}`}
                  deck={deck}
                  side={side}
                  totalCards={totalCards}
                  fontPx={faceFontPx}
                  cutGuides={cutGuides}
                />
              ))}
            </div>
          )}
          <footer
            className="absolute inset-x-0"
            style={{
              bottom: footerBottomOffset(padBottom),
              paddingLeft: padX,
              paddingRight: padX,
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
  const dims = getPaperDims(paper, options.orientation);
  const fontPx = flashcardFontPx(paper, options.fontScale);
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
            cutGuides={options.cutGuides ?? false}
          />
        ))}
      </div>
    </div>
  );
}
