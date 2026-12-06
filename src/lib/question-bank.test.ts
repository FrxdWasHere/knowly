import { describe, expect, it } from "vitest";
import {
  buildQuestionBank,
  drawQuestions,
  filterBank,
  makeMockSeed,
  type BankEntry,
} from "./question-bank";
import type { Deck, Question } from "./types";

function makeQuestion(overrides: Partial<Question> & { id: string }): Question {
  return {
    type: "multiple-choice",
    question: `Question ${overrides.id}`,
    answer: "A",
    options: ["A", "B"],
    difficulty: "medium",
    concept: "General",
    tags: [],
    ...overrides,
  } as Question;
}

function makeDeck(id: string, subject: string, questions: Question[]): Deck {
  return {
    id,
    title: `Deck ${id}`,
    subject,
    color: "#000000",
    questions,
  } as unknown as Deck;
}

const decks = [
  makeDeck("deck-science", "Science", [
    makeQuestion({ id: "s1", concept: "Cells" }),
    makeQuestion({ id: "s2", concept: "Cells", difficulty: "hard" }),
    makeQuestion({ id: "s3", type: "true-false", answer: "True", difficulty: "easy" }),
  ]),
  makeDeck("deck-math", "Math", [
    makeQuestion({ id: "m1", concept: "Algebra" }),
    makeQuestion({ id: "m2", concept: "Algebra", difficulty: "hard", tags: ["exam"] }),
  ]),
  // Same question id as deck-science: a copied question must not appear twice in one draw.
  makeDeck("deck-copy", "Science", [
    makeQuestion({ id: "s1", concept: "Cells" }),
    makeQuestion({ id: "c1", concept: "Copied" }),
  ]),
];

const bank: BankEntry[] = buildQuestionBank(decks);

describe("buildQuestionBank", () => {
  it("flattens every local deck into tagged entries", () => {
    expect(bank).toHaveLength(7);
    expect(bank[0].deckTitle).toBe("Deck deck-science");
    expect(bank[0].subject).toBe("Science");
    expect(bank[0].question.deckId).toBe("deck-science");
  });
});

describe("filterBank", () => {
  it("filters by subject", () => {
    expect(filterBank(bank, { subjects: ["Math"] })).toHaveLength(2);
  });

  it("filters by deck", () => {
    expect(filterBank(bank, { deckIds: ["deck-copy"] })).toHaveLength(2);
  });

  it("filters by type and difficulty", () => {
    expect(filterBank(bank, { types: ["true-false"] })).toHaveLength(1);
    expect(filterBank(bank, { difficulties: ["hard"] })).toHaveLength(2);
    expect(filterBank(bank, { types: ["multiple-choice"], difficulties: ["hard"] })).toHaveLength(
      2,
    );
  });

  it("searches question, answer, concept and tags", () => {
    expect(filterBank(bank, { search: "cells" })).toHaveLength(3);
    expect(filterBank(bank, { search: "exam" })).toHaveLength(1);
    expect(filterBank(bank, { search: "nope" })).toHaveLength(0);
  });

  it("combines filters", () => {
    expect(filterBank(bank, { subjects: ["Science"], difficulties: ["hard"] })).toHaveLength(1);
  });
});

describe("drawQuestions", () => {
  it("is reproducible from its seed", () => {
    const a = drawQuestions(bank, { count: 4, seed: "mock-seed-1" });
    const b = drawQuestions(bank, { count: 4, seed: "mock-seed-1" });
    expect(a.questions.map((q) => q.id)).toEqual(b.questions.map((q) => q.id));
    expect(a.deckIds).toEqual(b.deckIds);
  });

  it("draws different orders for different seeds", () => {
    const a = drawQuestions(bank, { count: 5, seed: "seed-a" });
    const b = drawQuestions(bank, { count: 5, seed: "seed-b" });
    expect(a.questions.map((q) => q.id)).not.toEqual(b.questions.map((q) => q.id));
  });

  it("never repeats a question id within one draw, even when two decks share it", () => {
    const draw = drawQuestions(bank, { count: 7, seed: "dup-check" });
    const ids = draw.questions.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("s1");
    expect(ids.filter((id) => id === "s1")).toHaveLength(1);
  });

  it("respects the requested count and reports the pool size", () => {
    const draw = drawQuestions(bank, { count: 3, seed: "count-check" });
    expect(draw.questions).toHaveLength(3);
    expect(draw.available).toBe(7);
    expect(draw.requested).toBe(3);
    expect(draw.seed).toBe("count-check");
  });

  it("draws the whole pool when asked for more than exists", () => {
    const draw = drawQuestions(bank, { count: 50, seed: "too-many" });
    // 6 unique ids (s1 is duplicated across decks).
    expect(draw.questions).toHaveLength(6);
    expect(draw.available).toBe(7);
  });

  it("draws only from the filtered subjects", () => {
    const draw = drawQuestions(bank, { count: 10, seed: "math-only", subjects: ["Math"] });
    expect(draw.questions).toHaveLength(2);
    expect(draw.questions.every((q) => q.deckId === "deck-math")).toBe(true);
    expect(draw.deckIds).toEqual(["deck-math"]);
  });

  it("returns an empty draw when the filters match nothing", () => {
    const draw = drawQuestions(bank, { count: 10, seed: "empty", subjects: ["Filipino"] });
    expect(draw.questions).toEqual([]);
    expect(draw.deckIds).toEqual([]);
    expect(draw.available).toBe(0);
  });
});

describe("makeMockSeed", () => {
  it("produces distinct, prefixed seeds", () => {
    const a = makeMockSeed();
    const b = makeMockSeed();
    expect(a).toMatch(/^mock-/);
    expect(a).not.toBe(b);
  });
});

describe("paused cards (#8)", () => {
  const pausedBank: BankEntry[] = buildQuestionBank([
    makeDeck("deck-paused", "Science", [
      makeQuestion({ id: "p1", concept: "Cells" }),
      makeQuestion({ id: "p2", concept: "Cells" }),
      makeQuestion({ id: "p3", concept: "Cells" }),
    ]),
  ]);

  it("buildQuestionBank marks paused cards on their entries", () => {
    expect(pausedBank).toHaveLength(3);
    expect(pausedBank.map((e) => e.suspended)).toEqual([false, false, false]);
    const withPause = buildQuestionBank([
      {
        ...makeDeck("deck-paused", "Science", [
          makeQuestion({ id: "p1", concept: "Cells" }),
          makeQuestion({ id: "p2", concept: "Cells" }),
        ]),
        suspended: ["p2"],
      },
    ]);
    expect(withPause.map((e) => e.suspended)).toEqual([false, true]);
  });

  it("filterBank never lists a paused card", () => {
    const withPause = buildQuestionBank([
      {
        ...makeDeck("deck-paused", "Science", [
          makeQuestion({ id: "p1", concept: "Cells" }),
          makeQuestion({ id: "p2", concept: "Cells" }),
          makeQuestion({ id: "p3", concept: "Cells" }),
        ]),
        suspended: ["p2"],
      },
    ]);
    const listed = filterBank(withPause, {});
    expect(listed.map((e) => e.question.id)).toEqual(["p1", "p3"]);
  });

  it("drawQuestions never draws a paused card and reports the active pool", () => {
    const withPause = buildQuestionBank([
      {
        ...makeDeck("deck-paused", "Science", [
          makeQuestion({ id: "p1", concept: "Cells" }),
          makeQuestion({ id: "p2", concept: "Cells" }),
          makeQuestion({ id: "p3", concept: "Cells" }),
        ]),
        suspended: ["p2"],
      },
    ]);
    const draw = drawQuestions(withPause, { count: 10, seed: "paused-draw" });
    expect(draw.questions.map((q) => q.id).sort()).toEqual(["p1", "p3"]);
    expect(draw.available).toBe(2);
  });

  it("a fully paused deck draws nothing", () => {
    const withPause = buildQuestionBank([
      {
        ...makeDeck("deck-paused", "Science", [makeQuestion({ id: "p1" })]),
        suspended: ["p1"],
      },
    ]);
    const draw = drawQuestions(withPause, { count: 5, seed: "all-paused" });
    expect(draw.questions).toEqual([]);
    expect(draw.available).toBe(0);
  });
});
