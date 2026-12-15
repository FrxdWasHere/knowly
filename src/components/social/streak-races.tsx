/**
 * Streak race views (Knowly 5.1 worker 4).
 *
 * Create / accept / cancel / progress. Rules live in
 * `streak-race-logic.ts` (first to miss a day loses; both miss the same day
 * = draw; future days never judged) — this file only renders the outcome
 * and calls `evaluateRace` when the race is viewed, so a decided race flips
 * to completed. Race days are marked automatically after every session by
 * the store hook in `social-sync.ts`; nothing here needs a manual "I
 * studied" button.
 */
import { useEffect, useState } from "react";
import { Flame, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  acceptStreakRace,
  cancelStreakRace,
  createStreakRace,
  evaluateRace,
  getStreakRaceDays,
} from "@/lib/social/streak-races";
import { summarizeRaceDays } from "@/lib/social-helpers";
import type { SocialProfile, StreakRace, StreakRaceDay } from "@/lib/social/types";
import { ProfileChip, VerifiedBadge, profileName } from "./profile-chip";
import { cn } from "@/lib/utils";

export function CreateRaceForm({
  friends,
  onCreated,
}: {
  friends: { id: string; displayName: string }[];
  onCreated: (raceId: string) => void;
}) {
  const [friendId, setFriendId] = useState(friends[0]?.id ?? "");
  const [duration, setDuration] = useState<7 | 14 | 30>(7);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!friendId || busy) return;
    setBusy(true);
    try {
      const created = await createStreakRace({ friend_id: friendId, duration_days: duration });
      if (!created.ok) {
        toast.error("Could not create the streak race.", { description: created.message });
        return;
      }
      toast.success(`Streak race sent — ${duration} days, no misses allowed.`);
      onCreated(created.data.id);
    } finally {
      setBusy(false);
    }
  };

  if (!friends.length) {
    return (
      <p className="text-sm leading-6 text-muted-foreground">
        Add a friend first to race them. Streak races are head-to-head: miss a day and you lose.
      </p>
    );
  }
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="race-friend">Race</Label>
          <select
            id="race-friend"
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
          <Label htmlFor="race-duration">Length</Label>
          <select
            id="race-duration"
            className="min-h-11 w-full rounded-2xl border border-input bg-surface px-3.5 py-2.5 text-sm transition-paper focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value) as 7 | 14 | 30)}
          >
            <option value={7}>7 days</option>
            <option value={14}>14 days</option>
            <option value={30}>30 days</option>
          </select>
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Both of you must study every day. The first to miss a day loses; if you both miss the same
        day it's a draw. Studying is counted automatically after any session.
      </p>
      <Button onClick={() => void submit()} loading={busy}>
        <Flame className="size-4" /> {busy ? "Sending…" : "Send race challenge"}
      </Button>
    </div>
  );
}

function DayDots({
  dayKeys,
  studied,
  color,
}: {
  dayKeys: string[];
  studied: ReadonlySet<string>;
  color: "primary" | "success";
}) {
  return (
    <span
      className="flex flex-wrap gap-1.5"
      aria-label={`${studied.size} of ${dayKeys.length} days studied`}
    >
      {dayKeys.map((key) => (
        <span
          key={key}
          title={key}
          className={cn(
            "size-3.5 rounded-full border",
            studied.has(key)
              ? color === "primary"
                ? "border-primary bg-primary"
                : "border-success bg-success"
              : "border-transparent bg-surface-hover",
          )}
        />
      ))}
    </span>
  );
}

/** One race card: status, per-player progress dots, accept/cancel actions. */
export function RaceCard({
  race,
  myId,
  profiles,
  onChanged,
}: {
  race: StreakRace;
  myId: string;
  profiles: Map<string, SocialProfile>;
  onChanged: () => void;
}) {
  const [days, setDays] = useState<StreakRaceDay[] | null>(null);
  const [busy, setBusy] = useState(false);
  const opponentId = race.player_a_id === myId ? race.player_b_id : race.player_a_id;
  const iAmA = race.player_a_id === myId;
  const iAmChallenged = race.player_b_id === myId && race.status === "pending";

  useEffect(() => {
    let cancelled = false;
    if (race.status !== "active" && race.status !== "completed") return;
    void getStreakRaceDays(race.id).then((result) => {
      if (!cancelled && result.ok) setDays(result.data);
    });
    if (race.status === "active") {
      // Re-evaluate on view so a race decided by yesterday's play closes.
      void evaluateRace(race.id).then((result) => {
        if (!cancelled && result.ok && result.data.status !== race.status) onChanged();
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race.id, race.status]);

  const summary = days ? summarizeRaceDays(race, days) : null;
  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>, okMsg: string) => {
    setBusy(true);
    try {
      const result = await fn();
      if (!result.ok) {
        toast.error(okMsg, { description: result.message });
        return;
      }
      toast.success(okMsg);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="panel hover-lift space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex items-center gap-2 font-display font-semibold tracking-tight">
          <Swords className="size-4 shrink-0 text-primary" />
          <span>
            {race.duration_days}-day streak race vs{" "}
            <ProfileChip profiles={profiles} userId={opponentId} myId={myId} size="sm" />
          </span>
        </p>
        <span className="chip">{race.status}</span>
      </div>

      {race.status === "pending" && (
        <p className="text-sm text-muted-foreground">
          {iAmChallenged
            ? "They challenged you — accept to start the clock."
            : "Waiting for your friend to accept."}
        </p>
      )}

      {race.status === "completed" && (
        <p className="text-sm font-medium">
          {race.winner_id === null ? (
            "Draw — you both missed the same day, or finished side by side."
          ) : race.winner_id === myId ? (
            "You won the race."
          ) : (
            <span className="inline-flex items-center gap-1">
              {profileName(profiles, race.winner_id, myId)}
              {profiles.get(race.winner_id)?.is_verified ? (
                <VerifiedBadge className="size-3.5" />
              ) : null}
              {" won the race."}
            </span>
          )}
        </p>
      )}

      {summary && (
        <div className="panel-quiet space-y-3 p-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <ProfileChip profiles={profiles} userId={race.player_a_id} myId={myId} size="sm" />
            <span className="flex items-center gap-2">
              <DayDots dayKeys={summary.dayKeys} studied={summary.aStudied} color="primary" />
              <span className="font-display font-bold tabular-nums">
                {summary.aCount}/{race.duration_days}
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <ProfileChip profiles={profiles} userId={race.player_b_id} myId={myId} size="sm" />
            <span className="flex items-center gap-2">
              <DayDots dayKeys={summary.dayKeys} studied={summary.bStudied} color="success" />
              <span className="font-display font-bold tabular-nums">
                {summary.bCount}/{race.duration_days}
              </span>
            </span>
          </div>
          {race.status === "active" && (
            <p className="text-xs text-muted-foreground">
              {summary.outcome.status === "ongoing" ? (
                iAmA ? (
                  summary.studiedTodayA ? (
                    "You studied today — keep it going."
                  ) : (
                    "You haven't studied today yet. Study something to stay in the race."
                  )
                ) : summary.studiedTodayB ? (
                  "Your opponent studied today."
                ) : (
                  "Your opponent hasn't studied today yet."
                )
              ) : summary.outcome.status === "draw" ? (
                "Both missed the same day — this race is a draw."
              ) : summary.outcome.status === "a-won" ? (
                <span className="inline-flex items-center gap-1">
                  {profileName(profiles, race.player_a_id, myId)}
                  {profiles.get(race.player_a_id)?.is_verified ? (
                    <VerifiedBadge className="size-3.5" />
                  ) : null}
                  {" is ahead — the other side missed a day."}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  {profileName(profiles, race.player_b_id, myId)}
                  {profiles.get(race.player_b_id)?.is_verified ? (
                    <VerifiedBadge className="size-3.5" />
                  ) : null}
                  {" is ahead — the other side missed a day."}
                </span>
              )}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {iAmChallenged && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void act(() => acceptStreakRace(race.id), "Race accepted — the clock is running.")
            }
          >
            Accept race
          </Button>
        )}
        {(race.status === "pending" || race.status === "active") && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void act(() => cancelStreakRace(race.id), "Race cancelled.")}
          >
            {race.status === "pending" && !iAmChallenged ? "Withdraw" : "Cancel race"}
          </Button>
        )}
      </div>
    </article>
  );
}
