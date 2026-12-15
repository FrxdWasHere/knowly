import { useMemo, useState } from "react";
import {
  Check,
  Eye,
  GraduationCap,
  Heart,
  Lightbulb,
  Play,
  RotateCcw,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { shuffleArray } from "@/lib/answers";
import {
  advanceStudyCard,
  answerStudyCard,
  createStudyRoundState,
  DEMO_STUDY_CARDS,
  revealStudyCard,
  resetStudyRound,
  showStudyExplanation,
  showStudyHint,
  studyRoundRecap,
  STUDY_ROUND_HEARTS,
} from "@/lib/onboarding-demos";

/**
 * StudyRoundDemo — a mini study round: 3 cards, 5 hearts, and
 * Hint / Reveal / Explain under the card.
 *
 * Pick an answer: a wrong pick costs a heart, a right one pays 10 XP.
 * Hint shows a hint line, Reveal shows the answer (no heart lost),
 * Explain shows the tutor explanation once the card is answered or
 * revealed. When all 3 cards are done a recap appears with accuracy, XP,
 * and hearts left, plus a Play again reset.
 */
export function StudyRoundDemo() {
  const [state, setState] = useState(createStudyRoundState);
  // UI-only nudge: Explain gives the answer away, so before answering it
  // just says so instead of leaking the explanation.
  const [explainNudge, setExplainNudge] = useState(false);
  const card = DEMO_STUDY_CARDS[state.cardIndex];
  // The demo fixtures grade by option INDEX, so a fixed stored order makes
  // the correct slot predictable every run. Shuffle the option indices once
  // per card and translate the tap back to the stored index before the
  // reducer grades it — `state.selected` and the correct check below both
  // work in stored indices, so the feedback marks follow the shuffle.
  const optionOrder = useMemo(
    () => shuffleArray(card.options.map((_, index) => index)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [card.id],
  );

  if (state.phase === "done") {
    const recap = studyRoundRecap(state, DEMO_STUDY_CARDS.length);
    const heartsLost = STUDY_ROUND_HEARTS - recap.heartsLeft;
    return (
      <div className="rounded-2xl border border-border bg-surface p-4 text-center">
        <Trophy className="mx-auto mb-2 size-8 text-primary" aria-hidden />
        <p className="font-display text-lg font-bold text-foreground">Round complete!</p>
        <div className="mx-auto mt-3 grid max-w-xs grid-cols-3 gap-2 text-center">
          <div className="panel-quiet px-3 py-2.5 text-center">
            <p className="text-lg font-semibold text-foreground">{recap.accuracy}%</p>
            <p className="text-xs text-muted-foreground">Accuracy</p>
          </div>
          <div className="panel-quiet px-3 py-2.5 text-center">
            <p className="text-lg font-semibold text-foreground">{recap.xp} XP</p>
            <p className="text-xs text-muted-foreground">Earned</p>
          </div>
          <div className="panel-quiet px-3 py-2.5 text-center">
            <p className="text-lg font-semibold text-foreground">
              {recap.heartsLeft} / {STUDY_ROUND_HEARTS}
            </p>
            <p className="text-xs text-muted-foreground">Hearts left</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          {recap.correct} of {recap.total} correct
          {heartsLost > 0
            ? ` · ${heartsLost} heart${heartsLost === 1 ? "" : "s"} lost`
            : " · no hearts lost"}
        </p>
        <button
          type="button"
          onClick={() => {
            setState(resetStudyRound());
            setExplainNudge(false);
          }}
          className="mt-4 inline-flex cursor-pointer items-center gap-2 min-h-11 rounded-full border border-primary bg-primary px-5 py-2 shadow-sheet text-sm font-semibold text-primary-foreground transition-paper hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className="size-4" aria-hidden />
          Play again
        </button>
      </div>
    );
  }

  const answered = state.phase === "feedback";

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex items-center gap-1" aria-label={`${state.hearts} hearts left`}>
          {Array.from({ length: STUDY_ROUND_HEARTS }).map((_, i) => (
            <Heart
              key={i}
              className={cn(
                "size-4 transition-colors",
                i < state.hearts ? "fill-destructive text-destructive" : "fill-muted text-muted",
              )}
              aria-hidden
            />
          ))}
        </span>
        <span className="ml-auto flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          <Zap className="size-3 text-primary" aria-hidden />
          {state.xp} XP
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          Card {state.cardIndex + 1} / {DEMO_STUDY_CARDS.length}
        </span>
      </div>

      <p className="font-display text-base font-bold text-foreground">{card.question}</p>

      <div className="mt-3 grid gap-2">
        {optionOrder.map((storedIndex) => {
          const option = card.options[storedIndex]!;
          const isCorrect = storedIndex === card.correctIndex;
          const isPicked = state.selected === storedIndex;
          return (
            <button
              key={option}
              type="button"
              disabled={answered}
              onClick={() => setState((s) => answerStudyCard(s, card, storedIndex))}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                answered && isCorrect && "border-success bg-success text-success-foreground",
                answered &&
                  isPicked &&
                  !isCorrect &&
                  "border-destructive bg-destructive text-destructive-foreground",
                !answered &&
                  "border-border bg-surface-2 text-foreground hover:border-primary hover:bg-surface-hover",
                answered &&
                  !isPicked &&
                  !isCorrect &&
                  "border-border bg-surface text-muted-foreground",
              )}
            >
              {answered && isCorrect && <Check className="size-4 shrink-0" aria-hidden />}
              {answered && isPicked && !isCorrect && <X className="size-4 shrink-0" aria-hidden />}
              {option}
            </button>
          );
        })}
      </div>

      {state.hintShown && !answered && (
        <p className="mt-3 rounded-xl border border-border bg-primary/35 px-3 py-2 text-sm font-semibold text-foreground motion-safe:anim-fade-in">
          Hint: {card.hint}
        </p>
      )}

      {explainNudge && !answered && (
        <p className="mt-3 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted-foreground motion-safe:anim-fade-in">
          The explanation gives the answer away — answer or reveal first, then tap Explain.
        </p>
      )}

      {answered && (
        <div className="mt-3 space-y-2 motion-safe:anim-fade-in">
          <p
            className={cn(
              "rounded-xl px-3 py-2 text-sm font-semibold",
              state.lastCorrect
                ? "bg-success text-success-foreground"
                : "bg-destructive text-destructive-foreground",
            )}
          >
            {state.lastCorrect
              ? "Correct! +10 XP"
              : state.revealed
                ? `The answer is “${card.options[card.correctIndex]}”. No heart lost — but no XP either.`
                : "Not quite — that cost a heart."}
          </p>
          {state.explained ? (
            <p className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm text-foreground">
              <GraduationCap className="mr-1 inline size-4 text-primary" aria-hidden />
              {card.explanation}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setState(showStudyExplanation)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GraduationCap className="size-3.5" aria-hidden />
              Explain
            </button>
          )}
          <div>
            <button
              type="button"
              onClick={() => {
                setState((s) => advanceStudyCard(s, DEMO_STUDY_CARDS.length));
                setExplainNudge(false);
              }}
              className="inline-flex cursor-pointer items-center gap-2 min-h-11 rounded-full border border-primary bg-primary px-5 py-2 shadow-sheet text-sm font-semibold text-primary-foreground transition-paper hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Play className="size-4" aria-hidden />
              {state.cardIndex + 1 >= DEMO_STUDY_CARDS.length ? "See recap" : "Next card"}
            </button>
          </div>
        </div>
      )}

      {!answered && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setState(showStudyHint)}
            disabled={state.hintShown}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
          >
            <Lightbulb className="size-3.5" aria-hidden />
            Hint
          </button>
          <button
            type="button"
            onClick={() => setState(revealStudyCard)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Eye className="size-3.5" aria-hidden />
            Reveal
          </button>
          <button
            type="button"
            onClick={() => setExplainNudge(true)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GraduationCap className="size-3.5" aria-hidden />
            Explain
          </button>
        </div>
      )}
    </div>
  );
}
