/**
 * Duel scoring (Knowly 5.1, async 1v1 deck challenges).
 *
 * Both sides play the same deck + seed; only the result is posted.
 * Winner rule (in order): higher score → lower total time → fewer hints.
 * All three equal = a dead tie (winner_id stays null). A side that has not
 * played yet has a null result and the duel is undecided.
 */
import type { DuelResult } from "./types";

export type DuelSide = "challenger" | "challenged";
export type DuelOutcome = DuelSide | "draw" | "incomplete";

/** Compare two posted results: 1 = a wins, -1 = b wins, 0 = dead tie. */
export function compareDuelResults(a: DuelResult, b: DuelResult): 1 | -1 | 0 {
  if (a.score !== b.score) return a.score > b.score ? 1 : -1;
  if (a.time_ms !== b.time_ms) return a.time_ms < b.time_ms ? 1 : -1;
  if (a.hints_used !== b.hints_used) return a.hints_used < b.hints_used ? 1 : -1;
  return 0;
}

/**
 * Decide a duel from the two sides' results (either may be null = not
 * played yet). Returns which side won, "draw" for a dead tie, or
 * "incomplete" while either side is still to play.
 */
export function decideDuelWinner(
  challenger: DuelResult | null,
  challenged: DuelResult | null,
): DuelOutcome {
  if (!challenger || !challenged) return "incomplete";
  const compared = compareDuelResults(challenger, challenged);
  if (compared === 1) return "challenger";
  if (compared === -1) return "challenged";
  return "draw";
}

/** A duel is finished when both sides have posted a result. */
export function isDuelDecided(
  challenger: DuelResult | null,
  challenged: DuelResult | null,
): boolean {
  return decideDuelWinner(challenger, challenged) !== "incomplete";
}

/** True when the duel's expiry has passed (dead duels should show as expired). */
export function isDuelExpired(expiresAt: string, now: Date = new Date()): boolean {
  return now.getTime() >= Date.parse(expiresAt);
}

/** Winner's XP bonus for winning a duel. Both sides keep their normal quiz XP either way. */
export const DUEL_WIN_BONUS_XP = 25;

/** Rematch: same deck + players, fresh seed so the questions reshuffle. */
export function rematchSeed(previousSeed: string): string {
  return `${previousSeed}-rematch-${Date.now().toString(36)}`;
}
