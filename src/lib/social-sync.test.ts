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
  maybeAwardDuelWinBonus,
  streakMilestoneCrossed,
  syncSocialAfterSession,
} from "./social-sync";
import type { Duel } from "./social/types";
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

  it("never syncs a duel win bonus (local-only XP)", async () => {
    const s = summary({ answered: 0, correct: 0, xpEarned: 25, isDuelWinBonus: true });
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    expect(result.status).toBe("skipped");
    expect(calls.syncWeeklyXp).toHaveLength(0);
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

    it("excludes legacy live-room days from race backfill, keeping mixed days", async () => {
      const s = summary();
      const roomOnly = summary({
        id: "sum-room-old",
        date: new Date(2026, 10, 30, 10).getTime(),
        answered: 7,
        isLiveRoom: true,
      });
      const roomMixed = summary({
        id: "sum-room-mixed",
        date: new Date(2026, 11, 1, 9).getTime(),
        answered: 4,
        isLiveRoom: true,
      });
      await syncSocialAfterSession({
        summary: s,
        history: [s, roomMixed, roomOnly],
        studyDays: { "2026-11-30": 7, "2026-12-01": 14 },
      });
      expect(calls.backfill).toEqual([["race-1", { "2026-11-30": 0, "2026-12-01": 10 }]]);
    });

    it("never syncs a live-room session (rooms award no XP)", async () => {
      const s = summary({ id: "sum-room", isLiveRoom: true });
      const result = await syncSocialAfterSession({ summary: s, history: [s] });
      expect(result.status).toBe("skipped");
      expect(calls.syncWeeklyXp).toHaveLength(0);
      expect(calls.logActivity).toHaveLength(0);
      expect(calls.markDay).toHaveLength(0);
    });

    it("never syncs league XP for a duel win bonus session", async () => {
      const s = summary({
        id: "sum-bonus",
        answered: 0,
        correct: 0,
        xpEarned: 25,
        isDuelWinBonus: true,
      });
      const result = await syncSocialAfterSession({ summary: s, history: [s] });
      expect(result.status).toBe("skipped");
      expect(calls.syncWeeklyXp).toHaveLength(0);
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

describe("maybeAwardDuelWinBonus (local-only +25 XP)", () => {
  const duel = {
    id: "duel-1",
    status: "completed",
    winner_id: "user-a",
    deck_title: "AP Review",
  } as Duel;

  it("grants xpOnly (no history/league session) once per device", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    const recordSession = vi.fn();
    expect(maybeAwardDuelWinBonus({ duel, myId: "user-a", recordSession })).toBe(true);
    expect(recordSession).toHaveBeenCalledTimes(1);
    expect(recordSession.mock.calls[0][0]).toMatchObject({
      xpEarned: 25,
      xpOnly: true,
      isDuelWinBonus: true,
      answered: 0,
    });
    // Second open on the same device does not pay again.
    expect(maybeAwardDuelWinBonus({ duel, myId: "user-a", recordSession })).toBe(false);
    expect(recordSession).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("does not pay the loser", () => {
    const recordSession = vi.fn();
    expect(maybeAwardDuelWinBonus({ duel, myId: "user-b", recordSession })).toBe(false);
    expect(recordSession).not.toHaveBeenCalled();
  });
});
