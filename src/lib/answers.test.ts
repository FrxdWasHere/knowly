import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  dayKey,
  formatDuration,
  gradeQuestionFraction,
  parseNumericAnswer,
  questionFeedbackExplanation,
  questionOptionExplanation,
  shuffleArray,
  similarity,
} from "./answers";
import {
  decodeCompoundAnswer,
  decodePairAnswer,
  encodeCompoundAnswer,
  encodePairAnswer,
} from "./compound-answer";
import { serializeMatching, serializeOrdering, serializeWordBank } from "./interactive";
import type { Question } from "./types";

const make = (over: Partial<Question>): Question => ({
  id: "q1",
  type: "short-answer",
  question: "Q",
  answer: "answer",
  difficulty: "medium",
  ...over,
});

describe("dayKey", () => {
  it("formats a local YYYY-MM-DD key", () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("keys on the local calendar date at local midnight", () => {
    // Regression guard: the old UTC implementation returned the previous day
    // for positive UTC offsets at local midnight.
    expect(dayKey(new Date(2026, 0, 1, 0, 0, 0))).toBe("2026-01-01");
  });

  it("keys on the local calendar date late at night", () => {
    // …and the next day for negative UTC offsets late at night.
    expect(dayKey(new Date(2026, 5, 30, 23, 30, 0))).toBe("2026-06-30");
  });

  it("zero-pads month and day", () => {
    expect(dayKey(new Date(2026, 8, 9))).toBe("2026-09-09");
  });
});

describe("similarity", () => {
  it("is 1 for identical token sets", () => {
    expect(similarity("hello world", "World Hello")).toBe(1);
  });

  it("is 0 when there is no overlap", () => {
    expect(similarity("apple", "banana")).toBe(0);
  });
});

describe("checkAnswer", () => {
  it("matches multiple-choice case- and punctuation-insensitively", () => {
    const q = make({ type: "multiple-choice", answer: "Fluid mosaic model." });
    expect(checkAnswer(q, "fluid mosaic model")).toBe(true);
    expect(checkAnswer(q, "rigid lattice")).toBe(false);
  });

  it("never auto-passes flashcards (they are self-graded)", () => {
    expect(checkAnswer(make({ type: "flashcard", answer: "x" }), "anything")).toBe(false);
    expect(checkAnswer(make({ type: "flashcard", answer: "x" }), "x")).toBe(false);
  });

  it("accepts close fill-blank answers", () => {
    const q = make({ type: "fill-blank", answer: "3 sodium ions" });
    expect(checkAnswer(q, "3 sodium ions")).toBe(true);
    expect(checkAnswer(q, "3 sodium")).toBe(false);
  });

  it("rejects blank answers", () => {
    expect(checkAnswer(make({ type: "short-answer" }), "   ")).toBe(false);
  });

  it("delegates interactive types to the interactive checker", () => {
    const q = make({ type: "ordering", items: ["a", "b", "c"], answer: "a | b | c" });
    expect(checkAnswer(q, "a | b | c")).toBe(true);
    expect(checkAnswer(q, "c | b | a")).toBe(false);
  });

  it("requires the exact correct-option set for multiple-select", () => {
    const q = make({
      type: "multiple-select",
      answer: '["A","C"]',
      options: ["A", "B", "C"],
      correctOptions: ["A", "C"],
    });

    expect(checkAnswer(q, '["C","A"]')).toBe(true);
    expect(checkAnswer(q, '["A"]')).toBe(false);
    expect(checkAnswer(q, '["A","B","C"]')).toBe(false);
  });
});

describe("question feedback explanations", () => {
  it("uses the matching rationale for each multiple-choice option", () => {
    const q = make({
      type: "multiple-choice",
      answer: "Correct",
      options: ["Correct", "Common misconception"],
      tutor: {
        whyCorrect: "This choice follows the evidence.",
        whyWrong: [{ option: "Common misconception", why: "It confuses cause and effect." }],
      },
    });

    expect(questionFeedbackExplanation(q, "Correct", true)).toBe(
      "This choice follows the evidence.",
    );
    expect(questionFeedbackExplanation(q, "common misconception", false)).toBe(
      "It confuses cause and effect.",
    );
    expect(questionOptionExplanation(q, "Correct")).toBe("This choice follows the evidence.");
  });

  it("selects the correct or misconception explanation for a single-answer response", () => {
    const q = make({
      explanation: "The answer follows from the definition.",
      incorrectExplanation: "A common mistake is to confuse the two related terms.",
    });

    expect(questionFeedbackExplanation(q, "answer", true)).toBe(
      "The answer follows from the definition.",
    );
    expect(questionFeedbackExplanation(q, "wrong", false)).toBe(
      "A common mistake is to confuse the two related terms.",
    );
  });

  it("uses the correct-option set for multiple-select rationales", () => {
    const q = make({
      type: "multiple-select",
      answer: '["A","C"]',
      options: ["A", "B", "C"],
      correctOptions: ["A", "C"],
      tutor: {
        whyCorrect: "Both choices fit.",
        whyWrong: [{ option: "B", why: "That one does not fit." }],
      },
    });

    expect(questionOptionExplanation(q, "A")).toBe("Both choices fit.");
    expect(questionOptionExplanation(q, "B")).toBe("That one does not fit.");
  });
});

describe("shuffleArray", () => {
  it("returns a permutation without mutating the input", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffleArray(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });
});

describe("formatDuration", () => {
  it("formats minutes and seconds", () => {
    expect(formatDuration(65_000)).toBe("1m 5s");
  });
  it("formats hours", () => {
    expect(formatDuration(3_600_000 * 2)).toBe("2h 0m");
  });
});

describe("CodeRabbit PR #94 grading regressions", () => {
  it("parses leading decimals as fractions, not whole numbers", () => {
    expect(parseNumericAnswer(".5")).toBe(0.5);
    expect(parseNumericAnswer("-.5")).toBe(-0.5);
    expect(parseNumericAnswer("0.5")).toBe(0.5);
    const q = make({
      type: "computation",
      answer: "0.5",
      numeric: { value: 0.5, tolerance: 0 },
    });
    expect(checkAnswer(q, ".5")).toBe(true);
    expect(checkAnswer(q, "5")).toBe(false);
  });

  it("does not let option 12 pass for a 1.2 table/chart answer", () => {
    for (const type of ["table-interpretation", "chart-reading"] as const) {
      const q = make({ type, answer: "1.2", options: ["1.2", "12"] });
      expect(checkAnswer(q, "12")).toBe(false);
      expect(checkAnswer(q, "1.2")).toBe(true);
    }
  });

  it("fails the unchanged sentence in sentence correction", () => {
    const q = make({
      type: "sentence-correction",
      question: "He go to school every day with his friends",
      answer: "He goes to school every day with his friends",
    });
    // 8 of 9 tokens already match — similarity alone used to pass this.
    expect(checkAnswer(q, "He go to school every day with his friends")).toBe(false);
    expect(checkAnswer(q, "He goes to school every day with his friends")).toBe(true);
  });

  it("keeps punctuation-only corrections distinguishable", () => {
    const q = make({
      type: "sentence-correction",
      question: "Lets eat grandma",
      answer: "Let's eat, grandma.",
    });
    expect(checkAnswer(q, "Lets eat grandma")).toBe(false);
    expect(checkAnswer(q, "Let's eat, grandma.")).toBe(true);
  });

  it("earns nothing for confidence with no choice", () => {
    const q = make({ type: "confidence-mc", answer: "Mars", options: ["Mars", "Venus"] });
    expect(gradeQuestionFraction(q, " | 1")).toBe(0);
    expect(gradeQuestionFraction(q, " | 3")).toBe(0);
    expect(gradeQuestionFraction(q, "Venus | 1")).toBeGreaterThan(0);
  });

  it("gives matching partial credit by mapping, not position", () => {
    const q = make({
      type: "matching",
      answer: "A => 1 | B => 2 | C => 3",
      pairs: [
        { left: "A", right: "1" },
        { left: "B", right: "2" },
        { left: "C", right: "3" },
      ],
    });
    expect(gradeQuestionFraction(q, "B => 2")).toBeCloseTo(1 / 3);
    expect(gradeQuestionFraction(q, "C => 3 | A => 1")).toBeCloseTo(2 / 3);
    expect(gradeQuestionFraction(q, "B => 1")).toBe(0);
  });
});

describe("compound answer encoding (finding 7)", () => {
  it("round-trips parts containing pipes, backslashes and arrows", () => {
    const parts = ["a | b", "c\\d", "e => f", "plain"];
    expect(decodeCompoundAnswer(encodeCompoundAnswer(parts))).toEqual(parts);
    const pairs = [
      { left: "x | y", right: "1 => 2" },
      { left: "back\\slash", right: "z" },
    ];
    expect(decodePairAnswer(encodePairAnswer(pairs))).toEqual(pairs);
  });

  it("decodes plain legacy answers to themselves", () => {
    expect(decodeCompoundAnswer("Venus | 1")).toEqual(["Venus", "1"]);
    expect(decodeCompoundAnswer("just one part")).toEqual(["just one part"]);
    expect(decodePairAnswer("A => 1 | B => 2")).toEqual([
      { left: "A", right: "1" },
      { left: "B", right: "2" },
    ]);
  });

  it("grades encoded cloze and multi-part answers with separator text inside parts", () => {
    const cloze = make({
      type: "cloze-passage",
      answer: "a | b | c\\d",
      blanks: ["a | b", "c\\d"],
    });
    expect(gradeQuestionFraction(cloze, encodeCompoundAnswer(["a | b", "c\\d"]))).toBe(1);
    expect(checkAnswer(cloze, encodeCompoundAnswer(["a | b", "c\\d"]))).toBe(true);
    // One wrong blank still earns exactly its share, not a shifted phantom part.
    expect(gradeQuestionFraction(cloze, encodeCompoundAnswer(["a | b", "nope"]))).toBe(0.5);

    const multi = make({
      type: "multi-part",
      answer: "",
      parts: [
        { id: "p1", label: "(a)", question: "First?", answer: "x | y" },
        { id: "p2", label: "(b)", question: "Second?", answer: "u => v" },
      ],
    });
    expect(gradeQuestionFraction(multi, encodeCompoundAnswer(["x | y", "u => v"]))).toBe(1);
    expect(checkAnswer(multi, encodeCompoundAnswer(["x | y", "u => v"]))).toBe(true);
  });

  it("grades encoded diagram/matching pairs whose sides contain separators", () => {
    const pairs = [
      { left: "a | b", right: "1 => 2" },
      { left: "c", right: "d\\e" },
    ];
    const diagram = make({ type: "diagram-labelling", answer: "", pairs });
    expect(gradeQuestionFraction(diagram, encodePairAnswer(pairs))).toBe(1);
    expect(checkAnswer(diagram, encodePairAnswer([...pairs].reverse()))).toBe(true);
    const matching = make({ type: "matching", answer: "", pairs });
    expect(gradeQuestionFraction(matching, encodePairAnswer([pairs[0]]))).toBe(0.5);
    expect(checkAnswer(matching, encodePairAnswer(pairs))).toBe(true);
  });

  it("grades two-tier, confidence and odd-one-out choices containing pipes", () => {
    const twoTier = make({
      type: "two-tier",
      answer: "up | down",
      options: ["up | down", "left"],
      tier2: { question: "Why?", options: ["a => b", "c"], answer: "a => b" },
    });
    expect(gradeQuestionFraction(twoTier, encodeCompoundAnswer(["up | down", "a => b"]))).toBe(1);
    expect(checkAnswer(twoTier, encodeCompoundAnswer(["up | down", "a => b"]))).toBe(true);

    const confidence = make({
      type: "confidence-mc",
      answer: "x | y",
      options: ["x | y", "z"],
    });
    expect(gradeQuestionFraction(confidence, encodeCompoundAnswer(["x | y", "3"]))).toBe(1);
    expect(checkAnswer(confidence, encodeCompoundAnswer(["x | y", "3"]))).toBe(true);

    const odd = make({ type: "odd-one-out", answer: "p | q", options: ["p | q", "r"] });
    expect(checkAnswer(odd, encodeCompoundAnswer(["p | q", "because"]))).toBe(true);
  });

  it("still grades plain legacy compound answers", () => {
    const cloze = make({ type: "cloze-passage", answer: "x | y", blanks: ["x", "y"] });
    expect(gradeQuestionFraction(cloze, "x | y")).toBe(1);
    expect(checkAnswer(cloze, "x | y")).toBe(true);
    const matching = make({
      type: "matching",
      answer: "A => 1 | B => 2",
      pairs: [
        { left: "A", right: "1" },
        { left: "B", right: "2" },
      ],
    });
    expect(gradeQuestionFraction(matching, "B => 2 | A => 1")).toBe(1);
    expect(checkAnswer(matching, "B => 2 | A => 1")).toBe(true);
  });
});

describe("legacy widget serialisation (CodeRabbit PR #94 round 2)", () => {
  // A correct item that is literally \|x\|: the pre-codec widgets emitted
  // it as a raw join and the codec graders decoded it to |x|, failing
  // binary grading and halving partial credit.
  const tricky = String.raw`\|x\|`;

  it("gives full word-bank credit for the actual widget serialisation", () => {
    const q = make({
      type: "word-bank",
      question: "___ and ___",
      blanks: [tricky, "B"],
      wordBank: [tricky, "B", "C"],
    });
    expect(gradeQuestionFraction(q, serializeWordBank([tricky, "B"]))).toBe(1);
    expect(checkAnswer(q, serializeWordBank([tricky, "B"]))).toBe(true);
    // Legacy saved response: raw join, backslashes unescaped.
    expect(gradeQuestionFraction(q, String.raw`\|x\| | B`)).toBe(1);
    expect(checkAnswer(q, String.raw`\|x\| | B`)).toBe(true);
    // Legacy partial credit: first blank right, second wrong.
    expect(gradeQuestionFraction(q, String.raw`\|x\| | C`)).toBe(0.5);
    expect(gradeQuestionFraction(q, serializeWordBank([tricky, "C"]))).toBe(0.5);
  });

  it("does not pass the distinct |x| distractor as the backslash-pipe blank", () => {
    const q = make({
      type: "word-bank",
      question: "___ and ___",
      blanks: [tricky, "B"],
      wordBank: [tricky, "B", "|x|"],
    });
    // The pool contains |x|, so the codec reading of its encoding wins
    // over the legacy raw reading of the same string.
    expect(gradeQuestionFraction(q, serializeWordBank(["|x|", "B"]))).toBe(0.5);
    expect(checkAnswer(q, serializeWordBank(["|x|", "B"]))).toBe(false);
  });

  it("gives matching credit for widget and legacy serialisations", () => {
    const pairs = [
      { left: tricky, right: "1" },
      { left: "B", right: "2" },
    ];
    const q = make({ type: "matching", pairs });
    expect(gradeQuestionFraction(q, serializeMatching(pairs))).toBe(1);
    expect(gradeQuestionFraction(q, serializeMatching([pairs[0]]))).toBe(0.5);
    expect(gradeQuestionFraction(q, String.raw`\|x\| => 1 | B => 2`)).toBe(1);
    expect(gradeQuestionFraction(q, String.raw`\|x\| => 1`)).toBe(0.5);
    expect(checkAnswer(q, String.raw`\|x\| => 1 | B => 2`)).toBe(true);
  });

  it("gives ordering credit for widget and legacy serialisations", () => {
    const items = [tricky, "B", "C"];
    const q = make({ type: "ordering", items });
    expect(gradeQuestionFraction(q, serializeOrdering(items))).toBe(1);
    expect(gradeQuestionFraction(q, String.raw`\|x\| | B | C`)).toBe(1);
    expect(gradeQuestionFraction(q, String.raw`\|x\| | C | B`)).toBeCloseTo(1 / 3);
    expect(checkAnswer(q, serializeOrdering(items))).toBe(true);
  });

  it("does not over-credit a legacy ordering whose codec reading duplicates an item", () => {
    // Items [\|x\|, |x|, C]: the legacy raw join of the wrong order
    // [C, \|x\|, |x|] codec-decodes to [C, |x|, |x|] — every part in
    // the pool, with |x| sitting in its correct slot. Membership-only
    // parsing kept that reading and awarded 1/3 for an order with no
    // item in place; the structural permutation check (as in binary
    // grading) reads it as the legacy order it is.
    const items = [tricky, "|x|", "C"];
    const q = make({ type: "ordering", items });
    expect(gradeQuestionFraction(q, String.raw`C | \|x\| | |x|`)).toBe(0);
    expect(checkAnswer(q, String.raw`C | \|x\| | |x|`)).toBe(false);
    // The correct legacy order still earns full credit, and a legacy
    // order with one item in place earns exactly that item.
    expect(gradeQuestionFraction(q, String.raw`\|x\| | |x| | C`)).toBe(1);
    expect(gradeQuestionFraction(q, String.raw`|x| | \|x\| | C`)).toBeCloseTo(1 / 3);
    // Codec responses are unaffected.
    expect(gradeQuestionFraction(q, serializeOrdering([items[2], items[0], items[1]]))).toBe(0);
  });

  it("does not over-credit a legacy matching whose codec reading collapses left sides", () => {
    const pairs = [
      { left: tricky, right: "1" },
      { left: "|x|", right: "2" },
    ];
    const q = make({ type: "matching", pairs });
    // Wrong assignment in legacy raw-join form: codec reading would
    // collapse both lefts to |x|; parsePairResponse's distinct-left
    // structure already guards this path.
    expect(gradeQuestionFraction(q, String.raw`\|x\| => 2 | |x| => 1`)).toBe(0);
    expect(gradeQuestionFraction(q, String.raw`\|x\| => 1 | |x| => 2`)).toBe(1);
  });
});
