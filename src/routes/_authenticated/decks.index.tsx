import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Star, Plus, Layers, Trash2, Download, Copy } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  MultiSelectToolbar,
  SelectToggleButton,
  SelectionCheckbox,
  SelectionOverlay,
} from "@/components/multi-select";
import { downloadSelectedJson, selectedInOrder, selectionCardClass } from "@/lib/multi-select";
import { useMultiSelect } from "@/lib/use-multi-select";
import { duplicateDeck, exportableDeck } from "@/lib/duplicate";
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
import { Selector } from "@astryxdesign/core/Selector";
import { SrsStatusBadge } from "@/components/srs/srs-status-badge";
import { LabelChips } from "@/components/binder/label-picker";
import { deckSrs } from "@/lib/srs";
import { pathStats } from "@/lib/learning-paths";
import { openImportPanel } from "@/lib/import-panel";
import { useKnowly } from "@/store/knowly";
import { FacetChips, FancyEmpty, ScaleProgress, SearchChip, ViewToggle } from "./library-study-ui";
import { buildFacets, facetMatches, matchesQuery, useLibraryView } from "./library-study-logic";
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
  const { state, updateDeck, deleteDeck, addDeck } = useKnowly();
  const search = Route.useSearch();
  const [q, setQ] = useState(search.q ?? "");
  const [sort, setSort] = useState("recent");
  const [subject, setSubject] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [labelFilter, setLabelFilter] = useState("all");
  const [view, setView] = useLibraryView("knowly.library-view.decks.v1");

  // Dashboard subject chips link here with ?q=<subject>; pick that up even
  // when navigating from an already-open library page.
  useEffect(() => {
    setQ(search.q ?? "");
  }, [search.q]);

  const filtersActive =
    q !== "" || sort !== "recent" || subject !== null || tag !== null || labelFilter !== "all";
  const clearFilters = () => {
    setQ("");
    setSort("recent");
    setSubject(null);
    setTag(null);
    setLabelFilter("all");
  };

  const subjectFacets = useMemo(() => buildFacets(state.decks, (d) => [d.subject]), [state.decks]);
  const tagFacets = useMemo(() => buildFacets(state.decks, (d) => d.tags), [state.decks]);

  const decks = useMemo(() => {
    let list = state.decks.filter(
      (d) =>
        facetMatches(subject, [d.subject]) &&
        facetMatches(tag, d.tags) &&
        (labelFilter === "all" || (d.labelIds ?? []).includes(labelFilter)) &&
        matchesQuery(q, [d.title, d.subject, ...d.tags]),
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
  }, [state.decks, q, sort, subject, tag, labelFilter]);

  const selection = useMultiSelect(decks.map((d) => d.id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectedDecks = selectedInOrder(decks, selection.selected);

  return (
    <div>
      <PageHeader
        eyebrow="Library"
        title="Deck Library"
        description={`${state.decks.length} deck${state.decks.length === 1 ? "" : "s"} stored on this device.`}
        action={
          <div className="flex flex-wrap gap-2">
            <SelectToggleButton selection={selection} total={decks.length} />
            <Button onClick={() => openImportPanel()}>
              <Plus /> Import deck
            </Button>
          </div>
        }
      />

      {state.decks.length > 0 && (
        <div
          className="mb-6 space-y-3 rounded-[calc(var(--radius)+2px)] border-[1.5px] border-border bg-surface p-4 shadow-sheet sm:p-5"
          role="search"
          aria-label="Deck filters"
        >
          <div className="flex flex-wrap items-center gap-3">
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
            <Selector
              label="Sort decks"
              isLabelHidden
              value={sort}
              onChange={(next) => next && setSort(next as typeof sort)}
              options={[
                { value: "recent", label: "Recently studied" },
                { value: "due", label: "Most due now" },
                { value: "title", label: "Title A–Z" },
                { value: "questions", label: "Most questions" },
                { value: "completion", label: "Completion" },
              ]}
            />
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
            <ViewToggle view={view} onChange={setView} label="Deck library layout" />
          </div>
          <FacetChips
            label="Subject"
            facets={subjectFacets}
            selected={subject}
            onSelect={setSubject}
            totalCount={state.decks.length}
            allLabel="All subjects"
          />
          <FacetChips
            label="Tags"
            facets={tagFacets}
            selected={tag}
            onSelect={setTag}
            totalCount={state.decks.length}
            allLabel="All tags"
            prefix="#"
          />
          <div className="flex flex-wrap items-center gap-2">
            <SearchChip query={q} onClear={() => setQ("")} />
            <p
              className="font-mono text-[11px] tabular-nums text-muted-foreground"
              aria-live="polite"
            >
              Showing {decks.length} of {state.decks.length} decks
            </p>
            {filtersActive && (
              <button
                type="button"
                onClick={clearFilters}
                className="press min-h-11 rounded-full px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                Clear all filters
              </button>
            )}
          </div>
        </div>
      )}

      <MultiSelectToolbar
        selection={selection}
        noun="decks"
        total={decks.length}
        actions={[
          {
            label: "Favorite",
            icon: <Star aria-hidden />,
            onClick: () => {
              selectedDecks.forEach((d) => updateDeck(d.id, { favorite: true }));
              toast.success(`${selectedDecks.length} deck(s) favorited`);
              selection.exit();
            },
          },
          {
            label: "Duplicate",
            icon: <Copy aria-hidden />,
            onClick: () => {
              selectedDecks.forEach((d) => addDeck(duplicateDeck(d)));
              toast.success(`${selectedDecks.length} deck(s) duplicated`);
              selection.exit();
            },
          },
          {
            label: "Export JSON",
            icon: <Download aria-hidden />,
            onClick: () =>
              downloadSelectedJson("knowly-decks.json", "deck", selectedDecks.map(exportableDeck)),
          },
          {
            label: "Delete",
            icon: <Trash2 aria-hidden />,
            destructive: true,
            onClick: () => setConfirmBulkDelete(true),
          },
        ]}
      />
      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Delete ${selection.count} deck(s)?`}
        description="The selected decks and their study progress will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          selectedDecks.forEach((d) => deleteDeck(d.id));
          toast.success(`${selectedDecks.length} deck(s) deleted`);
          selection.exit();
        }}
      />
      {decks.length === 0 ? (
        <FancyEmpty
          icon={<Layers className="size-6" aria-hidden />}
          title={state.decks.length === 0 ? "No decks yet" : "No decks match those filters"}
          action={
            state.decks.length === 0 ? (
              <Button className="mt-2 press" asChild>
                <Link to="/generate">Open Prompt Forge</Link>
              </Button>
            ) : filtersActive ? (
              <Button className="mt-2 press" variant="outline" onClick={clearFilters}>
                Clear search &amp; filters
              </Button>
            ) : undefined
          }
        >
          {state.decks.length === 0
            ? "Copy Knowly's instructions into your AI, then bring the finished cards back here."
            : "Try a different search term, or clear the filters to see the whole library."}
        </FancyEmpty>
      ) : (
        <div
          className={cn(
            "stagger",
            view === "grid"
              ? "grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
              : "flex flex-col gap-3",
          )}
        >
          {decks.map((d) => {
            const pct = Math.round((d.masteredIds.length / Math.max(1, d.questions.length)) * 100);
            const srs = deckSrs(d);
            const stageId = d.learningPath ? pathStats(d.learningPath).currentStage?.id : undefined;
            return (
              <div
                key={d.id}
                className={cn(
                  "sticker-card group relative flex overflow-hidden",
                  view === "grid" ? "flex-col" : "flex-col sm:flex-row",
                  selectionCardClass(selection, d.id),
                )}
              >
                <SelectionOverlay selection={selection} id={d.id} label={d.title} />
                <SelectionCheckbox selection={selection} id={d.id} label={d.title} />
                <div
                  className={cn(
                    "shrink-0",
                    view === "grid" ? "h-2 w-full" : "h-2 w-full sm:h-auto sm:w-2",
                  )}
                  style={{ background: d.color }}
                  aria-hidden
                />
                <div
                  className={cn(
                    "flex items-center justify-between gap-2 px-5 pt-4",
                    view === "list" && "sm:order-2 sm:flex-col sm:items-end sm:pt-5",
                  )}
                >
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
                <div className="flex min-w-0 flex-1 flex-col p-5 pt-2 sm:p-6 sm:pt-2">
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
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span className="sticker-chip bg-surface-2 text-foreground">{d.subject}</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {d.questions.length} questions
                    </span>
                  </p>
                  {(d.labelIds?.length ?? 0) > 0 && (
                    <div className="mt-1.5">
                      <LabelChips labels={state.labels} labelIds={d.labelIds} />
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {d.tags.slice(0, 3).map((t) => (
                      <span key={t} className="sticker-chip bg-surface text-muted-foreground">
                        #{t}
                      </span>
                    ))}
                    {d.tags.length > 3 && (
                      <span className="chip font-mono tabular-nums">+{d.tags.length - 3}</span>
                    )}
                  </div>
                  <div className="mt-5">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Completion</span>
                      <span className="font-mono font-semibold tabular-nums">{pct}%</span>
                    </div>
                    <ScaleProgress value={pct} label={`${d.title} completion`} className="mt-2" />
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
