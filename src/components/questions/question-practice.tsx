import { useMemo, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/math/math-text";
import { checkAnswer } from "@/lib/answers";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleQuestionChoices } from "@/lib/question-display";
import { cn } from "@/lib/utils";
import type { Question } from "@/lib/types";

export function QuestionPractice({
  question,
  onAnswered,
}: {
  question: Question;
  onAnswered?: (correct: boolean) => void;
}) {
  const [response, setResponse] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  // Self-marked types (short-response/essay/practical-task) are never
  // binary-graded here: submitting reveals the rubric/checklist for the
  // learner to mark against, and onAnswered is not called, so no SRS/XP/
  // checkpoint record moves (quiz-engine treatment, CodeRabbit PR #94).
  const selfMarked = isSelfMarkedQuestionType(question.type);
  const [reviewed, setReviewed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // One shuffled display copy per question per attempt: multiple-choice
  // options render from this, and multiple-select gets the same order via
  // InteractiveQuestion. Non-MC/MS types come back as the same reference,
  // untouched. Grading is by option text, so the display copy grades
  // identically to the stored question.
  const displayQuestion = useMemo(
    () => shuffleQuestionChoices(question),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, attempt],
  );

  const submit = (answer = response) => {
    if (result !== null || reviewed || !answer.trim()) return;
    if (selfMarked) {
      setResponse(answer);
      setReviewed(true);
      return;
    }
    const correct = checkAnswer(displayQuestion, answer);
    setResponse(answer);
    setResult(correct);
    onAnswered?.(correct);
  };
  // Flashcards are self-graded ("Got it / Missed it") and never routed
  // through checkAnswer, which must never auto-pass them.
  const selfGrade = (correct: boolean) => {
    if (result !== null) return;
    setResult(correct);
    onAnswered?.(correct);
  };
  const retry = () => {
    setResponse("");
    setResult(null);
    setReviewed(false);
    setAttempt((a) => a + 1);
  };
  const answerReady = isInteractive(displayQuestion.type)
    ? isInteractiveComplete(displayQuestion, response)
    : Boolean(response.trim());

  return (
    <div className="space-y-3.5">
      {question.type === "flashcard" ? (
        <div className="space-y-3.5">
          <div className="panel-quiet p-5">
            <p className="text-xs font-semibold text-muted-foreground">Answer</p>
            <p className="mt-2 text-sm leading-6">
              <MathText text={displayAnswer(question)} />
            </p>
          </div>
          {result === null && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => selfGrade(false)}>
                <X className="size-4" /> Missed it
              </Button>
              <Button onClick={() => selfGrade(true)}>
                <Check className="size-4" /> Got it
              </Button>
            </div>
          )}
        </div>
      ) : question.type === "multiple-choice" && displayQuestion.options?.length ? (
        <div className="grid gap-2">
          {displayQuestion.options.map((option, index) => (
            <button
              key={`${index}-${option}`}
              type="button"
              disabled={result !== null}
              onClick={() => submit(option)}
              className={cn(
                "press min-h-[44px] w-full rounded-2xl border border-border bg-surface-2/40 px-4 py-3 text-left text-sm leading-6 transition-paper hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                response === option &&
                  result === null &&
                  "border-primary/60 bg-primary/10 font-medium shadow-sheet",
                result !== null &&
                  option === displayQuestion.answer &&
                  "border-success/60 bg-success/10 font-medium text-success",
                result === false &&
                  response === option &&
                  "border-destructive/60 bg-destructive/10 font-medium text-destructive",
              )}
            >
              <span className="mr-2.5 font-mono text-xs font-semibold text-muted-foreground">
                {String.fromCharCode(65 + index)}
              </span>
              <MathText text={option} />
            </button>
          ))}
        </div>
      ) : question.type === "true-false" ? (
        <div className="grid grid-cols-2 gap-2">
          {["true", "false"].map((option) => (
            <button
              key={option}
              type="button"
              disabled={result !== null}
              onClick={() => submit(option)}
              className={cn(
                "press min-h-[44px] rounded-2xl border border-border bg-surface-2/40 px-4 py-3.5 text-sm font-semibold capitalize transition-paper hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                result !== null &&
                  option === question.answer.toLowerCase() &&
                  "border-success/60 bg-success/10 font-medium text-success",
                result === false &&
                  response === option &&
                  "border-destructive/60 bg-destructive/10 font-medium text-destructive",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      ) : isInteractive(question.type) ? (
        <InteractiveQuestion
          question={displayQuestion}
          value={response}
          onChange={setResponse}
          disabled={result !== null || reviewed}
          revealed={result !== null || reviewed}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Input
            value={response}
            disabled={result !== null}
            onChange={(event) => setResponse(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
            placeholder="Type your answer…"
            aria-label="Your answer"
          />
          {result === null && (
            <Button disabled={!answerReady} onClick={() => submit()}>
              Check answer
            </Button>
          )}
        </div>
      )}

      {isInteractive(question.type) && result === null && !reviewed && (
        <Button disabled={!answerReady} onClick={() => submit()}>
          {selfMarked ? "Reveal rubric" : "Check answer"}
        </Button>
      )}

      {reviewed && (
        <div
          role="status"
          className="space-y-2 rounded-2xl border border-border bg-surface-2/40 p-4 text-sm leading-6 sm:p-5"
        >
          <p className="font-semibold">Self-marked — not graded here</p>
          <p className="text-muted-foreground">
            Mark your response against the rubric: <MathText text={displayAnswer(question)} />
          </p>
          {question.explanation && (
            <p className="border-t border-border pt-2 text-muted-foreground">
              {question.explanation}
            </p>
          )}
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            <RotateCcw className="size-4" /> Try again
          </Button>
        </div>
      )}

      {result !== null && (
        <div
          role="status"
          className={cn(
            "space-y-2 rounded-2xl border p-4 text-sm leading-6 sm:p-5",
            result ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5",
          )}
        >
          <p
            className={cn(
              "flex items-center gap-2 font-semibold",
              result ? "text-success" : "text-destructive",
            )}
          >
            {result ? <Check className="size-4" /> : <X className="size-4" />}
            {result ? "Correct!" : "Not quite."}
          </p>
          {!result && (
            <p className="text-muted-foreground">
              Correct answer: <MathText text={displayAnswer(question)} />
            </p>
          )}
          {question.explanation && (
            <p className="border-t border-border pt-2 text-muted-foreground">
              {question.explanation}
            </p>
          )}
          {question.incorrectExplanation && !result && (
            <p className="text-muted-foreground">Common mistake: {question.incorrectExplanation}</p>
          )}
          {question.tutor?.simple && (
            <p className="text-muted-foreground">In simple terms: {question.tutor.simple}</p>
          )}
          {!result && (
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              <RotateCcw className="size-4" /> Try again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
