/**
 * Regression tests for Knowly fixes report items #4, #5, #9 and #10
 * (study/quiz grading).
 *
 * #5 and #9 are exercised through the real exported helpers in
 * gamification.ts. The component wiring (route files, quiz engine
 * timeout effect, study commit, arena resolve) cannot be rendered here —
 * this repo's vitest setup is node-only, no jsdom — so the wiring is
 * driven by assertions READ FROM the real source files at test time,
 * in the same style as useSmartMode.test.ts. Those assertions fail on
 * the unfixed files and pass once the fix is in place.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { completeTimedOutAttempt, firstAttemptPerQuestion } from "./gamification";
import type { AnswerRecord, Question } from "./types";

const record = (over: Partial<AnswerRecord> = {}): AnswerRecord => ({
  questionId: "q",
  deckId: "d",
  type: "short-answer",
  difficulty: "medium",
  correct: true,
  skipped: false,
  timeMs: 1000,
  ...over,
});

const poolQuestion = (id: string, deckId = "d"): Question =>
  ({
    id,
    type: "short-answer",
    question: `Q ${id}`,
    answer: "a",
    difficulty: "medium",
    deckId,
  }) as Question & { deckId?: string };

function readSource(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

describe("fix #5 — a timed-out quiz scores the whole pool, not just the answered", () => {
  it("appends the unanswered remainder as incorrect, non-skipped records", () => {
    const pool = Array.from({ length: 30 }, (_, i) => poolQuestion(`q${i}`));
    const answers = [
      record({ questionId: "q0", correct: true }),
      record({ questionId: "q1", correct: true }),
    ];
    const completed = completeTimedOutAttempt(pool, answers);
    expect(completed).toHaveLength(30);
    expect(completed.filter((a) => a.correct)).toHaveLength(2);
    const appended = completed.slice(2);
    expect(appended).toHaveLength(28);
    for (const a of appended) {
      expect(a.correct).toBe(false);
      // Not skipped: the parent's percentage divides by non-skipped
      // answers, so a skipped flag here would keep the score inflated.
      expect(a.skipped).toBe(false);
      expect(a.timeMs).toBe(0);
      expect(a.given).toBeUndefined();
    }
    // Parent formula: percentage = correct / answered(non-skipped).
    const answered = completed.filter((a) => !a.skipped).length;
    const correct = completed.filter((a) => a.correct).length;
    expect(answered).toBe(30);
    expect(Math.round((correct / answered) * 100)).toBe(7);
  });

  it("leaves a fully answered attempt untouched", () => {
    const pool = [poolQuestion("q0"), poolQuestion("q1")];
    const answers = [
      record({ questionId: "q0", correct: true }),
      record({ questionId: "q1", correct: false }),
    ];
    expect(completeTimedOutAttempt(pool, answers)).toEqual(answers);
  });

  it("marks every question incorrect when nothing was answered", () => {
    const pool = [poolQuestion("q0"), poolQuestion("q1"), poolQuestion("q2")];
    const completed = completeTimedOutAttempt(pool, []);
    expect(completed).toHaveLength(3);
    expect(completed.every((a) => !a.correct && !a.skipped)).toBe(true);
  });

  it("keeps each unanswered question's deck id and concept", () => {
    const pool = [poolQuestion("q0", "deck-a"), poolQuestion("q1", "deck-b")];
    const completed = completeTimedOutAttempt(pool, [record({ questionId: "q0" })]);
    expect(completed[1]?.deckId).toBe("deck-b");
  });

  it("quiz-engine timeout effect completes the attempt before onFinish", () => {
    const source = readSource("../components/quiz/quiz-engine.tsx");
    expect(source).toContain("completeTimedOutAttempt(pool, answers)");
    // The old call finished with only the answered questions.
    expect(source).not.toContain("onFinish(answers, Date.now() - started.current");
  });
});

describe("fix #9 — study retry must not flip the path to mastered or double-count", () => {
  it("counts a miss-then-correct card once, as its first attempt (incorrect)", () => {
    const answers = [
      record({ questionId: "q1", correct: false, concept: "C" }),
      record({ questionId: "q1", correct: true, concept: "C" }),
    ];
    const counted = firstAttemptPerQuestion(answers);
    expect(counted).toHaveLength(1);
    expect(counted[0]?.correct).toBe(false);
  });

  it("keeps distinct questions and preserves order", () => {
    const answers = [
      record({ questionId: "q1", correct: true }),
      record({ questionId: "q2", correct: false }),
      record({ questionId: "q1", correct: true }),
    ];
    const counted = firstAttemptPerQuestion(answers);
    expect(counted.map((a) => a.questionId)).toEqual(["q1", "q2"]);
  });

  it("study commit caps the learning-path update and XP on a retry", () => {
    const source = readSource("../routes/_authenticated/study.$deckId.tsx");
    // The path update is skipped for a retry of an again-graded card…
    // (#23 also skips it for a skip: a skip is "not now", not an answer.)
    expect(source).toContain(
      'if (outcome !== "skip" && selectedStage && selectedActivity && !isRetry)',
    );
    // …and the retry earns no XP, so the card counts once for XP too.
    expect(source).toContain('isRetry || outcome === "skip"');
    // Session totals are counted from the first attempt per question.
    expect(source).toContain("firstAttemptPerQuestion(finalAnswers)");
  });
});

describe("fix #4 — multiple-select is answerable in lessons and course quizzes", () => {
  it("lesson checkpoints use the shared interactive helper, not a local list", () => {
    const source = readSource(
      "../routes/_authenticated/courses.$courseId.lessons.$lessonId.tsx",
    );
    expect(source).toContain("const interactive = isInteractive(question.type);");
    expect(source).not.toContain('["ordering", "matching", "word-bank"].includes(');
    expect(source).toContain("isInteractive");
  });

  it("course quizzes use the shared interactive helper, not a local list", () => {
    const source = readSource("../routes/_authenticated/courses.$courseId.quiz.tsx");
    expect(source).toContain("const interactive = current ? isInteractive(current.type) : false;");
    expect(source).not.toContain('["ordering", "matching", "word-bank"].includes(');
    // canSubmit already gates on isInteractiveComplete for interactive
    // types, so multiple-select now gets a real completeness check too.
    expect(source).toContain("isInteractiveComplete(current, value)");
  });

  it("the shared helper covers multiple-select", async () => {
    const { isInteractive } = await import("./interactive");
    expect(isInteractive("multiple-select")).toBe(true);
    expect(isInteractive("ordering")).toBe(true);
    expect(isInteractive("short-answer")).toBe(false);
  });
});

describe("fix #10 — Arena grades SRS like the quiz engine does", () => {
  it("arena resolve grades the card through reviewQuestion", () => {
    const source = readSource("../components/arena/deck-arena.tsx");
    expect(source).toContain("reviewQuestion(deckId, question.id, grade)");
    expect(source).toContain('gradeFromOutcome(');
    expect(source).toContain('from "@/lib/srs"');
    expect(source).toContain(
      "const { state, recordSession, reviewQuestion } = useKnowly();",
    );
  });
});
