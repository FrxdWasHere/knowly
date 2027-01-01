import { createFileRoute, Link, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Swords } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";
import { isSocialConfigured } from "@/lib/social/social-client";
import {
  createRematch,
  isStuckDuel,
  listMyDuels,
  markDuelExpired,
  repairStuckDuel,
} from "@/lib/social/duels";
import { isDuelExpired } from "@/lib/social/duel-scoring";
import {
  hasLoggedRivalrySeasonEnd,
  logRivalrySeasonEnd,
  rivalrySeasonBoard,
} from "@/lib/social/rivalry-seasons";
import { previousRivalrySeasonKey } from "@/lib/social-helpers";
import type { Duel } from "@/lib/social/types";
import { isMyTurnToPlay } from "@/lib/social-helpers";
import {
  CreateDuelForm,
  DuelCard,
  RivalryList,
  RivalrySeasonBoard,
} from "@/components/social/duel-views";
import { useProfiles } from "@/components/social/profile-chip";
import { duelUserIds, loadFriendOptions, type FriendOption } from "@/components/social/social-data";

export const Route = createFileRoute("/_authenticated/duels")({
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.rival === "string" ? { rival: search.rival } : {},
  head: () => ({
    meta: [
      { title: "Duels — Challenge Friends | Knowly" },
      {
        name: "description",
        content:
          "Challenge a friend to a deck, play the same questions, and see who wins. Head-to-head records and rivalries included.",
      },
      { property: "og:title", content: "Duels — Knowly" },
      {
        property: "og:description",
        content: "Async 1v1 deck duels between friends.",
      },
    ],
  }),
  component: DuelsRoute,
});

// R-1: duel detail/play are child routes of this list. A matched child
// only mounts inside the parent's <Outlet /> (same failure/fix as
// decks.$deckId flashcards) — without this, navigating to a duel changed
// the URL and kept showing the list, so duels were unreachable.
function DuelsRoute() {
  const matches = useMatches();
  const childActive = matches.some((match) => match.routeId.startsWith("/_authenticated/duels/"));
  if (childActive) return <Outlet />;
  return (
    <AppPage>
      <DuelsPage />
    </AppPage>
  );
}

type LoadState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "error"; message: string }
  | { status: "ready"; myId: string; duels: Duel[]; friends: FriendOption[] };

function DuelsPage() {
  const { rival } = Route.useSearch();
  const navigate = useNavigate();
  const { state } = useKnowly();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [showForm, setShowForm] = useState(false);

  const loadDuels = async () => {
    if (!isSocialConfigured()) {
      setLoad({ status: "unavailable" });
      return;
    }
    const friends = await loadFriendOptions();
    if (!friends.ok) {
      setLoad(
        friends.code === "signed-out"
          ? { status: "signed-out" }
          : { status: "error", message: friends.error },
      );
      return;
    }
    const listed = await listMyDuels();
    if (!listed.ok) {
      setLoad({ status: "error", message: listed.message });
      return;
    }
    // Expire stale open duels and repair race-wedged ones (Item 11:
    // both scores posted but still "active"), then show the fresh list.
    const stale = listed.data.filter(
      (d) => (d.status === "pending" || d.status === "active") && isDuelExpired(d.expires_at),
    );
    const stuck = listed.data.filter(isStuckDuel);
    if (stale.length || stuck.length) {
      await Promise.all([
        ...stale.map((d) => markDuelExpired(d.id).catch(() => null)),
        ...stuck.map((d) => repairStuckDuel(d).catch(() => null)),
      ]);
      const refreshed = await listMyDuels();
      if (refreshed.ok) {
        setLoad({
          status: "ready",
          myId: friends.myId,
          duels: refreshed.data,
          friends: friends.friends,
        });
        return;
      }
    }
    setLoad({ status: "ready", myId: friends.myId, duels: listed.data, friends: friends.friends });
  };

  useEffect(() => {
    void loadDuels();
  }, []);

  // Feature 138: close out last month's rivalry season once — the app
  // has no cron, so the first Duels visit in a new month posts the
  // season-end feed event (guarded by localStorage so it fires once).
  useEffect(() => {
    if (load.status !== "ready") return;
    const seasonKey = previousRivalrySeasonKey();
    if (hasLoggedRivalrySeasonEnd(seasonKey)) return;
    const board = rivalrySeasonBoard(load.duels, load.myId, seasonKey);
    if (board.reduce((sum, entry) => sum + entry.stats.total, 0) === 0) return;
    void logRivalrySeasonEnd(load.duels, load.myId);
  }, [load]);

  const handleRematch = async (duel: Duel) => {
    const created = await createRematch(duel);
    if (!created.ok) {
      toast.error("Couldn't start the rematch", { description: created.message });
      return;
    }
    toast.success("Rematch created — same deck, fresh questions");
    navigate({ to: "/duels/$duelId", params: { duelId: created.data.id } });
  };

  const duels = load.status === "ready" ? load.duels : [];
  const { profiles } = useProfiles(duelUserIds(duels));

  if (load.status === "loading") {
    return (
      <div>
        <PageHeader eyebrow="Social" title="Duels" description="Loading your duels…" />
        <div className="panel space-y-3 p-6" role="status">
          <div className="skeleton h-4 w-2/5" aria-hidden />
          <p className="text-sm text-muted-foreground">Checking for challenges…</p>
        </div>
      </div>
    );
  }
  if (load.status === "unavailable") {
    return (
      <div>
        <PageHeader
          title="Duels"
          description="Challenge a friend to a deck — same questions, same seed, winner takes the glory (and 25 bonus XP)."
        />
        <p className="empty-state text-sm leading-6">
          Duels need Knowly's online features, which aren't configured in this install yet.
        </p>
      </div>
    );
  }
  if (load.status === "signed-out") {
    return (
      <div>
        <PageHeader
          title="Duels"
          description="Challenge a friend to a deck — same questions, same seed, winner takes the glory (and 25 bonus XP)."
        />
        <p className="panel p-6 text-sm leading-6 text-muted-foreground">
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>{" "}
          to send and play duels.
        </p>
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div>
        <PageHeader
          eyebrow="Social"
          title="Duels"
          description="Something went wrong loading your duels."
        />
        <p className="text-sm text-muted-foreground">{load.message}</p>
        <Button className="mt-4" variant="outline" onClick={() => void loadDuels()}>
          Try again
        </Button>
      </div>
    );
  }

  const myId = load.myId;
  const inbox = duels.filter((d) => d.status === "pending" && d.challenged_id === myId);
  const myTurn = duels.filter(
    (d) => (d.status === "pending" || d.status === "active") && isMyTurnToPlay(d, myId),
  );
  const open = duels.filter((d) => d.status === "pending" || d.status === "active");
  const finished = duels.filter(
    (d) => d.status === "completed" || d.status === "declined" || d.status === "expired",
  );
  const shown = rival
    ? duels.filter((d) => d.challenger_id === rival || d.challenged_id === rival)
    : duels;

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Duels"
        description="Challenge a friend to a deck. Both of you play the same questions — higher score wins, then faster time, then fewer hints."
        action={
          <Button onClick={() => setShowForm((v) => !v)}>
            <Plus /> {showForm ? "Hide form" : "New challenge"}
          </Button>
        }
      />

      {rival && (
        <p className="panel-quiet mb-6 px-5 py-3.5 text-sm text-muted-foreground">
          Showing duels against this friend ·{" "}
          <button
            className="font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => void navigate({ to: "/duels" })}
          >
            Show all
          </button>
        </p>
      )}

      {showForm && (
        <section className="panel mb-6 space-y-5 p-5 sm:p-6">
          <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight">
            <Swords className="size-4 text-primary" /> Challenge a friend
          </h2>
          <CreateDuelForm
            friends={load.friends}
            decks={state.decks}
            onCreated={(duelId) => {
              setShowForm(false);
              void navigate({ to: "/duels/$duelId", params: { duelId } });
            }}
          />
        </section>
      )}

      {inbox.length > 0 && (
        <section className="mb-6">
          <h2 className="eyebrow mb-4">
            Inbox — {inbox.length} challenge{inbox.length === 1 ? "" : "s"} waiting for you
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {inbox.map((d) => (
              <DuelCard key={d.id} duel={d} myId={myId} profiles={profiles} />
            ))}
          </div>
        </section>
      )}

      {myTurn.length > 0 && (
        <section className="mb-6">
          <h2 className="eyebrow mb-4">Your turn</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {myTurn
              .filter((d) => !inbox.some((i) => i.id === d.id))
              .map((d) => (
                <DuelCard key={d.id} duel={d} myId={myId} profiles={profiles} />
              ))}
          </div>
        </section>
      )}

      <section className="mb-6">
        <h2 className="eyebrow mb-4">{rival ? "Duels against this friend" : "All duels"}</h2>
        {shown.length === 0 ? (
          <p className="empty-state text-sm leading-6">
            No duels yet. Send your first challenge above — pick a friend, pick a deck, and may the
            faster brain win.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.map((d) => (
              <DuelCard key={d.id} duel={d} myId={myId} profiles={profiles} />
            ))}
          </div>
        )}
      </section>

      <section className="mb-6">
        <h2 className="eyebrow mb-4">This month&apos;s rivalry board</h2>
        <RivalrySeasonBoard
          duels={duels}
          myId={myId}
          profiles={profiles}
          onRematch={(duel) => void handleRematch(duel)}
        />
      </section>

      <section className="mb-6">
        <h2 className="eyebrow mb-4">Rivalries</h2>
        <RivalryList duels={duels} myId={myId} profiles={profiles} />
      </section>

      {open.length > 0 && finished.length > 0 && (
        <p className="chip">
          {open.length} open · {finished.length} finished
        </p>
      )}
    </div>
  );
}
