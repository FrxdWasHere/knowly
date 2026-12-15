/**
 * Activity feed views (Knowly 5.1 worker 4).
 *
 * Friends-only, newest first, generated from study actions — nobody writes
 * posts. Each row shows who did what, when, and (for the user's own rows)
 * a delete button. The feed text comes from `feedText` in social-helpers.
 */
import { Link } from "@tanstack/react-router";
import { Activity, Swords, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VerifiedBadge } from "@/components/social/profile-chip";
import type { FeedItem } from "@/lib/social/activity";
import { feedText, relativeTime } from "@/lib/social-helpers";

const ACTION_ICON: Record<FeedItem["event"]["action_type"], typeof Activity> = {
  quiz_completed: Activity,
  deck_finished: Activity,
  streak_milestone: Trophy,
  duel_completed: Swords,
  duel_won: Trophy,
  level_up: Trophy,
  deck_published: Activity,
  live_room: Swords,
  rivalry_season_ended: Trophy,
  study_room_recap: Activity,
};

export function FeedList({
  items,
  onDelete,
  onLoadMore,
  hasMore,
  loadingMore,
}: {
  items: FeedItem[];
  onDelete?: (eventId: string) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
}) {
  if (!items.length) {
    return (
      <p className="empty-state text-sm leading-6">
        Nothing here yet — when you or your friends finish a quiz, a deck or a duel, it will show up
        here.
      </p>
    );
  }
  return (
    <div>
      <ul className="panel divide-y divide-border overflow-hidden">
        {items.map(({ event, display_name, avatar_emoji, is_verified, is_me }) => {
          const Icon = ACTION_ICON[event.action_type] ?? Activity;
          return (
            <li
              key={event.id}
              className="flex items-start gap-3.5 px-5 py-4 text-sm transition-colors hover:bg-surface-2/60 sm:px-6"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-primary/10 text-lg">
                {avatar_emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{is_me ? "You" : display_name}</span>
                {!is_me && is_verified ? <VerifiedBadge className="ml-1" /> : null}{" "}
                <span className="text-muted-foreground">{feedText(event)}</span>
                {event.xp_earned !== null &&
                  event.xp_earned !== undefined &&
                  event.xp_earned > 0 && (
                    <span className="chip ml-1.5 align-middle">+{event.xp_earned} XP</span>
                  )}
                <span className="mt-1 block text-xs text-muted-foreground">
                  {relativeTime(event.created_at)}
                  {event.duel_id ? (
                    <>
                      {" · "}
                      <Link
                        to="/duels/$duelId"
                        params={{ duelId: event.duel_id }}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        View duel →
                      </Link>
                    </>
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="icon-tile size-9 text-muted-foreground" aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                {is_me && onDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onDelete(event.id)}
                    aria-label="Delete this activity"
                  >
                    ✕
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {hasMore && onLoadMore && (
        <Button
          variant="outline"
          size="sm"
          className="mt-5"
          onClick={onLoadMore}
          disabled={loadingMore}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
}
