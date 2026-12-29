/**
 * Weekly XP league aggregation (Knowly 5.1).
 *
 * Leagues are friends-only and week-based: a week starts Monday (local
 * calendar), XP comes from the local results history the app already has
 * (SessionSummary[] — `date` is an epoch-ms timestamp, `xpEarned` the XP),
 * and the total is upserted into `league_entries` as one row per user/week.
 * Ranking is competition ranking ("1224"): equal XP shares a rank, the
 * next rank skips. Ties are ordered by display name so the board is stable.
 */
import type { LeagueStanding } from "./types";

/** Local YYYY-MM-DD key, same convention as `dayKey` in lib/answers. */
export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Monday (local) of the week containing `date`, as a YYYY-MM-DD key. */
export function weekStartKey(date: Date): string {
  const monday = new Date(date);
  // JS: Sunday = 0. Monday-based offset: Mon 0 … Sun 6.
  const offset = (date.getDay() + 6) % 7;
  monday.setDate(date.getDate() - offset);
  monday.setHours(0, 0, 0, 0);
  return localDayKey(monday);
}

/** Parse a YYYY-MM-DD key back to a local-midnight Date. */
export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** True when `date` falls inside the week starting on `weekStart` (Monday, local). */
export function isInWeek(date: Date, weekStart: string): boolean {
  const start = parseDayKey(weekStart);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return date.getTime() >= start.getTime() && date.getTime() < end.getTime();
}

export interface SessionLike {
  date: number;
  xpEarned: number;
  /** Legacy duel-bonus summary: local-only XP, never league XP. */
  isDuelWinBonus?: boolean;
  /** Legacy live-room summary: rooms award no XP, never league XP. */
  isLiveRoom?: boolean;
}

/** Total XP earned from sessions inside one week. */
export function aggregateWeeklyXp(history: SessionLike[], weekStart: string): number {
  let total = 0;
  for (const session of history) {
    if (session.isDuelWinBonus === true || session.isLiveRoom === true) continue;
    if (typeof session.xpEarned !== "number" || session.xpEarned <= 0) continue;
    if (isInWeek(new Date(session.date), weekStart)) total += session.xpEarned;
  }
  return total;
}

/**
 * The per-week XP accumulator (Item 66): week-start key → XP earned
 * that week. History is capped at 200 sessions, so a week with more
 * sessions than that loses its earliest ones when re-aggregated; the
 * accumulator is incremented per session and never truncated.
 *
 * Add one session's XP to the accumulator for its week. Non-positive
 * XP changes nothing; the record is copied, never mutated.
 */
export function addLeagueWeekXp(
  prev: Record<string, number>,
  weekStart: string,
  xpEarned: number,
): Record<string, number> {
  if (typeof xpEarned !== "number" || xpEarned <= 0) return { ...prev };
  return { ...prev, [weekStart]: (prev[weekStart] ?? 0) + xpEarned };
}

/**
 * Seed a week's accumulator entry once, from whatever history is
 * still held (Item 66 backfill). This is the best available total for
 * sessions recorded before the accumulator existed — sessions already
 * truncated out of history cannot be recovered, but nothing further
 * is lost once the entry exists.
 */
export function backfillLeagueXpWeek(history: SessionLike[], weekStart: string): number {
  return aggregateWeeklyXp(history, weekStart);
}

/**
 * XP in `history` for the week that must never count as league XP:
 * legacy duel-win-bonus summaries (local-only) and live-room
 * summaries (rooms award no XP). `syncWeeklyXp` uses this to tell an
 * inflated published total apart from a stale device's smaller one.
 */
export function excludedWeeklyXp(history: SessionLike[], weekStart: string): number {
  let excluded = 0;
  for (const session of history) {
    if (session.isDuelWinBonus !== true && session.isLiveRoom !== true) continue;
    if (typeof session.xpEarned !== "number" || session.xpEarned <= 0) continue;
    if (isInWeek(new Date(session.date), weekStart)) excluded += session.xpEarned;
  }
  return excluded;
}

/**
 * Resolve a week's league XP: the accumulator wins when it has an
 * entry for the week (it counts every session, truncated or not);
 * otherwise fall back to aggregating the history we still hold.
 */
export function resolveWeeklyXp(
  accumulator: Record<string, number> | null | undefined,
  history: SessionLike[],
  weekStart: string,
): number {
  const entry = accumulator?.[weekStart];
  if (typeof entry !== "number" || entry < 0) return aggregateWeeklyXp(history, weekStart);
  // Legacy accumulators were incremented for duel-bonus / live-room
  // summaries too, before those were excluded from league XP. Subtract
  // the excluded XP still visible in history so it cannot be published
  // via the saved total; ordinary XP already truncated out of history
  // stays counted (it is in the accumulator but not in either sum).
  const excluded = excludedWeeklyXp(history, weekStart);
  return Math.max(aggregateWeeklyXp(history, weekStart), entry - excluded, 0);
}

/** Aggregate one week of XP for many users at once (keyed by user id). */
export function aggregateWeeklyXpByUser(
  histories: Record<string, SessionLike[]>,
  weekStart: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [userId, history] of Object.entries(histories)) {
    out[userId] = aggregateWeeklyXp(history, weekStart);
  }
  return out;
}

/** Rank league entries: XP desc, ties share a rank, stable by display name. */
export function rankLeague(
  entries: { user_id: string; xp: number; display_name?: string }[],
): LeagueStanding[] {
  const sorted = [...entries].sort((a, b) => {
    if (b.xp !== a.xp) return b.xp - a.xp;
    return (a.display_name ?? a.user_id).localeCompare(b.display_name ?? b.user_id);
  });
  const standings: LeagueStanding[] = [];
  let rank = 0;
  let previousXp: number | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    if (previousXp === null || entry.xp !== previousXp) {
      rank = i + 1;
      previousXp = entry.xp;
    }
    standings.push({ user_id: entry.user_id, xp: entry.xp, rank });
  }
  return standings;
}
