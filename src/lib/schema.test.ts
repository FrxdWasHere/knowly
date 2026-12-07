import { describe, expect, it } from "vitest";
import {
  SAMPLE_DECK_JSON,
  SAMPLE_QUESTIONS_JSON,
  validateDeckJson,
  validateQuestionsJson,
} from "./schema";

describe("validateDeckJson", () => {
  it("accepts the bundled sample deck", () => {
    const result = validateDeckJson(SAMPLE_DECK_JSON);
    expect(result.ok).toBe(true);
    expect(result.deck?.questions).toHaveLength(8);
    expect(result.deck?.title).toContain("Cell Biology");
    expect(result.deck?.learningPath?.lengthPreset).toBe("regular");
    expect(result.deck?.learningPath?.stages.length).toBeGreaterThan(1);
    const multipleChoice = result.deck?.questions.find(
      (question) => question.type === "multiple-choice",
    );
    expect(multipleChoice?.tutor?.whyCorrect).toBeTruthy();
    expect(multipleChoice?.tutor?.whyWrong).toHaveLength(3);
    const singleAnswer = result.deck?.questions.find(
      (question) => question.type === "short-answer",
    );
    expect(singleAnswer?.incorrectExplanation).toBeTruthy();
  });

  it("rejects malformed JSON", () => {
    const result = validateDeckJson("{ not json ");
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/valid JSON/);
  });

  it("wraps a bare question array into a deck", () => {
    const result = validateDeckJson(
      JSON.stringify([{ type: "flashcard", question: "Q", answer: "A" }]),
    );
    expect(result.ok).toBe(true);
    expect(result.deck?.title).toBe("Imported Deck");
    expect(result.warnings.join(" ")).toMatch(/plain list of questions/i);
  });

  it("requires options and a matching answer for multiple-choice", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [{ type: "multiple-choice", question: "Q", options: ["a"], answer: "z" }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/at least 2 answer options/);
  });

  it("validates and canonicalizes multiple-select answers", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "Selections",
        questions: [
          {
            type: "multiple-select",
            question: "Which are vowels?",
            options: ["A", "B", "E"],
            correctOptions: ["A", "E"],
          },
        ],
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.deck?.questions[0]).toMatchObject({
      type: "multiple-select",
      correctOptions: ["A", "E"],
      answer: '["A","E"]',
    });
  });

  it("rejects multiple-select correct options not present in the option list", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "Selections",
        questions: [
          {
            type: "multiple-select",
            question: "Choose all that apply",
            options: ["A", "B", "C"],
            correctOptions: ["A", "D"],
          },
        ],
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/must exactly match an option/i);
  });

  it("requires 2+ items for ordering", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [{ type: "ordering", question: "Q", items: ["only"] }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/ordering/);
  });

  it("warns when answer rationales are missing", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "Rationales",
        questions: [
          {
            type: "multiple-choice",
            question: "Choose one",
            options: ["A", "B"],
            answer: "A",
          },
          {
            type: "short-answer",
            question: "Explain one",
            answer: "A",
          },
        ],
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/why the correct option is right/i);
    expect(result.warnings.join(" ")).toMatch(/every incorrect option/i);
    expect(result.warnings.join(" ")).toMatch(/incorrectExplanation/i);
  });

  it("flags a word-bank blank/placeholder mismatch", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [{ type: "word-bank", question: "one ___ two ___", blanks: ["a"] }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/blank/);
  });

  it("always generates floor-of-one questions", () => {
    const result = validateDeckJson(JSON.stringify({ title: "Empty", questions: [] }));
    expect(result.ok).toBe(false);
  });

  it("rejects duplicate multiple-choice options (#31)", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [
          {
            type: "multiple-choice",
            question: "Q",
            options: ["A", "a ", "B"],
            answer: "A",
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/multiple-choice options must be unique/);
  });

  it("rejects a blank multiple-choice option (#31)", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [
          { type: "multiple-choice", question: "Q", options: ["A", "  ", "B"], answer: "A" },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/multiple-choice options cannot be blank/);
  });

  it("rejects duplicate ordering items (#32)", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [{ type: "ordering", question: "Q", items: ["First", "first", "Third"] }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/ordering items must be unique/);
  });

  it("rejects duplicate matching sides (#32)", () => {
    const dupLeft = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [
          {
            type: "matching",
            question: "Q",
            pairs: [
              { left: "A", right: "1" },
              { left: " a ", right: "2" },
            ],
          },
        ],
      }),
    );
    expect(dupLeft.ok).toBe(false);
    expect(dupLeft.errors.join(" ")).toMatch(/unique question sides/);
    const dupRight = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [
          {
            type: "matching",
            question: "Q",
            pairs: [
              { left: "A", right: "1" },
              { left: "B", right: " 1" },
            ],
          },
        ],
      }),
    );
    expect(dupRight.ok).toBe(false);
    expect(dupRight.errors.join(" ")).toMatch(/unique answer sides/);
  });

  it("rejects duplicate word-bank blanks (#32)", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [{ type: "word-bank", question: "one ___ two ___", blanks: ["a", " A "] }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/word-bank blanks must be unique/);
  });

  it("rejects a repeated question inside one deck (#33)", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "T",
        questions: [
          { type: "flashcard", question: "Same question?", answer: "A" },
          { type: "flashcard", question: "  same QUESTION? ", answer: "B" },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/duplicate of an earlier question/);
  });
});

describe("validateQuestionsJson", () => {
  it("accepts the bundled question pack", () => {
    const result = validateQuestionsJson(SAMPLE_QUESTIONS_JSON);
    expect(result.ok).toBe(true);
    expect(result.questions).toHaveLength(3);
  });

  it("warns about questions already in the deck", () => {
    const existing = [
      {
        id: "x",
        type: "short-answer" as const,
        question: "What drives secondary active transport?",
        answer: "gradient",
        difficulty: "hard" as const,
      },
    ];
    const result = validateQuestionsJson(SAMPLE_QUESTIONS_JSON, existing);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/duplicate/i);
  });

  it("warns about and drops a question repeated inside the paste (#33)", () => {
    const result = validateQuestionsJson(
      JSON.stringify({
        questions: [
          { type: "flashcard", question: "Same question?", answer: "A" },
          { type: "flashcard", question: "  SAME question? ", answer: "B" },
          { type: "flashcard", question: "A different one", answer: "C" },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.questions).toHaveLength(2);
    expect(result.questions?.map((q) => q.answer)).toEqual(["A", "C"]);
    expect(result.warnings.join(" ")).toMatch(/more than once in the paste/);
  });
});
