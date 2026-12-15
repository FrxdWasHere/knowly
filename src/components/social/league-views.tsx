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
      <span className="inline-flex items-center gap-1 font-display font-bold text-primary">
        <Crown className="size-4" /> 1
      </span>
    );
  if (rank === 2 || rank === 3)
    return (
      <span className="inline-flex items-center gap-1 font-display font-bold">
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
      <p className="panel-quiet px-5 py-6 text-center text-sm leading-6 text-muted-foreground">
        Nobody has synced XP for {weekLabel(weekStart)} yet — finish a quiz and it will show up
        here.
      </p>
    );
  }
  return (
    <div>
      <ol className="space-y-2.5">
        {rows.map((row) => (
          <li
            key={row.user_id}
            className={cn(
              "relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl border px-4 py-3 text-sm transition-paper",
              row.is_me
                ? "border-primary/40 bg-primary/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
                : "border-border bg-surface shadow-sheet hover:bg-surface-2/60",
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="w-8 shrink-0 text-center">
                <RankBadge rank={row.rank} />
              </span>
              <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-primary/10 text-base">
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
            <span className="shrink-0 font-display text-[15px] font-bold tabular-nums">
              {row.xp.toLocaleString()} XP
            </span>
          </li>
        ))}
      </ol>
      {compact && standings.length > 3 && (
        <Link
          to="/leagues"
          className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
        >
          Full standings →
        </Link>
      )}
    </div>
  );
}
