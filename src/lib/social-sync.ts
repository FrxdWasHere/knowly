/**
 * Social sync after a local study session (Knowly 5.1 worker 4).
 *
 * Single choke point, called from `recordSession` in the store — every
 * session the app records (quiz, study, review, Arena, lessons, course and
 * module quizzes) flows through there, so one hook covers all of them:
 *
 *   1. League XP — `syncWeeklyXp` upserts this week's total from the
 *      per-week accumulator when the caller passes it (Item 66), else
 *      from the local history (idempotent; a later sync self-heals a
 *      stale total).
 *   2. Activity feed — one `logActivityEvent` per session: `quiz_completed`
 *      for quiz mode, `deck_finished` for study mode. Skipped-only sessions
 *      (answered === 0) log nothing. Live-room sessions log nothing here
 *      (Item 65: the room logs its own `live_room` event).
 *   3. Streak races — backfill every race day present in local
 *      `studyDays` (Item 68: offline-studied days count), then
 *      `markRaceDayStudied` for today, then `evaluateRace` so a race
 *      decided by today's play flips to completed.
 *
 * Milestones and level-ups (Item 79): `recordSession` passes the streak
 * and level before / after the session, and this module logs
 * `streak_milestone` (with the streak in `score`) when a milestone day
 * is crossed and `level_up` (with the new level in `score`) when the
 * level rises. Dedupe rides on the per-summary guard below, so a
 * double-recorded session never logs the same milestone twice.
 *
 * Safety: returns immediately when social is unconfigured (offline solo
 * use — the common case in tests), when the session answered nothing, or
 * when the summary was already synced (StrictMode / double record). Never
 * throws; every Supabase failure is swallowed so a social outage can never
 * break local studying. The duel win bonus helper lives here too — see
 * `maybeAwardDuelWinBonus`.
 */
import { isSocialConfigured } from "./social/social-client";
import { currentWeekStart, syncWeeklyXp } from "./social/leagues";
import { logActivityEvent } from "./social/activity";
import {
  backfillRaceDays,
  evaluateRace,
  listMyStreakRaces,
  markRaceDayStudied,
} from "./social/streak-races";
import { DUEL_WIN_BONUS_XP } from "./social/duel-scoring";
import type { SessionSummary } from "./types";
import type { RecordSessionInput } from "@/store/knowly";
import type { Duel } from "./social/types";

export type SocialSyncStatus =
  | { status: "synced" }
  | { status: "skipped"; reason: "unconfigured" | "nothing-answered" | "already-synced" };

const syncedSummaryIds = new Set<string>();

/** Test seam: forget already-synced summaries (tests only). */
export function __resetSocialSyncForTests(): void {
  syncedSummaryIds.clear();
}

/** Streak lengths worth celebrating in the feed (Item 79). */
export const STREAK_MILESTONE_DAYS = [3, 7, 14, 30, 60, 90, 180, 365];

/**
 * The milestone crossed between two streak values, if any — the highest
 * one crossed, so a jump from 6 to 8 days reports 7, not 3. Null when no
 * milestone falls in (before, after].
 */
export function streakMilestoneCrossed(beforeStreak: number, afterStreak: number): number | null {
  let crossed: number | null = null;
  for (const milestone of STREAK_MILESTONE_DAYS) {
    if (beforeStreak < milestone && afterStreak >= milestone) crossed = milestone;
  }
  return crossed;
}

export async function syncSocialAfterSession(input: {
  summary: SessionSummary;
  /** Local history including the new summary (newest first). */
  history: SessionSummary[];
  /** Local quiz result id, when the session came from a quiz. */
  resultId?: string | null;
  /** Per-week XP accumulator (Item 66) — the league sync prefers it over truncated history. */
  leagueXpByWeek?: Record<string, number>;
  /**
   * Local studied-days map (Item 68): day key → answers that day.
   * Race days are backfilled from it, so a day studied while offline
   * counts once the session syncs.
   */
  studyDays?: Record<string, number>;
  /** Streak / level before and after the session (Item 79). */
  streakBefore?: number;
  streakAfter?: number;
  levelBefore?: number;
  levelAfter?: number;
}): Promise<SocialSyncStatus> {
  const { summary } = input;
  // A duel win bonus session answers nothing but still carries XP that
  // belongs in the league (Item 14). Everything else with nothing
  // answered is skipped, as before — including the 0-answer lesson and
  // module sessions (Item 15), which must not start counting here.
  const isBonus = summary.isDuelWinBonus === true;
  if (summary.answered <= 0 && !isBonus) return { status: "skipped", reason: "nothing-answered" };
  if (!isSocialConfigured()) return { status: "skipped", reason: "unconfigured" };
  if (syncedSummaryIds.has(summary.id)) {
    return { status: "skipped", reason: "already-synced" };
  }
  syncedSummaryIds.add(summary.id);
  try {
    await syncWeeklyXp(input.history, currentWeekStart(), input.leagueXpByWeek);
  } catch {
    // League sync must never break the session flow.
  }
  // The feed and streak races describe actual study. A bonus session has
  // no answers to report, so it syncs league XP only.
  if (summary.answered > 0) {
    // Item 65: a live-room session logs its own `live_room` feed event
    // in the room — a generic quiz-completed entry here would double
    // the feed. League XP and race days still apply: it is real study.
    if (!summary.isLiveRoom) {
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
    }
    try {
      const races = await listMyStreakRaces("active");
      if (races.ok) {
        for (const race of races.data) {
          try {
            // Item 68: backfill every race day present in local
            // studyDays first — a day studied while offline (or
            // before this race was ever synced) counts — then mark
            // today and judge the race.
            if (input.studyDays) await backfillRaceDays(race.id, input.studyDays);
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
  }
  // Item 79: streak milestones and level-ups. These run for every synced
  // session — including a 0-answer duel bonus, which still advances the
  // streak and can push XP over a level line — and are deduped by the
  // per-summary guard above.
  if (input.streakBefore !== undefined && input.streakAfter !== undefined) {
    const milestone = streakMilestoneCrossed(input.streakBefore, input.streakAfter);
    if (milestone !== null) {
      try {
        await logActivityEvent({ action_type: "streak_milestone", score: milestone });
      } catch {
        // Feed logging must never break the session flow.
      }
    }
  }
  if (
    input.levelBefore !== undefined &&
    input.levelAfter !== undefined &&
    input.levelAfter > input.levelBefore
  ) {
    try {
      await logActivityEvent({ action_type: "level_up", score: input.levelAfter });
    } catch {
      // Feed logging must never break the session flow.
    }
  }
  return { status: "synced" };
}

const DUEL_BONUS_KEY = (duelId: string) => `knowly-duel-bonus:${duelId}`;

/**
 * Award the duel win bonus (+25 XP, `DUEL_WIN_BONUS_XP`) when I won a
 * completed duel. Guarded by a localStorage flag per duel so a revisit —
 * or the second submitter's client — never pays it twice on one device.
 *
 * Item 14: the bonus is recorded as a real session (mode "quiz", the
 * duel's deck title, 0 answered, +25 XP) via `recordSession`, so it
 * lands in history and Gradebook and flows through
 * `syncSocialAfterSession` to the weekly league. The localStorage flag
 * stays only as the dedupe guard, not as the award mechanism. One
 * caveat remains: the flag is per-device, so a winner who opens the
 * duel on phone and desktop can still collect it twice — a server-side
 * award is the cleaner long-term fix. Returns true when the bonus was
 * awarded by this call.
 *
 * NOTE: there is no server-side award path in the W1 backend (the lib only
 * defines the constant), so the first submitter's win is only paid when
 * they next open the duel — the duel detail page calls this on load.
 */
export function maybeAwardDuelWinBonus(input: {
  duel: Duel;
  myId: string;
  /** The store's recordSession — the bonus is a session, not a silent XP bump. */
  recordSession: (input: RecordSessionInput) => void;
}): boolean {
  const { duel, myId, recordSession } = input;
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
  recordSession({
    mode: "quiz",
    deckIds: [],
    deckTitles: [duel.deck_title],
    answered: 0,
    correct: 0,
    skipped: 0,
    durationMs: 0,
    xpEarned: DUEL_WIN_BONUS_XP,
    bestCombo: 0,
    masteredIds: {},
    conceptStats: {},
    isDuelWinBonus: true,
  });
  return true;
}
