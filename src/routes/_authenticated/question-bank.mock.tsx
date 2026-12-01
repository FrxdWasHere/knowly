import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Dices } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { QuizEngine } from "@/components/quiz/quiz-engine";
import { Button } from "@/components/ui/button";
import { buildQuestionBank, drawQuestions } from "@/lib/question-bank";
import { questionTypes } from "@/lib/schema";
import { useKnowly } from "@/store/knowly";
import type { Difficulty, QuestionType } from "@/lib/types";

const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

function splitList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string" && v.trim() !== "");
  }
  if (typeof value !== "string" || !value.trim()) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const Route = createFileRoute("/_authenticated/question-bank/mock")({
  validateSearch: (search: Record<string, unknown>) => ({
    seed: typeof search.seed === "string" ? search.seed : "",
    count:
      typeof search.count === "string" && Number.isFinite(Number(search.count))
        ? Math.max(1, Math.floor(Number(search.count)))
        : 20,
    subjects: splitList(search.subjects),
    deckIds: splitList(search.deckIds),
    types: splitList(search.types).filter((t): t is QuestionType =>
      (questionTypes as readonly string[]).includes(t),
    ),
    difficulties: splitList(search.difficulties).filter((d): d is Difficulty =>
      (DIFFICULTIES as string[]).includes(d),
    ),
  }),
  head: () => ({
    meta: [
      { title: "Mixed Mock — Seeded Random Mock Exam | Knowly" },
      {
        name: "description",
        content:
          "A timed mixed-subject mock drawn from your question bank — the same seed always draws the same questions.",
      },
      { property: "og:title", content: "Mixed Mock — Knowly" },
      {
        property: "og:description",
        content: "Seeded mixed-subject mock exam from your question bank.",
      },
    ],
  }),
  component: MixedMockRoute,
});

function MixedMockRoute() {
  const search = Route.useSearch();
  const { state } = useKnowly();

  const draw = useMemo(() => {
    if (!search.seed) return null;
    const bank = buildQuestionBank(state.decks);
    return drawQuestions(bank, {
      count: search.count,
      seed: search.seed,
      subjects: search.subjects,
      deckIds: search.deckIds,
      types: search.types,
      difficulties: search.difficulties,
    });
  }, [search, state.decks]);

  const searchKey = JSON.stringify(search);

  return (
    <AppPage>
      {!draw ? (
        <div className="panel grid place-items-center p-16 text-center">
          <p className="font-medium">No seed for this mock</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Mixed mocks are drawn from a seed in the question bank — open the bank, pick your
            filters, and start a mock from there.
          </p>
          <Button className="mt-5" asChild>
            <Link to="/question-bank">Open the question bank</Link>
          </Button>
        </div>
      ) : draw.questions.length === 0 ? (
        <div className="panel grid place-items-center p-16 text-center">
          <p className="font-medium">Nothing to draw</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            No questions match this mock&rsquo;s filters
            {search.subjects.length > 0 && ` (subjects: ${search.subjects.join(", ")})`} — loosen
            the filters in the question bank and try again.
          </p>
          <Button className="mt-5" asChild>
            <Link to="/question-bank">Back to the question bank</Link>
          </Button>
        </div>
      ) : (
        <div key={searchKey}>
          <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Dices className="size-3.5" />
            <span>
              Mixed mock · {draw.questions.length} question
              {draw.questions.length === 1 ? "" : "s"}
              {draw.available < draw.requested && ` (only ${draw.available} in the pool)`}
              {search.subjects.length > 0 && ` · ${search.subjects.join(", ")}`}
            </span>
            <span aria-hidden>·</span>
            <span>
              Seed <code className="font-mono">{draw.seed}</code> — reuse it in the bank to sit this
              exact mock again.
            </span>
          </p>
          <QuizEngine
            exam
            mock={{
              label: `Mixed mock · ${draw.questions.length} questions`,
              seed: draw.seed,
              questions: draw.questions,
              deckIds: draw.deckIds,
            }}
          />
        </div>
      )}
    </AppPage>
  );
}
