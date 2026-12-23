import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Bookmark, ChevronDown, Search, Table2, X } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { MathText } from "@/components/math/math-text";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { PauseCardButton } from "@/components/srs/pause-card-button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useKnowly } from "@/store/knowly";
import { TYPE_LABELS } from "@/lib/answers";
import { displayAnswer } from "@/lib/interactive";
import { formatDue, isDue, type SrsCard } from "@/lib/srs";
import { questionTypes } from "@/lib/schema";
import { cn } from "@/lib/utils";
import type { Deck, Difficulty, Question, QuestionType } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/cards")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.deckId === "string" ? { deckId: search.deckId } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Card Browser — Every Question Across Every Deck | Knowly" },
      {
        name: "description",
        content:
          "Search, filter and inspect every card in your library — by deck, type, difficulty, bookmark or review status — fully offline.",
      },
      { property: "og:title", content: "Card Browser — Knowly" },
      {
        property: "og:description",
        content: "One searchable table for every card across all decks.",
      },
    ],
  }),
  component: CardBrowserRoute,
});

function CardBrowserRoute() {
  const { deckId } = Route.useSearch();
  return (
    <AppPage>
      <CardBrowserPage key={deckId ?? "all-decks"} />
    </AppPage>
  );
}

type Row = {
  deckId: string;
  deckTitle: string;
  deckColor: string;
  srs: Record<string, SrsCard>;
  q: Question;
};
type SortKey = "deck" | "due" | "weakest" | "difficulty";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "deck", label: "By deck" },
  { key: "due", label: "Soonest due" },
  { key: "weakest", label: "Weakest first" },
  { key: "difficulty", label: "Hardest first" },
];

const DIFF_ORDER: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };

function weaknessOf(card: SrsCard | undefined): number {
  if (!card || card.reps === 0) return -1;
  return card.lapses * 3 + Math.max(0, 2.5 - card.ease) * 4 - Math.min(card.streak, 5);
}

function CardBrowserPage() {
  const { state, updateDeck } = useKnowly();
  const { deckId } = Route.useSearch();
  const [search, setSearch] = useState("");
  const [deckFilter, setDeckFilter] = useState<string[]>(() => (deckId ? [deckId] : []));
  const [typeFilter, setTypeFilter] = useState<QuestionType[]>([]);
  const [diffFilter, setDiffFilter] = useState<Difficulty[]>([]);
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>("deck");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [rowLimit, setRowLimit] = useState(200);
  const deckById = useMemo(() => new Map(state.decks.map((d) => [d.id, d])), [state.decks]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const deck of state.decks) {
      const srs = deck.srs ?? {};
      for (const q of deck.questions) {
        out.push({ deckId: deck.id, deckTitle: deck.title, deckColor: deck.color, srs, q });
      }
    }
    return out;
  }, [state.decks]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const now = Date.now();
    const list = rows.filter(({ deckId, srs, q }) => {
      if (deckFilter.length && !deckFilter.includes(deckId)) return false;
      if (typeFilter.length && !typeFilter.includes(q.type)) return false;
      if (diffFilter.length && !diffFilter.includes(q.difficulty)) return false;
      if (bookmarkedOnly && !deckById.get(deckId)?.bookmarks.includes(q.id)) return false;
      if (dueOnly && !isDue(srs[q.id], now)) return false;
      if (!needle) return true;
      const haystack = [q.question, q.answer, q.concept ?? "", (q.tags ?? []).join(" ")]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
    switch (sort) {
      case "due":
        list.sort((a, b) => (a.srs[a.q.id]?.due ?? 0) - (b.srs[b.q.id]?.due ?? 0));
        break;
      case "weakest":
        list.sort((a, b) => weaknessOf(b.srs[b.q.id]) - weaknessOf(a.srs[a.q.id]));
        break;
      case "difficulty":
        list.sort((a, b) => DIFF_ORDER[b.q.difficulty] - DIFF_ORDER[a.q.difficulty]);
        break;
      default:
        break; // already grouped by deck
    }
    return list;
  }, [rows, search, deckFilter, typeFilter, diffFilter, bookmarkedOnly, dueOnly, sort, deckById]);

  const total = deckId ? rows.filter((row) => row.deckId === deckId).length : rows.length;

  const chip = (active: boolean) =>
    cn(
      "press min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
      active
        ? "border-primary/40 bg-primary/10 text-primary"
        : "border-border bg-surface text-muted-foreground shadow-sheet hover:border-primary/40 hover:text-foreground",
    );

  const hasActiveFilters = Boolean(
    search.trim() ||
    (!deckId && deckFilter.length) ||
    typeFilter.length ||
    diffFilter.length ||
    bookmarkedOnly ||
    dueOnly,
  );
  const clearFilters = () => {
    setSearch("");
    setDeckFilter(deckId ? [deckId] : []);
    setTypeFilter([]);
    setDiffFilter([]);
    setBookmarkedOnly(false);
    setDueOnly(false);
    setExpanded(null);
  };
  // A new filter set is a new list: don't keep a huge row window (or an
  // expanded card that may no longer be visible) from the previous one.
  useEffect(() => {
    setRowLimit(200);
    setExpanded(null);
  }, [search, deckFilter, typeFilter, diffFilter, bookmarkedOnly, dueOnly, sort]);

  const toggleBookmark = (deckId: string, questionId: string) => {
    const deck = state.decks.find((d: Deck) => d.id === deckId);
    if (!deck) return;
    const bookmarks = deck.bookmarks.includes(questionId)
      ? deck.bookmarks.filter((id) => id !== questionId)
      : [...deck.bookmarks, questionId];
    updateDeck(deckId, { bookmarks });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Card Browser"
        description="Every card in your library in one table — search it, filter it, star it, and peek at answers without leaving the page."
        action={
          <>
            <span className="chip px-3.5 py-2" aria-live="polite">
              <Table2 className="size-3.5" aria-hidden /> {filtered.length} of {total} cards
            </span>
            <PopoutButton />
          </>
        }
      />

      <section className="panel mb-6 space-y-5 p-5 sm:p-6" aria-label="Card filters">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions, answers, concepts and tags…"
            className="pl-9 pr-11"
            aria-label="Search cards"
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) setSearch("");
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear card search"
              onClick={() => setSearch("")}
              className="press absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>

        {deckId ? (
          <p className="chip">
            Showing cards from{" "}
            {state.decks.find((deck) => deck.id === deckId)?.title ?? "this deck"}.
          </p>
        ) : (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter by deck"
          >
            <button
              type="button"
              aria-pressed={!deckFilter.length}
              onClick={() => setDeckFilter([])}
              className={chip(!deckFilter.length)}
            >
              All decks
            </button>
            {state.decks.map((d: Deck) => (
              <button
                type="button"
                key={d.id}
                aria-pressed={deckFilter.includes(d.id)}
                onClick={() =>
                  setDeckFilter((f) =>
                    f.includes(d.id) ? f.filter((x) => x !== d.id) : [...f, d.id],
                  )
                }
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
        )}

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter by question type"
        >
          {questionTypes.map((t) => (
            <button
              type="button"
              aria-pressed={typeFilter.includes(t as QuestionType)}
              key={t}
              onClick={() =>
                setTypeFilter((f) =>
                  f.includes(t as QuestionType)
                    ? f.filter((x) => x !== t)
                    : [...f, t as QuestionType],
                )
              }
              className={chip(typeFilter.includes(t as QuestionType))}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter by difficulty"
          >
            {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
              <button
                type="button"
                aria-pressed={diffFilter.includes(d)}
                key={d}
                onClick={() =>
                  setDiffFilter((f) => (f.includes(d) ? f.filter((x) => x !== d) : [...f, d]))
                }
                className={cn(chip(diffFilter.includes(d)), "capitalize")}
              >
                {d}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sort cards">
            <span className="eyebrow mr-1" aria-hidden="true">
              Sort
            </span>
            {SORTS.map((s) => (
              <button
                type="button"
                key={s.key}
                aria-pressed={sort === s.key}
                onClick={() => setSort(s.key)}
                className={chip(sort === s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <Switch
              checked={bookmarkedOnly}
              onCheckedChange={setBookmarkedOnly}
              aria-label="Bookmarked only"
            />
            Bookmarked only
          </label>
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <Switch checked={dueOnly} onCheckedChange={setDueOnly} aria-label="Due only" />
            Due for review
          </label>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <span className="icon-tile size-14 bg-primary/10 text-primary">
            <Table2 className="size-6" aria-hidden />
          </span>
          <p className="font-display text-xl font-semibold text-foreground">No cards match</p>
          <p className="max-w-md text-sm leading-6">
            {total === 0
              ? "Import a deck to browse its cards here."
              : "Loosen the filters or clear the search."}
          </p>
          {total > 0 && hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="press mt-4 inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
            >
              Clear search &amp; filters
            </button>
          )}
        </div>
      ) : (
        <section className="panel divide-y divide-border overflow-hidden p-0">
          {filtered.slice(0, rowLimit).map(({ deckId, deckTitle, deckColor, srs, q }) => {
            const key = `${deckId}:${q.id}`;
            const isOpen = expanded === key;
            const bookmarked = deckById.get(deckId)?.bookmarks.includes(q.id) ?? false;
            const card = srs[q.id];
            return (
              <div
                key={key}
                className={cn("transition-colors", isOpen ? "bg-primary/5" : "hover:bg-surface-2")}
              >
                <div className="flex items-start gap-2 px-3 py-2 sm:px-4">
                  <button
                    type="button"
                    onClick={() => toggleBookmark(deckId, q.id)}
                    aria-pressed={bookmarked}
                    aria-label={bookmarked ? "Remove bookmark" : "Bookmark card"}
                    className="press grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-hover"
                  >
                    <Bookmark
                      className={cn(
                        "size-4",
                        bookmarked ? "fill-primary text-primary" : "text-muted-foreground",
                      )}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : key)}
                    aria-expanded={isOpen}
                    aria-controls={`card-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                    className="press min-h-11 min-w-0 flex-1 rounded-2xl px-2 py-2 text-left"
                  >
                    <p className="truncate text-[15px] font-medium leading-6" title={q.question}>
                      <MathText text={q.question} />
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full" style={{ background: deckColor }} />
                        {deckTitle}
                      </span>
                      <span>·</span>
                      <span>{TYPE_LABELS[q.type]}</span>
                      <span>·</span>
                      <span className="capitalize">{q.difficulty}</span>
                      {q.concept && (
                        <>
                          <span>·</span>
                          <span>
                            <MathText text={q.concept} />
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                  <span
                    className={cn(
                      "chip mt-2 shrink-0",
                      !card || card.reps === 0
                        ? "bg-secondary text-muted-foreground"
                        : isDue(card)
                          ? "bg-primary/15 text-primary"
                          : "bg-success/15 text-success",
                    )}
                  >
                    {!card || card.reps === 0
                      ? "New"
                      : isDue(card)
                        ? "Due now"
                        : formatDue(card.due)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : key)}
                    aria-expanded={isOpen}
                    aria-controls={`card-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                    aria-label={isOpen ? "Collapse card" : "Expand card"}
                    className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover"
                  >
                    <ChevronDown
                      className={cn(
                        "size-4 transition-transform motion-reduce:transition-none",
                        isOpen && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>
                </div>
                {isOpen && (
                  <div
                    id={`card-answer-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                    className="border-t border-border bg-surface-2/60 px-5 py-5 sm:px-6"
                  >
                    <p className="eyebrow">Answer</p>
                    <p className="mt-2 text-[15px] leading-7">
                      <MathText text={displayAnswer(q)} />
                    </p>
                    <QuestionRationales question={q} />
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Link
                        to="/decks/$deckId"
                        params={{ deckId }}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium shadow-sheet transition-colors hover:border-primary/40"
                      >
                        Open deck
                      </Link>
                      <PauseCardButton deckId={deckId} questionId={q.id} />
                      <span className="text-xs text-muted-foreground">
                        Pause hides the card from study · flag marks it broken
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length > rowLimit && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Showing {rowLimit} of {filtered.length} cards — narrow the filters or show more.
              </p>
              <button
                type="button"
                onClick={() => setRowLimit((n) => n + 200)}
                className="press min-h-11 rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium shadow-sheet transition-colors hover:border-primary/40"
              >
                Show 200 more
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
