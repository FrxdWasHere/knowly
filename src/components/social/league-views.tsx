/**
 * Weekly XP league views (Knowly 5.1 worker 4).
 *
 * Friends-only, Monday-reset by `week_start` (no timer). Ranking is
 * competition ranking ("1224") from `rankLeague` — equal XP shares a rank.
 * The standings rows already carry display names / avatars from
 * `getLeagueStandings`.
 */
import { Link } from "@tanstack/react-router";
import { Crown, Medal } from "lucide-react";
import { VerifiedBadge } from "@/components/social/profile-chip";
import type { LeagueStandingWithProfile } from "@/lib/social/leagues";
import { weekLabel } from "@/lib/social-helpers";
import { cn } from "@/lib/utils";

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1)
    return (
      <span className="inline-flex items-center gap-1 font-bold text-primary">
        <Crown className="size-4" /> 1
      </span>
    );
  if (rank === 2 || rank === 3)
    return (
      <span className="inline-flex items-center gap-1 font-bold">
        <Medal className="size-4 text-muted-foreground" /> {rank}
      </span>
    );
  return <span className="font-semibold text-muted-foreground">#{rank}</span>;
}

export function LeagueTable({
  standings,
  weekStart,
  compact = false,
}: {
  standings: LeagueStandingWithProfile[];
  weekStart: string;
  compact?: boolean;
}) {
  const rows = compact ? standings.slice(0, 3) : standings;
  if (!standings.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Nobody has synced XP for {weekLabel(weekStart)} yet — finish a quiz and it will show up
        here.
      </p>
    );
  }
  return (
    <div>
      <ol className="space-y-2">
        {rows.map((row) => (
          <li
            key={row.user_id}
            className={cn(
              "flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm",
              row.is_me ? "border-primary/50 bg-primary/5" : "border-border bg-surface",
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="w-8 shrink-0 text-center">
                <RankBadge rank={row.rank} />
              </span>
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-sm">
                {row.avatar_emoji}
              </span>
              <span className="flex min-w-0 items-center gap-1 font-medium">
                <span className="truncate">
                  {row.display_name}
                  {row.is_me ? " (you)" : ""}
                </span>
                {row.is_verified ? <VerifiedBadge /> : null}
              </span>
            </span>
            <span className="shrink-0 font-bold tabular-nums">{row.xp.toLocaleString()} XP</span>
          </li>
        ))}
      </ol>
      {compact && standings.length > 3 && (
        <Link
          to="/leagues"
          className="mt-2 inline-block text-xs text-primary hover:underline"
        >
          Full standings →
        </Link>
      )}
    </div>
  );
}
