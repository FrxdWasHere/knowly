import { describe, expect, it } from "vitest";
import {
  aggregateWeeklyXp,
  aggregateWeeklyXpByUser,
  isInWeek,
  localDayKey,
  parseDayKey,
  rankLeague,
  weekStartKey,
} from "./league-logic";

describe("weekStartKey", () => {
  it("returns the Monday of the week", () => {
    // 2026-11-30 is a Monday; 2026-12-06 is the following Sunday.
    expect(weekStartKey(new Date(2026, 10, 30))).toBe("2026-11-30");
    expect(weekStartKey(new Date(2026, 11, 2))).toBe("2026-11-30"); // Wednesday
    expect(weekStartKey(new Date(2026, 11, 6))).toBe("2026-11-30"); // Sunday
    expect(weekStartKey(new Date(2026, 11, 7))).toBe("2026-12-07"); // next Monday
  });

  it("handles a Sunday as the last day of its week", () => {
    expect(weekStartKey(new Date(2026, 11, 6))).toBe("2026-11-30");
  });
});

describe("localDayKey / parseDayKey", () => {
  it("round-trips a local date", () => {
    const date = new Date(2026, 0, 5, 15, 30);
    expect(parseDayKey(localDayKey(date)).getTime()).toBe(
      new Date(2026, 0, 5).getTime(),
    );
  });

  it("zero-pads month and day", () => {
    expect(localDayKey(new Date(2026, 8, 9))).toBe("2026-09-09");
  });
});

describe("isInWeek", () => {
  it("includes Monday 00:00 and excludes the next Monday", () => {
    expect(isInWeek(new Date(2026, 10, 30, 0, 0, 0), "2026-11-30")).toBe(true);
    expect(isInWeek(new Date(2026, 11, 6, 23, 59, 59), "2026-11-30")).toBe(true);
    expect(isInWeek(new Date(2026, 11, 7, 0, 0, 0), "2026-11-30")).toBe(false);
    expect(isInWeek(new Date(2026, 10, 29, 23, 59, 59), "2026-11-30")).toBe(false);
  });
});

describe("aggregateWeeklyXp", () => {
  const history = [
    { date: new Date(2026, 10, 30, 10).getTime(), xpEarned: 50 }, // Mon, in week
    { date: new Date(2026, 11, 2, 10).getTime(), xpEarned: 30 }, // Wed, in week
    { date: new Date(2026, 11, 6, 10).getTime(), xpEarned: 20 }, // Sun, in week
    { date: new Date(2026, 11, 7, 10).getTime(), xpEarned: 999 }, // next Mon, out
    { date: new Date(2026, 10, 29, 10).getTime(), xpEarned: 999 }, // prev Sun, out
    { date: new Date(2026, 11, 3, 10).getTime(), xpEarned: 0 }, // zero XP ignored
  ];

  it("sums only sessions inside the week", () => {
    expect(aggregateWeeklyXp(history, "2026-11-30")).toBe(100);
  });

  it("returns 0 for an empty history", () => {
    expect(aggregateWeeklyXp([], "2026-11-30")).toBe(0);
  });
});

describe("aggregateWeeklyXpByUser", () => {
  it("aggregates per user", () => {
    expect(
      aggregateWeeklyXpByUser(
        {
          alice: [{ date: new Date(2026, 10, 30).getTime(), xpEarned: 40 }],
          bob: [{ date: new Date(2026, 11, 7).getTime(), xpEarned: 40 }],
        },
        "2026-11-30",
      ),
    ).toEqual({ alice: 40, bob: 0 });
  });
});

describe("rankLeague", () => {
  it("ranks by XP desc", () => {
    expect(
      rankLeague([
        { user_id: "a", xp: 10 },
        { user_id: "b", xp: 50 },
        { user_id: "c", xp: 30 },
      ]),
    ).toEqual([
      { user_id: "b", xp: 50, rank: 1 },
      { user_id: "c", xp: 30, rank: 2 },
      { user_id: "a", xp: 10, rank: 3 },
    ]);
  });

  it("shares ranks on ties and skips the next rank (competition ranking)", () => {
    expect(
      rankLeague([
        { user_id: "a", xp: 50, display_name: "Alice" },
        { user_id: "b", xp: 50, display_name: "Bob" },
        { user_id: "c", xp: 30, display_name: "Cid" },
        { user_id: "d", xp: 10, display_name: "Dee" },
      ]),
    ).toEqual([
      { user_id: "a", xp: 50, rank: 1 },
      { user_id: "b", xp: 50, rank: 1 },
      { user_id: "c", xp: 30, rank: 3 },
      { user_id: "d", xp: 10, rank: 4 },
    ]);
  });

  it("orders ties by display name for a stable board", () => {
    const ranked = rankLeague([
      { user_id: "b", xp: 50, display_name: "Zed" },
      { user_id: "a", xp: 50, display_name: "Amy" },
    ]);
    expect(ranked[0].user_id).toBe("a");
    expect(ranked[1].user_id).toBe("b");
  });
});
