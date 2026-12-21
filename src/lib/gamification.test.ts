import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS,
  comboMultiplier,
  evaluateAchievements,
  gradeFor,
  levelFromXp,
  mergeRetryAnswers,
  xpForAnswer,
  xpForReviewGrade,
} from "./gamification";
import { DEFAULT_PROGRESS } from "./defaults";
import type { AnswerRecord, Deck, Progress, QuizResult } from "./types";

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

const progress = (over: Partial<Progress> = {}): Progress => ({ ...DEFAULT_PROGRESS, ...over });

describe("levelFromXp", () => {
  it("starts at level 1 with no XP", () => {
    const { level, intoLevel } = levelFromXp(0);
    expect(level).toBe(1);
    expect(intoLevel).toBe(0);
  });

  it("increases with XP", () => {
    expect(levelFromXp(100).level).toBe(2);
    expect(levelFromXp(100_000).level).toBeGreaterThan(levelFromXp(1000).level);
  });
});

describe("comboMultiplier", () => {
  it("steps up at each threshold", () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(3)).toBe(1.5);
    expect(comboMultiplier(5)).toBe(2);
    expect(comboMultiplier(10)).toBe(2.5);
    expect(comboMultiplier(15)).toBe(3);
  });
});

describe("xpForAnswer", () => {
  it("awards nothing for skipped cards", () => {
    expect(xpForAnswer(record({ skipped: true }), 0)).toBe(0);
  });

  it("awards more for a correct answer than an incorrect one", () => {
    expect(xpForAnswer(record({ correct: true }), 0)).toBeGreaterThan(
      xpForAnswer(record({ correct: false }), 0),
    );
  });

  it("applies the combo multiplier", () => {
    const base = xpForAnswer(record(), 0);
    expect(xpForAnswer(record(), 15)).toBe(base * 3);
  });
});

describe("xpForReviewGrade (#29)", () => {
  it("scales Daily Review XP by recall strength", () => {
    // Medium-difficulty correct answer: base XP is 12.
    expect(xpForReviewGrade("again", record())).toBe(0);
    expect(xpForReviewGrade("hard", record())).toBe(6);
    expect(xpForReviewGrade("good", record())).toBe(12);
    expect(xpForReviewGrade("easy", record())).toBe(14);
  });

  it("halves the base for hard even when the base is odd", () => {
    // Easy-difficulty correct answer: base XP is 10, half is 5.
    expect(xpForReviewGrade("hard", record({ difficulty: "easy" }))).toBe(5);
    expect(xpForReviewGrade("easy", record({ difficulty: "easy" }))).toBe(12);
  });
});

describe("achievements", () => {
  it("unlocks first-deck as soon as a deck exists", () => {
    const deck: Deck = {
      id: "d",
      title: "d",
      subject: "s",
      color: "#000",
      tags: [],
      createdAt: 0,
      favorite: false,
      questions: [],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    const unlocked = evaluateAchievements(progress(), [deck]).map((a) => a.id);
    expect(unlocked).toContain("first-deck");
  });

  it("does not re-unlock an earned achievement", () => {
    const unlocked = evaluateAchievements(
      progress({ unlockedAchievements: ["night-owl"], nightOwl: true }),
      [],
    );
    expect(unlocked.map((a) => a.id)).not.toContain("night-owl");
  });

  it("no longer reads night-owl from studyDays", () => {
    const a = ACHIEVEMENTS.find((x) => x.id === "night-owl")!;
    expect(a.check(progress({ nightOwl: true }), [])).toBe(true);
    expect(a.check(progress({ studyDays: { __nightowl: 1 } }), [])).toBe(false);
  });
});

describe("gradeFor", () => {
  it("maps percentages to letter grades", () => {
    expect(gradeFor(100)).toBe("A+");
    expect(gradeFor(60)).toBe("D");
    expect(gradeFor(10)).toBe("F");
  });
});

describe("mergeRetryAnswers (#125)", () => {
  const result = (answers: { questionId: string; correct: boolean }[]): QuizResult => ({
    id: "r1",
    createdAt: 0,
    deckIds: ["d1"],
    deckTitles: ["Deck"],
    config: {
      deckIds: ["d1"],
      types: ["short-answer"],
      difficulties: ["easy"],
      questionCount: 2,
      shuffle: false,
      unlimited: false,
      instantFeedback: true,
      feedbackOnNextQuestion: false,
      perQuestionSeconds: null,
      totalMinutes: null,
      roundPauses: false,
      questionsPerRound: 5,
      pauseAfterSubtopic: false,
      pauseAutoAdvanceSeconds: null,
      passingScore: 80,
      xpEnabled: true,
      bookmarkedOnly: false,
    } as QuizResult["config"],
    answers: answers.map((a) => ({
      questionId: a.questionId,
      deckId: "d1",
      type: "short-answer",
      difficulty: "easy",
      correct: a.correct,
      skipped: false,
      timeMs: 1000,
    })),
    durationMs: 5000,
    xpEarned: 0,
    score: answers.filter((a) => a.correct).length,
    total: answers.length,
    percentage: 50,
    passed: false,
  });

  it("folds a corrected retry into the original result", () => {
    const original = result([
      { questionId: "q1", correct: false },
      { questionId: "q2", correct: true },
    ]);
    const retry = [
      { ...original.answers[0]!, correct: true, timeMs: 2000 },
    ] as QuizResult["answers"];
    const merged = mergeRetryAnswers(original, retry, true);
    expect(merged).not.toBeNull();
    expect(merged?.score).toBe(2);
    expect(merged?.percentage).toBe(100);
    expect(merged?.passed).toBe(true);
    expect(merged?.xpEarned).toBeGreaterThan(0);
    expect(merged?.answers[0]?.correct).toBe(true);
    expect(merged?.answers[1]?.correct).toBe(true);
  });

  it("returns null when the retry changed nothing", () => {
    const original = result([
      { questionId: "q1", correct: false },
      { questionId: "q2", correct: true },
    ]);
    const retry = [
      { ...original.answers[0]!, correct: false, timeMs: 2000 },
    ] as QuizResult["answers"];
    expect(mergeRetryAnswers(original, retry, true)).toBeNull();
  });
});
