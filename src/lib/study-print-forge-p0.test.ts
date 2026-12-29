import { describe, expect, it } from "vitest";
import { applyQuestionEdit, printableAnswer } from "./exam-print";
import { clampForgeNumber } from "./forge-base";
import { shuffleInteractiveDisplay } from "./question-display";
import { capRevealedGrade } from "./srs";
import type { Question } from "./types";

const base: Question = {
  id: "q1",
  type: "multiple-select",
  question: "Pick the vowels",
  answer: '["Alpha","Echo"]',
  options: ["Alpha", "Bravo", "Echo"],
  correctOptions: ["Alpha", "Echo"],
  difficulty: "easy",
};

describe("print edit-on-paper correctOptions remap", () => {
  it("renaming a correct multiple-select option moves the printed key", () => {
    const edited = applyQuestionEdit(base, { options: { 0: "Alfa" } });
    expect(edited.options).toEqual(["Alfa", "Bravo", "Echo"]);
    expect(edited.correctOptions).toEqual(["Alfa", "Echo"]);
    expect(edited.answer).toBe('["Alfa","Echo"]');
    expect(printableAnswer(edited)).toContain("Alfa");
    expect(printableAnswer(edited)).not.toContain("Alpha");
  });

  it("renaming a wrong option leaves the key untouched", () => {
    const edited = applyQuestionEdit(base, { options: { 1: "Beta" } });
    expect(edited.correctOptions).toEqual(["Alpha", "Echo"]);
    expect(edited.answer).toBe('["Alpha","Echo"]');
  });

  it("multiple-choice answer follows its option rename", () => {
    const mc: Question = {
      ...base,
      type: "multiple-choice",
      answer: "Echo",
      correctOptions: undefined,
    };
    expect(applyQuestionEdit(mc, { options: { 2: "Eko" } }).answer).toBe("Eko");
  });
});

describe("reveal-before-submit grade cap", () => {
  it("caps good/easy to hard, passes again, exempts flashcards", () => {
    expect(capRevealedGrade("good", true, "multiple-choice")).toBe("hard");
    expect(capRevealedGrade("easy", true, "short-answer")).toBe("hard");
    expect(capRevealedGrade("again", true, "multiple-choice")).toBe("again");
    expect(capRevealedGrade("good", false, "multiple-choice")).toBe("good");
    expect(capRevealedGrade("easy", true, "flashcard")).toBe("easy");
  });
});

describe("interactive display shuffle", () => {
  it("shuffles tier-2 and part options but keeps matching pairs canonical", () => {
    const tiered: Question = {
      ...base,
      type: "two-tier",
      answer: "Alpha",
      correctOptions: undefined,
      tier2: {
        question: "Why?",
        options: ["One", "Two", "Three", "Four", "Five", "Six"],
        answer: "One",
      },
    };
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const display = shuffleInteractiveDisplay(tiered);
      expect([...(display.tier2?.options ?? [])].sort()).toEqual(
        [...(tiered.tier2?.options ?? [])].sort(),
      );
      seen.add((display.tier2?.options ?? []).join(","));
    }
    expect(seen.size).toBeGreaterThan(1);

    const matching: Question = {
      ...base,
      type: "matching",
      answer: "",
      options: undefined,
      correctOptions: undefined,
      pairs: [
        { left: "A", right: "1" },
        { left: "B", right: "2" },
      ],
    };
    // The widget shuffles both banks itself; canonical mapping must survive.
    expect(shuffleInteractiveDisplay(matching).pairs).toEqual(matching.pairs);
  });
});

describe("forge numeric clamp", () => {
  it("clamps range, floors fractions, falls back on NaN", () => {
    expect(clampForgeNumber(999, 1, 12, 3)).toBe(12);
    expect(clampForgeNumber(-5, 1, 600, 15)).toBe(1);
    expect(clampForgeNumber(150.9, 0, 100, 60)).toBe(100);
    expect(clampForgeNumber(Number.NaN, 1, 12, 3)).toBe(3);
    expect(clampForgeNumber(45, 0, 600, 45)).toBe(45);
  });
});
