import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Database, Dices, RefreshCw, Search } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TYPE_LABELS } from "@/lib/answers";
import { buildQuestionBank, filterBank, makeMockSeed } from "@/lib/question-bank";
import { questionTypes } from "@/lib/schema";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { Difficulty, QuestionType } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/question-bank/")({
  head: () => ({
    meta: [
      { title: "Question Bank — Every Question, One Pool | Knowly" },
      {
        name: "description",
        content:
          "All your decks' questions in one searchable pool — filter by subject, deck, type or difficulty, then draw a seeded mixed-subject mock test.",
      },
      { property: "og:title", content: "Question Bank — Knowly" },
      {
        property: "og:description",
        content: "One pool of every question, with seeded random draws for fresh mixed mocks.",
      },
    ],
  }),
  component: QuestionBankRoute,
});

function QuestionBankRoute() {
  return (
    <AppPage>
      <QuestionBankPage />
    </AppPage>
  );
}

/** Cap on rendered rows — the pool can hold thousands of questions. */
const ROW_LIMIT = 200;
const MOCK_MIN_COUNT = 5;
const MOCK_MAX_COUNT = 50;
const MOCK_DEFAULT_COUNT = 20;
const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

function QuestionBankPage() {
  const { state } = useKnowly();
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState<string[]>([]);
  const [deckFilter, setDeckFilter] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<QuestionType[]>([]);
  const [diffFilter, setDiffFilter] = useState<Difficulty[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Mixed-mock builder — its own filter set, defaulting to "everything".
  const [mockCount, setMockCount] = useState(MOCK_DEFAULT_COUNT);
  const [mockSubjects, setMockSubjects] = useState<string[]>([]);
  const [mockTypes, setMockTypes] = useState<QuestionType[]>([]);
  const [mockDifficulties, setMockDifficulties] = useState<Difficulty[]>([]);
  const [mockSeed, setMockSeed] = useState(() => makeMockSeed());

  const bank = useMemo(() => buildQuestionBank(state.decks), [state.decks]);
  const subjects = useMemo(
    () => [...new Set(state.decks.map((d) => d.subject))].sort(),
    [state.decks],
  );

  const filtered = useMemo(
    () =>
      filterBank(bank, {
        subjects: subjectFilter,
        deckIds: deckFilter,
        types: typeFilter,
        difficulties: diffFilter,
        search,
      }),
    [bank, subjectFilter, deckFilter, typeFilter, diffFilter, search],
  );

  const mockPoolSize = useMemo(
    () =>
      filterBank(bank, {
        subjects: mockSubjects,
        types: mockTypes,
        difficulties: mockDifficulties,
      }).length,
    [bank, mockSubjects, mockTypes, mockDifficulties],
  );

  const chip = (active: boolean) =>
    cn(
      "press min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
      active
        ? "border-primary/40 bg-primary/10 text-primary"
        : "border-border bg-surface text-muted-foreground shadow-sheet hover:border-primary/40 hover:text-foreground",
    );

  const toggle = <T,>(list: T[], value: T, set: (next: T[]) => void) =>
    set(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  const startMock = () => {
    void navigate({
      to: "/question-bank/mock",
      search: {
        seed: mockSeed.trim() || makeMockSeed(),
        count: Math.min(MOCK_MAX_COUNT, Math.max(MOCK_MIN_COUNT, mockCount || MOCK_DEFAULT_COUNT)),
        subjects: mockSubjects,
        deckIds: [],
        types: mockTypes,
        difficulties: mockDifficulties,
      },
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Question Bank"
        description="Every question from every local deck in one pool — search it, filter it, and draw a seeded mixed-subject mock. The same seed always draws the same questions, so a mock is reproducible."
        action={
          <>
            <span className="chip px-3.5 py-2">
              <Database className="size-3.5" /> {bank.filter((e) => !e.suspended).length} questions
              · {state.decks.length} decks
            </span>
            <PopoutButton />
          </>
        }
      />

      {/* Mixed mock builder */}
      <section className="panel mb-6 space-y-5 p-5 sm:p-6" aria-label="New mixed mock">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow mb-2">Exam practice</p>
            <h2 className="font-display text-xl font-semibold tracking-tight">New mixed mock</h2>
            <p className="mt-1.5 max-w-[65ch] text-sm leading-6 text-muted-foreground">
              Draw {mockCount} random questions from the pool below and sit them as a timed,
              exam-style mock — no feedback until the end. {mockPoolSize} questions match the mock
              filters.
            </p>
          </div>
          <Button
            size="lg"
            className="press min-h-11"
            disabled={mockPoolSize === 0}
            onClick={startMock}
          >
            <Dices /> Start mixed mock
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="grid gap-2 text-sm font-medium">
            Questions
            <Input
              type="number"
              min={MOCK_MIN_COUNT}
              max={MOCK_MAX_COUNT}
              value={mockCount}
              onChange={(e) => setMockCount(Number(e.target.value))}
              className="w-24"
              aria-label="Questions in the mock"
            />
          </label>
          <label className="grid min-w-56 flex-1 gap-2 text-sm font-medium">
            Seed — same seed, same questions
            <span className="flex gap-2">
              <Input
                value={mockSeed}
                onChange={(e) => setMockSeed(e.target.value)}
                className="min-w-0 flex-1 font-mono text-xs"
                aria-label="Mock seed"
              />
              <Button
                variant="outline"
                size="icon"
                onClick={() => setMockSeed(makeMockSeed())}
                title="New random seed"
                aria-label="New random seed"
              >
                <RefreshCw className="size-4" />
              </Button>
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Subjects</span>
          <button onClick={() => setMockSubjects([])} className={chip(!mockSubjects.length)}>
            All subjects
          </button>
          {subjects.map((subject) => (
            <button
              key={subject}
              onClick={() => toggle(mockSubjects, subject, setMockSubjects)}
              className={chip(mockSubjects.includes(subject))}
            >
              {subject}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Types</span>
          {questionTypes.map((t) => (
            <button
              key={t}
              onClick={() => toggle(mockTypes, t as QuestionType, setMockTypes)}
              className={chip(mockTypes.includes(t as QuestionType))}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Difficulty</span>
          {DIFFICULTIES.map((d) => (
            <button
              key={d}
              onClick={() => toggle(mockDifficulties, d, setMockDifficulties)}
              className={cn(chip(mockDifficulties.includes(d)), "capitalize")}
            >
              {d}
            </button>
          ))}
        </div>
      </section>

      {/* Pool browser */}
      <section className="panel mb-6 space-y-5 p-5 sm:p-6" aria-label="Filter the pool">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions, answers, concepts and tags…"
            className="pl-9"
            aria-label="Search the question bank"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Subjects</span>
          <button onClick={() => setSubjectFilter([])} className={chip(!subjectFilter.length)}>
            All subjects
          </button>
          {subjects.map((subject) => (
            <button
              key={subject}
              onClick={() => toggle(subjectFilter, subject, setSubjectFilter)}
              className={chip(subjectFilter.includes(subject))}
            >
              {subject}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Decks</span>
          <button onClick={() => setDeckFilter([])} className={chip(!deckFilter.length)}>
            All decks
          </button>
          {state.decks.map((d) => (
            <button
              key={d.id}
              onClick={() => toggle(deckFilter, d.id, setDeckFilter)}
              className={chip(deckFilter.includes(d.id))}
            >
              <span
                className="mr-1.5 inline-block size-2 rounded-full align-middle"
                style={{ background: d.color }}
              />
              {d.title}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Types</span>
          {questionTypes.map((t) => (
            <button
              key={t}
              onClick={() => toggle(typeFilter, t as QuestionType, setTypeFilter)}
              className={chip(typeFilter.includes(t as QuestionType))}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Difficulty</span>
          {DIFFICULTIES.map((d) => (
            <button
              key={d}
              onClick={() => toggle(diffFilter, d, setDiffFilter)}
              className={cn(chip(diffFilter.includes(d)), "capitalize")}
            >
              {d}
            </button>
          ))}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <span className="icon-tile size-14 bg-primary/10 text-primary">
            <Database className="size-6" aria-hidden />
          </span>
          <p className="font-display text-xl font-semibold text-foreground">No questions match</p>
          <p className="max-w-md text-sm leading-6">
            {bank.length === 0
              ? "Import a deck to fill the bank."
              : bank.some((e) => !e.suspended)
                ? "Loosen the filters or clear the search."
                : "Every card in the bank is paused — resume one from Leeches to see it here."}
          </p>
        </div>
      ) : (
        <section
          className="panel divide-y divide-border overflow-hidden p-0"
          aria-label="Bank questions"
        >
          <p className="border-b border-border bg-surface-2/60 px-5 py-3.5 text-sm text-muted-foreground sm:px-6">
            Showing {Math.min(filtered.length, ROW_LIMIT)} of {filtered.length} matching questions
            {filtered.length > ROW_LIMIT ? " — narrow the filters to see the rest" : ""}. Tap a
            question to see its answer.
          </p>
          {filtered.slice(0, ROW_LIMIT).map((entry) => {
            const key = `${entry.deckId}:${entry.question.id}`;
            const isOpen = expanded === key;
            return (
              <div key={key}>
                <button
                  className="press block min-h-11 w-full px-5 py-4 text-left transition-colors hover:bg-surface-2 sm:px-6"
                  onClick={() => setExpanded(isOpen ? null : key)}
                  aria-expanded={isOpen}
                >
                  <div className="text-[15px] font-medium leading-6">
                    <MathText text={entry.question.question} />
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {entry.deckTitle} · {entry.subject} · {TYPE_LABELS[entry.question.type]} ·{" "}
                    <span className="capitalize">{entry.question.difficulty}</span>
                    {entry.question.concept ? ` · ${entry.question.concept}` : ""}
                  </p>
                </button>
                {isOpen && (
                  <div className="border-t border-border bg-surface-2/60 px-5 py-5 text-sm leading-6 sm:px-6">
                    <p>
                      <span className="eyebrow mr-2">Answer</span>
                      <MathText text={entry.question.answer} />
                    </p>
                    {entry.question.explanation && (
                      <p className="mt-2 leading-6 text-muted-foreground">
                        {entry.question.explanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
