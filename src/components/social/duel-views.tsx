/**
 * Duel views (Knowly 5.1 worker 4): inbox cards, side-by-side results,
 * head-to-head records and the challenge form.
 *
 * Scoring is never recomputed here — `decideDuelWinner` in
 * `src/lib/social/duel-scoring.ts` is the only rule, and these views read
 * the stored winner (or recompute it from the stored results via
 * `duelOutcome` for display). A completed duel with a null winner is a
 * draw (dead tie: same score, time and hints).
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Crown, Handshake, Swords, Timer, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { MAX_DUEL_QUESTIONS, createDuel } from "@/lib/social/duels";
import { currentRivalrySeasonBoard, type RivalrySeasonEntry } from "@/lib/social/rivalry-seasons";
import { getCurrentUserId } from "@/lib/social/social-client";
import { saveShareLink } from "@/lib/share-links";
import { createId } from "@/lib/id";
import { buildDeckShareSnapshot } from "@/lib/share-content";
import {
  createDuelSeed,
  duelOpponentId,
  duelOutcome,
  duelResultPair,
  duelSide,
  encodeLocalSnapshotId,
  encodeShareSnapshotId,
  formatDuelTime,
  hasPlayedDuel,
  headToHeadByOpponent,
  isMyTurnToPlay,
  type AnyDuel,
  type HeadToHeadStats,
} from "@/lib/social-helpers";
import { DUEL_WIN_BONUS_XP } from "@/lib/social/duel-scoring";
import type { Deck } from "@/lib/types";
import type { DuelResult, SocialProfile } from "@/lib/social/types";
import { ProfileChip, VerifiedBadge, profileName } from "./profile-chip";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<AnyDuel["status"], string> = {
  pending: "Waiting to play",
  active: "In progress",
  completed: "Finished",
  declined: "Declined",
  expired: "Expired",
};

export function DuelStatusBadge({ status }: { status: AnyDuel["status"] }) {
  return (
    <Badge
      variant={
        status === "completed"
          ? "default"
          : status === "declined" || status === "expired"
            ? "secondary"
            : "outline"
      }
    >
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** Side-by-side score / time / hints for a finished (or half-played) duel. */
export function DuelResultTable({
  duel,
  myId,
  profiles,
}: {
  duel: AnyDuel;
  myId: string;
  profiles: Map<string, SocialProfile>;
}) {
  const { challenger, challenged } = duelResultPair(duel);
  const outcome = duelOutcome(duel);
  const winnerId =
    outcome === "challenger"
      ? duel.challenger_id
      : outcome === "challenged"
        ? duel.challenged_id
        : null;
  const rows: {
    label: string;
    value: (r: DuelResult | null) => string;
    better: (r: DuelResult | null, other: DuelResult | null) => boolean;
  }[] = [
    {
      label: "Score",
      value: (r) => (r ? `${r.score} / ${r.total}` : "—"),
      better: (r, o) => !!r && !!o && r.score > o.score,
    },
    {
      label: "Time",
      value: (r) => (r ? formatDuelTime(r.time_ms) : "—"),
      better: (r, o) => !!r && !!o && r.time_ms < o.time_ms,
    },
    {
      label: "Hints",
      value: (r) => (r ? String(r.hints_used) : "—"),
      better: (r, o) => !!r && !!o && r.hints_used < o.hints_used,
    },
  ];
  const side = (id: string, result: DuelResult | null, other: DuelResult | null) => (
    <div
      className={cn(
        "relative min-w-0 overflow-hidden rounded-[20px] border p-5 transition-paper",
        winnerId === id
          ? "border-primary/40 bg-primary/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
          : "border-border bg-surface",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <ProfileChip profiles={profiles} userId={id} myId={myId} />
        {winnerId === id && (
          <span className="chip shrink-0 border-primary/40 bg-primary/10 text-primary">
            <Crown className="size-3.5" /> Winner
          </span>
        )}
      </div>
      {result ? (
        <dl className="mt-4 space-y-2.5 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd
                className={cn(
                  "font-semibold tabular-nums",
                  row.better(result, other) && "text-primary",
                )}
              >
                {row.value(result)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Hasn't played yet.</p>
      )}
    </div>
  );
  return (
    <div>
      {duel.status === "completed" && outcome === "draw" && (
        <p className="panel-quiet mb-4 flex items-center gap-2.5 px-5 py-4 text-sm font-medium">
          <Handshake className="size-4" /> Dead tie — same score, time and hints. It's a draw.
        </p>
      )}
      {duel.status === "completed" && winnerId === myId && (
        <p className="mb-4 flex items-center gap-2.5 rounded-2xl border border-primary/40 bg-primary/10 px-5 py-4 text-sm font-medium">
          <Trophy className="size-4 text-primary" /> You won — +{DUEL_WIN_BONUS_XP} XP bonus.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {side(duel.challenger_id, challenger, challenged)}
        {side(duel.challenged_id, challenged, challenger)}
      </div>
    </div>
  );
}

/** One duel in a list, with the action that matters most right now. */
export function DuelCard({
  duel,
  myId,
  profiles,
}: {
  duel: AnyDuel;
  myId: string;
  profiles: Map<string, SocialProfile>;
}) {
  const opponentId = duelOpponentId(duel, myId);
  const myTurn = isMyTurnToPlay(duel, myId);
  const iChallenged = duelSide(duel, myId) === "challenged" && duel.status === "pending";
  return (
    <article className="panel hover-lift space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-display font-semibold tracking-tight">
            <Swords className="size-4 shrink-0 text-primary" />
            <span className="truncate">{duel.deck_title}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {opponentId ? (
              <>
                vs <ProfileChip profiles={profiles} userId={opponentId} myId={myId} size="sm" />
              </>
            ) : (
              "Unknown opponent"
            )}{" "}
            · {duel.question_count} questions ·{" "}
            {new Date(duel.created_at).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
            {duel.status === "pending" || duel.status === "active" ? (
              <>
                {" "}
                · expires{" "}
                {new Date(duel.expires_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
              </>
            ) : null}
          </p>
        </div>
        <DuelStatusBadge status={duel.status} />
      </div>
      {duel.status === "completed" && (
        <p className="text-sm text-muted-foreground">
          {duelOutcome(duel) === "draw" ? (
            "Draw."
          ) : duel.winner_id === myId ? (
            "You won."
          ) : (
            <span className="inline-flex items-center gap-1">
              {profileName(profiles, duel.winner_id ?? "", myId)}
              {profiles.get(duel.winner_id ?? "")?.is_verified ? (
                <VerifiedBadge className="size-3.5" />
              ) : null}
              {" won."}
            </span>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant={myTurn ? "default" : "outline"}>
          <Link to="/duels/$duelId" params={{ duelId: duel.id }}>
            {myTurn ? "Play your turn" : "View duel"}
          </Link>
        </Button>
        {iChallenged && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Timer className="size-3.5" /> You were challenged — accept by playing, or decline
            inside.
          </span>
        )}
        {hasPlayedDuel(duel, myId) && duel.status !== "completed" && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            Result submitted — waiting on your opponent.
          </span>
        )}
      </div>
    </article>
  );
}

/** Head-to-head record card for one friend. */
export function HeadToHeadCard({
  stats,
  friendName,
  friendId,
  isVerified = false,
}: {
  stats: HeadToHeadStats;
  friendName: string;
  friendId: string;
  /** True when Fred has verified this friend in the Supabase dashboard. */
  isVerified?: boolean;
}) {
  return (
    <article className="panel hover-lift space-y-3 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-display font-semibold tracking-tight">{friendName}</span>
          {isVerified ? <VerifiedBadge /> : null}
        </span>
        {stats.isRivalry && (
          <Badge variant="default" className="gap-1">
            <Trophy className="size-3" /> Rivalry
          </Badge>
        )}
      </div>
      <p className="font-display text-lg">
        <span className="font-bold text-success">{stats.wins}W</span>
        {" · "}
        <span className="font-bold text-destructive">{stats.losses}L</span>
        {" · "}
        <span className="font-bold">{stats.draws}D</span>
        <span className="text-muted-foreground"> across {stats.total} duels</span>
      </p>
      <p className="text-xs text-muted-foreground">
        {stats.bestScore
          ? `Best score ${stats.bestScore.score}/${stats.bestScore.total} (${stats.bestPercentage}%)`
          : "No finished duels yet."}
        {stats.currentWinStreak > 1 ? ` · ${stats.currentWinStreak}-win streak` : ""}
      </p>
      <Button asChild size="sm" variant="outline">
        <Link to="/duels" search={{ rival: friendId }}>
          View duels
        </Link>
      </Button>
    </article>
  );
}

/** Per-opponent records, rivalries first. */
export function RivalryList({
  duels,
  myId,
  profiles,
}: {
  duels: AnyDuel[];
  myId: string;
  profiles: Map<string, SocialProfile>;
}) {
  const grouped = headToHeadByOpponent(duels, myId);
  if (!grouped.length) {
    return (
      <p className="empty-state text-sm leading-6">
        No finished duels yet — challenge a friend and your rivalry record will show up here.
      </p>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {grouped.map(({ friendId, stats }) => (
        <HeadToHeadCard
          key={friendId}
          stats={stats}
          friendId={friendId}
          friendName={profileName(profiles, friendId, myId)}
          isVerified={profiles.get(friendId)?.is_verified ?? false}
        />
      ))}
    </div>
  );
}

export interface FriendOption {
  id: string;
  displayName: string;
}

/**
 * Feature 138: the monthly rivalry board. Pairs ranked by duels played
 * this month, then by win streak — with a one-tap Rematch shortcut from
 * each row (same deck, new seed, via `createRematch`). Renders nothing
 * when nobody has finished a duel this month yet.
 */
export function RivalrySeasonBoard({
  duels,
  myId,
  profiles,
  onRematch,
}: {
  duels: AnyDuel[];
  myId: string;
  profiles: Map<string, SocialProfile>;
  /** Called with the pair's latest finished duel; the caller creates the rematch. */
  onRematch: (duel: AnyDuel) => void;
}) {
  const { seasonLabel, board } = currentRivalrySeasonBoard(duels, myId);
  if (board.length === 0) {
    return (
      <p className="empty-state text-sm leading-6">
        No finished duels in {seasonLabel} yet — the board fills up as you and your rivals play.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p className="eyebrow">{seasonLabel} season</p>
      <ol className="space-y-2.5">
        {board.map((entry: RivalrySeasonEntry, index) => {
          const friendName = profileName(profiles, entry.friendId, myId);
          const lastDuel = entry.lastDuelId
            ? duels.find((duel) => duel.id === entry.lastDuelId)
            : undefined;
          return (
            <li
              key={entry.friendId}
              className="flex flex-wrap items-center gap-3.5 rounded-2xl border border-border bg-surface px-4 py-3.5 shadow-sheet transition-paper hover:bg-surface-2/60"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-primary/10 font-display text-sm font-bold">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-display font-semibold tracking-tight">
                  <span className="truncate">{friendName}</span>
                  {profiles.get(entry.friendId)?.is_verified ? <VerifiedBadge /> : null}
                  {entry.stats.isRivalry && (
                    <Badge variant="default" className="gap-1">
                      <Trophy className="size-3" /> Rivalry
                    </Badge>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {entry.stats.wins}W · {entry.stats.losses}L · {entry.stats.draws}D across{" "}
                  {entry.stats.total} {entry.stats.total === 1 ? "duel" : "duels"}
                  {entry.stats.currentWinStreak > 1
                    ? ` · ${entry.stats.currentWinStreak}-win streak`
                    : ""}
                </span>
              </span>
              {lastDuel && (
                <Button size="sm" variant="outline" onClick={() => onRematch(lastDuel)}>
                  <Swords className="size-3.5" /> Rematch
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Clamp a typed question count to the picker's cap (the smaller of
 * the deck size and MAX_DUEL_QUESTIONS). The `max` attribute alone
 * does not stop typing past it: the input displayed e.g. 999 while
 * submit() silently sent the capped count (CodeRabbit PR #127
 * re-review). Values at or below the cap pass through untouched, so
 * clearing the field mid-edit still works; the submitted `count`
 * derivation keeps its own clamp as the backstop.
 */
export function clampDuelQuestionCount(value: number, maxQuestions: number): number {
  return Math.min(value, Math.max(1, maxQuestions));
}

/**
 * Challenge form. Publishing the deck first is the normal path: the duel
 * stores a `share:<token>` snapshot so the opponent gets the exact same
 * questions. If publishing fails, it falls back to `local:<deckId>` and
 * says so — the opponent then needs the same deck locally.
 */
export function CreateDuelForm({
  friends,
  decks,
  onCreated,
}: {
  friends: FriendOption[];
  decks: Deck[];
  onCreated: (duelId: string) => void;
}) {
  const [friendId, setFriendId] = useState(friends[0]?.id ?? "");
  const [deckId, setDeckId] = useState(decks[0]?.id ?? "");
  const [questionCount, setQuestionCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const deck = decks.find((d) => d.id === deckId);
  // Cap the picker at MAX_DUEL_QUESTIONS before any snapshot is
  // published in submit(); createDuel enforces the same cap.
  const maxQuestions = Math.min(deck?.questions.length ?? 0, MAX_DUEL_QUESTIONS);
  const count = Math.max(1, Math.min(questionCount || 1, Math.max(1, maxQuestions)));

  const submit = async () => {
    if (!friendId || !deck || busy) return;
    setBusy(true);
    try {
      const myId = await getCurrentUserId();
      if (!myId) {
        toast.error("Sign in to challenge a friend.");
        return;
      }
      let snapshotId = encodeLocalSnapshotId(deck.id);
      let published = false;
      try {
        // SEC-13: scoped, expiring snapshot row — never the deck's own
        // share link (which could be restricted, so the opponent could
        // not read it, or anyone, silently reused forever).
        const saved = await saveShareLink({
          ownerId: myId,
          resourceType: "deck",
          resourceId: `duel:${createId("duel-snapshot")}`,
          title: deck.title,
          payload: buildDeckShareSnapshot(deck),
          visibility: "anyone",
          allowedEmails: [],
          expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        });
        snapshotId = encodeShareSnapshotId(saved.token);
        published = true;
      } catch (error) {
        console.warn("[Duels] Could not publish a share snapshot; using a local deck id.", error);
      }
      const created = await createDuel({
        challenged_id: friendId,
        deck_snapshot_id: snapshotId,
        deck_title: deck.title,
        question_count: count,
        seed: createDuelSeed(),
      });
      if (!created.ok) {
        toast.error("Could not create the duel.", { description: created.message });
        return;
      }
      if (!published) {
        toast.warning(
          "Duel created, but the deck couldn't be published — your friend needs the same deck in their library to play.",
        );
      } else {
        toast.success("Duel sent");
      }
      onCreated(created.data.id);
    } finally {
      setBusy(false);
    }
  };

  if (!friends.length) {
    return (
      <p className="text-sm leading-6 text-muted-foreground">
        Add a friend first — duels are between friends. Once you've added someone on the{" "}
        <Link to="/friends" className="font-medium text-primary underline-offset-4 hover:underline">
          Friends page
        </Link>
        , come back here to challenge them.
      </p>
    );
  }
  if (!decks.length) {
    return (
      <p className="text-sm leading-6 text-muted-foreground">Import a deck first to duel on it.</p>
    );
  }
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="duel-friend">Challenge</Label>
          <select
            id="duel-friend"
            className="min-h-11 w-full rounded-2xl border border-input bg-surface px-3.5 py-2.5 text-sm transition-paper focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
          >
            {friends.map((f) => (
              <option key={f.id} value={f.id}>
                {f.displayName}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="duel-deck">Deck</Label>
          <select
            id="duel-deck"
            className="min-h-11 w-full rounded-2xl border border-input bg-surface px-3.5 py-2.5 text-sm transition-paper focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
            value={deckId}
            onChange={(e) => setDeckId(e.target.value)}
          >
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} ({d.questions.length} questions)
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="duel-count">Questions (1–{maxQuestions})</Label>
        <Input
          id="duel-count"
          type="number"
          min={1}
          max={Math.max(1, maxQuestions)}
          // Displayed value is clamped too: switching to a smaller
          // deck must not leave a stale count above the cap on
          // screen while submit() sends the capped one.
          value={clampDuelQuestionCount(questionCount, maxQuestions)}
          onChange={(e) =>
            setQuestionCount(clampDuelQuestionCount(Number(e.target.value), maxQuestions))
          }
        />
        <p className="text-xs leading-5 text-muted-foreground">
          Both of you play the same {count} questions in the same order (choices still shuffle per
          player). The deck is published as a share snapshot so your friend gets the exact same
          questions.
          {deck && deck.questions.length > MAX_DUEL_QUESTIONS
            ? ` Duels cap at ${MAX_DUEL_QUESTIONS} questions, even on bigger decks.`
            : ""}
        </p>
      </div>
      <Button onClick={() => void submit()} loading={busy} disabled={!deck || maxQuestions === 0}>
        <Swords className="size-4" /> {busy ? "Sending…" : "Send challenge"}
      </Button>
    </div>
  );
}
