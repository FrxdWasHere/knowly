/**
 * Shuffle audit — every surface that displays answers or answer options.
 *
 * Vitest runs in a node environment here, so components cannot be rendered.
 * Like `mobile-layout.test.ts`, these tests read the component sources and
 * assert the shuffle wiring is present: the shared interactive renderer
 * shuffles matching lefts, the print papers render from the shuffled
 * display copy, the shared preview shuffles its static lists, the share
 * payload shuffles both matching lists, and the onboarding demos shuffle
 * their fixture options with the grading index translated back.
 *
 * Pure-function coverage of the helper itself lives in
 * `question-display.test.ts`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n");

describe("shuffle audit — interactive renderer (quiz, checkpoints, course quiz, review, study, arena, live)", () => {
  it("MatchingQuestion shuffles the left-hand prompts, not just the right-hand bank", () => {
    const src = read("../components/questions/interactive-question.tsx");
    expect(src).toContain("setLefts(nextLefts)");
    expect(src).toContain("lefts.map((left, leftIndex)");
    // The prompts render from the shuffled list…
    expect(src).toContain("<MathText text={left} />");
    // …and grading still serialises in canonical pairs order.
    expect(src).toContain("pairs\n          .filter((p) => map.has(p.left))");
  });

  it("OrderingQuestion still shuffles its rows (pre-existing, unchanged)", () => {
    const src = read("../components/questions/interactive-question.tsx");
    expect(src).toContain("let next = shuffleArray(correct);");
  });

  it("WordBankQuestion still shuffles its pool (pre-existing, unchanged)", () => {
    const src = read("../components/questions/interactive-question.tsx");
    expect(src).toContain("setPool(shuffleArray(wordBankPool(question)));");
  });
});

describe("shuffle audit — print papers (exam, course, module)", () => {
  it("exam paper shuffles every display list from the display copy", () => {
    const src = read("../components/print/exam-paper.tsx");
    expect(src).toContain("shuffleQuestionDisplay(q, q.id)");
    expect(src).not.toContain("shuffleQuestionChoices");
    // The type-over edit permutation is MC/MS-only now.
    expect(src).toContain('q.type !== "multiple-choice" && q.type !== "multiple-select"');
    // The answer key still renders from the ORIGINAL question.
    expect(src).toContain("<MathText text={printableAnswer(q)} />");
  });

  it("course paper renders ordering / matching / word-bank from the display copy", () => {
    const src = read("../components/print/course-paper.tsx");
    expect(src).toContain("shuffleQuestionDisplay(question, question.id)");
    expect(src).toContain("(display.items ?? []).map");
    expect(src).toContain("const pairs = display.pairs ?? [];");
    expect(src).toContain("(display.wordBank ?? []).map");
    expect(src).not.toContain("(question.items ?? []).map");
    expect(src).not.toContain("const pairs = question.pairs ?? [];");
    expect(src).not.toContain("(question.wordBank ?? []).map");
  });

  it("module paper renders ordering / matching / word-bank from the display copy", () => {
    const src = read("../components/print/module-paper.tsx");
    expect(src).toContain("shuffleQuestionDisplay(question, question.id)");
    expect(src).toContain("(display.items ?? []).map");
    expect(src).toContain("const pairs = display.pairs ?? [];");
    expect(src).toContain("(display.wordBank ?? []).map");
    expect(src).not.toContain("(question.items ?? []).map");
    expect(src).not.toContain("const pairs = question.pairs ?? [];");
    expect(src).not.toContain("(question.wordBank ?? []).map");
  });
});

describe("shuffle audit — shared resource view and share payload", () => {
  it("static preview shuffles ordering items, word bank, pairs rows and both matching lists", () => {
    const src = read("../components/share/shared-resource-view.tsx");
    expect(src).toContain("shuffleDisplayList(question.items, `${question.id}-order`)");
    expect(src).toContain("shuffleDisplayList(question.wordBank, `${question.id}-bank`)");
    expect(src).toContain("shuffleDisplayList(question.pairs, `${question.id}-pairs`)");
    expect(src).toContain("shuffleDisplayList(question.matchingLeft, `${question.id}-match-left`)");
    expect(src).toContain("shuffleDisplayList(question.matchingRight, `${question.id}-match`)");
    expect(src).toContain("{displayItems.map((item, itemIndex) => (");
    expect(src).toContain("{displayMatchingLeft.map((item, itemIndex) => (");
    expect(src).toContain("{displayMatchingRight.map((item, itemIndex) => (");
  });

  it("share payload shuffles matching lefts as well as rights when answers are excluded", () => {
    const src = read("../lib/share-content.ts");
    expect(src).toContain(
      "shared.matchingLeft = shuffleArray(question.pairs.map((pair) => pair.left));",
    );
    expect(src).toContain(
      "shared.matchingRight = shuffleArray(question.pairs.map((pair) => pair.right));",
    );
  });
});

describe("shuffle audit — onboarding demos", () => {
  it("arena demo shuffles fixture options and translates the tap back to the stored index", () => {
    const src = read("../components/onboarding/arena-demo.tsx");
    expect(src).toContain("shuffleArray(question.options.map((_, index) => index))");
    expect(src).toContain("answerArena(s, question, storedIndex)");
    expect(src).not.toContain("answerArena(s, question, index)");
  });

  it("study-round demo shuffles fixture options and grades in stored indices", () => {
    const src = read("../components/onboarding/study-round-demo.tsx");
    expect(src).toContain("shuffleArray(card.options.map((_, index) => index))");
    expect(src).toContain("answerStudyCard(s, card, storedIndex)");
    expect(src).toContain("const isCorrect = storedIndex === card.correctIndex;");
    expect(src).toContain("const isPicked = state.selected === storedIndex;");
    expect(src).not.toContain("answerStudyCard(s, card, index)");
  });
});

describe("shuffle audit — surfaces already shuffled (no change)", () => {
  it("quiz engine, lesson checkpoints, course quiz, review, study, arena and live rooms all render MC/MS from a shuffled display copy", () => {
    for (const relative of [
      "../components/quiz/quiz-engine.tsx",
      "../routes/_authenticated/courses.$courseId.lessons.$lessonId.tsx",
      "../routes/_authenticated/courses.$courseId.quiz.tsx",
      "../routes/_authenticated/review.tsx",
      "../routes/_authenticated/study.$deckId.tsx",
      "../components/arena/deck-arena.tsx",
      "../components/live/live-room.tsx",
    ]) {
      // shuffleInteractiveDisplay is the superset used by study/course quiz
      // (also shuffles tier-2/part options; matching stays canonical for
      // the widget, which shuffles both banks itself).
      expect(read(relative)).toMatch(/shuffleQuestionChoices|shuffleInteractiveDisplay/);
    }
  });

  it("rationale and tutor panels in interactive surfaces follow the display copy", () => {
    expect(read("../components/quiz/quiz-engine.tsx")).toContain(
      "<QuestionRationales question={displayQuestion ?? question} />",
    );
    expect(read("../routes/_authenticated/review.tsx")).toContain(
      "<QuestionRationales question={displayQuestion ?? question} />",
    );
    expect(read("../routes/_authenticated/study.$deckId.tsx")).toContain(
      "<QuestionRationales question={displayQuestion ?? question} />",
    );
  });
});
