import { describe, expect, it } from "vitest";
import {
  canonicalAnswer,
  checkInteractive,
  countBlanks,
  displayAnswer,
  displayResponse,
  hasStructuredAnswer,
  isInteractive,
  parseMatching,
  parseOrdering,
  parseWordBank,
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

describe("codec serialisation of legacy widgets (CodeRabbit PR #94 round 2)", () => {
  // The reported case: an item that is literally \|x\|. The raw join used
  // to emit it verbatim and the codec decoder then read it back as |x|.
  const tricky = String.raw`\|x\|`;

  it("encodes backslashes so the widget response round-trips", () => {
    expect(serializeWordBank([tricky, "B"])).toBe(String.raw`\\\|x\\\| | B`);
    expect(parseWordBank(serializeWordBank([tricky, "B"]), [tricky, "B"])).toEqual([tricky, "B"]);
    expect(parseWordBank("", [tricky, "B"])).toEqual([]);
    expect(parseWordBank(serializeWordBank(["", "B"]), ["B"])).toEqual(["", "B"]);
  });

  it("round-trips separators, backslashes and empty items in ordering", () => {
    const items = [tricky, "a | b", "c => d", "", String.raw`back\slash`, "|x|"];
    expect(parseOrdering(serializeOrdering(items), items)).toEqual(items);
    const q = make({ type: "ordering", items: [tricky, "B"] });
    expect(checkInteractive(q, serializeOrdering([tricky, "B"]))).toBe(true);
    expect(checkInteractive(q, serializeOrdering(["B", tricky]))).toBe(false);
  });

  it("round-trips matching sides containing separators and backslashes", () => {
    const pairs = [
      { left: tricky, right: "1 | 2" },
      { left: "a =>", right: "" },
      { left: "p => q", right: "r => s" },
    ];
    expect(parseMatching(serializeMatching(pairs), pairs)).toEqual(pairs);
    const q = make({ type: "matching", pairs });
    expect(checkInteractive(q, serializeMatching([...pairs].reverse()))).toBe(true);
    expect(
      checkInteractive(
        q,
        serializeMatching(pairs.map((pair) => ({ ...pair, right: `${pair.right}!` }))),
      ),
    ).toBe(false);
  });

  it("grades a correct word-bank widget response containing backslashes", () => {
    const q = make({
      type: "word-bank",
      question: "___ and ___",
      blanks: [tricky, "B"],
      wordBank: [tricky, "B", "|x|"],
    });
    expect(checkInteractive(q, serializeWordBank([tricky, "B"]))).toBe(true);
    // Selecting the distinct distractor |x| must not pass as \|x\|: its
    // codec encoding is the old raw string, but the pool contains |x|, so
    // the codec reading wins over the legacy one.
    expect(checkInteractive(q, serializeWordBank(["|x|", "B"]))).toBe(false);
  });

  it("still grades legacy raw-join responses when the pool makes them unambiguous", () => {
    const wordBank = make({
      type: "word-bank",
      question: "___ and ___",
      blanks: [tricky, "B"],
      wordBank: [tricky, "B", "C"],
    });
    // Pre-codec widget emission: the raw join, backslashes unescaped.
    expect(checkInteractive(wordBank, String.raw`\|x\| | B`)).toBe(true);
    expect(parseWordBank(String.raw`\|x\| | B`, [tricky, "B", "C"])).toEqual([tricky, "B"]);

    const ordering = make({ type: "ordering", items: [tricky, "B"] });
    expect(checkInteractive(ordering, String.raw`\|x\| | B`)).toBe(true);
    expect(parseOrdering(String.raw`B | \|x\|`, [tricky, "B"])).toEqual(["B", tricky]);

    const matching = make({
      type: "matching",
      pairs: [
        { left: tricky, right: "1" },
        { left: "B", right: "2" },
      ],
    });
    expect(checkInteractive(matching, String.raw`\|x\| => 1 | B => 2`)).toBe(true);
    expect(parseMatching(String.raw`\|x\| => 1`, matching.pairs)).toEqual([
      { left: tricky, right: "1" },
    ]);
    // A new response assigning the wrong right side still fails.
    expect(
      checkInteractive(
        matching,
        serializeMatching([
          { left: tricky, right: "2" },
          { left: "B", right: "1" },
        ]),
      ),
    ).toBe(false);
  });

  it("canonicalises and displays encoded answers without escape leakage", () => {
    const ordering = make({ type: "ordering", items: [tricky, "a | b"] });
    expect(canonicalAnswer(ordering)).toBe(serializeOrdering([tricky, "a | b"]));
    expect(displayAnswer(ordering)).toContain(tricky);

    const pairs = [{ left: tricky, right: "1" }];
    const matching = make({ type: "matching", answer: serializeMatching(pairs) });
    expect(displayAnswer(matching)).toBe(`${tricky} → 1`);

    const wordBank = make({ type: "word-bank", answer: serializeWordBank([tricky, "B"]) });
    expect(displayAnswer(wordBank)).toBe(`${tricky}, B`);
  });
});

describe("structural interpretation + response display (PR #94 round 3)", () => {
  const tricky = String.raw`\|x\|`;

  it("ordering: legacy raw join wins when decoding is not a permutation", () => {
    // Items [\|x\|, |x|]: the legacy emission "\|x\| | |x|" decodes to
    // [|x|, |x|] — every part in the pool, but not a permutation the
    // widget could emit. The raw reading is the full permutation.
    const items = [tricky, "|x|"];
    expect(parseOrdering(String.raw`\|x\| | |x|`, items)).toEqual([tricky, "|x|"]);
    expect(parseOrdering(String.raw`|x| | \|x\|`, items)).toEqual(["|x|", tricky]);
    const q = make({ type: "ordering", items });
    // Correct legacy order grades correct; valid-but-wrong stays wrong.
    expect(checkInteractive(q, String.raw`\|x\| | |x|`)).toBe(true);
    expect(checkInteractive(q, String.raw`|x| | \|x\|`)).toBe(false);
    // The current codec emission of the same order still grades correct.
    expect(checkInteractive(q, serializeOrdering(items))).toBe(true);
    expect(checkInteractive(q, serializeOrdering([...items].reverse()))).toBe(false);
  });

  it("matching: legacy raw join wins when decoding collapses left sides", () => {
    const pairs = [
      { left: tricky, right: "1" },
      { left: "|x|", right: "2" },
    ];
    const legacy = String.raw`\|x\| => 1 | |x| => 2`;
    expect(parseMatching(legacy, pairs)).toEqual(pairs);
    const q = make({ type: "matching", pairs });
    expect(checkInteractive(q, legacy)).toBe(true);
    // Valid structure, wrong assignment: still wrong.
    expect(checkInteractive(q, String.raw`\|x\| => 2 | |x| => 1`)).toBe(false);
    expect(checkInteractive(q, serializeMatching(pairs))).toBe(true);
  });

  it("displayResponse decodes widget responses for presentation", () => {
    const path = String.raw`C:\temp`;
    const ordering = make({ type: "ordering", items: [path, "B"] });
    expect(displayResponse("ordering", serializeOrdering([path, "B"]), ordering)).toBe(
      `1. ${path}  2. B`,
    );
    const pairs = [{ left: path, right: "1" }];
    const matching = make({ type: "matching", pairs });
    expect(displayResponse("matching", serializeMatching(pairs), matching)).toBe(`${path} → 1`);
    const wordBank = make({
      type: "word-bank",
      question: "___ and ___",
      blanks: [path, "B"],
      wordBank: [path, "B"],
    });
    expect(displayResponse("word-bank", serializeWordBank([path, "B"]), wordBank)).toBe(
      `${path}, B`,
    );
    // Without the question the codec reading decodes. Callers that
    // have the question pass it (quiz report copy text now does, like
    // the review rows), so legacy raw joins display as answered.
    expect(displayResponse("word-bank", serializeWordBank([path, "B"]))).toBe(`${path}, B`);
    expect(displayResponse("ordering", serializeOrdering([path, "B"]))).toBe(`1. ${path}  2. B`);
    expect(displayResponse("matching", serializeMatching(pairs))).toBe(`${path} → 1`);
    // Legacy raw join of an item literally \|x\|: with the question
    // it displays verbatim; without it, the codec reading (|x|) is
    // all that can be known.
    const trickyOrdering = make({ type: "ordering", items: [tricky, "|x|"] });
    expect(displayResponse("ordering", String.raw`\|x\| | |x|`, trickyOrdering)).toBe(
      `1. ${tricky}  2. |x|`,
    );
    expect(displayResponse("ordering", String.raw`\|x\| | |x|`)).toBe("1. |x|  2. |x|");
    const trickyPairs = [
      { left: tricky, right: "1" },
      { left: "|x|", right: "2" },
    ];
    const trickyMatching = make({ type: "matching", pairs: trickyPairs });
    expect(displayResponse("matching", String.raw`\|x\| => 1 | |x| => 2`, trickyMatching)).toBe(
      `${tricky} → 1   ·   |x| → 2`,
    );
    // Other types and multiple-select keep their existing presentation.
    expect(displayResponse("short-answer", path)).toBe(path);
    expect(displayResponse("multiple-select", serializeMultipleSelect(["A", "C"]))).toBe("A, C");
  });
});
