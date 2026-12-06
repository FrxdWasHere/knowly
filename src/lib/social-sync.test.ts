/**
 * Tests for the post-session social sync (Items 65, 66, 68).
 *
 * The social client is mocked per test: `flags.configured` decides
 * whether the sync runs at all (the old tests keep it off, matching
 * the no-Supabase test env); the league / activity / race modules
 * record their calls so the routing can be asserted without a DB.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ configured: false }));
const calls = vi.hoisted(() => ({
  syncWeeklyXp: [] as unknown[],
  logActivity: [] as unknown[],
  backfill: [] as unknown[],
  markDay: [] as unknown[],
  evaluate: [] as unknown[],
  listRaces: [] as unknown[],
}));

vi.mock("./social/social-client", () => ({
  isSocialConfigured: () => flags.configured,
}));

vi.mock("./social/leagues", () => ({
  currentWeekStart: () => "2026-11-30",
  syncWeeklyXp: (...args: unknown[]) => {
    calls.syncWeeklyXp.push(args);
    return Promise.resolve({ ok: true, data: null });
  },
}));

vi.mock("./social/activity", () => ({
  logActivityEvent: (...args: unknown[]) => {
    calls.logActivity.push(args);
    return Promise.resolve({ ok: true, data: null });
  },
}));

vi.mock("./social/streak-races", () => ({
  backfillRaceDays: (...args: unknown[]) => {
    calls.backfill.push(args);
    return Promise.resolve({ ok: true, data: 2 });
  },
  evaluateRace: (...args: unknown[]) => {
    calls.evaluate.push(args);
    return Promise.resolve({ ok: true, data: null });
  },
  listMyStreakRaces: (...args: unknown[]) => {
    calls.listRaces.push(args);
    return Promise.resolve({ ok: true, data: [{ id: "race-1" }] });
  },
  markRaceDayStudied: (...args: unknown[]) => {
    calls.markDay.push(args);
    return Promise.resolve({ ok: true, data: null });
  },
}));

import {
  __resetSocialSyncForTests,
  streakMilestoneCrossed,
  syncSocialAfterSession,
} from "./social-sync";
import type { SessionSummary } from "./types";

function summary(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "sum-1",
    date: new Date(2026, 11, 1, 10).getTime(),
    mode: "quiz",
    deckTitles: ["AP Review"],
    answered: 10,
    correct: 8,
    skipped: 0,
    durationMs: 60_000,
    xpEarned: 40,
    percentage: 80,
    ...over,
  };
}

beforeEach(() => {
  __resetSocialSyncForTests();
  flags.configured = false;
  calls.syncWeeklyXp.length = 0;
  calls.logActivity.length = 0;
  calls.backfill.length = 0;
  calls.markDay.length = 0;
  calls.evaluate.length = 0;
  calls.listRaces.length = 0;
});

describe("syncSocialAfterSession", () => {
  it("skips when social is unconfigured (no Supabase env in tests)", async () => {
    const s = summary();
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    expect(result).toEqual({ status: "skipped", reason: "unconfigured" });
  });

  it("skips sessions that answered nothing", async () => {
    const s = summary({ answered: 0, correct: 0, xpEarned: 0 });
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    expect(result.status).toBe("skipped");
    expect(result).toEqual({ status: "skipped", reason: "nothing-answered" });
  });

  it("lets a duel win bonus session past the nothing-answered gate (Item 14)", async () => {
    const s = summary({ answered: 0, correct: 0, xpEarned: 25, isDuelWinBonus: true });
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    // Social is unconfigured in tests, so it stops at the config check —
    // not at the nothing-answered gate: the bonus reached the sync path
    // that upserts the weekly league total.
    expect(result).toEqual({ status: "skipped", reason: "unconfigured" });
  });

  describe("when social is configured", () => {
    beforeEach(() => {
      flags.configured = true;
    });

    it("syncs the league from the accumulator and logs a quiz feed event (Item 66)", async () => {
      const s = summary();
      const result = await syncSocialAfterSession({
        summary: s,
        history: [s],
        leagueXpByWeek: { "2026-11-30": 500 },
        studyDays: { "2026-12-01": 5, "2026-12-02": 10 },
      });
      expect(result).toEqual({ status: "synced" });
      expect(calls.syncWeeklyXp).toEqual([[[s], "2026-11-30", { "2026-11-30": 500 }]]);
      expect(calls.logActivity).toHaveLength(1);
      expect((calls.logActivity[0] as unknown[])[0]).toMatchObject({
        action_type: "quiz_completed",
      });
    });

    it("backfills race days from studyDays before marking today and evaluating (Item 68)", async () => {
      const s = summary();
      await syncSocialAfterSession({
        summary: s,
        history: [s],
        studyDays: { "2026-12-01": 5 },
      });
      expect(calls.backfill).toEqual([["race-1", { "2026-12-01": 5 }]]);
      expect(calls.markDay).toEqual([["race-1"]]);
      expect(calls.evaluate).toEqual([["race-1"]]);
    });

    it("skips the generic feed event for live-room sessions (Item 65)", async () => {
      const s = summary({ id: "sum-room", isLiveRoom: true });
      const result = await syncSocialAfterSession({ summary: s, history: [s] });
      expect(result).toEqual({ status: "synced" });
      // League XP still syncs — the room is real study.
      expect(calls.syncWeeklyXp).toHaveLength(1);
      // No quiz_completed entry: the room logs its own live_room event.
      expect(calls.logActivity).toHaveLength(0);
      // Race days still count.
      expect(calls.markDay).toEqual([["race-1"]]);
    });

    it("syncs league XP only for a duel win bonus session", async () => {
      const s = summary({
        id: "sum-bonus",
        answered: 0,
        correct: 0,
        xpEarned: 25,
        isDuelWinBonus: true,
      });
      const result = await syncSocialAfterSession({ summary: s, history: [s] });
      expect(result).toEqual({ status: "synced" });
      expect(calls.syncWeeklyXp).toHaveLength(1);
      expect(calls.logActivity).toHaveLength(0);
      expect(calls.markDay).toHaveLength(0);
    });
  });
});

describe("streakMilestoneCrossed (Item 79)", () => {
  it("reports the milestone crossed between two streaks", () => {
    expect(streakMilestoneCrossed(6, 7)).toBe(7);
    expect(streakMilestoneCrossed(29, 30)).toBe(30);
    expect(streakMilestoneCrossed(2, 3)).toBe(3);
  });
  it("reports the highest milestone when several are crossed", () => {
    expect(streakMilestoneCrossed(6, 31)).toBe(30);
  });
  it("reports null when no milestone falls in the range", () => {
    expect(streakMilestoneCrossed(7, 8)).toBeNull();
    expect(streakMilestoneCrossed(7, 7)).toBeNull();
    expect(streakMilestoneCrossed(0, 2)).toBeNull();
  });
  it("does not re-report a milestone already passed", () => {
    expect(streakMilestoneCrossed(8, 10)).toBeNull();
  });
});
