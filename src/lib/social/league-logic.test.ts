import { describe, expect, it } from "vitest";
import {
  addLeagueWeekXp,
  aggregateWeeklyXp,
  aggregateWeeklyXpByUser,
  backfillLeagueXpWeek,
  classifyLeagueXpWeekOrigin,
  isInWeek,
  localDayKey,
  migrateLegacyLeagueXpWeek,
  parseDayKey,
  rankLeague,
  resolveWeeklyXp,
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
    expect(parseDayKey(localDayKey(date)).getTime()).toBe(new Date(2026, 0, 5).getTime());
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

describe("per-week XP accumulator (Item 66)", () => {
  const history = [
    { date: new Date(2026, 10, 30, 10).getTime(), xpEarned: 50 },
    { date: new Date(2026, 11, 2, 10).getTime(), xpEarned: 30 },
    { date: new Date(2026, 11, 6, 10).getTime(), xpEarned: 20 },
  ];
  const week = "2026-11-30";

  it("adds a session's XP without mutating the record", () => {
    const prev = { [week]: 100 };
    const next = addLeagueWeekXp(prev, week, 25);
    expect(next).toEqual({ [week]: 125 });
    expect(prev).toEqual({ [week]: 100 });
    expect(addLeagueWeekXp(prev, "2026-12-07", 10)).toEqual({ [week]: 100, "2026-12-07": 10 });
  });
  it("ignores zero or negative XP", () => {
    expect(addLeagueWeekXp({ [week]: 100 }, week, 0)).toEqual({ [week]: 100 });
    expect(addLeagueWeekXp({ [week]: 100 }, week, -5)).toEqual({ [week]: 100 });
  });
  it("excludes legacy duel-bonus and live-room XP from league totals", () => {
    const withSocial = [
      ...history,
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
      { date: new Date(2026, 11, 2, 12).getTime(), xpEarned: 70, isLiveRoom: true },
    ];
    expect(backfillLeagueXpWeek(withSocial, week)).toBe(100);
  });
  it("seeds a new week from the history still held", () => {
    expect(backfillLeagueXpWeek(history, week)).toBe(100);
    expect(backfillLeagueXpWeek([], week)).toBe(0);
  });
  it("prefers the accumulator over truncated history", () => {
    // History lost the earliest sessions (only the last one remains),
    // but the accumulator still holds the full week's total.
    const truncated = [history[2]];
    expect(resolveWeeklyXp({ [week]: 100 }, truncated, week)).toBe(100);
    // No entry: fall back to aggregating what history still holds.
    expect(resolveWeeklyXp({}, truncated, week)).toBe(20);
    expect(resolveWeeklyXp(undefined, truncated, week)).toBe(20);
  });
  it("excludes legacy bonus/live-room XP from the saved accumulator too", () => {
    const withLegacy = [
      ...history,
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
      { date: new Date(2026, 11, 2, 12).getTime(), xpEarned: 30, isLiveRoom: true },
    ];
    // Accumulator was incremented for everything: 100 + 25 + 30. The
    // entry exactly accounts for the visible history, flagged XP
    // included — evidence it is legacy-unfiltered, so it is corrected.
    expect(resolveWeeklyXp({ [week]: 155 }, withLegacy, week)).toBe(100);
    // An entry above the visible total has truncated sessions behind
    // it and its origin is unknowable from the numbers: 200 could be
    // legacy (145 ordinary + 55 flagged) or a filtered entry with
    // 200 ordinary XP. Preserving it never drops legitimate XP.
    expect(resolveWeeklyXp({ [week]: 200 }, withLegacy, week)).toBe(200);
    // With the origin recorded as legacy, the same entry corrects to
    // 145 — ordinary XP truncated out of history stays counted.
    expect(resolveWeeklyXp({ [week]: 200 }, withLegacy, week, "legacy-unfiltered")).toBe(145);
  });
  it("never subtracts flagged XP from a backfill-seeded entry", () => {
    // Seeded by backfillLeagueXpWeek, which already excludes the
    // duel bonus: the entry is the ordinary total only.
    const seeded = backfillLeagueXpWeek(
      [
        ...history,
        { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
      ],
      week,
    );
    expect(seeded).toBe(100);
    // History then truncates to the last ordinary session plus the
    // flagged one. Subtracting the visible 25 again would resolve
    // to 75 and drop legitimate XP; the seeded entry stands.
    const truncated = [
      history[2],
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
    ];
    expect(resolveWeeklyXp({ [week]: seeded }, truncated, week)).toBe(100);
    expect(resolveWeeklyXp({ [week]: seeded }, truncated, week, "filtered")).toBe(100);
    // Later ordinary sessions added on top of the seed are preserved too.
    const grown = addLeagueWeekXp({ [week]: seeded }, week, 30);
    expect(resolveWeeklyXp(grown, truncated, week)).toBe(130);
  });
  it("classifies week origin by exact accounting against visible history", () => {
    const withLegacy = [
      ...history,
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
      { date: new Date(2026, 11, 2, 12).getTime(), xpEarned: 30, isLiveRoom: true },
    ];
    // Below ordinary + flagged: cannot be legacy.
    expect(classifyLeagueXpWeekOrigin(100, withLegacy, week)).toBe("filtered");
    expect(classifyLeagueXpWeekOrigin(130, withLegacy, week)).toBe("filtered");
    // Exactly ordinary + flagged, with flagged XP visible: legacy.
    expect(classifyLeagueXpWeekOrigin(155, withLegacy, week)).toBe("legacy-unfiltered");
    // Above: truncated sessions, origin unknowable.
    expect(classifyLeagueXpWeekOrigin(200, withLegacy, week)).toBe("unknown");
    // No flagged XP visible: nothing to correct either way.
    expect(classifyLeagueXpWeekOrigin(100, history, week)).toBe("filtered");
  });
  it("migrates a legacy week once and records it filtered", () => {
    const withLegacy = [
      ...history,
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
      { date: new Date(2026, 11, 2, 12).getTime(), xpEarned: 30, isLiveRoom: true },
    ];
    const legacy = { [week]: 155 };
    const migrated = migrateLegacyLeagueXpWeek(legacy, withLegacy, week);
    expect(migrated).toEqual({ accumulator: { [week]: 100 }, origin: "filtered" });
    expect(legacy).toEqual({ [week]: 155 }); // input never mutated
    // Migrating again with the recorded origin subtracts nothing.
    expect(
      migrateLegacyLeagueXpWeek(migrated.accumulator, withLegacy, week, migrated.origin),
    ).toEqual({ accumulator: { [week]: 100 }, origin: "filtered" });
    // Unknown-origin entries are preserved, never guessed at.
    expect(migrateLegacyLeagueXpWeek({ [week]: 200 }, withLegacy, week)).toEqual({
      accumulator: { [week]: 200 },
      origin: "unknown",
    });
    // A recorded legacy origin migrates even with truncated history.
    expect(
      migrateLegacyLeagueXpWeek({ [week]: 200 }, withLegacy, week, "legacy-unfiltered"),
    ).toEqual({ accumulator: { [week]: 145 }, origin: "filtered" });
  });
  it("keeps the history aggregate as the floor", () => {
    const withLegacy = [
      ...history,
      { date: new Date(2026, 11, 2, 11).getTime(), xpEarned: 25, isDuelWinBonus: true },
    ];
    // Stale entry below the visible ordinary total resolves to it.
    expect(resolveWeeklyXp({ [week]: 40 }, withLegacy, week)).toBe(100);
    expect(resolveWeeklyXp({ [week]: 40 }, withLegacy, week, "legacy-unfiltered")).toBe(100);
  });
});
