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
import { isCardActive } from "@/lib/srs";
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
  marginMmToPx,
  normalizePrintMarginMm,
  printStylesheet,
  type PaperFontScale,
  type PaperOrientation,
  type PaperSizeId,
} from "@/components/print/course-paper";
import type { Deck, Question } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface DeckFlashcardsOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: "design" | "friendly";
  fontScale?: PaperFontScale;
  /** Content margin inside each sheet, in millimetres (0–25, Small = 6). */
  marginMm?: number;
}

export const STORAGE_KEY_DECK_FLASHCARDS_PRINT = "knowly.deck-flashcards-print.v1";

export const defaultDeckFlashcardsOptions: DeckFlashcardsOptions = {
  paper: "a6",
  orientation: "portrait",
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  fontScale: "normal",
  marginMm: 6,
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
export function buildFlashcardSides(deck: Deck): FlashcardSide[] {
  const sides: FlashcardSide[] = [];
  deck.questions
    .filter((question) => isCardActive(deck, question.id))
    .forEach((question, questionIndex) => {
      const display = flashcardDisplay(question);
      sides.push({ kind: "front", questionIndex, question, display });
      sides.push({ kind: "back", questionIndex, question, display });
    });
  return sides;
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

function FlashcardSheet({
  deck,
  side,
  totalCards,
  totalSheets,
  dims,
  fontPx,
  scale,
  marginMm,
}: {
  deck: Deck;
  side: FlashcardSide;
  totalCards: number;
  totalSheets: number;
  dims: { width: number; height: number };
  fontPx: number;
  scale: number;
  marginMm?: number;
}) {
  const isFront = side.kind === "front";
  const sheetNumber = side.questionIndex * 2 + (isFront ? 1 : 2);
  const pad = marginMmToPx(normalizePrintMarginMm(marginMm));
  const padX = pad;
  const padTop = pad;
  const padBottom = pad;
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
          <div
            style={{
              padding: `${padTop}px ${padX}px ${padBottom}px`,
              fontSize: fontPx,
              fontFamily: "var(--document-body-font)",
              lineHeight: 1.55,
              color: "var(--document-ink, #1f2937)",
            }}
          >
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

  const sides = buildFlashcardSides(deck);
  const totalSheets = sides.length;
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
        {sides.map((side) => (
          <FlashcardSheet
            key={`${side.question.id}-${side.kind}`}
            deck={deck}
            side={side}
            totalCards={deck.questions.length}
            totalSheets={totalSheets}
            dims={dims}
            fontPx={fontPx}
            scale={scale}
            marginMm={options.marginMm}
          />
        ))}
      </div>
    </div>
  );
}
