import { describe, expect, it } from "vitest";
import {
  canonicalAnswer,
  checkInteractive,
  countBlanks,
  displayAnswer,
  hasStructuredAnswer,
  isInteractive,
  parseOrdering,
  serializeMultipleSelect,
  serializeMatching,
  serializeOrdering,
  serializeWordBank,
  splitBlanks,
  wordBankPool,
} from "./interactive";
import type { Question } from "./types";

const make = (over: Partial<Question>): Question => ({
  id: "q1",
  type: "ordering",
  question: "Q",
  answer: "",
  difficulty: "medium",
  ...over,
});

describe("isInteractive", () => {
  it("covers ordering, matching and word-bank only", () => {
    expect(isInteractive("ordering")).toBe(true);
    expect(isInteractive("matching")).toBe(true);
    expect(isInteractive("word-bank")).toBe(true);
    expect(isInteractive("multiple-select")).toBe(true);
    expect(isInteractive("multiple-choice")).toBe(false);
  });
});

describe("hasStructuredAnswer", () => {
  it("covers the interactive types plus multiple-choice (#35)", () => {
    for (const type of ["multiple-select", "ordering", "matching", "word-bank"] as const) {
      expect(hasStructuredAnswer(type)).toBe(true);
    }
    expect(hasStructuredAnswer("multiple-choice")).toBe(true);
    for (const type of ["flashcard", "true-false", "fill-blank", "short-answer"] as const) {
      expect(hasStructuredAnswer(type)).toBe(false);
    }
  });
});

describe("multiple select", () => {
  const q = make({
    type: "multiple-select",
    options: ["A", "B", "C", "D"],
    correctOptions: ["A", "C"],
  });

  it("serializes and displays the full correct option set", () => {
    expect(canonicalAnswer(q)).toBe('["A","C"]');
    expect(displayAnswer(q)).toBe("A, C");
    expect(serializeMultipleSelect(["A", "C"])).toBe('["A","C"]');
  });

  it("requires the exact option set, independent of selection order", () => {
    expect(checkInteractive(q, '["C","A"]')).toBe(true);
    expect(checkInteractive(q, '["A"]')).toBe(false);
    expect(checkInteractive(q, '["A","B","C"]')).toBe(false);
  });
});

describe("ordering", () => {
  const q = make({ type: "ordering", items: ["first", "second", "third"] });

  it("serialises and canonicalises in order", () => {
    expect(serializeOrdering(q.items!)).toBe("first | second | third");
    expect(canonicalAnswer(q)).toBe("first | second | third");
  });

  it("checks order strictly", () => {
    expect(checkInteractive(q, "first | second | third")).toBe(true);
    expect(checkInteractive(q, "third | second | first")).toBe(false);
  });

  it("renders a numbered display answer", () => {
    expect(displayAnswer(q)).toBe("1. first  2. second  3. third");
  });

  it("parses a full ordering back, or null when it is not one (#30)", () => {
    const items = ["first", "second", "third"];
    expect(parseOrdering("second | first | third", items)).toEqual(["second", "first", "third"]);
    expect(parseOrdering("first | second | third", items)).toEqual(items);
    expect(parseOrdering("", items)).toBeNull();
    expect(parseOrdering("first | second", items)).toBeNull();
    expect(parseOrdering("first | second | other", items)).toBeNull();
    expect(parseOrdering("first | first | third", items)).toBeNull();
  });
});

describe("matching", () => {
  const q = make({
    type: "matching",
    pairs: [
      { left: "A", right: "1" },
      { left: "B", right: "2" },
    ],
  });

  it("serialises pairs", () => {
    expect(serializeMatching(q.pairs!)).toBe("A => 1 | B => 2");
  });

  it("is order-independent across pairs", () => {
    expect(checkInteractive(q, "B => 2 | A => 1")).toBe(true);
  });

  it("rejects wrong or incomplete assignments", () => {
    expect(checkInteractive(q, "A => 2 | B => 1")).toBe(false);
    expect(checkInteractive(q, "A => 1")).toBe(false);
  });
});

describe("word bank", () => {
  const q = make({
    type: "word-bank",
    question: "In a ___ solution the cell swells, in a ___ it shrinks.",
    blanks: ["hypotonic", "hypertonic"],
    wordBank: ["hypotonic", "hypertonic", "isotonic"],
  });

  it("counts and splits blanks", () => {
    expect(countBlanks(q.question)).toBe(2);
    expect(splitBlanks(q.question)).toHaveLength(3);
  });

  it("serialises blanks and canonical answer", () => {
    expect(serializeWordBank(q.blanks!)).toBe("hypotonic | hypertonic");
    expect(canonicalAnswer(q)).toBe("hypotonic | hypertonic");
  });

  it("builds the pool from blanks plus unique distractors", () => {
    expect(wordBankPool(q)).toEqual(["hypotonic", "hypertonic", "isotonic"]);
  });

  it("checks the blank sequence", () => {
    expect(checkInteractive(q, "hypotonic | hypertonic")).toBe(true);
    expect(checkInteractive(q, "hypertonic | hypotonic")).toBe(false);
  });
});
