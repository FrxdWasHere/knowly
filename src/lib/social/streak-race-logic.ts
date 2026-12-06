/**
 * Streak-race evaluation (Knowly 5.1).
 *
 * Two players, N days (7 | 14 | 30). A day counts as studied when the
 * player's local `Progress.studyDays` has that YYYY-MM-DD key — the app
 * writes one `streak_race_days` row per player/day from that same source.
 *
 * Rules (first to break loses):
 *  - Walk the days from the race start, in order. The first day where
 *    exactly one player studied decides it: the other player loses.
 *  - If both miss the SAME day, neither broke first — it is a draw.
 *  - If both complete every day up to today, the race is still ongoing
 *    (or a draw once the final day is complete).
 *  - Days after today are never judged: a race cannot be lost in advance.
 */
import { localDayKey, parseDayKey } from "./league-logic";

export type StreakRaceOutcome =
  | { status: "ongoing" }
  | { status: "a-won"; missed_day: string }
  | { status: "b-won"; missed_day: string }
  | { status: "draw"; missed_day: string | null };

export interface RaceDayInput {
  /** Set of YYYY-MM-DD keys the player studied (from Progress.studyDays). */
  studiedDays: ReadonlySet<string>;
}

/**
 * Evaluate a race as of `today` (local date; defaults to now).
 * `startKey` is the YYYY-MM-DD the race started (first race day).
 */
export function evaluateStreakRace(
  durationDays: 7 | 14 | 30,
  startKey: string,
  a: RaceDayInput,
  b: RaceDayInput,
  today: Date = new Date(),
): StreakRaceOutcome {
  const start = parseDayKey(startKey);
  const todayKey = localDayKey(today);
  for (let i = 0; i < durationDays; i++) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    const key = localDayKey(day);
    if (key > todayKey) break; // future days are never judged
    const aStudied = a.studiedDays.has(key);
    const bStudied = b.studiedDays.has(key);
    if (aStudied && bStudied) continue;
    if (!aStudied && !bStudied) return { status: "draw", missed_day: key };
    if (!aStudied) return { status: "b-won", missed_day: key };
    return { status: "a-won", missed_day: key };
  }
  // Every judged day was completed by both sides.
  const end = new Date(start);
  end.setDate(start.getDate() + durationDays - 1);
  if (todayKey >= localDayKey(end)) return { status: "draw", missed_day: null };
  return { status: "ongoing" };
}

/** All YYYY-MM-DD keys a race covers, from its start, in order. */
export function raceDayKeys(durationDays: 7 | 14 | 30, startKey: string): string[] {
  const start = parseDayKey(startKey);
  const keys: string[] = [];
  for (let i = 0; i < durationDays; i++) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    keys.push(localDayKey(day));
  }
  return keys;
}

/**
 * Which race days to backfill from local `studyDays` (Item 68): the
 * days inside the race window that local study actually happened on,
 * up to today. A day studied while offline — or before the race was
 * ever synced — leaves no `streak_race_days` row, so the judge would
 * wrongly count it as missed; backfilling these keys first makes the
 * judge see the study that really happened. Future days are never
 * backfilled, and days with no study are left absent (missing = not
 * studied, which is what the judge expects).
 */
export function raceDaysToBackfill(
  durationDays: 7 | 14 | 30,
  startKey: string,
  studyDays: Readonly<Record<string, number>>,
  today: Date = new Date(),
): string[] {
  const todayKey = localDayKey(today);
  return raceDayKeys(durationDays, startKey).filter(
    (key) => key <= todayKey && (studyDays[key] ?? 0) > 0,
  );
}

/** YYYY-MM-DD of the race's final day. */
export function raceEndKey(durationDays: 7 | 14 | 30, startKey: string): string {
  const keys = raceDayKeys(durationDays, startKey);
  return keys[keys.length - 1];
}
