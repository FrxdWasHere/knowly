import { describe, expect, it } from "vitest";
import { isMoreAdvancedSrsCard, mergeDecks, mergeImpact } from "./merge-decks";
import type { Deck, Question } from "./types";
import type { SrsCard } from "./srs";

const card = (over: Partial<SrsCard> = {}): SrsCard => ({
  ease: 2.5,
  interval: 1,
  due: 1000,
  reps: 1,
  lapses: 0,
  lastReviewed: 0,
  streak: 1,
  ...over,
});

const q = (id: string, concept = "Cells"): Question => ({
  id,
  type: "flashcard",
  question: `Question ${id}?`,
  answer: `Answer ${id}`,
  difficulty: "medium",
  concept,
});

const deck = (id: string, over: Partial<Deck> = {}): Deck => ({
  id,
  title: id,
  subject: "Biology",
  color: "#000",
  tags: [],
  createdAt: 0,
  favorite: false,
  questions: [],
  masteredIds: [],
  bookmarks: [],
  notes: {},
  ...over,
});

describe("isMoreAdvancedSrsCard", () => {
  it("prefers more reps, then a longer interval, then a later due date", () => {
    expect(isMoreAdvancedSrsCard(card({ reps: 5 }), card({ reps: 2 }))).toBe(true);
    expect(isMoreAdvancedSrsCard(card({ reps: 2 }), card({ reps: 5 }))).toBe(false);
    expect(
      isMoreAdvancedSrsCard(card({ reps: 2, interval: 10 }), card({ reps: 2, interval: 3 })),
    ).toBe(true);
    expect(
      isMoreAdvancedSrsCard(
        card({ reps: 2, interval: 3, due: 2000 }),
        card({ reps: 2, interval: 3, due: 1000 }),
      ),
    ).toBe(true);
    expect(isMoreAdvancedSrsCard(card(), card())).toBe(false);
  });
});

describe("mergeDecks (#7)", () => {
  it("dedupes questions by id, first wins", () => {
    const a = deck("a", { questions: [q("q1"), q("q2")] });
    const b = deck("b", {
      questions: [{ ...q("q2"), question: "REMIX copy of q2?" }, q("q3")],
    });
    const merged = mergeDecks([a, b], { title: "Merged", subject: "Biology", color: "#000" });
    expect(merged.questions.map((x) => x.id)).toEqual(["q1", "q2", "q3"]);
    expect(merged.questions.find((x) => x.id === "q2")?.question).toBe("Question q2?");
  });

  it("merges the srs maps keeping the more advanced card per question", () => {
    const a = deck("a", {
      questions: [q("q1"), q("q2")],
      srs: {
        q1: card({ reps: 1, interval: 1, due: 1000 }),
        q2: card({ reps: 4, interval: 12, due: 5000 }),
      },
    });
    const b = deck("b", {
      questions: [q("q1"), q("q3")],
      srs: {
        q1: card({ reps: 6, interval: 20, due: 9000 }),
        q3: card({ reps: 2, interval: 3, due: 2000 }),
      },
    });
    const merged = mergeDecks([a, b], { title: "Merged", subject: "Biology", color: "#000" });
    expect(merged.srs?.["q1"]?.reps).toBe(6);
    expect(merged.srs?.["q1"]?.interval).toBe(20);
    expect(merged.srs?.["q2"]?.reps).toBe(4);
    expect(merged.srs?.["q3"]?.reps).toBe(2);
  });

  it("drops srs entries for question ids that did not survive the merge", () => {
    const a = deck("a", { questions: [q("q1")], srs: { q1: card(), ghost: card({ reps: 9 }) } });
    const b = deck("b", { questions: [q("q2")] });
    const merged = mergeDecks([a, b], { title: "Merged", subject: "Biology", color: "#000" });
    expect(merged.srs).not.toHaveProperty("ghost");
    expect(Object.keys(merged.srs ?? {}).sort()).toEqual(["q1"]);
  });

  it("dedupes masteredIds, bookmarks and suspended, keeping only merged ids", () => {
    const a = deck("a", {
      questions: [q("q1"), q("q2")],
      masteredIds: ["q1", "q2", "stale"],
      bookmarks: ["q1"],
      suspended: ["q2"],
    });
    const b = deck("b", {
      questions: [q("q2"), q("q3")],
      masteredIds: ["q2", "q3"],
      bookmarks: ["q1", "q3"],
      suspended: ["q2", "q3"],
    });
    const merged = mergeDecks([a, b], { title: "Merged", subject: "Biology", color: "#000" });
    expect(merged.masteredIds).toEqual(["q1", "q2", "q3"]);
    expect(merged.bookmarks).toEqual(["q1", "q3"]);
    expect(merged.suspended).toEqual(["q2", "q3"]);
  });

  it("keeps tags deduped and the requested title, subject and color", () => {
    const a = deck("a", { questions: [q("q1")], tags: ["bio", "cells"] });
    const b = deck("b", { questions: [q("q2")], tags: ["cells", "exam"] });
    const merged = mergeDecks([a, b], {
      title: "Semester 1 combined",
      subject: "Science",
      color: "#123",
      now: 42,
    });
    expect(merged.title).toBe("Semester 1 combined");
    expect(merged.subject).toBe("Science");
    expect(merged.color).toBe("#123");
    expect(merged.createdAt).toBe(42);
    expect(merged.tags).toEqual(["bio", "cells", "exam"]);
    expect(merged.favorite).toBe(false);
  });

  it("handles decks with no srs or suspended at all", () => {
    const merged = mergeDecks(
      [deck("a", { questions: [q("q1")] }), deck("b", { questions: [q("q2")] })],
      { title: "Merged", subject: "Biology", color: "#000" },
    );
    expect(merged.questions).toHaveLength(2);
    expect(merged.srs).toEqual({});
    expect(merged.suspended).toEqual([]);
  });
});

describe("mergeImpact", () => {
  it("previews de-duplication and kept progress before merging", () => {
    const a = deck("a", {
      questions: [q("q1"), q("q2")],
      masteredIds: ["q1"],
      bookmarks: ["q2", "q-gone"],
      notes: { q1: "note" },
    });
    const b = deck("b", { questions: [q("q2"), q("q3")], suspended: ["q3"] });
    expect(mergeImpact([a, b])).toEqual({
      deckCount: 2,
      sourceCards: 4,
      mergedCards: 3,
      duplicatesRemoved: 1,
      masteredKept: 1,
      bookmarksKept: 1,
      suspendedKept: 1,
      notesKept: 1,
    });
  });
});
