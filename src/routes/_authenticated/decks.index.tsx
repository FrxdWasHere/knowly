import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Star, Plus, Layers } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SrsStatusBadge } from "@/components/srs/srs-status-badge";
import { LabelChips } from "@/components/binder/label-picker";
import { deckSrs } from "@/lib/srs";
import { pathStats } from "@/lib/learning-paths";
import { openImportPanel } from "@/lib/import-panel";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/decks/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search["q"] === "string" ? { q: search["q"] as string } : {},
  head: () => ({
    meta: [
      { title: "Deck Library — Search, Tag & Track Decks | Knowly" },
      {
        name: "description",
        content:
          "Browse your offline deck library: search, sort, favorite and filter decks by tag while tracking completion for each one.",
      },
      { property: "og:title", content: "Deck Library — Knowly" },
      {
        property: "og:description",
        content: "All your locally stored study decks, searchable and sortable.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <DeckLibrary />
    </AppPage>
  ),
});

function DeckLibrary() {
  const { state, updateDeck } = useKnowly();
  const search = Route.useSearch();
  const [q, setQ] = useState(search.q ?? "");
  const [sort, setSort] = useState("recent");
  const [tag, setTag] = useState("all");
  const [labelFilter, setLabelFilter] = useState("all");

  // Dashboard subject chips link here with ?q=<subject>; pick that up even
  // when navigating from an already-open library page.
  useEffect(() => {
    setQ(search.q ?? "");
  }, [search.q]);

  const filtersActive = q !== "" || sort !== "recent" || tag !== "all" || labelFilter !== "all";
  const clearFilters = () => {
    setQ("");
    setSort("recent");
    setTag("all");
    setLabelFilter("all");
  };

  const tags = useMemo(
    () => Array.from(new Set(state.decks.flatMap((d) => d.tags))),
    [state.decks],
  );

  const decks = useMemo(() => {
    let list = state.decks.filter(
      (d) =>
        (tag === "all" || d.tags.includes(tag)) &&
        (labelFilter === "all" || (d.labelIds ?? []).includes(labelFilter)) &&
        (d.title.toLowerCase().includes(q.toLowerCase()) ||
          d.subject.toLowerCase().includes(q.toLowerCase()) ||
          d.tags.some((t) => t.toLowerCase().includes(q.toLowerCase()))),
    );
    list = [...list].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      switch (sort) {
        case "title":
          return a.title.localeCompare(b.title);
        case "questions":
          return b.questions.length - a.questions.length;
        case "due":
          return deckSrs(b).due - deckSrs(a).due;
        case "completion":
          return (
            b.masteredIds.length / Math.max(1, b.questions.length) -
            a.masteredIds.length / Math.max(1, a.questions.length)
          );
        default:
          return (b.lastStudiedAt ?? b.createdAt) - (a.lastStudiedAt ?? a.createdAt);
      }
    });
    return list;
  }, [state.decks, q, sort, tag, labelFilter]);

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Deck Library"
        description={`${state.decks.length} deck${state.decks.length === 1 ? "" : "s"} stored on this device.`}
        action={
          <Button onClick={() => openImportPanel()}>
            <Plus /> Import deck
          </Button>
        }
      />

      <div
        className="panel-quiet mb-6 flex flex-wrap gap-3 p-4 sm:p-5"
        role="search"
        aria-label="Deck filters"
      >
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search decks, subjects, tags…"
            aria-label="Search decks, subjects, tags"
            className="pl-9"
          />
        </div>
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Recently studied</SelectItem>
            <SelectItem value="due">Most due now</SelectItem>
            <SelectItem value="title">Title A–Z</SelectItem>
            <SelectItem value="questions">Most questions</SelectItem>
            <SelectItem value="completion">Completion</SelectItem>
          </SelectContent>
        </Select>
        {tags.length > 0 && (
          <Select value={tag} onValueChange={setTag}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tags</SelectItem>
              {tags.map((t) => (
                <SelectItem key={t} value={t}>
                  #{t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {state.labels.length > 0 && (
          <Select value={labelFilter} onValueChange={setLabelFilter}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All labels</SelectItem>
              {state.labels.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.emoji ? `${l.emoji} ` : ""}
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {state.settings.focusSubjects.length > 0 && (
        <div className="mb-8 flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Your subjects</span>
          {state.settings.focusSubjects.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setQ(q.toLowerCase() === s.toLowerCase() ? "" : s)}
              className={cn(
                "press min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                q.toLowerCase() === s.toLowerCase()
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-surface text-muted-foreground shadow-sheet hover:border-primary/40 hover:text-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {decks.length === 0 ? (
        <div className="empty-state">
          <span className="icon-tile size-14 bg-primary/10 text-primary">
            <Layers className="size-6" aria-hidden />
          </span>
          <p className="font-display text-xl font-semibold text-foreground">
            {state.decks.length === 0 ? "No decks yet" : "No decks match those filters"}
          </p>
          <p className="max-w-md text-sm leading-6">
            {state.decks.length === 0
              ? "Copy Knowly's instructions into your AI, then bring the finished cards back here."
              : "Try a different search term, or clear the filters to see the whole library."}
          </p>
          {state.decks.length === 0 ? (
            <Button className="mt-2 press" asChild>
              <Link to="/generate">Open Prompt Forge</Link>
            </Button>
          ) : (
            filtersActive && (
              <Button className="mt-2 press" variant="outline" onClick={clearFilters}>
                Clear search &amp; filters
              </Button>
            )
          )}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 stagger">
          {decks.map((d) => {
            const pct = Math.round((d.masteredIds.length / Math.max(1, d.questions.length)) * 100);
            const srs = deckSrs(d);
            const stageId = d.learningPath ? pathStats(d.learningPath).currentStage?.id : undefined;
            return (
              <div
                key={d.id}
                className="panel block-hover group relative flex flex-col overflow-hidden p-0"
              >
                <div
                  className="h-1.5 w-full shrink-0"
                  style={{ background: d.color }}
                  aria-hidden
                />
                <div className="flex items-center justify-between gap-2 px-5 pt-4">
                  <SrsStatusBadge deck={d} />
                  <button
                    type="button"
                    aria-label="Toggle favorite"
                    aria-pressed={d.favorite}
                    onClick={() => updateDeck(d.id, { favorite: !d.favorite })}
                    className="press -mr-2 grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-2"
                  >
                    <Star
                      className={cn(
                        "size-4",
                        d.favorite ? "fill-primary text-primary" : "text-muted-foreground",
                      )}
                    />
                  </button>
                </div>
                <div className="flex flex-1 flex-col p-5 pt-2 sm:p-6 sm:pt-2">
                  <span
                    className="icon-tile mb-3 size-11 border border-border"
                    style={{ background: d.color }}
                    aria-hidden
                  />
                  <Link
                    to="/decks/$deckId"
                    params={{ deckId: d.id }}
                    className="font-display text-lg font-semibold tracking-tight transition-colors hover:text-primary"
                  >
                    {d.title}
                  </Link>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {d.subject} · {d.questions.length} questions
                  </p>
                  {(d.labelIds?.length ?? 0) > 0 && (
                    <div className="mt-1.5">
                      <LabelChips labels={state.labels} labelIds={d.labelIds} />
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {d.tags.slice(0, 3).map((t) => (
                      <span key={t} className="chip">
                        #{t}
                      </span>
                    ))}
                  </div>
                  <div className="mt-5">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Completion</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-2.5 text-xs leading-5 text-muted-foreground">
                      {srs.fresh} new · {srs.learning} learning · {srs.young} getting there ·{" "}
                      {srs.mature} solid
                    </p>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
                    {srs.due > 0 && (
                      <Button size="sm" className="press" asChild>
                        <Link to="/review" search={{ deck: d.id }}>
                          Review {srs.due}
                        </Link>
                      </Button>
                    )}
                    <Button size="sm" variant={srs.due > 0 ? "secondary" : "default"} asChild>
                      <Link
                        to="/study/$deckId"
                        params={{ deckId: d.id }}
                        search={{ part: undefined, stageId, activityId: undefined }}
                      >
                        Study
                      </Link>
                    </Button>
                    <Button size="sm" variant="secondary" asChild>
                      <Link to="/arena/$deckId" params={{ deckId: d.id }}>
                        Arena
                      </Link>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openImportPanel({ deckId: d.id })}
                    >
                      <Plus /> Add
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                      <Link to="/decks/$deckId" params={{ deckId: d.id }}>
                        Details
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
