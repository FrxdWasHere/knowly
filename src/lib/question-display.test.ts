/**
 * Shuffle question choices (question-display.ts).
 *
 * The display order of options changes; grading must not. These tests
 * prove the shuffled copy still grades by option TEXT, that non-choice
 * types come back untouched, and that `seededShuffle` moved homes without
 * changing its output.
 */
import { describe, expect, it } from "vitest";
import { checkAnswer } from "./answers";
import { seededShuffle as seededShuffleFromDocxUtils } from "./docx-utils";
import {
  displayAnswerLetter,
  hintEliminableOptions,
  seededShuffle,
  shuffleQuestionChoices,
} from "./question-display";
import type { Question } from "./types";

const make = (over: Partial<Question>): Question => ({
  id: "q1",
  type: "short-answer",
  question: "Q",
  answer: "answer",
  difficulty: "medium",
  ...over,
});

const mc = (over: Partial<Question> = {}): Question =>
  make({
    type: "multiple-choice",
    answer: "Paris",
    options: ["London", "Paris", "Berlin", "Madrid"],
    ...over,
  });

const ms = (over: Partial<Question> = {}): Question =>
  make({
    type: "multiple-select",
    answer: '["Red","Blue"]',
    options: ["Red", "Green", "Blue", "Yellow"],
    correctOptions: ["Red", "Blue"],
    ...over,
  });

const sorted = (arr: string[]) => [...arr].sort();

/** Recursively freeze so any mutation attempt throws (strict mode). */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe("shuffleQuestionChoices — multiple-choice", () => {
  it("permutes options, keeps the same multiset, leaves answer untouched", () => {
    const q = mc();
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled).not.toBe(q);
    expect(shuffled.options).toHaveLength(4);
    expect(sorted(shuffled.options!)).toEqual(sorted(q.options!));
    expect(shuffled.answer).toBe("Paris");
    expect(shuffled.options).not.toEqual(q.options);
  });

  it("still grades by option text after shuffling", () => {
    const shuffled = shuffleQuestionChoices(mc(), "seed-1");
    expect(checkAnswer(shuffled, "Paris")).toBe(true);
    expect(checkAnswer(shuffled, "paris")).toBe(true);
    expect(checkAnswer(shuffled, "London")).toBe(false);
    expect(checkAnswer(shuffled, "Berlin")).toBe(false);
  });

  it("carries explanation and tutor notes over untouched", () => {
    const q = mc({
      explanation: "Capital of France.",
      tutor: { simple: "France's capital.", whyCorrect: "It is Paris." },
    });
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled.explanation).toBe("Capital of France.");
    expect(shuffled.tutor).toEqual(q.tutor);
    expect(shuffled.question).toBe(q.question);
    expect(shuffled.id).toBe(q.id);
  });
});

describe("shuffleQuestionChoices — multiple-select", () => {
  it("permutes options and leaves correctOptions untouched", () => {
    const q = ms();
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled).not.toBe(q);
    expect(sorted(shuffled.options!)).toEqual(sorted(q.options!));
    expect(shuffled.correctOptions).toEqual(["Red", "Blue"]);
    expect(shuffled.answer).toBe('["Red","Blue"]');
  });

  it("grades a correct JSON selection true and wrong/incomplete ones false", () => {
    const shuffled = shuffleQuestionChoices(ms(), "seed-1");
    expect(checkAnswer(shuffled, '["Blue","Red"]')).toBe(true);
    expect(checkAnswer(shuffled, '["Red"]')).toBe(false);
    expect(checkAnswer(shuffled, '["Red","Green"]')).toBe(false);
    expect(checkAnswer(shuffled, '["Red","Blue","Yellow"]')).toBe(false);
  });
});

describe("shuffleQuestionChoices — determinism and seeding", () => {
  it("same seed gives the identical order", () => {
    const q = mc();
    expect(shuffleQuestionChoices(q, "seed-1").options).toEqual(
      shuffleQuestionChoices(q, "seed-1").options,
    );
  });

  it("different seeds give a different order (4+ options)", () => {
    const q = mc();
    const first = shuffleQuestionChoices(q, "seed-1").options;
    const others = ["seed-2", "seed-3", "seed-4", "seed-5", "seed-6"].map(
      (seed) => shuffleQuestionChoices(q, seed).options,
    );
    expect(others.some((options) => JSON.stringify(options) !== JSON.stringify(first))).toBe(true);
  });

  it("unseeded shuffles preserve the multiset (fresh shuffle per call)", () => {
    const q = mc();
    const a = shuffleQuestionChoices(q);
    const b = shuffleQuestionChoices(q);
    expect(sorted(a.options!)).toEqual(sorted(q.options!));
    expect(sorted(b.options!)).toEqual(sorted(q.options!));
    expect(a).not.toBe(q);
    expect(b).not.toBe(q);
    expect(a.options).not.toBe(q.options);
  });
});

describe("shuffleQuestionChoices — no-op types", () => {
  it("true-false and flashcard come back unchanged (same reference)", () => {
    const tf = make({ type: "true-false", answer: "True", options: ["True", "False"] });
    const fc = make({ type: "flashcard", answer: "back" });
    expect(shuffleQuestionChoices(tf, "seed-1")).toBe(tf);
    expect(shuffleQuestionChoices(fc, "seed-1")).toBe(fc);
  });

  it("ordering keeps items in their exact canonical order", () => {
    const q = make({
      type: "ordering",
      answer: "first | second | third | fourth",
      items: ["first", "second", "third", "fourth"],
    });
    const out = shuffleQuestionChoices(q, "seed-1");
    expect(out).toBe(q);
    expect(out.items).toEqual(["first", "second", "third", "fourth"]);
  });

  it("matching keeps pairs untouched", () => {
    const pairs = [
      { left: "France", right: "Paris" },
      { left: "Spain", right: "Madrid" },
      { left: "Italy", right: "Rome" },
    ];
    const q = make({ type: "matching", answer: "France => Paris", pairs });
    const out = shuffleQuestionChoices(q, "seed-1");
    expect(out).toBe(q);
    expect(out.pairs).toEqual(pairs);
  });

  it("word-bank keeps blanks and wordBank untouched", () => {
    const q = make({
      type: "word-bank",
      question: "The ___ sat on the ___.",
      answer: "cat | mat",
      blanks: ["cat", "mat"],
      wordBank: ["cat", "mat", "dog", "rug"],
    });
    const out = shuffleQuestionChoices(q, "seed-1");
    expect(out).toBe(q);
    expect(out.blanks).toEqual(["cat", "mat"]);
    expect(out.wordBank).toEqual(["cat", "mat", "dog", "rug"]);
  });

  it("fill-blank and short-answer come back unchanged", () => {
    const fb = make({ type: "fill-blank", answer: "Paris" });
    const sa = make({ type: "short-answer", answer: "Paris" });
    expect(shuffleQuestionChoices(fb, "seed-1")).toBe(fb);
    expect(shuffleQuestionChoices(sa, "seed-1")).toBe(sa);
  });
});

describe("shuffleQuestionChoices — edge cases", () => {
  it("preserves duplicate option texts (permutes by index, never dedupes)", () => {
    const q = mc({ options: ["Yes", "No", "Yes", "Maybe"] });
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled.options).toHaveLength(4);
    expect(sorted(shuffled.options!)).toEqual(["Maybe", "No", "Yes", "Yes"]);
  });

  it("single option is unchanged", () => {
    const q = mc({ options: ["Only"] });
    expect(shuffleQuestionChoices(q, "seed-1")).toBe(q);
  });

  it("empty options are unchanged", () => {
    const q = mc({ options: [] });
    expect(shuffleQuestionChoices(q, "seed-1")).toBe(q);
  });

  it("a question with no options field is unchanged", () => {
    const q = mc();
    delete q.options;
    expect(shuffleQuestionChoices(q, "seed-1")).toBe(q);
  });

  it("a multiple-select with no options field is unchanged", () => {
    const q = ms();
    delete q.options;
    expect(shuffleQuestionChoices(q, "seed-1")).toBe(q);
  });
});

describe("displayAnswerLetter", () => {
  it("returns the correct letter for the shuffled display order", () => {
    const q = mc();
    const display = shuffleQuestionChoices(q, "seed-1");
    const expectedIndex = display.options!.findIndex((o) => o === "Paris");
    const expected = "ABCD"[expectedIndex];
    expect(displayAnswerLetter(q, display)).toBe(expected);
    // The letter must point at the answer in the DISPLAY copy, not the original.
    expect(display.options![expectedIndex]).toBe("Paris");
  });

  it("matches case-insensitively and ignores surrounding whitespace", () => {
    const q = mc({ answer: "  paris " });
    const display = mc();
    expect(displayAnswerLetter(q, display)).toBe("B");
  });

  it("returns undefined when the answer is not among the display options", () => {
    const q = mc({ answer: "Rome" });
    expect(displayAnswerLetter(q, mc())).toBeUndefined();
  });

  it("returns undefined when the display copy has no options", () => {
    const q = mc();
    const display = mc();
    delete display.options;
    expect(displayAnswerLetter(q, display)).toBeUndefined();
  });

  it("returns undefined for multiple-select, true-false and other types", () => {
    expect(displayAnswerLetter(ms(), shuffleQuestionChoices(ms(), "seed-1"))).toBeUndefined();
    const tf = make({ type: "true-false", answer: "True", options: ["True", "False"] });
    expect(displayAnswerLetter(tf, tf)).toBeUndefined();
    const sa = make({ type: "short-answer", answer: "Paris" });
    expect(displayAnswerLetter(sa, sa)).toBeUndefined();
  });
});

describe("shuffleQuestionChoices — input immutability", () => {
  it("does not mutate the original question (deep-frozen input)", () => {
    const q = deepFreeze(mc());
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled.options).not.toEqual(q.options);
    expect(q.options).toEqual(["London", "Paris", "Berlin", "Madrid"]);
  });

  it("does not mutate the original multiple-select question", () => {
    const q = deepFreeze(ms());
    const snapshot = JSON.stringify(q);
    shuffleQuestionChoices(q, "seed-1");
    shuffleQuestionChoices(q);
    expect(JSON.stringify(q)).toBe(snapshot);
  });

  it("the shuffled copy's options array is a fresh array", () => {
    const q = mc();
    const shuffled = shuffleQuestionChoices(q, "seed-1");
    expect(shuffled.options).not.toBe(q.options);
  });
});

describe("seededShuffle — compatibility after the move", () => {
  it("new home matches the docx-utils re-export for a fixed input and seed", () => {
    const items = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"];
    expect(seededShuffle(items, "worksheet-7")).toEqual(
      seededShuffleFromDocxUtils(items, "worksheet-7"),
    );
    expect(seededShuffle(items, "other-seed")).toEqual(
      seededShuffleFromDocxUtils(items, "other-seed"),
    );
  });

  it("produces the known order for a fixed seed (guards against algorithm drift)", () => {
    expect(seededShuffle(["a", "b", "c", "d", "e", "f"], "compat-seed")).toEqual([
      "a",
      "f",
      "d",
      "c",
      "e",
      "b",
    ]);
  });

  it("is deterministic and preserves elements", () => {
    const items = [1, 2, 3, 4, 5];
    expect(seededShuffle(items, "s")).toEqual(seededShuffle(items, "s"));
    expect([...seededShuffle(items, "s")].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(seededShuffle(items, "s")).not.toEqual(items);
  });
});

describe("hintEliminableOptions (#21)", () => {
  it("only offers wrong options for multiple-choice, excluding already-eliminated ones", () => {
    expect(hintEliminableOptions(mc(), [])).toEqual(["London", "Berlin", "Madrid"]);
    expect(hintEliminableOptions(mc(), ["London"])).toEqual(["Berlin", "Madrid"]);
    expect(hintEliminableOptions(mc(), ["London", "Berlin", "Madrid"])).toEqual([]);
  });

  it("never offers any option for multiple-select", () => {
    // The stored `answer` is the JSON of `correctOptions`, never equal to
    // a single option — filtering against it used to put every option,
    // correct ones included, in the "wrong" pool.
    expect(hintEliminableOptions(ms(), [])).toEqual([]);
    expect(hintEliminableOptions(ms({ correctOptions: ["Red"] }), [])).toEqual([]);
  });

  it("offers nothing for types without options", () => {
    expect(hintEliminableOptions(make({ type: "flashcard" }), [])).toEqual([]);
    expect(hintEliminableOptions(make({ type: "true-false", answer: "True" }), [])).toEqual([]);
  });
});
