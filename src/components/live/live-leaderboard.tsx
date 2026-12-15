/**
 * Live-room leaderboard (Knowly 5.1, worker 3).
 *
 * Ranked by the backend's rule (score desc, correct desc, earliest
 * join) via `buildLeaderboard`. Presence is shown, never hidden: a player
 * who left is marked "Left", a player still in the room but absent from
 * Realtime presence is "Away" — they are not scored for questions they
 * did not answer, and the list says so instead of silently dropping them.
 */
import { Crown } from "lucide-react";
import { VerifiedBadge } from "@/components/social/profile-chip";
import type { LeaderboardRow } from "./live-room-logic";
import { cn } from "@/lib/utils";

const PRESENCE_LABEL = {
  online: "In room",
  away: "Away",
  left: "Left",
} as const;

export function LiveLeaderboard({
  rows,
  currentUserId,
  hostId,
  verifiedUserIds,
  compact = false,
}: {
  rows: LeaderboardRow[];
  currentUserId: string;
  hostId: string;
  /** User ids with a verified badge (from the room's profile rows). */
  verifiedUserIds?: ReadonlySet<string>;
  /** Between-question view hides the rank medals; results use the full view. */
  compact?: boolean;
}) {
  if (rows.length === 0) {
    return (
      <p className="panel-quiet px-5 py-6 text-center text-sm text-muted-foreground">
        No players yet.
      </p>
    );
  }
  return (
    <ol className="space-y-2.5">
      {rows.map((row) => {
        const isMe = row.userId === currentUserId;
        const isHost = row.userId === hostId;
        return (
          <li
            key={row.userId}
            className={cn(
              "relative flex items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 transition-paper",
              isMe
                ? "border-primary/40 bg-primary/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
                : "border-border bg-surface shadow-sheet",
            )}
          >
            <span
              className={cn(
                "w-7 shrink-0 text-center font-display text-sm font-bold tabular-nums",
                row.rank === 1 && !compact ? "text-primary" : "text-muted-foreground",
              )}
            >
              {row.rank}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <span className="truncate">{row.displayName}</span>
                {verifiedUserIds?.has(row.userId) ? <VerifiedBadge /> : null}
                {isMe && <span className="shrink-0 text-xs text-muted-foreground">(you)</span>}
                {isHost && <Crown className="size-3.5 shrink-0 text-warning" aria-label="Host" />}
              </span>
              <span className="text-xs text-muted-foreground">
                {row.correctCount} correct · answered {row.answeredCount}
              </span>
            </span>
            <span
              className={cn(
                "hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-medium sm:inline",
                row.presence === "online" && "bg-success/10 text-success",
                row.presence === "away" && "bg-warning/15 text-foreground",
                row.presence === "left" && "bg-surface-2 text-muted-foreground",
              )}
            >
              {PRESENCE_LABEL[row.presence]}
            </span>
            <span className="w-14 shrink-0 text-right font-display text-[15px] font-bold tabular-nums">
              {row.score} pts
            </span>
          </li>
        );
      })}
    </ol>
  );
}
