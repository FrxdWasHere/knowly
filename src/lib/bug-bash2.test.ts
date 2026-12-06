import { describe, expect, it } from "vitest";
import { checkAnswer } from "./answers";
import { bestComboOfAnswers, overrideQuizAnswer, xpForAnswer } from "./gamification";
import { gradeFromOutcome, schedule } from "./srs";
import type { AnswerRecord, Question, QuizConfig, QuizResult } from "./types";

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

const flashcard = (over: Partial<Question> = {}): Question => ({
  id: "q1",
  type: "flashcard",
  question: "Q",
  answer: "the answer",
  difficulty: "medium",
  ...over,
});

describe("bug bash 2 #30 — wrong answers earn no XP", () => {
  it("awards 0 XP for an incorrect answer at combo 0", () => {
    expect(xpForAnswer(record({ correct: false }), 0)).toBe(0);
  });

  it("awards 0 XP for an incorrect answer at combo 15 (no pre-answer multiplier)", () => {
    expect(xpForAnswer(record({ correct: false }), 15)).toBe(0);
  });

  it("awards 0 XP for an incorrect hard answer (no difficulty bonus either)", () => {
    expect(xpForAnswer(record({ correct: false, difficulty: "hard" }), 15)).toBe(0);
  });

  it("still awards XP for correct answers, scaled by combo", () => {
    const base = xpForAnswer(record({ correct: true }), 0);
    expect(base).toBeGreaterThan(0);
    expect(xpForAnswer(record({ correct: true }), 15)).toBe(base * 3);
  });
});

describe("bug bash 2 #4 — flashcards are never auto-correct", () => {
  it("checkAnswer never passes a flashcard, whatever is typed", () => {
    expect(checkAnswer(flashcard(), "anything")).toBe(false);
    // Even the exact answer text must not auto-pass: flashcards are self-graded.
    expect(checkAnswer(flashcard(), "the answer")).toBe(false);
    expect(checkAnswer(flashcard(), "")).toBe(false);
  });
});

describe("bug bash 2 #7 — quiz outcomes map onto SRS grades", () => {
  it("maps incorrect to again, skip to null, fast recall to easy, slow correct to good", () => {
    expect(gradeFromOutcome("incorrect")).toBe("again");
    expect(gradeFromOutcome("skip")).toBeNull();
    // Fast counts as "easy" only where speed signals recall (#28): a
    // recalled flashcard or a typed short answer — not a fast pick.
    expect(gradeFromOutcome("correct", 3000, { type: "flashcard" })).toBe("easy");
    expect(gradeFromOutcome("correct", 3000, { type: "short-answer" })).toBe("easy");
    expect(gradeFromOutcome("correct", 3000, { type: "multiple-choice" })).toBe("good");
    expect(gradeFromOutcome("correct", 20_000)).toBe("good");
  });

  it("scheduling the mapped grade moves a correct card out of due and keeps a missed card relearning", () => {
    const missed = schedule(undefined, gradeFromOutcome("incorrect")!);
    expect(missed.interval).toBe(0);
    const recalled = schedule(undefined, gradeFromOutcome("correct", 20_000)!);
    expect(recalled.interval).toBeGreaterThanOrEqual(1);
    expect(recalled.due).toBeGreaterThan(Date.now());
  });

  it("amending a miss from its pre-answer snapshot adds one rep and no lapse (#39)", () => {
    // A card seen twice, never lapsed. The quiz grades the miss "again",
    // then the learner overrides it to correct.
    const preAnswer = schedule(schedule(undefined, "good"), "good");
    expect(preAnswer.reps).toBe(2);
    expect(preAnswer.lapses).toBe(0);
    // Old behaviour — grade the corrected outcome on top of the "again":
    // an extra rep and a lapse that never clears.
    const stacked = schedule(schedule(preAnswer, "again"), gradeFromOutcome("correct", 20_000)!);
    expect(stacked.reps).toBe(4);
    expect(stacked.lapses).toBe(1);
    // Fixed behaviour — restore the pre-answer snapshot, then grade the
    // corrected outcome from there: one rep, no lapse.
    const amended = schedule(preAnswer, gradeFromOutcome("correct", 20_000)!);
    expect(amended.reps).toBe(3);
    expect(amended.lapses).toBe(0);
    expect(amended.interval).toBeGreaterThan(0);
  });
});

describe("bug bash 2 #22 — quiz override recomputes the stored result", () => {
  const quizConfig = (over: Partial<QuizConfig> = {}): QuizConfig => ({
    deckIds: ["d"],
    questionCount: 30,
    types: ["short-answer"],
    difficulties: ["easy", "medium", "hard"],
    shuffle: false,
    perQuestionSeconds: null,
    totalMinutes: null,
    unlimited: false,
    passingScore: 60,
    xpEnabled: true,
    instantFeedback: false,
    feedbackOnNextQuestion: false,
    bookmarkedOnly: false,
    roundPauses: false,
    questionsPerRound: 10,
    pauseAutoAdvanceSeconds: null,
    pauseAfterSubtopic: false,
    ...over,
  });

  const quizResult = (answers: AnswerRecord[], over: Partial<QuizResult> = {}): QuizResult => ({
    id: "r1",
    createdAt: 0,
    deckIds: ["d"],
    deckTitles: ["Deck"],
    config: quizConfig(),
    answers,
    durationMs: 60_000,
    xpEarned: 12,
    score: 1,
    total: answers.length,
    percentage: 50,
    passed: false,
    ...over,
  });

  const twoAnswers: AnswerRecord[] = [
    record({ questionId: "q1", correct: false, timeMs: 20_000 }),
    record({ questionId: "q2", correct: true, timeMs: 20_000 }),
  ];

  it("flips one wrong answer and recomputes score, percentage and pass", () => {
    const corrected = overrideQuizAnswer(quizResult(twoAnswers), 0, true);
    expect(corrected).not.toBeNull();
    expect(corrected!.id).toBe("r1");
    expect(corrected!.answers[0]).toMatchObject({ correct: true, overridden: true });
    expect(corrected!.answers[1].overridden).toBeUndefined();
    expect(corrected!.score).toBe(2);
    expect(corrected!.percentage).toBe(100);
    expect(corrected!.passed).toBe(true);
  });

  it("stays failed when the corrected score is still below the pass mark", () => {
    const answers: AnswerRecord[] = [
      record({ questionId: "q1", correct: false }),
      record({ questionId: "q2", correct: false }),
      record({ questionId: "q3", correct: true }),
      record({ questionId: "q4", correct: false }),
    ];
    const corrected = overrideQuizAnswer(
      quizResult(answers, { score: 1, percentage: 25 }),
      0,
      true,
    );
    expect(corrected!.score).toBe(2);
    expect(corrected!.percentage).toBe(50);
    expect(corrected!.passed).toBe(false);
  });

  it("replays XP so the corrected answer also repairs the combo", () => {
    // Before: Q1 wrong (0 XP), Q2 correct at combo 0 (12 XP). After: Q1
    // correct at combo 0 (12 XP), Q2 correct at combo 1 (12 XP).
    const corrected = overrideQuizAnswer(quizResult(twoAnswers), 0, true);
    expect(corrected!.xpEarned).toBe(24);
  });

  it("awards no XP when XP is disabled", () => {
    const corrected = overrideQuizAnswer(quizResult(twoAnswers), 0, false);
    expect(corrected!.xpEarned).toBe(0);
    expect(corrected!.score).toBe(2);
  });

  it("returns null for an already-correct answer, a skip, or a bad index", () => {
    const result = quizResult(twoAnswers);
    expect(overrideQuizAnswer(result, 1, true)).toBeNull();
    expect(overrideQuizAnswer(result, 5, true)).toBeNull();
    const skipped = quizResult([record({ questionId: "q1", correct: false, skipped: true })]);
    expect(overrideQuizAnswer(skipped, 0, true)).toBeNull();
  });
});

describe("bug bash 2 #22 — bestComboOfAnswers", () => {
  it("counts the longest run of correct answers and resets on a miss or skip", () => {
    expect(
      bestComboOfAnswers([
        record({ correct: false }),
        record({ correct: true }),
        record({ correct: true }),
        record({ correct: false, skipped: true }),
        record({ correct: true }),
      ]),
    ).toBe(2);
  });
});
