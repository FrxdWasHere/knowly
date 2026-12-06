import { describe, expect, it } from "vitest";
import {
  __resetSocialSyncForTests,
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

describe("syncSocialAfterSession", () => {
  it("skips when social is unconfigured (no Supabase env in tests)", async () => {
    __resetSocialSyncForTests();
    const s = summary();
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    expect(result).toEqual({ status: "skipped", reason: "unconfigured" });
  });

  it("skips sessions that answered nothing", async () => {
    __resetSocialSyncForTests();
    const s = summary({ answered: 0, correct: 0, xpEarned: 0 });
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    expect(result.status).toBe("skipped");
    expect(result).toEqual({ status: "skipped", reason: "nothing-answered" });
  });

  it("lets a duel win bonus session past the nothing-answered gate (Item 14)", async () => {
    __resetSocialSyncForTests();
    const s = summary({ answered: 0, correct: 0, xpEarned: 25, isDuelWinBonus: true });
    const result = await syncSocialAfterSession({ summary: s, history: [s] });
    // Social is unconfigured in tests, so it stops at the config check —
    // not at the nothing-answered gate: the bonus reached the sync path
    // that upserts the weekly league total.
    expect(result).toEqual({ status: "skipped", reason: "unconfigured" });
  });
});
