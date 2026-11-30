/**
 * Social sync after a local study session (Knowly 5.1 worker 4).
 *
 * Single choke point, called from `recordSession` in the store — every
 * session the app records (quiz, study, review, Arena, lessons, course and
 * module quizzes) flows through there, so one hook covers all of them:
 *
 *   1. League XP — `syncWeeklyXp` upserts this week's total from the local
 *      history (idempotent; a later sync self-heals a stale total).
 *   2. Activity feed — one `logActivityEvent` per session: `quiz_completed`
 *      for quiz mode, `deck_finished` for study mode. Skipped-only sessions
 *      (answered === 0) log nothing.
 *   3. Streak races — `markRaceDayStudied` for each of my active races
 *      (idempotent upsert for today), then `evaluateRace` so a race decided
 *      by today's play flips to completed.
 *
 * Deliberately NOT hooked here: `streak_milestone` (no clean milestone
 * signal at this point — the streak value is already in the profile
 * showcase) and `level_up` (same). Both need a before/after comparison
 * the store does not keep; they can be added later without touching this.
 *
 * Safety: returns immediately when social is unconfigured (offline solo
 * use — the common case in tests), when the session answered nothing, or
 * when the summary was already synced (StrictMode / double record). Never
 * throws; every Supabase failure is swallowed so a social outage can never
 * break local studying. The duel win bonus helper lives here too — see
 * `maybeAwardDuelWinBonus`.
 */
import { isSocialConfigured } from "./social/social-client";
import { syncWeeklyXp } from "./social/leagues";
import { logActivityEvent } from "./social/activity";
import { evaluateRace, listMyStreakRaces, markRaceDayStudied } from "./social/streak-races";
import { DUEL_WIN_BONUS_XP } from "./social/duel-scoring";
import type { AppState, SessionSummary } from "./types";
import type { Duel } from "./social/types";

export type SocialSyncStatus =
  | { status: "synced" }
  | { status: "skipped"; reason: "unconfigured" | "nothing-answered" | "already-synced" };

const syncedSummaryIds = new Set<string>();

/** Test seam: forget already-synced summaries (tests only). */
export function __resetSocialSyncForTests(): void {
  syncedSummaryIds.clear();
}

export async function syncSocialAfterSession(input: {
  summary: SessionSummary;
  /** Local history including the new summary (newest first). */
  history: SessionSummary[];
  /** Local quiz result id, when the session came from a quiz. */
  resultId?: string | null;
}): Promise<SocialSyncStatus> {
  const { summary } = input;
  if (summary.answered <= 0) return { status: "skipped", reason: "nothing-answered" };
  if (!isSocialConfigured()) return { status: "skipped", reason: "unconfigured" };
  if (syncedSummaryIds.has(summary.id)) {
    return { status: "skipped", reason: "already-synced" };
  }
  syncedSummaryIds.add(summary.id);
  try {
    await syncWeeklyXp(input.history);
  } catch {
    // League sync must never break the session flow.
  }
  try {
    await logActivityEvent({
      action_type: summary.mode === "quiz" ? "quiz_completed" : "deck_finished",
      deck_title: summary.deckTitles[0] ?? null,
      score: summary.correct,
      percentage: summary.percentage,
      xp_earned: summary.xpEarned,
      result_ref: input.resultId ?? null,
    });
  } catch {
    // Feed logging must never break the session flow.
  }
  try {
    const races = await listMyStreakRaces("active");
    if (races.ok) {
      for (const race of races.data) {
        try {
          await markRaceDayStudied(race.id);
          await evaluateRace(race.id);
        } catch {
          // One race failing must not block the others.
        }
      }
    }
  } catch {
    // Race marking must never break the session flow.
  }
  return { status: "synced" };
}

const DUEL_BONUS_KEY = (duelId: string) => `knowly-duel-bonus:${duelId}`;

/**
 * Award the duel win bonus (+25 XP, `DUEL_WIN_BONUS_XP`) to the local XP
 * balance when I won a completed duel. Guarded by a localStorage flag per
 * duel so a revisit — or the second submitter's client — never pays it
 * twice. The bonus is local-only: it is not a session, so it does not
 * appear in history and does not count toward league XP. Returns true when
 * the bonus was awarded by this call.
 *
 * NOTE: there is no server-side award path in the W1 backend (the lib only
 * defines the constant), so the first submitter's win is only paid when
 * they next open the duel — the duel detail page calls this on load.
 */
export function maybeAwardDuelWinBonus(input: {
  duel: Duel;
  myId: string;
  setState: (updater: (s: AppState) => AppState) => void;
}): boolean {
  const { duel, myId, setState } = input;
  if (duel.status !== "completed" || duel.winner_id !== myId) return false;
  try {
    if (globalThis.localStorage?.getItem(DUEL_BONUS_KEY(duel.id))) return false;
  } catch {
    return false;
  }
  try {
    globalThis.localStorage?.setItem(DUEL_BONUS_KEY(duel.id), "awarded");
  } catch {
    // If the flag cannot be stored, do not award — never pay twice.
    return false;
  }
  setState((s) => ({
    ...s,
    progress: {
      ...s.progress,
      xp: s.progress.xp + DUEL_WIN_BONUS_XP,
      lifetimeXp: s.progress.lifetimeXp + DUEL_WIN_BONUS_XP,
    },
  }));
  return true;
}
