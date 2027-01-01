/**
 * Deck splitting (#34): pieces partition the deck, carry only their own
 * questions' state, and get a freshly built learning path.
 */
import { describe, expect, it } from "vitest";
import { buildSplitDeckPiece, splitDeckGroups, splitImpact } from "./split-decks";
import type { Deck, Question } from "./types";

function q(id: string, tags: string[] = []): Question {
  return {
    id,
    type: "flashcard",
    question: `Question ${id}?`,
    answer: `Answer ${id}`,
    difficulty: "easy",
    tags,
  };
}

function deck(): Deck {
  return {
    id: "deck-orig",
    title: "Original",
    subject: "Test",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions: [q("q1", ["a", "b"]), q("q2", ["a"]), q("q3", ["b"]), q("q4")],
    masteredIds: ["q1", "q3", "q-gone"],
    bookmarks: ["q2", "q-gone"],
    notes: { q1: "note 1", q4: "note 4", "q-gone": "stale" },
    srs: {
      q1: { ease: 2.5, interval: 3, due: 1, reps: 2, lapses: 0, lastReviewed: 1, streak: 2 },
      q4: { ease: 2.5, interval: 1, due: 1, reps: 1, lapses: 1, lastReviewed: 1, streak: 0 },
      "q-gone": {
        ease: 2.5,
        interval: 1,
        due: 1,
        reps: 1,
        lapses: 0,
        lastReviewed: 1,
        streak: 0,
      },
    },
    suspended: ["q3", "q-gone"],
  };
}

describe("splitDeckGroups — tag splits partition the deck", () => {
  it("assigns a two-tag question to its first picked tag only", () => {
    const groups = splitDeckGroups(deck(), "tags", 20, ["a", "b"]);
    const a = groups.find((g) => g.tags[0] === "a")!;
    const b = groups.find((g) => g.tags[0] === "b")!;
    expect(a.questions.map((x) => x.id)).toEqual(["q1", "q2"]);
    expect(b.questions.map((x) => x.id)).toEqual(["q3"]);
    const all = groups.flatMap((g) => g.questions.map((x) => x.id));
    expect(all.sort()).toEqual(["q1", "q2", "q3", "q4"]);
  });

  it("puts questions matching no picked tag in an 'other' group", () => {
    const groups = splitDeckGroups(deck(), "tags", 20, ["a"]);
    const other = groups.find((g) => g.title.endsWith("— other"))!;
    expect(other.questions.map((x) => x.id).sort()).toEqual(["q3", "q4"]);
  });

  it("chunks by size in order", () => {
    const groups = splitDeckGroups(deck(), "size", 3, []);
    expect(groups).toHaveLength(2);
    expect(groups[0].questions.map((x) => x.id)).toEqual(["q1", "q2", "q3"]);
    expect(groups[1].questions.map((x) => x.id)).toEqual(["q4"]);
  });
});

describe("buildSplitDeckPiece — a piece carries only its own state", () => {
  it("filters SRS, suspended, bookmarks, notes and mastered to its questions", () => {
    const original = deck();
    const groups = splitDeckGroups(original, "tags", 20, ["a", "b"]);
    const pieceA = buildSplitDeckPiece(original, groups[0], "#111111");
    expect(pieceA.id).not.toBe(original.id);
    expect(pieceA.title).toBe("Original — a");
    expect(pieceA.questions.map((x) => x.id)).toEqual(["q1", "q2"]);
    expect(pieceA.masteredIds).toEqual(["q1"]);
    expect(pieceA.bookmarks).toEqual(["q2"]);
    expect(pieceA.notes).toEqual({ q1: "note 1" });
    expect(Object.keys(pieceA.srs ?? {})).toEqual(["q1"]);
    expect(pieceA.suspended).toEqual([]);
    expect(pieceA.learningPath).toBeDefined();
    expect(pieceA.learningPath?.deckId).toBe(pieceA.id);
    expect(pieceA.learningPath?.source).toBe("auto");
  });

  it("keeps the other piece's state separate", () => {
    const original = deck();
    const groups = splitDeckGroups(original, "tags", 20, ["a", "b"]);
    const pieceB = buildSplitDeckPiece(original, groups[1], "#222222");
    expect(pieceB.questions.map((x) => x.id)).toEqual(["q3"]);
    expect(pieceB.masteredIds).toEqual(["q3"]);
    expect(pieceB.suspended).toEqual(["q3"]);
    expect(pieceB.notes).toEqual({});
    expect(pieceB.srs).toEqual({});
  });
});

describe("splitImpact", () => {
  it("previews piece sizes and confirms no card is left out", () => {
    const original = deck();
    const groups = splitDeckGroups(original, "tags", 20, ["a", "b"]);
    const impact = splitImpact(original, groups);
    expect(impact.pieceCount).toBe(groups.filter((g) => g.questions.length > 0).length);
    expect(impact.pieceSizes.reduce((n, size) => n + size, 0)).toBe(4);
    expect(impact.cardsLeftOut).toBe(0);
  });
});
