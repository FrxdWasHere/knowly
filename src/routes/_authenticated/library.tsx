import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Globe, Library, Search } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PublishedDeckCard, PublishedDeckPreview } from "@/components/social/public-library";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getProfilesByIds,
  isSocialConfigured,
  listPublishedDecks,
  listPublishedSubjects,
  remixDeck,
  unpublishDeck,
  type PublishedDeck,
  type PublicProfileSummary,
} from "@/lib/social";
import { LIBRARY_PAGE_SIZE } from "@/lib/social/library-logic";
import { useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({
    meta: [
      { title: "Public Library — Knowly" },
      {
        name: "description",
        content:
          "Browse decks other students published, preview them, and remix one into your library.",
      },
      { property: "og:title", content: "Public Library — Knowly" },
      {
        property: "og:description",
        content: "Decks published by other students — remix one into your library.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <PublicLibraryPage />
    </AppPage>
  ),
});

type ProfileMap = Map<string, PublicProfileSummary>;

function PublicLibraryPage() {
  const { user } = useAuth();
  const { addDeck } = useKnowly();
  const navigate = useNavigate();
  const configured = isSocialConfigured();
  const myId = user?.id ?? null;

  const [decks, setDecks] = useState<PublishedDeck[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<"recent" | "most-remixed">("recent");
  const [subject, setSubject] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [q, setQ] = useState("");
  // The search query is debounced so typing doesn't fire a Supabase
  // query per keystroke; the list only re-loads once typing pauses.
  const [debouncedQ, setDebouncedQ] = useState("");
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [remixBusyId, setRemixBusyId] = useState<string | null>(null);
  const [unpublishBusy, setUnpublishBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q);
      setPage(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  const load = useCallback(async () => {
    if (!configured || !myId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const result = await listPublishedDecks({ sort, subject, q: debouncedQ, page });
    if (!result.ok) {
      setLoadError(result.message);
      setLoading(false);
      return;
    }
    setDecks(result.data.decks);
    setTotal(result.data.total);
    setTotalPages(result.data.totalPages);
    // Best-effort owner names: profiles are only visible to self + friends
    // (RLS), so strangers stay "A Knowly student" — never an error.
    const ownerIds = [...new Set(result.data.decks.map((d) => d.owner_id))];
    const fetched = await getProfilesByIds(ownerIds);
    setProfiles(fetched.ok ? new Map(fetched.data.map((p) => [p.id, p])) : new Map());
    setLoading(false);
  }, [configured, myId, sort, subject, debouncedQ, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // The Subject dropdown lists every subject in the library (item 94) —
  // a distinct-subjects query, loaded once, instead of accumulating
  // subjects from whichever page happens to be showing.
  useEffect(() => {
    if (!configured || !myId) return;
    void listPublishedSubjects().then((result) => {
      if (result.ok) setSubjects(result.data);
    });
  }, [configured, myId]);

  // A new filter / sort / page drops the preview — it may not be on this page.
  useEffect(() => {
    setSelectedId(null);
  }, [sort, subject, debouncedQ, page]);

  const selected = decks.find((d) => d.id === selectedId) ?? null;

  const handleRemix = async (deck: PublishedDeck) => {
    setRemixBusyId(deck.id);
    const result = await remixDeck(deck.id, addDeck);
    setRemixBusyId(null);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success(`Remixed “${deck.title}” into your library`, {
      description: "Your copy is yours to edit — the original is untouched.",
    });
    void navigate({ to: "/decks/$deckId", params: { deckId: result.data.id } });
  };

  const handleUnpublish = async (deck: PublishedDeck) => {
    setUnpublishBusy(true);
    const result = await unpublishDeck(deck.id);
    setUnpublishBusy(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success(`Unpublished “${deck.title}”`, {
      description: "It's out of the public library. Copies others remixed are theirs to keep.",
    });
    setSelectedId(null);
    void load();
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Community"
        title="Public Library"
        description="Decks other students published. Preview one, then remix it into your library — your copy is yours to edit, the original stays untouched."
        action={
          <Link to="/decks">
            <Button variant="outline" size="sm">
              <Library /> Publish from my decks
            </Button>
          </Link>
        }
      />

      {!configured ? (
        <div className="empty-state">
          <span className="icon-tile size-12 bg-primary/10 text-primary">
            <Globe className="size-5" aria-hidden />
          </span>
          <h2 className="font-display text-xl font-semibold text-foreground">
            The library isn&apos;t set up here yet
          </h2>
          <p className="max-w-md text-sm leading-6">
            The public library needs Supabase configured on this device — the online account that
            syncs your library. Until then, everything below stays offline and your solo study works
            exactly as before.
          </p>
        </div>
      ) : !user ? (
        <div className="empty-state">
          <span className="icon-tile size-12 bg-primary/10 text-primary">
            <Library className="size-5" aria-hidden />
          </span>
          <h2 className="font-display text-xl font-semibold text-foreground">
            Sign in to browse the library
          </h2>
          <p className="max-w-md text-sm leading-6">
            Published decks live on your Knowly account, so the library follows you between devices.
            Sign in from the account page, then come back here.
          </p>
          <Link to="/account" className="mt-2 inline-block">
            <Button size="sm">Go to account &amp; sign in</Button>
          </Link>
        </div>
      ) : loading ? (
        <div aria-busy="true" aria-label="Loading the public library">
          <p className="sr-only">Loading the public library…</p>
          <div className="space-y-4">
            <div className="skeleton h-11 w-full" />
            <div className="skeleton h-36 w-full" />
            <div className="skeleton h-36 w-full" />
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {loadError && (
            <div className="panel border-destructive/30 bg-destructive/5 p-5" role="alert">
              <p className="text-sm leading-6 text-muted-foreground">{loadError}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          )}

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search published decks by title or description…"
              aria-label="Search published decks"
              className="pl-9"
            />
          </div>

          <section
            className="panel-quiet flex flex-wrap items-end gap-4 p-4 sm:p-5"
            aria-label="Library filters"
          >
            <div>
              <label htmlFor="library-subject" className="eyebrow">
                Subject
              </label>
              <select
                id="library-subject"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setPage(0);
                }}
                className="mt-2 block min-h-11 rounded-full border border-input bg-surface px-4 py-2 text-sm shadow-sheet"
              >
                <option value="">All subjects</option>
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="eyebrow">Sort by</span>
              <div className="mt-2 flex gap-2" role="group" aria-label="Sort library">
                <Button
                  size="sm"
                  variant={sort === "recent" ? "default" : "outline"}
                  aria-pressed={sort === "recent"}
                  onClick={() => {
                    setSort("recent");
                    setPage(0);
                  }}
                >
                  Newest
                </Button>
                <Button
                  size="sm"
                  variant={sort === "most-remixed" ? "default" : "outline"}
                  aria-pressed={sort === "most-remixed"}
                  onClick={() => {
                    setSort("most-remixed");
                    setPage(0);
                  }}
                >
                  Most remixed
                </Button>
              </div>
            </div>
            <p className="chip ml-auto">
              {total} {total === 1 ? "deck" : "decks"} published
            </p>
          </section>

          {selected && (
            <PublishedDeckPreview
              deck={selected}
              ownerProfile={profiles.get(selected.owner_id) ?? null}
              isMine={selected.owner_id === myId}
              onRemix={() => void handleRemix(selected)}
              remixBusy={remixBusyId === selected.id}
              onUnpublish={() => void handleUnpublish(selected)}
              unpublishBusy={unpublishBusy}
              onClose={() => setSelectedId(null)}
            />
          )}

          {decks.length === 0 && !loadError ? (
            <div className="empty-state">
              <span className="icon-tile size-12 bg-primary/10 text-primary">
                <Globe className="size-5" aria-hidden />
              </span>
              <h2 className="font-display text-xl font-semibold text-foreground">
                Nothing here yet
              </h2>
              <p className="max-w-md text-sm leading-6">
                {debouncedQ
                  ? `No published decks match “${debouncedQ}” — try different words, or clear the search.`
                  : subject
                    ? `No published decks under “${subject}” — try another subject, or be the first to publish one.`
                    : "No one has published a deck yet — be the first. Open one of your decks and hit “Publish to library”."}
              </p>
              <Link to="/decks" className="mt-2 inline-block">
                <Button size="sm">Go to my decks</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-4 stagger">
              {decks.map((deck) => (
                <PublishedDeckCard
                  key={deck.id}
                  deck={deck}
                  ownerProfile={profiles.get(deck.owner_id) ?? null}
                  isMine={deck.owner_id === myId}
                  selected={deck.id === selectedId}
                  onSelect={() =>
                    setSelectedId((current) => (current === deck.id ? null : deck.id))
                  }
                  onRemix={() => void handleRemix(deck)}
                  remixBusy={remixBusyId === deck.id}
                />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <nav
              className="panel-quiet flex flex-wrap items-center justify-between gap-2 p-3"
              aria-label="Library pages"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <p className="text-sm text-muted-foreground">
                Page {page + 1} of {totalPages} · {LIBRARY_PAGE_SIZE} per page
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </Button>
            </nav>
          )}

          <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
            <Globe className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Published decks are public to every signed-in Knowly student. Only publish decks
            you&apos;re happy to share — anyone can remix a copy. You can unpublish your own deck
            any time; copies others already remixed stay theirs.
          </p>
        </div>
      )}
    </div>
  );
}
