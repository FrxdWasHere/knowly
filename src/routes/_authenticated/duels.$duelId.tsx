import { createFileRoute, Link, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, RefreshCw, Swords, X } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useKnowly } from "@/store/knowly";
import { isSocialConfigured, getCurrentUserId } from "@/lib/social/social-client";
import {
  cancelDuel,
  createRematch,
  declineDuel,
  getDuel,
  getHeadToHead,
  listMyDuels,
  markDuelExpired,
} from "@/lib/social/duels";
import { isDuelExpired } from "@/lib/social/duel-scoring";
import type { Duel } from "@/lib/social/types";
import {
  duelOpponentId,
  hasPlayedDuel,
  headToHeadStats,
  isMyTurnToPlay,
} from "@/lib/social-helpers";
import { maybeAwardDuelWinBonus } from "@/lib/social-sync";
import { DuelResultTable, DuelStatusBadge, HeadToHeadCard } from "@/components/social/duel-views";
import { useProfiles, VerifiedBadge, profileName } from "@/components/social/profile-chip";

export const Route = createFileRoute("/_authenticated/duels/$duelId")({
  head: () => ({
    meta: [
      { title: "Duel — Knowly" },
      { name: "description", content: "See the duel result, play your turn, or rematch." },
      { property: "og:title", content: "Duel — Knowly" },
    ],
  }),
  component: DuelDetailRoute,
});

// Keyed by duel id so the previous duel never renders under the next.
function DuelDetailRoute() {
  const { duelId } = Route.useParams();
  const matches = useMatches();
  // R-1: play is a child route — hand over to it via <Outlet /> (see
  // duels.tsx); otherwise the play screen never mounts.
  const childActive = matches.some((match) =>
    match.routeId.startsWith("/_authenticated/duels/$duelId/"),
  );
  if (childActive) return <Outlet />;
  return (
    <AppPage>
      <DuelDetailPage key={duelId} />
    </AppPage>
  );
}

type LoadState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "error"; message: string }
  | { status: "ready"; myId: string; duel: Duel };

function DuelDetailPage() {
  const { duelId } = Route.useParams();
  const navigate = useNavigate();
  const { state, recordSession } = useKnowly();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [h2h, setH2h] = useState<{
    wins: number;
    losses: number;
    draws: number;
    total: number;
  } | null>(null);
  const [allDuels, setAllDuels] = useState<Duel[]>([]);

  const loadDuel = async () => {
    if (!isSocialConfigured()) {
      setLoad({ status: "unavailable" });
      return;
    }
    const myId = await getCurrentUserId();
    if (!myId) {
      setLoad({ status: "signed-out" });
      return;
    }
    const fetched = await getDuel(duelId);
    if (!fetched.ok) {
      setLoad({ status: "error", message: fetched.message });
      return;
    }
    let duel = fetched.data;
    if ((duel.status === "pending" || duel.status === "active") && isDuelExpired(duel.expires_at)) {
      const expired = await markDuelExpired(duel.id);
      if (expired.ok) duel = expired.data;
    }
    setLoad({ status: "ready", myId, duel });
    // Win bonus: the first submitter's win is only payable when they next
    // open the duel (see social-sync.ts) — pay it here if I won. Standing
    // rule: +25 XP is local-only (no history entry, no league sync).
    if (duel.status === "completed" && duel.winner_id === myId) {
      if (maybeAwardDuelWinBonus({ duel, myId, recordSession })) {
        toast.success("Duel win bonus: +25 XP.");
      }
    }
    const opponent = duelOpponentId(duel, myId);
    if (opponent) {
      void getHeadToHead(opponent).then((r) => {
        if (r.ok) setH2h(r.data);
      });
      void listMyDuels().then((r) => {
        if (r.ok) setAllDuels(r.data);
      });
    }
  };

  useEffect(() => {
    void loadDuel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duelId]);

  const duel = load.status === "ready" ? load.duel : null;
  const myId = load.status === "ready" ? load.myId : null;
  const { profiles } = useProfiles(duel ? [duel.challenger_id, duel.challenged_id] : []);
  const opponentId = duel && myId ? duelOpponentId(duel, myId) : null;
  const opponentStats =
    duel && myId && opponentId ? headToHeadStats(allDuels, myId, opponentId) : null;

  if (load.status === "loading") {
    return (
      <div>
        <PageHeader eyebrow="Social · Duel" title="Duel" description="Loading the duel…" />
        <div className="panel space-y-3 p-6" role="status">
          <div className="skeleton h-4 w-2/5" aria-hidden />
          <p className="text-sm text-muted-foreground">Fetching the latest result…</p>
        </div>
      </div>
    );
  }
  if (load.status === "unavailable" || load.status === "signed-out" || load.status === "error") {
    return (
      <div>
        <PageHeader
          eyebrow="Social · Duel"
          title="Duel"
          description="This duel couldn't be opened."
        />
        <p className="text-sm text-muted-foreground">
          {load.status === "unavailable"
            ? "Duels need Knowly's online features, which aren't configured in this install yet."
            : load.status === "signed-out"
              ? "Sign in to view duels."
              : load.message}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/duels">
            <ArrowLeft /> Back to duels
          </Link>
        </Button>
      </div>
    );
  }
  if (!duel || !myId) return null;

  const myTurn = isMyTurnToPlay(duel, myId);
  const iAmChallenged = duel.challenged_id === myId;
  const iAmChallenger = duel.challenger_id === myId;
  const played = hasPlayedDuel(duel, myId);

  const decline = async () => {
    setBusy(true);
    try {
      const result = await declineDuel(duel.id);
      if (!result.ok) {
        toast.error("Could not decline the duel.", { description: result.message });
        return;
      }
      toast.success("Duel declined.");
      setLoad({ status: "ready", myId, duel: result.data });
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      const result = await cancelDuel(duel.id);
      if (!result.ok) {
        toast.error("Could not withdraw the challenge.", { description: result.message });
        return;
      }
      toast.success("Challenge withdrawn.");
      setLoad({ status: "ready", myId, duel: result.data });
    } finally {
      setBusy(false);
    }
  };

  const rematch = async () => {
    setBusy(true);
    try {
      const result = await createRematch(duel);
      if (!result.ok) {
        toast.error("Could not create a rematch.", { description: result.message });
        return;
      }
      toast.success("Rematch sent — same deck, fresh questions.");
      void navigate({ to: "/duels/$duelId", params: { duelId: result.data.id } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Social · Duel"
        title={duel.deck_title}
        description={
          <>
            Duel vs {opponentId ? profileName(profiles, opponentId, myId) : "unknown"}
            {opponentId && profiles.get(opponentId)?.is_verified ? (
              <VerifiedBadge className="ml-1 size-3.5" />
            ) : null}{" "}
            · {duel.question_count} questions · expires{" "}
            {new Date(duel.expires_at).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </>
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DuelStatusBadge status={duel.status} />
            <Button asChild variant="outline" size="sm">
              <Link to="/duels">
                <ArrowLeft /> All duels
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section className="panel space-y-5 p-6 sm:p-7">
            <h2 className="font-display text-lg font-semibold tracking-tight">Result</h2>
            <DuelResultTable duel={duel} myId={myId} profiles={profiles} />
          </section>

          <section className="flex flex-wrap gap-2">
            {myTurn && (
              <Button asChild>
                <Link to="/duels/$duelId/play" params={{ duelId: duel.id }}>
                  <Swords /> Play your turn
                </Link>
              </Button>
            )}
            {played && duel.status !== "completed" && (
              <p className="self-center text-sm text-muted-foreground">
                Your result is in — waiting on your opponent.
              </p>
            )}
            {duel.status === "completed" && (
              <Button variant="outline" onClick={() => void rematch()} disabled={busy}>
                <RefreshCw /> Rematch
              </Button>
            )}
            {iAmChallenged && duel.status === "pending" && (
              <Button variant="outline" onClick={() => void decline()} disabled={busy}>
                <X /> Decline
              </Button>
            )}
            {iAmChallenger && duel.status === "pending" && (
              <Button variant="outline" onClick={() => void withdraw()} disabled={busy}>
                <X /> Withdraw challenge
              </Button>
            )}
            {duel.status === "expired" && (
              <p className="self-center text-sm text-muted-foreground">
                This duel expired after 7 days. Start a rematch from another finished duel, or send
                a fresh challenge.
              </p>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          {opponentId && opponentStats && (
            <section>
              <h2 className="eyebrow mb-4">Head-to-head</h2>
              <HeadToHeadCard
                stats={opponentStats}
                friendId={opponentId}
                friendName={profileName(profiles, opponentId, myId)}
              />
              {h2h && (
                <p className="mt-3 px-1 text-xs leading-5 text-muted-foreground">
                  Server count: {h2h.wins}W · {h2h.losses}L · {h2h.draws}D across {h2h.total}{" "}
                  finished duels.
                </p>
              )}
            </section>
          )}
          <section className="panel p-6 sm:p-7">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              How duels are decided
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Higher score wins. Tied on score, the faster total time wins. Still tied, fewer hints
              wins. Identical on all three is a draw. The winner gets +25 XP on top of normal quiz
              XP — losing still counts as studying.
            </p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Deck snapshot:{" "}
              <code className="break-all rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs">
                {duel.deck_snapshot_id}
              </code>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Decks in your library: {state.decks.length}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
