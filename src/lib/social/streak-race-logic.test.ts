import { describe, expect, it } from "vitest";
import {
  evaluateStreakRace,
  raceDayKeys,
  raceDaysToBackfill,
  raceEndKey,
} from "./streak-race-logic";

const days = (...keys: string[]) => ({ studiedDays: new Set(keys) });
// Race starts Monday 2026-11-30, 7 days. "Today" is a local Date.
const today = (y: number, m: number, d: number) => new Date(y, m, d, 12);

describe("evaluateStreakRace", () => {
  it("is ongoing when both studied every judged day", () => {
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30", "2026-12-01"),
        days("2026-11-30", "2026-12-01"),
        today(2026, 11, 1),
      ),
    ).toEqual({ status: "ongoing" });
  });

  it("is a draw when both complete all 7 days", () => {
    const all = raceDayKeys(7, "2026-11-30");
    expect(
      evaluateStreakRace(7, "2026-11-30", days(...all), days(...all), today(2026, 11, 6)),
    ).toEqual({ status: "draw", missed_day: null });
  });

  it("first player to miss a day loses", () => {
    // A misses Dec 1, B studied it.
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30"),
        days("2026-11-30", "2026-12-01"),
        today(2026, 11, 1),
      ),
    ).toEqual({ status: "b-won", missed_day: "2026-12-01" });
    // B misses Dec 1, A studied it.
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30", "2026-12-01"),
        days("2026-11-30"),
        today(2026, 11, 1),
      ),
    ).toEqual({ status: "a-won", missed_day: "2026-12-01" });
  });

  it("is a draw when both miss the same day", () => {
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30"),
        days("2026-11-30"),
        today(2026, 11, 1),
      ),
    ).toEqual({ status: "draw", missed_day: "2026-12-01" });
  });

  it("judges the earliest missed day first", () => {
    // A misses Dec 1 AND Dec 2; B misses Dec 2 only. Dec 1 decides: B wins.
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30"),
        days("2026-11-30", "2026-12-01"),
        today(2026, 11, 2),
      ),
    ).toEqual({ status: "b-won", missed_day: "2026-12-01" });
  });

  it("never judges future days", () => {
    // Today is Dec 1; neither studied Dec 2 yet — still ongoing.
    expect(
      evaluateStreakRace(
        7,
        "2026-11-30",
        days("2026-11-30", "2026-12-01"),
        days("2026-11-30", "2026-12-01"),
        today(2026, 11, 1),
      ),
    ).toEqual({ status: "ongoing" });
  });

  it("handles a 14-day race", () => {
    const all = raceDayKeys(14, "2026-11-30");
    expect(
      evaluateStreakRace(14, "2026-11-30", days(...all), days(...all), today(2026, 11, 13)),
    ).toEqual({ status: "draw", missed_day: null });
  });
});

describe("raceDayKeys / raceEndKey", () => {
  it("lists every race day in order", () => {
    expect(raceDayKeys(7, "2026-11-30")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });

  it("returns the final day", () => {
    expect(raceEndKey(7, "2026-11-30")).toBe("2026-12-06");
    expect(raceEndKey(30, "2026-11-30")).toBe("2026-12-29");
  });
});

describe("raceDaysToBackfill (Item 68)", () => {
  const studyDays = {
    "2026-11-30": 5, // race day 1, studied
    "2026-12-01": 3, // race day 2, studied
    "2026-12-02": 0, // race day 3, no study (0 answers)
    // 2026-12-03: absent — not studied
    "2026-12-04": 2, // race day 5, studied
    "2026-12-10": 9, // outside the 7-day race
  };

  it("returns studied race days up to today, in order", () => {
    expect(raceDaysToBackfill(7, "2026-11-30", studyDays, new Date(2026, 11, 6))).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-04",
    ]);
  });
  it("never backfills future days", () => {
    expect(raceDaysToBackfill(7, "2026-11-30", studyDays, new Date(2026, 11, 2))).toEqual([
      "2026-11-30",
      "2026-12-01",
    ]);
  });
  it("returns [] when nothing in the window was studied", () => {
    expect(raceDaysToBackfill(7, "2026-11-30", {}, new Date(2026, 11, 6))).toEqual([]);
  });
});
