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
import { displayAnswer, serializeMatching, serializeOrdering } from "./interactive";
import {
  displayAnswerLetter,
  hintEliminableOptions,
  seededShuffle,
  shuffleDisplayList,
  shuffleQuestionChoices,
  shuffleQuestionDisplay,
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

describe("shuffleDisplayList — non-identity guard", () => {
  it("reverses instead of returning the stored order when the shuffle lands on identity", () => {
    // Find a seed that shuffles a 2-item list back to its own order
    // (about half of all seeds do): the guard must reverse it.
    let identitySeed: string | null = null;
    for (let i = 0; i < 200 && identitySeed === null; i++) {
      const seed = `guard-${i}`;
      if (JSON.stringify(seededShuffle(["a", "b"], seed)) === JSON.stringify(["a", "b"])) {
        identitySeed = seed;
      }
    }
    expect(identitySeed).not.toBeNull();
    expect(shuffleDisplayList(["a", "b"], identitySeed!)).toEqual(["b", "a"]);
  });

  it("is deterministic with a seed and preserves the multiset without one", () => {
    const items = ["one", "two", "three", "four", "five"];
    expect(shuffleDisplayList(items, "seed-1")).toEqual(shuffleDisplayList(items, "seed-1"));
    expect(sorted(shuffleDisplayList(items, "seed-1"))).toEqual(sorted(items));
    expect(shuffleDisplayList(items, "seed-1")).not.toEqual(items);
    const unseeded = shuffleDisplayList(items);
    expect(sorted(unseeded)).toEqual(sorted(items));
    expect(unseeded).not.toEqual(items);
  });

  it("single-item and empty lists come back as fresh copies in the same order", () => {
    const one = ["only"];
    const out = shuffleDisplayList(one, "seed-1");
    expect(out).toEqual(["only"]);
    expect(out).not.toBe(one);
    expect(shuffleDisplayList([], "seed-1")).toEqual([]);
  });

  it("never mutates its input", () => {
    const frozen = deepFreeze(["a", "b", "c", "d"]);
    const out = shuffleDisplayList(frozen, "seed-1");
    expect(out).not.toEqual(frozen);
    expect(frozen).toEqual(["a", "b", "c", "d"]);
  });
});

const ordering = (over: Partial<Question> = {}): Question =>
  make({
    type: "ordering",
    answer: "first | second | third | fourth",
    items: ["first", "second", "third", "fourth"],
    ...over,
  });

const matching = (over: Partial<Question> = {}): Question =>
  make({
    type: "matching",
    answer: "France => Paris | Spain => Madrid | Italy => Rome | Japan => Tokyo",
    pairs: [
      { left: "France", right: "Paris" },
      { left: "Spain", right: "Madrid" },
      { left: "Italy", right: "Rome" },
      { left: "Japan", right: "Tokyo" },
    ],
    ...over,
  });

const wordBank = (over: Partial<Question> = {}): Question =>
  make({
    type: "word-bank",
    question: "The ___ sat on the ___ while the ___ barked.",
    answer: "cat | mat | dog",
    blanks: ["cat", "mat", "dog"],
    wordBank: ["rug", "cat", "mat", "dog", "fish"],
    ...over,
  });

describe("shuffleQuestionDisplay — ordering", () => {
  it("shuffles items away from the stored (correct) order, same multiset", () => {
    const q = ordering();
    const display = shuffleQuestionDisplay(q, "seed-1");
    expect(display).not.toBe(q);
    expect(sorted(display.items!)).toEqual(sorted(q.items!));
    expect(display.items).not.toEqual(q.items);
    expect(display.items).toEqual(shuffleQuestionDisplay(q, "seed-1").items);
  });

  it("keeps the canonical order on the original: grading follows the original, not the display", () => {
    const q = ordering();
    const display = shuffleQuestionDisplay(q, "seed-1");
    // The correct sequence still grades true against the ORIGINAL…
    expect(checkAnswer(q, serializeOrdering(q.items!))).toBe(true);
    // …and the shuffled display sequence does not.
    expect(checkAnswer(q, serializeOrdering(display.items!))).toBe(false);
    // The display copy must never be graded: its items are the shuffled
    // order, so its own canonical answer is the shuffled sequence.
    expect(display.answer).toBe(q.answer);
    expect(displayAnswer(q)).toContain("1. first");
  });

  it("does not mutate the original (deep-frozen input)", () => {
    const q = deepFreeze(ordering());
    const display = shuffleQuestionDisplay(q, "seed-1");
    expect(q.items).toEqual(["first", "second", "third", "fourth"]);
    expect(display.items).not.toEqual(q.items);
  });

  it("single-item ordering comes back unchanged", () => {
    const q = ordering({ items: ["only"], answer: "only" });
    expect(shuffleQuestionDisplay(q, "seed-1")).toBe(q);
  });
});

describe("shuffleQuestionDisplay — matching", () => {
  it("shuffles BOTH lists away from stored order, each list a permutation of its own side", () => {
    const q = matching();
    const display = shuffleQuestionDisplay(q, "seed-1");
    expect(display).not.toBe(q);
    const lefts = display.pairs!.map((p) => p.left);
    const rights = display.pairs!.map((p) => p.right);
    expect(sorted(lefts)).toEqual(sorted(q.pairs!.map((p) => p.left)));
    expect(sorted(rights)).toEqual(sorted(q.pairs!.map((p) => p.right)));
    expect(lefts).not.toEqual(q.pairs!.map((p) => p.left));
    expect(rights).not.toEqual(q.pairs!.map((p) => p.right));
    // Same seed, same display — front and back (and re-print) agree.
    expect(shuffleQuestionDisplay(q, "seed-1").pairs).toEqual(display.pairs);
  });

  it("uses the per-side seed convention, so every paper shuffles a question the same way", () => {
    // Lefts use `${id}-match-left`, rights `${id}-match` — the same
    // suffixes `flashcardDisplay` uses, so print, flashcards and DOCX
    // agree on a question's display order. Pin the convention here.
    // (Print surfaces pass the question id as the seed.)
    const q = matching();
    const display = shuffleQuestionDisplay(q, q.id);
    const lefts = display.pairs!.map((p) => p.left);
    const rights = display.pairs!.map((p) => p.right);
    expect(lefts).toEqual(
      shuffleDisplayList(
        q.pairs!.map((p) => p.left),
        "q1-match-left",
      ),
    );
    expect(rights).toEqual(
      shuffleDisplayList(
        q.pairs!.map((p) => p.right),
        "q1-match",
      ),
    );
  });

  it("grading follows the ORIGINAL pairs, not the re-paired display copy", () => {
    const q = matching();
    const display = shuffleQuestionDisplay(q, "seed-1");
    const correct = serializeMatching(q.pairs!);
    expect(checkAnswer(q, correct)).toBe(true);
    expect(checkAnswer(q, serializeMatching(display.pairs!))).toBe(false);
    // The display copy still carries the same answer text fields.
    expect(display.answer).toBe(q.answer);
  });

  it("does not mutate the original pairs (deep-frozen input)", () => {
    const q = deepFreeze(matching());
    const display = shuffleQuestionDisplay(q, "seed-1");
    expect(q.pairs).toEqual([
      { left: "France", right: "Paris" },
      { left: "Spain", right: "Madrid" },
      { left: "Italy", right: "Rome" },
      { left: "Japan", right: "Tokyo" },
    ]);
    expect(display.pairs).not.toEqual(q.pairs);
  });

  it("single-pair matching comes back unchanged", () => {
    const q = matching({
      pairs: [{ left: "France", right: "Paris" }],
      answer: "France => Paris",
    });
    expect(shuffleQuestionDisplay(q, "seed-1")).toBe(q);
  });
});

describe("shuffleQuestionDisplay — word-bank", () => {
  it("shuffles the full pool (blanks + distractors) away from stored order", () => {
    const q = wordBank();
    const display = shuffleQuestionDisplay(q, "seed-1");
    expect(display).not.toBe(q);
    // Pool = blanks first, then the stored distractors.
    expect(sorted(display.wordBank!)).toEqual(sorted(["cat", "mat", "dog", "rug", "fish"]));
    expect(display.wordBank).not.toEqual(["cat", "mat", "dog", "rug", "fish"]);
    expect(display.blanks).toEqual(["cat", "mat", "dog"]);
  });

  it("grading follows the original blanks, not the shuffled pool", () => {
    const q = wordBank();
    expect(checkAnswer(q, "cat | mat | dog")).toBe(true);
    expect(checkAnswer(q, "dog | mat | cat")).toBe(false);
    expect(checkAnswer(q, "rug | fish | cat")).toBe(false);
  });

  it("does not mutate the original (deep-frozen input)", () => {
    const q = deepFreeze(wordBank());
    shuffleQuestionDisplay(q, "seed-1");
    expect(q.wordBank).toEqual(["rug", "cat", "mat", "dog", "fish"]);
    expect(q.blanks).toEqual(["cat", "mat", "dog"]);
  });
});

describe("shuffleQuestionDisplay — MC/MS delegation and no-op types", () => {
  it("matches shuffleQuestionChoices for MC/MS with the same seed", () => {
    const q = mc();
    expect(shuffleQuestionDisplay(q, "seed-1").options).toEqual(
      shuffleQuestionChoices(q, "seed-1").options,
    );
    expect(shuffleQuestionDisplay(ms(), "seed-1").options).toEqual(
      shuffleQuestionChoices(ms(), "seed-1").options,
    );
  });

  it("multiple-select display still grades by selected-text set", () => {
    const display = shuffleQuestionDisplay(ms(), "seed-1");
    expect(checkAnswer(display, '["Blue","Red"]')).toBe(true);
    expect(checkAnswer(display, '["Red","Green"]')).toBe(false);
  });

  it("true-false, flashcard, fill-blank and short-answer come back unchanged", () => {
    const tf = make({ type: "true-false", answer: "True" });
    const fc = make({ type: "flashcard", answer: "back" });
    const fb = make({ type: "fill-blank", answer: "Paris" });
    const sa = make({ type: "short-answer", answer: "Paris" });
    expect(shuffleQuestionDisplay(tf, "seed-1")).toBe(tf);
    expect(shuffleQuestionDisplay(fc, "seed-1")).toBe(fc);
    expect(shuffleQuestionDisplay(fb, "seed-1")).toBe(fb);
    expect(shuffleQuestionDisplay(sa, "seed-1")).toBe(sa);
  });

  it("error-spotting segments stay in sentence order on every surface", () => {
    const q = make({
      type: "error-spotting",
      answer: "go",
      options: ["He", "go", "to school", "every day"],
    });
    // Same reference: neither the print/display shuffle nor the
    // interactive choices shuffle may permute sentence segments.
    expect(shuffleQuestionDisplay(q, "seed-1")).toBe(q);
    expect(shuffleQuestionDisplay(q)).toBe(q);
    expect(shuffleQuestionChoices(q, "seed-1")).toBe(q);
    expect(shuffleQuestionChoices(q)).toBe(q);
  });

  it("unseeded display shuffles (fresh shuffle per call) and keeps the multiset", () => {
    const q = ordering();
    const a = shuffleQuestionDisplay(q);
    const b = shuffleQuestionDisplay(q);
    expect(sorted(a.items!)).toEqual(sorted(q.items!));
    expect(sorted(b.items!)).toEqual(sorted(q.items!));
    expect(a.items).not.toEqual(q.items);
    expect(b.items).not.toEqual(q.items);
  });
});
