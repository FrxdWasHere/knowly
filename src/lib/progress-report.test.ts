import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  accuracyPercent,
  achievementProgress,
  calendarDayKeys,
  conceptMastery,
  parseReportRange,
  recentDayKeys,
  summarizeReport,
} from "./progress-report";
import type { SessionSummary } from "./types";

const session = (partial: Partial<SessionSummary>): SessionSummary => ({
  id: Math.random().toString(36),
  date: new Date(2026, 0, 10, 12).getTime(),
  mode: "quiz",
  deckTitles: ["Biology"],
  answered: 10,
  correct: 8,
  skipped: 0,
  durationMs: 60_000,
  xpEarned: 20,
  percentage: 80,
  ...partial,
});

describe("accuracyPercent", () => {
  it("is null (no data), not 0% or NaN, with no denominator", () => {
    expect(accuracyPercent(0, 0)).toBeNull();
    expect(accuracyPercent(5, 0)).toBeNull();
    expect(accuracyPercent(Number.NaN, Number.NaN)).toBeNull();
  });
  it("caps at 100% when correct exceeds total", () => {
    expect(accuracyPercent(15, 10)).toBe(100);
    expect(accuracyPercent(-3, 10)).toBe(0);
  });
});

describe("parseReportRange", () => {
  it("rejects cleared, impossible, reversed and over-long ranges", () => {
    expect(parseReportRange("", "2026-01-10").valid).toBe(false);
    expect(parseReportRange("2026-02-31", "2026-03-01").valid).toBe(false);
    expect(parseReportRange("2026-01-10", "2026-01-01").error).toMatch(/after/);
    expect(parseReportRange("2020-01-01", "2026-01-01").valid).toBe(false);
  });
  it("counts calendar days inclusively", () => {
    expect(parseReportRange("2026-01-01", "2026-01-31").days).toBe(31);
    expect(parseReportRange("2026-01-10", "2026-01-10").days).toBe(1);
  });
});

describe("calendar day keys (DST)", () => {
  it("yields one key per calendar day across month/year boundaries", () => {
    expect(calendarDayKeys("2025-12-30", "2026-01-02")).toEqual([
      "2025-12-30",
      "2025-12-31",
      "2026-01-01",
      "2026-01-02",
    ]);
    const keys = recentDayKeys(84, new Date(2026, 2, 15, 0, 30));
    expect(keys).toHaveLength(84);
    expect(new Set(keys).size).toBe(84);
    expect(keys[keys.length - 1]).toBe("2026-03-15");
  });
});

describe("summarizeReport", () => {
  it("never credits a multi-deck session's totals to each deck", () => {
    const summary = summarizeReport(
      [
        session({ deckTitles: ["Biology", "Chemistry"], answered: 20, correct: 10 }),
        session({ deckTitles: ["Biology"], answered: 10, correct: 9 }),
      ],
      "2026-01-01",
      "2026-01-31",
    );
    expect(summary.answered).toBe(30);
    expect(summary.perDeck).toEqual([
      { title: "Biology", sessions: 1, answered: 10, correct: 9, accuracy: 90 },
    ]);
    expect(summary.unattributed).toEqual({ sessions: 1, answered: 20 });
  });

  it("zero-fills every day in range and counts study days honestly", () => {
    const summary = summarizeReport([session({})], "2026-01-08", "2026-01-12");
    expect(summary.daily.map((d) => d.answered)).toEqual([0, 0, 10, 0, 0]);
    expect(summary.studyDays).toBe(1);
  });

  it("repairs corrupt counts instead of printing NaN or >100%", () => {
    const summary = summarizeReport(
      [session({ answered: 4, correct: 99 }), session({ answered: Number.NaN, correct: -1 })],
      "2026-01-01",
      "2026-01-31",
    );
    expect(summary.answered).toBe(4);
    expect(summary.correct).toBe(4);
    expect(summary.accuracy).toBe(100);
  });

  it("reports no-data accuracy for sessions that answered nothing", () => {
    const summary = summarizeReport(
      [session({ answered: 0, correct: 0, isDuelWinBonus: true })],
      "2026-01-01",
      "2026-01-31",
    );
    expect(summary.accuracy).toBeNull();
    expect(summary.perDeck[0].accuracy).toBeNull();
  });
});

describe("conceptMastery", () => {
  it("drops total=0 rows (was NaN%) and caps over-100% rows", () => {
    expect(
      conceptMastery({
        Empty: { correct: 0, total: 0 },
        Over: { correct: 12, total: 10 },
        Weak: { correct: 1, total: 4 },
      }),
    ).toEqual([
      { name: "Weak", correct: 1, total: 4, pct: 25 },
      { name: "Over", correct: 10, total: 10, pct: 100 },
    ]);
  });
});

describe("achievementProgress", () => {
  it("dedupes and ignores unknown ids so completion cannot exceed 100%", () => {
    const progress = achievementProgress(["a", "a", "b", "retired-badge"], ["a", "b"]);
    expect(progress.unlockedCount).toBe(2);
    expect(progress.lockedCount).toBe(0);
    expect(progress.percent).toBe(100);
  });
});

describe("honesty wiring (source guards)", () => {
  it("demo entry never grants developer mode", () => {
    const login = readFileSync("src/routes/login.tsx", "utf8");
    expect(login).not.toContain("unlockDeveloperMode");
    expect(login).not.toContain("developerMode: true");
    expect(login).toContain("developerMode: false");
  });

  it("onboarding study-time chips persist to settings, not dead local state", () => {
    const onboarding = readFileSync("src/routes/_authenticated/onboarding.tsx", "utf8");
    expect(onboarding).not.toContain("setStudyTime");
    expect(onboarding).toContain("preferredStudyTime");
  });
});
