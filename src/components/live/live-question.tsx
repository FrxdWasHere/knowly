/**
 * One live-room question (Knowly 5.1, worker 3).
 *
 * Renders a single room question with the same answer controls the solo
 * quiz uses — option buttons for multiple-choice / true-false, the shared
 * `InteractiveQuestion` for multiple-select / ordering / matching /
 * word-bank, and a text field for fill-blank / short-answer. Grading is
 * the parent's job (`checkAnswer`); this component only collects the
 * serialised `given` string and reports it once.
 *
 * After an answer is submitted the question locks and shows whether the
 * answer was right, the correct answer, and the deck's explanation — the
 * same feedback a solo quiz gives, minus hearts/XP (live rooms score by
 * the room rule, not the solo loop).
 */
import { useState } from "react";
import { Check, Timer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/math/math-text";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { isInteractive } from "@/lib/interactive";
import type { Question } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface LiveQuestionAnswer {
  given: string;
  correct: boolean;
}

export function LiveQuestion({
  question,
  displayQuestion,
  timeLeftMs,
  timeLimitMs,
  submitted,
  onSubmit,
}: {
  /** Original question (grading source of truth). */
  question: Question;
  /** Display copy with choices shuffled for this player. */
  displayQuestion: Question;
  timeLeftMs: number;
  timeLimitMs: number;
  /** The local player's submitted answer for this question, if any. */
  submitted: LiveQuestionAnswer | null;
  onSubmit: (given: string) => void;
}) {
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const timeLeftSeconds = Math.max(0, Math.ceil(timeLeftMs / 1000));
  const urgent = timeLeftMs <= 10_000 && !submitted;
  const interactive = isInteractive(question.type);
  const typed = question.type === "fill-blank" || question.type === "short-answer";
  const choiceOptions =
    question.type === "true-false" ? ["True", "False"] : (displayQuestion.options ?? []);

  const canSubmit =
    !submitted &&
    (interactive
      ? isInteractiveComplete(question, value)
      : typed
        ? value.trim().length > 0
        : selected !== null);

  const submitChoice = (option: string) => {
    if (submitted) return;
    setSelected(option);
    onSubmit(option);
  };

  const submitValue = () => {
    if (!canSubmit) return;
    onSubmit(value);
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="eyebrow">
          {question.type.replace(/-/g, " ")}
          {question.concept ? ` · ${question.concept}` : ""}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold tabular-nums shadow-sheet",
            urgent
              ? "border-destructive/50 bg-destructive/10 text-destructive"
              : "border-border bg-surface text-foreground",
          )}
          aria-live="polite"
        >
          <Timer className="size-4" />
          {timeLeftSeconds}s
        </span>
      </div>

      <div className="mt-4 font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
        <MathText text={question.question} />
      </div>

      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-surface-hover"
        role="progressbar"
        aria-valuenow={Math.round((timeLeftMs / timeLimitMs) * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn(
            "h-full w-full origin-left transition-transform duration-(--motion-standard) ease-(--ease-standard)",
            urgent ? "bg-destructive" : "bg-primary",
          )}
          style={{ transform: `scaleX(${Math.max(0, Math.min(1, timeLeftMs / timeLimitMs))})` }}
        />
      </div>

      {question.type === "multiple-choice" || question.type === "true-false" ? (
        <div className="mt-6 grid gap-2.5">
          {choiceOptions.map((option) => {
            const isChosen = submitted ? submitted.given === option : selected === option;
            const isCorrectOption = option === question.answer;
            return (
              <button
                key={option}
                type="button"
                disabled={submitted !== null}
                onClick={() => submitChoice(option)}
                className={cn(
                  "press flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 text-left text-[15px] transition-paper focus-visible:outline-2 focus-visible:outline-primary",
                  !submitted && "hover:border-primary/50 hover:bg-surface-2/60",
                  submitted && isCorrectOption && "border-success bg-success/10 font-semibold",
                  submitted &&
                    isChosen &&
                    !isCorrectOption &&
                    "border-destructive bg-destructive/10",
                  !submitted && isChosen && "border-primary bg-primary/10 font-medium",
                  submitted && !isChosen && !isCorrectOption && "opacity-60",
                )}
              >
                <span className="min-w-0 flex-1">
                  <MathText text={option} />
                </span>
                {submitted && isCorrectOption && <Check className="size-4 shrink-0 text-success" />}
                {submitted && isChosen && !isCorrectOption && (
                  <X className="size-4 shrink-0 text-destructive" />
                )}
              </button>
            );
          })}
        </div>
      ) : interactive ? (
        <div className="mt-2">
          <InteractiveQuestion
            question={displayQuestion}
            value={value}
            onChange={setValue}
            disabled={submitted !== null}
            revealed={submitted !== null}
          />
          {!submitted && (
            <Button className="mt-5 w-full" disabled={!canSubmit} onClick={submitValue}>
              Submit answer
            </Button>
          )}
        </div>
      ) : typed ? (
        <div className="mt-6 flex gap-2.5">
          <Input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitValue();
            }}
            disabled={submitted !== null}
            placeholder="Type your answer"
            autoFocus
            aria-label="Your answer"
          />
          {!submitted && (
            <Button disabled={!canSubmit} onClick={submitValue}>
              Submit
            </Button>
          )}
        </div>
      ) : null}

      {submitted && (
        <div
          className={cn(
            "anim-fade-up mt-6 rounded-2xl border px-5 py-4 text-sm leading-6",
            submitted.correct
              ? "border-success/50 bg-success/10 text-success"
              : "border-destructive/50 bg-destructive/10 text-destructive",
          )}
        >
          <p className="font-semibold">
            {submitted.correct ? "Correct!" : "Not quite — the answer is shown above."}
          </p>
          {!submitted.correct &&
            question.type !== "multiple-choice" &&
            question.type !== "true-false" && (
              <p className="mt-1 text-foreground">
                Correct answer: <MathText text={question.answer} />
              </p>
            )}
          {question.explanation && (
            <p className="mt-1 text-foreground/80">{question.explanation}</p>
          )}
        </div>
      )}
    </div>
  );
}
