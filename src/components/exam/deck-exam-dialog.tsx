import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  buildExamFromDeck,
  MAX_EXAM_QUESTIONS,
  partitionPersistableExamQuestions,
} from "@/lib/exams";
import { QUESTION_TYPE_DEFS } from "@/lib/question-types";
import { isCardActive } from "@/lib/srs";
import type { Deck, Difficulty, QuestionType } from "@/lib/types";
import { useKnowlyActions } from "@/store/knowly";

/**
 * Deck behaviour differs (Fred, 21 Dec): the questions are already there, so
 * pick N, filter by question types / difficulties, and those become a proper
 * exam paper.
 */
export function DeckExamDialog({
  deck,
  open,
  onOpenChange,
}: {
  deck: Deck;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { addExam } = useKnowlyActions();
  const navigate = useNavigate();
  const [count, setCount] = useState(Math.min(20, deck.questions.length));
  const [minutes, setMinutes] = useState(30);
  const [types, setTypes] = useState<QuestionType[]>([]);
  const [difficulties, setDifficulties] = useState<Difficulty[]>([]);
  const [shuffle, setShuffle] = useState(true);

  // Persisted-paper rules up front (CodeRabbit PR #94 round 2, A1): a
  // restored deck can hold questions the exam reader would drop on
  // reload (e.g. an over-long prompt). They never enter the paper, the
  // count below only promises questions that will still be there after
  // saving, and the excluded ones are named to the learner.
  const { available, excluded } = useMemo(() => {
    const filtered = deck.questions.filter(
      (q) =>
        // Paused cards never enter the paper (buildExamFromDeck), so the
        // promised count must not include them either.
        isCardActive(deck, q.id) &&
        (!types.length || types.includes(q.type)) &&
        (!difficulties.length || difficulties.includes(q.difficulty)),
    );
    const partition = partitionPersistableExamQuestions(filtered);
    return { available: partition.usable.length, excluded: partition.excluded };
  }, [deck, types, difficulties]);
  const presentTypes = QUESTION_TYPE_DEFS.filter((d) =>
    deck.questions.some((q) => q.type === d.id && isCardActive(deck, q.id)),
  );

  // 0 minutes = untimed; anything negative / non-finite / over the cap must
  // never reach the exam, where a negative limit auto-submits on open.
  const minutesValid = Number.isFinite(minutes) && minutes >= 0 && minutes <= 600;
  // Creation caps an exam at MAX_EXAM_QUESTIONS; say so here instead of
  // silently building a shorter exam than the count asked for.
  const countValid = Number.isFinite(count) && count >= 1 && count <= MAX_EXAM_QUESTIONS;

  const create = () => {
    if (!minutesValid || !countValid || available === 0) return;
    const exam = buildExamFromDeck(deck, {
      count: Math.min(Math.floor(count), available),
      types: types.length ? types : undefined,
      difficulties: difficulties.length ? difficulties : undefined,
      shuffle,
      timeLimitMinutes: minutes > 0 ? Math.floor(minutes) : undefined,
    });
    addExam(exam);
    onOpenChange(false);
    toast.success("Exam created", {
      description: `${exam.sections[0].questions.length} questions from ${deck.title}.`,
    });
    navigate({ to: "/exams/$examId", params: { examId: exam.id } });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Make an exam from this deck</DialogTitle>
          <DialogDescription>
            Pick how many questions and which kinds — they become a proper exam paper you can sit
            and print.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="deck-exam-count">Questions (of {available})</Label>
              <Input
                id="deck-exam-count"
                type="number"
                min={1}
                max={Math.min(available, MAX_EXAM_QUESTIONS)}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                aria-invalid={!countValid}
                aria-describedby={
                  [
                    countValid ? null : "deck-exam-count-error",
                    excluded.length > 0 ? "deck-exam-excluded-note" : null,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                className="min-h-11"
              />
              {countValid && available > MAX_EXAM_QUESTIONS && (
                <p className="mt-1 text-xs opacity-70">
                  One exam holds at most {MAX_EXAM_QUESTIONS.toLocaleString()} questions.
                </p>
              )}
              {!countValid && (
                <p id="deck-exam-count-error" role="alert" className="mt-1 text-xs text-red-600">
                  Enter 1–{MAX_EXAM_QUESTIONS.toLocaleString()} questions (the most one exam can
                  hold).
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="deck-exam-minutes">Minutes (0 = untimed)</Label>
              <Input
                id="deck-exam-minutes"
                type="number"
                min={0}
                max={600}
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
                aria-invalid={!minutesValid}
                aria-describedby={minutesValid ? undefined : "deck-exam-minutes-error"}
                className="min-h-11"
              />
              {!minutesValid && (
                <p id="deck-exam-minutes-error" role="alert" className="mt-1 text-xs text-red-600">
                  Enter 0 for untimed, or 1–600 minutes.
                </p>
              )}
            </div>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Question types</legend>
            <p className="text-xs opacity-70">None ticked = every type in the deck.</p>
            <div className="mt-1 grid grid-cols-2">
              {presentTypes.map((d) => (
                <label key={d.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={types.includes(d.id)}
                    onChange={(e) =>
                      setTypes((t) =>
                        e.target.checked ? [...t, d.id] : t.filter((x) => x !== d.id),
                      )
                    }
                    className="size-4"
                  />
                  {d.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium">Difficulty</legend>
            <div className="mt-1 flex gap-4">
              {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
                <label key={d} className="flex min-h-11 items-center gap-2 text-sm capitalize">
                  <input
                    type="checkbox"
                    checked={difficulties.includes(d)}
                    onChange={(e) =>
                      setDifficulties((t) =>
                        e.target.checked ? [...t, d] : t.filter((x) => x !== d),
                      )
                    }
                    className="size-4"
                  />
                  {d}
                </label>
              ))}
            </div>
          </fieldset>
          {excluded.length > 0 && (
            // Live region: changing the type/difficulty filters changes
            // which questions are excluded, and that must be announced,
            // not just rendered.
            <div id="deck-exam-excluded-note" role="note" aria-live="polite" className="text-sm">
              <p>
                {excluded.length} matching question{excluded.length === 1 ? "" : "s"} can&apos;t be
                carried into an exam paper — {excluded.length === 1 ? "it" : "they"} wouldn&apos;t
                survive saving and reloading, so {excluded.length === 1 ? "it" : "they"} will be
                left out:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 opacity-80">
                {excluded.slice(0, 5).map((q) => (
                  <li key={q.id}>
                    {q.question.length > 80 ? `${q.question.slice(0, 80)}…` : q.question}
                  </li>
                ))}
                {excluded.length > 5 && <li>and {excluded.length - 5} more</li>}
              </ul>
            </div>
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={shuffle}
              onChange={(e) => setShuffle(e.target.checked)}
              className="size-4"
            />
            Shuffle which questions are picked (answers always shuffle)
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" className="min-h-11" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="min-h-11"
            disabled={available === 0 || !countValid || !minutesValid}
            onClick={create}
          >
            Create exam
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
