/**
 * Live-room UI tests (Knowly 5.1, worker 3).
 *
 * Covers the pure rules the UI owns: deterministic question selection
 * (same seed → same list, flashcards excluded), leaderboard ordering and
 * presence labelling, and results computation. Scoring itself lives in
 * the backend (`scoreLiveAnswer`, rooms.ts) and is NOT re-implemented
 * here — these tests only re-derive display totals from stored answers.
 */
import { describe, expect, it } from "vitest";
import type { Question } from "@/lib/types";
import type { LiveRoomPlayer } from "@/lib/social/types";
import {
  buildLeaderboard,
  computeRoomResults,
  formatLiveDuration,
  hasAnsweredQuestion,
  liveRoomEligibleQuestions,
  liveRoomJoinUrl,
  liveRoomSessionKey,
  liveRoomXp,
  liveRoomXpAwardKey,
  selectRoomQuestions,
} from "./live-room-logic";

function question(id: string, type: Question["type"] = "multiple-choice"): Question {
  return {
    id,
    type,
    question: `Question ${id}?`,
    answer: "A",
    options: ["A", "B", "C"],
    difficulty: "medium",
  };
}

function player(overrides: Partial<LiveRoomPlayer> & { user_id: string }): LiveRoomPlayer {
  return {
    id: `player-${overrides.user_id}`,
    room_id: "room-1",
    user_id: overrides.user_id,
    display_name: overrides.display_name ?? overrides.user_id,
    score: overrides.score ?? 0,
    correct_count: overrides.correct_count ?? 0,
    answers: overrides.answers ?? [],
    joined_at: overrides.joined_at ?? "2026-11-30T10:00:00.000Z",
    last_seen_at: "2026-11-30T10:00:00.000Z",
    left_at: overrides.left_at ?? null,
  };
}

describe("selectRoomQuestions", () => {
  it("derives the same list for the same seed and a different one for another seed", () => {
    const deck = Array.from({ length: 20 }, (_, i) => question(`q-${i}`));
    const first = selectRoomQuestions(deck, "seed-abc", 10);
    const again = selectRoomQuestions(deck, "seed-abc", 10);
    const other = selectRoomQuestions(deck, "seed-xyz", 10);
    expect(first.questions.map((q) => q.id)).toEqual(again.questions.map((q) => q.id));
    expect(first.questions).toHaveLength(10);
    expect(other.questions.map((q) => q.id)).not.toEqual(first.questions.map((q) => q.id));
    // Same seed, larger count: the first 10 are a prefix of the larger list.
    const more = selectRoomQuestions(deck, "seed-abc", 15);
    expect(more.questions.slice(0, 10).map((q) => q.id)).toEqual(first.questions.map((q) => q.id));
  });

  it("excludes flashcards and reports how many were dropped", () => {
    const deck = [
      question("q-1"),
      question("fc-1", "flashcard"),
      question("q-2"),
      question("fc-2", "flashcard"),
    ];
    const result = selectRoomQuestions(deck, "seed", 10);
    expect(result.questions.map((q) => q.id).sort()).toEqual(["q-1", "q-2"]);
    expect(result.questions.every((q) => q.type !== "flashcard")).toBe(true);
    expect(result.excludedFlashcardCount).toBe(2);
  });

  it("excludes self-marked rubric types from the race (PR #94 A4)", () => {
    const deck = [
      question("q-1"),
      question("essay-1", "essay"),
      question("sr-1", "short-response"),
      question("pt-1", "practical-task"),
    ];
    const result = selectRoomQuestions(deck, "seed", 10);
    expect(result.questions.map((q) => q.id)).toEqual(["q-1"]);
    expect(result.excludedFlashcardCount).toBe(3);
  });

  it("returns an empty list when the deck has only flashcards", () => {
    const result = selectRoomQuestions([question("fc-1", "flashcard")], "seed", 10);
    expect(result.questions).toEqual([]);
    expect(result.excludedFlashcardCount).toBe(1);
  });

  it("caps at the number of playable questions", () => {
    const result = selectRoomQuestions([question("q-1"), question("q-2")], "seed", 20);
    expect(result.questions).toHaveLength(2);
  });
});

describe("buildLeaderboard", () => {
  it("orders by score desc, then correct count, then earliest join", () => {
    const players = [
      player({
        user_id: "u1",
        display_name: "Ana",
        score: 20,
        correct_count: 2,
        joined_at: "2026-11-30T10:00:00.000Z",
      }),
      player({
        user_id: "u2",
        display_name: "Ben",
        score: 30,
        correct_count: 2,
        joined_at: "2026-11-30T10:01:00.000Z",
      }),
      player({
        user_id: "u3",
        display_name: "Cid",
        score: 20,
        correct_count: 1,
        joined_at: "2026-11-30T10:02:00.000Z",
      }),
      player({
        user_id: "u4",
        display_name: "Dee",
        score: 20,
        correct_count: 2,
        joined_at: "2026-11-30T09:59:00.000Z",
      }),
    ];
    const rows = buildLeaderboard(players, new Set(["u1", "u2", "u3", "u4"]));
    expect(rows.map((r) => r.userId)).toEqual(["u2", "u4", "u1", "u3"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });

  it("labels presence: left beats away, away is not scored", () => {
    const players = [
      player({ user_id: "u1", score: 10 }),
      player({ user_id: "u2", score: 10, left_at: "2026-11-30T10:05:00.000Z" }),
      player({ user_id: "u3", score: 10 }),
    ];
    const rows = buildLeaderboard(players, new Set(["u1"]));
    const byId = new Map(rows.map((r) => [r.userId, r]));
    expect(byId.get("u1")?.presence).toBe("online");
    expect(byId.get("u2")?.presence).toBe("left");
    expect(byId.get("u3")?.presence).toBe("away");
  });

  it("counts answers per player", () => {
    const players = [
      player({
        user_id: "u1",
        answers: [
          { questionIndex: 0, correct: true, timeMs: 4000 },
          { questionIndex: 1, correct: false, timeMs: 12000 },
        ],
      }),
    ];
    const rows = buildLeaderboard(players, new Set(["u1"]));
    expect(rows[0].answeredCount).toBe(2);
  });
});

describe("computeRoomResults", () => {
  it("ranks by score then correct count and derives totals from answers", () => {
    const players = [
      player({
        user_id: "u1",
        display_name: "Ana",
        score: 25,
        correct_count: 2,
        answers: [
          { questionIndex: 0, correct: true, timeMs: 4000 },
          { questionIndex: 1, correct: true, timeMs: 6000 },
        ],
      }),
      player({
        user_id: "u2",
        display_name: "Ben",
        score: 25,
        correct_count: 2,
        answers: [
          { questionIndex: 0, correct: true, timeMs: 9000 },
          { questionIndex: 1, correct: true, timeMs: 8000 },
        ],
      }),
      player({
        user_id: "u3",
        display_name: "Cid",
        score: 10,
        correct_count: 1,
        left_at: "2026-11-30T10:05:00.000Z",
        answers: [{ questionIndex: 0, correct: true, timeMs: 20000 }],
      }),
    ];
    const rows = computeRoomResults(players);
    // u1 and u2 tie on score + correct; u1 joined first (default joined_at
    // is identical here, so insertion order holds — assert totals instead).
    expect(rows).toHaveLength(3);
    expect(rows[0].totalTimeMs).toBe(10000);
    expect(rows[1].totalTimeMs).toBe(17000);
    expect(rows[2].displayName).toBe("Cid");
    expect(rows[2].left).toBe(true);
    expect(rows[2].answeredCount).toBe(1);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3]);
  });
});

describe("hasAnsweredQuestion", () => {
  it("finds an answer by question index and misses otherwise", () => {
    const p = player({
      user_id: "u1",
      answers: [{ questionIndex: 1, correct: true, timeMs: 3000 }],
    });
    expect(hasAnsweredQuestion(p, 1)).toBe(true);
    expect(hasAnsweredQuestion(p, 0)).toBe(false);
    expect(hasAnsweredQuestion(undefined, 0)).toBe(false);
  });
});

describe("join URL + session key helpers", () => {
  it("builds a clean join URL and a namespaced session key", () => {
    expect(liveRoomJoinUrl("https://sols-knowly.vercel.app/", "K7M2Q9")).toBe(
      "https://sols-knowly.vercel.app/live/K7M2Q9",
    );
    expect(liveRoomSessionKey("K7M2Q9")).toBe("knowly:live-room:K7M2Q9");
  });
});

describe("formatLiveDuration", () => {
  it("formats milliseconds as m:ss", () => {
    expect(formatLiveDuration(0)).toBe("0:00");
    expect(formatLiveDuration(45000)).toBe("0:45");
    expect(formatLiveDuration(125000)).toBe("2:05");
  });
});

describe("liveRoomXp (Item 65)", () => {
  it("pays the solo base rate per correct answer: 10 XP", () => {
    expect(liveRoomXp(0)).toBe(0);
    expect(liveRoomXp(1)).toBe(10);
    expect(liveRoomXp(7)).toBe(70);
  });
  it("never goes negative", () => {
    expect(liveRoomXp(-3)).toBe(0);
  });
  it("keys the once-per-room award guard by room and player", () => {
    expect(liveRoomXpAwardKey("room-1", "user-a")).toBe("knowly:live-room-xp:room-1:user-a");
    expect(liveRoomXpAwardKey("room-1", "user-b")).not.toBe(liveRoomXpAwardKey("room-1", "user-a"));
  });
});

describe("CodeRabbit PR #94 round 2 (A2)", () => {
  it("excludes exam-grade types so mixed client versions derive one sequence", () => {
    const deck = [
      question("q-1"),
      question("conf-1", "confidence-mc"),
      question("q-2", "true-false"),
      question("rank-1", "ranking"),
      question("odd-1", "odd-one-out"),
      question("q-3", "matching"),
      question("comp-1", "computation"),
      question("fc-1", "flashcard"),
    ];
    const result = selectRoomQuestions(deck, "seed-mixed", 10);
    expect(result.questions.map((entry) => entry.id).sort()).toEqual(["q-1", "q-2", "q-3"]);
    expect(result.excludedFlashcardCount).toBe(5);
    // A v9 participant's viewer deck retains only the pre-exam types
    // (flashcards included, then excluded by its own selection); its
    // pool is the same list in the same order, so the seeded sequence
    // — and every round index — agrees with v10's.
    const v9Pool = deck.filter(
      (entry) =>
        entry.type !== "flashcard" &&
        ["multiple-choice", "true-false", "matching"].includes(entry.type),
    );
    expect(liveRoomEligibleQuestions(deck).map((entry) => entry.id)).toEqual(
      v9Pool.map((entry) => entry.id),
    );
    const v9Sequence = selectRoomQuestions(v9Pool, "seed-mixed", 10);
    expect(v9Sequence.questions.map((entry) => entry.id)).toEqual(
      result.questions.map((entry) => entry.id),
    );
  });
});
