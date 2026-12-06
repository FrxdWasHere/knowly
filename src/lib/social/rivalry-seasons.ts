/**
 * Rivalry seasons (feature 138).
 *
 * Rivalries exist — head-to-head stats flag a rivalry at 10+ duels —
 * but they had no season, no board and no ending: they just accumulated
 * forever. Seasons are monthly, pure aggregation over the existing
 * `duels` table — no schema change. The board ranks pairs by duels
 * played, then by current win streak; a season-end feed event closes
 * the month out.
 */
import {
  headToHeadByOpponent,
  previousRivalrySeasonKey,
  rivalrySeasonKey,
  rivalrySeasonLabel,
  type HeadToHeadStats,
} from "../social-helpers";
import { logActivityEvent, type NewActivityEvent } from "./activity";
import type { SocialResult } from "./social-client";
import type { ActivityEvent, Duel } from "./types";

/** One ranked pair on a season board. */
export interface RivalrySeasonEntry {
  friendId: string;
  stats: HeadToHeadStats;
  /** Latest finished duel against this friend (the rematch source). */
  lastDuelId: string | null;
}

/**
 * The monthly board for one season ("YYYY-MM"): pairs ranked by duels
 * played in that month, then by current win streak, then by wins. Only
 * completed duels count — an open challenge is not a rivalry yet.
 */
export function rivalrySeasonBoard(
  duels: Duel[],
  myId: string,
  seasonKey: string,
): RivalrySeasonEntry[] {
  const inSeason = duels.filter(
    (duel) => duel.status === "completed" && duel.created_at.startsWith(seasonKey),
  );
  const grouped = headToHeadByOpponent(inSeason, myId);
  // Latest finished duel per friend, by creation time — the rematch
  // source. (listMyDuels returns newest-first, but the board must not
  // depend on the caller's ordering.)
  const lastDuelByFriend = new Map<string, Duel>();
  for (const duel of inSeason) {
    const opponent = duel.challenger_id === myId ? duel.challenged_id : duel.challenger_id;
    const current = lastDuelByFriend.get(opponent);
    if (!current || duel.created_at > current.created_at) {
      lastDuelByFriend.set(opponent, duel);
    }
  }
  return grouped
    .map(({ friendId, stats }) => ({
      friendId,
      stats,
      lastDuelId: lastDuelByFriend.get(friendId)?.id ?? null,
    }))
    .sort(
      (a, b) =>
        b.stats.total - a.stats.total ||
        b.stats.currentWinStreak - a.stats.currentWinStreak ||
        b.stats.wins - a.stats.wins,
    );
}

/** This month's board — what the Duels page shows. */
export function currentRivalrySeasonBoard(
  duels: Duel[],
  myId: string,
  now: Date = new Date(),
): { seasonKey: string; seasonLabel: string; board: RivalrySeasonEntry[] } {
  const seasonKey = rivalrySeasonKey(now);
  return {
    seasonKey,
    seasonLabel: rivalrySeasonLabel(seasonKey),
    board: rivalrySeasonBoard(duels, myId, seasonKey),
  };
}

/**
 * The season-end feed event for a finished month: total duels played
 * plus my win percentage across the board. Null when the season had no
 * completed duels — an empty month gets no event.
 */
export function buildRivalrySeasonEndEvent(
  board: RivalrySeasonEntry[],
  seasonKey: string,
): NewActivityEvent | null {
  const total = board.reduce((sum, entry) => sum + entry.stats.total, 0);
  if (total === 0) return null;
  const wins = board.reduce((sum, entry) => sum + entry.stats.wins, 0);
  const losses = board.reduce((sum, entry) => sum + entry.stats.losses, 0);
  const decided = wins + losses;
  return {
    action_type: "rivalry_season_ended",
    result_ref: seasonKey,
    score: total,
    percentage: decided > 0 ? Math.round((wins / decided) * 100) : 0,
  };
}

/** Log last month's season-end event (fires once — see the localStorage guard below). */
export async function logRivalrySeasonEnd(
  duels: Duel[],
  myId: string,
  now: Date = new Date(),
): Promise<SocialResult<ActivityEvent | null>> {
  const seasonKey = previousRivalrySeasonKey(now);
  const board = rivalrySeasonBoard(duels, myId, seasonKey);
  const event = buildRivalrySeasonEndEvent(board, seasonKey);
  if (!event) return { ok: true, data: null };
  const logged = await logActivityEvent(event);
  if (!logged.ok) return logged;
  markRivalrySeasonEndLogged(seasonKey);
  return logged;
}

/* ------------------------------------------------------------------ */
/* Once-per-season guard (localStorage — the app has no cron).          */
/* ------------------------------------------------------------------ */

const LOGGED_KEY_PREFIX = "knowly.rivalry-season-logged.";

export function hasLoggedRivalrySeasonEnd(seasonKey: string): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(`${LOGGED_KEY_PREFIX}${seasonKey}`) === "1";
  } catch {
    return false;
  }
}

export function markRivalrySeasonEndLogged(seasonKey: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(`${LOGGED_KEY_PREFIX}${seasonKey}`, "1");
  } catch {
    // A failed write just means the event may fire again next visit.
  }
}
