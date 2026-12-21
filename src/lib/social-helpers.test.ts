import { describe, expect, it } from "vitest";
import {
  createDuelSeed,
  duelOpponentId,
  duelOutcome,
  duelSide,
  encodeLocalSnapshotId,
  encodeShareSnapshotId,
  feedText,
  formatDuelTime,
  hasPlayedDuel,
  headToHeadByOpponent,
  headToHeadStats,
  isMyTurnToPlay,
  myDuelResult,
  parseDuelSnapshotId,
  relativeTime,
  selectDuelQuestions,
  summarizeRaceDays,
  viewerDeckIdForSnapshot,
  weekLabel,
} from "./social-helpers";
import type { Deck, Question } from "./types";
import type { ActivityEvent, Duel, StreakRace, StreakRaceDay } from "./social/types";

function makeQuestion(id: string): Question {
  return {
    id,
    type: "short-answer",
    question: `Question ${id}?`,
    answer: id,
    difficulty: "medium",
  };
}

function makeDeck(ids: string[]): Deck {
  return {
    id: "deck-1",
    title: "Test Deck",
    subject: "General",
    color: "#5477e8",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions: ids.map(makeQuestion),
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

function makeDuel(over: Partial<Duel> = {}): Duel {
  return {
    id: "duel-1",
    challenger_id: "user-a",
    challenged_id: "user-b",
    deck_snapshot_id: "share:tok123",
    deck_title: "Test Deck",
    question_count: 10,
    seed: "seed-1",
    status: "pending",
    challenger_score: null,
    challenger_time_ms: null,
    challenger_hints_used: 0,
    challenger_completed_at: null,
    challenged_score: null,
    challenged_time_ms: null,
    challenged_hints_used: 0,
    challenged_completed_at: null,
    winner_id: null,
    expires_at: "2099-12-31T00:00:00.000Z",
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
    ...over,
  };
}

describe("parseDuelSnapshotId / encode", () => {
  it("round-trips the share encoding", () => {
    expect(parseDuelSnapshotId(encodeShareSnapshotId("abc-token"))).toEqual({
      kind: "share",
      token: "abc-token",
    });
  });

  it("round-trips the local encoding", () => {
    expect(parseDuelSnapshotId(encodeLocalSnapshotId("deck-9"))).toEqual({
      kind: "local",
      deckId: "deck-9",
    });
  });

  it("treats a bare id as a local deck id", () => {
    expect(parseDuelSnapshotId("deck-9")).toEqual({ kind: "local", deckId: "deck-9" });
  });

  it("returns null for empty ids", () => {
    expect(parseDuelSnapshotId("")).toBeNull();
    expect(parseDuelSnapshotId("share:")).toBeNull();
    expect(parseDuelSnapshotId("local:")).toBeNull();
  });

  it("maps a share token to its viewer deck id", () => {
    expect(viewerDeckIdForSnapshot("tok123")).toBe("shared-tok123");
  });
});

describe("createDuelSeed", () => {
  it("produces distinct duel-prefixed seeds", () => {
    const a = createDuelSeed();
    const b = createDuelSeed();
    expect(a.startsWith("duel-")).toBe(true);
    expect(a).not.toBe(b);
  });
});

describe("selectDuelQuestions", () => {
  const deck = makeDeck(["q1", "q2", "q3", "q4", "q5"]);

  it("is deterministic for the same deck + seed", () => {
    const a = selectDuelQuestions(deck, "seed-1", 3);
    const b = selectDuelQuestions(deck, "seed-1", 3);
    expect(a.map((q) => q.id)).toEqual(b.map((q) => q.id));
  });

  it("caps at the duel question count and never exceeds the deck", () => {
    expect(selectDuelQuestions(deck, "seed-1", 3)).toHaveLength(3);
    expect(selectDuelQuestions(deck, "seed-1", 99)).toHaveLength(5);
  });

  it("usually orders differently for different seeds", () => {
    const orders = new Set(
      ["s1", "s2", "s3", "s4", "s5"].map((seed) =>
        selectDuelQuestions(deck, seed, 5)
          .map((q) => q.id)
          .join(","),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("returns nothing for a zero count or an empty deck", () => {
    expect(selectDuelQuestions(deck, "seed-1", 0)).toEqual([]);
    expect(selectDuelQuestions(makeDeck([]), "seed-1", 5)).toEqual([]);
  });
});

describe("duel side / result helpers", () => {
  const duel = makeDuel({
    status: "active",
    challenger_score: 8,
    challenger_time_ms: 60_000,
    challenger_hints_used: 1,
  });

  it("identifies each side and the opponent", () => {
    expect(duelSide(duel, "user-a")).toBe("challenger");
    expect(duelSide(duel, "user-b")).toBe("challenged");
    expect(duelSide(duel, "user-c")).toBeNull();
    expect(duelOpponentId(duel, "user-a")).toBe("user-b");
    expect(duelOpponentId(duel, "user-b")).toBe("user-a");
    expect(duelOpponentId(duel, "user-c")).toBeNull();
  });

  it("reads posted results and null for unplayed sides", () => {
    expect(myDuelResult(duel, "user-a")).toEqual({
      score: 8,
      total: 10,
      time_ms: 60_000,
      hints_used: 1,
    });
    expect(myDuelResult(duel, "user-b")).toBeNull();
    expect(hasPlayedDuel(duel, "user-a")).toBe(true);
    expect(hasPlayedDuel(duel, "user-b")).toBe(false);
  });

  it("is my turn while the duel is open and I have not played", () => {
    expect(isMyTurnToPlay(duel, "user-b")).toBe(true);
    expect(isMyTurnToPlay(duel, "user-a")).toBe(false);
    expect(isMyTurnToPlay(makeDuel({ status: "completed" }), "user-b")).toBe(false);
    expect(isMyTurnToPlay(makeDuel({ status: "declined" }), "user-b")).toBe(false);
  });

  it("is never my turn on an expired duel, even while it is still 'active' (Item 63)", () => {
    const expired = makeDuel({ status: "active", expires_at: "2020-01-01T00:00:00.000Z" });
    expect(isMyTurnToPlay(expired, "user-b")).toBe(false);
    expect(
      isMyTurnToPlay(
        makeDuel({ status: "pending", expires_at: "2020-01-01T00:00:00.000Z" }),
        "user-a",
      ),
    ).toBe(false);
  });

  it("recomputes the outcome from stored results", () => {
    const finished = makeDuel({
      status: "completed",
      challenger_score: 9,
      challenger_time_ms: 60_000,
      challenged_score: 8,
      challenged_time_ms: 50_000,
      winner_id: "user-a",
    });
    expect(duelOutcome(finished)).toBe("challenger");
    expect(duelOutcome(duel)).toBe("incomplete");
    const draw = makeDuel({
      status: "completed",
      challenger_score: 8,
      challenger_time_ms: 60_000,
      challenger_hints_used: 0,
      challenged_score: 8,
      challenged_time_ms: 60_000,
      challenged_hints_used: 0,
      winner_id: null,
    });
    expect(duelOutcome(draw)).toBe("draw");
  });
});

describe("formatDuelTime", () => {
  it("formats seconds and minutes", () => {
    expect(formatDuelTime(45_000)).toBe("45s");
    expect(formatDuelTime(83_000)).toBe("1:23");
    expect(formatDuelTime(600_000)).toBe("10:00");
  });
});

describe("headToHeadStats", () => {
  // Newest first, as listMyDuels returns them.
  const duels = [
    makeDuel({
      id: "d1",
      status: "completed",
      winner_id: "user-a",
      challenger_score: 9,
      challenger_time_ms: 50_000,
      challenged_score: 7,
      challenged_time_ms: 60_000,
    }),
    makeDuel({
      id: "d2",
      status: "completed",
      winner_id: "user-a",
      challenger_score: 8,
      challenger_time_ms: 55_000,
      challenged_score: 8,
      challenged_time_ms: 70_000,
    }),
    makeDuel({
      id: "d3",
      status: "completed",
      winner_id: "user-b",
      challenger_score: 5,
      challenger_time_ms: 60_000,
      challenged_score: 9,
      challenged_time_ms: 60_000,
    }),
    makeDuel({
      id: "d4",
      status: "completed",
      winner_id: null,
      challenger_score: 8,
      challenger_time_ms: 60_000,
      challenger_hints_used: 0,
      challenged_score: 8,
      challenged_time_ms: 60_000,
      challenged_hints_used: 0,
    }),
    makeDuel({
      id: "d5",
      status: "completed",
      winner_id: "user-a",
      challenger_score: 10,
      challenger_time_ms: 40_000,
      challenged_score: 6,
      challenged_time_ms: 60_000,
    }),
    makeDuel({ id: "d6", status: "pending" }),
    makeDuel({
      id: "d7",
      status: "completed",
      winner_id: "user-a",
      challenger_id: "user-c",
      challenged_id: "user-a",
      challenged_score: 9,
      challenged_time_ms: 50_000,
      challenger_score: 4,
      challenger_time_ms: 60_000,
    }),
  ];

  it("counts wins, losses and draws against one friend", () => {
    const stats = headToHeadStats(duels, "user-a", "user-b");
    expect(stats.wins).toBe(3);
    expect(stats.losses).toBe(1);
    expect(stats.draws).toBe(1);
    expect(stats.total).toBe(5);
  });

  it("tracks the current win streak newest-first and breaks it on a loss", () => {
    const stats = headToHeadStats(duels, "user-a", "user-b");
    expect(stats.currentWinStreak).toBe(2);
  });

  it("records the best percentage and score", () => {
    const stats = headToHeadStats(duels, "user-a", "user-b");
    expect(stats.bestPercentage).toBe(100);
    expect(stats.bestScore).toEqual({ score: 10, total: 10 });
  });

  it("ignores pending duels and duels against other friends", () => {
    const stats = headToHeadStats(duels, "user-a", "user-c");
    expect(stats.total).toBe(1);
    expect(stats.wins).toBe(1);
  });

  it("marks a rivalry at 10 completed duels", () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      makeDuel({
        id: `r${i}`,
        status: "completed",
        winner_id: i % 2 ? "user-a" : "user-b",
        challenger_score: 8,
        challenger_time_ms: 60_000,
        challenged_score: 7,
        challenged_time_ms: 60_000,
      }),
    );
    expect(headToHeadStats(many, "user-a", "user-b").isRivalry).toBe(true);
    expect(headToHeadStats(many.slice(0, 9), "user-a", "user-b").isRivalry).toBe(false);
  });

  it("groups rivals, rivalries first", () => {
    const grouped = headToHeadByOpponent(duels, "user-a");
    expect(grouped.map((g) => g.friendId)).toEqual(["user-b", "user-c"]);
    expect(grouped[0]?.stats.total).toBe(5);
  });
});

describe("weekLabel / relativeTime / feedText", () => {
  it("labels a Monday week", () => {
    expect(weekLabel("2026-11-30")).toContain("30 Nov");
  });

  it("gives short relative times", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(relativeTime("2026-12-01T11:59:30Z", now)).toBe("just now");
    expect(relativeTime("2026-12-01T11:30:00Z", now)).toBe("30m ago");
    expect(relativeTime("2026-12-01T09:00:00Z", now)).toBe("3h ago");
    expect(relativeTime("2026-11-28T12:00:00Z", now)).toBe("3d ago");
  });

  it("writes a one-line feed sentence", () => {
    const event: ActivityEvent = {
      id: "e1",
      user_id: "u1",
      action_type: "quiz_completed",
      deck_title: "AP Review",
      deck_snapshot_id: null,
      duel_id: null,
      result_ref: null,
      score: 9,
      percentage: 90,
      xp_earned: 40,
      created_at: "2026-12-01T00:00:00Z",
    };
    expect(feedText(event)).toContain("AP Review");
    expect(feedText(event)).toContain("90%");
    const duelEvent: ActivityEvent = { ...event, action_type: "duel_won", score: 10 };
    expect(feedText(duelEvent)).toContain("won a duel");
    const roomEvent: ActivityEvent = { ...event, action_type: "live_room", score: 42 };
    expect(feedText(roomEvent)).toContain("finished a live room");
  });
});

describe("summarizeRaceDays", () => {
  const race: StreakRace = {
    id: "race-1",
    player_a_id: "user-a",
    player_b_id: "user-b",
    duration_days: 7,
    status: "active",
    started_at: "2026-11-30T00:00:00.000Z",
    ends_at: "2026-12-06T00:00:00.000Z",
    winner_id: null,
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
  };
  const day = (user_id: string, dayKey: string): StreakRaceDay => ({
    id: `${user_id}-${dayKey}`,
    race_id: "race-1",
    user_id,
    day: dayKey,
    completed: true,
    completed_at: `${dayKey}T10:00:00.000Z`,
  });

  it("counts studied days per player and reports today", () => {
    const days = [
      day("user-a", "2026-11-30"),
      day("user-a", "2026-12-01"),
      day("user-b", "2026-11-30"),
      day("user-b", "2026-12-01"),
    ];
    const summary = summarizeRaceDays(race, days, new Date(2026, 11, 1, 12));
    expect(summary?.aCount).toBe(2);
    expect(summary?.bCount).toBe(2);
    expect(summary?.studiedTodayA).toBe(true);
    expect(summary?.studiedTodayB).toBe(true);
    expect(summary?.dayKeys).toHaveLength(7);
    expect(summary?.outcome.status).toBe("ongoing");
  });

  it("reports today as unstudied when only yesterday is logged", () => {
    const days = [day("user-a", "2026-11-30"), day("user-b", "2026-11-30")];
    const summary = summarizeRaceDays(race, days, new Date(2026, 11, 1, 12));
    expect(summary?.studiedTodayA).toBe(false);
    expect(summary?.studiedTodayB).toBe(false);
    // Today is judged by the shared rule, so a side that has not studied
    // yet today is already behind — the race is not "ongoing" here.
    expect(summary?.outcome.status).toBe("draw");
  });

  it("returns null before the race starts", () => {
    expect(summarizeRaceDays({ ...race, started_at: null }, [], new Date(2026, 11, 1))).toBeNull();
  });

  it("previews a loss when one side misses a judged day", () => {
    const days = [
      day("user-a", "2026-11-30"),
      day("user-b", "2026-11-30"),
      day("user-a", "2026-12-01"),
    ];
    const summary = summarizeRaceDays(race, days, new Date(2026, 11, 1, 12));
    expect(summary?.outcome.status).toBe("a-won");
  });
});
