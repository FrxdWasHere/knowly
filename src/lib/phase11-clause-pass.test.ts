import { describe, expect, it } from "vitest";
import { parseNumericAnswer } from "./answers";
import { buildExamFromDeck } from "./exams";
import {
  completeTimedOutAttempt,
  currentStreak,
  mergeRetryAnswers,
  overrideQuizAnswer,
  quizScorePercentage,
} from "./gamification";
import { examReadiness, forecast, formatInterval, previewInterval, type SrsCard } from "./srs";
import type { AnswerRecord, Deck, Question, QuizResult } from "./types";

const q = (id: string): Question => ({
  id,
  type: "multiple-choice",
  question: `Q ${id}`,
  options: ["a", "b"],
  answer: "a",
  difficulty: "easy",
  concept: "C",
});
const rec = (id: string, correct: boolean, skipped = false): AnswerRecord => ({
  questionId: id,
  deckId: "d1",
  type: "multiple-choice",
  difficulty: "easy",
  concept: "C",
  correct,
  skipped,
  timeMs: 1000,
});
const result = (answers: AnswerRecord[]): QuizResult => ({
  id: "r1",
  createdAt: 0,
  deckIds: ["d1"],
  deckTitles: ["D"],
  config: { passingScore: 60 } as QuizResult["config"],
  answers,
  durationMs: 1000,
  xpEarned: 0,
  score: answers.filter((a) => a.correct).length,
  total: answers.length,
  percentage: 0,
  passed: false,
});
const deck = (questions: Question[], extra: Partial<Deck> = {}): Deck =>
  ({
    id: "d1",
    title: "D",
    subject: "S",
    color: "#000",
    tags: [],
    questions,
    masteredIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Deck;

describe("Phase 11: a skip is a blank, not a free pass", () => {
  it("score percentage divides by every question asked", () => {
    expect(quizScorePercentage(1, 30)).toBe(3);
    expect(quizScorePercentage(0, 0)).toBe(0);
  });
  it("override cannot turn 1 correct + 29 skips into a pass", () => {
    const answers = [
      rec("q0", false),
      rec("q1", true),
      ...Array.from({ length: 28 }, (_, i) => rec(`s${i}`, false, true)),
    ];
    const fixed = overrideQuizAnswer(result(answers), 0, true);
    expect(fixed?.percentage).toBe(7);
    expect(fixed?.passed).toBe(false);
  });
  it("retry merge keeps skips in the denominator", () => {
    const answers = [
      rec("q0", false),
      ...Array.from({ length: 9 }, (_, i) => rec(`s${i}`, false, true)),
    ];
    const merged = mergeRetryAnswers(result(answers), [rec("q0", true)], true);
    expect(merged?.percentage).toBe(10);
    expect(merged?.passed).toBe(false);
  });
  it("timed-out completion appends by question id, not by answer count", () => {
    const pool = [q("a"), q("b"), q("c")];
    // A retry record for "a" must not swallow "c" from the remainder.
    const done = completeTimedOutAttempt(pool, [rec("a", false), rec("a", true)]);
    expect(done.map((a) => a.questionId)).toEqual(["a", "a", "b", "c"]);
  });
});

describe("Phase 11: streaks decay and need actual answers", () => {
  const now = new Date(2026, 11, 22, 12).getTime();
  it("a streak last studied days ago is no longer current", () => {
    expect(currentStreak({ streak: 9, lastStudyDay: "2026-12-22" }, now)).toBe(9);
    expect(currentStreak({ streak: 9, lastStudyDay: "2026-12-21" }, now)).toBe(9);
    expect(currentStreak({ streak: 9, lastStudyDay: "2026-12-19" }, now)).toBe(0);
    expect(currentStreak({ streak: 9, lastStudyDay: null }, now)).toBe(0);
  });
});

describe("Phase 11: SRS scheduling semantics", () => {
  const lapsed: SrsCard = {
    ease: 2.3,
    interval: 0,
    due: 0,
    reps: 5,
    lapses: 1,
    lastReviewed: 0,
    streak: 0,
  };
  it("a just-lapsed card graduates to 1 day on Good, not 3", () => {
    expect(previewInterval(lapsed, "good")).toBe(1);
    expect(previewInterval(lapsed, "easy")).toBe(2);
    expect(previewInterval(lapsed, "hard")).toBe(1);
  });
  it("forecast spreads capped new cards at the cap per day", () => {
    const d = deck(Array.from({ length: 50 }, (_, i) => q(`q${i}`)));
    const days = forecast([d], 7, new Date(2026, 11, 22, 12).getTime(), 20);
    expect(days.map((x) => x.count)).toEqual([20, 20, 10, 0, 0, 0, 0]);
  });
  it("interval label honours the configured learning step", () => {
    expect(formatInterval(0, 45)).toBe("45m");
    expect(formatInterval(0)).toBe("10m");
  });
  it("exam readiness shares one daily capacity across decks", () => {
    const mk = (id: string) =>
      deck(
        Array.from({ length: 30 }, (_, i) => q(`${id}${i}`)),
        { id },
      );
    const now = new Date(2026, 11, 22, 12).getTime();
    const plan = examReadiness([mk("a"), mk("b")], now, now, 30);
    expect(plan.workload).toBe(60);
    expect(plan.onTrack).toBe(false);
  });
});

describe("Phase 11: paused cards and numeric answers", () => {
  it("deck exam builder excludes paused cards", () => {
    const d = deck([q("a"), q("b"), q("c")], { suspended: ["b"] });
    const exam = buildExamFromDeck(d, { count: 10, shuffle: false });
    expect(exam.sections[0].questions.map((x) => x.question)).toEqual(["Q a", "Q c"]);
  });
  it("a fraction answer is its value, not its numerator", () => {
    expect(parseNumericAnswer("1/2")).toBe(0.5);
    expect(parseNumericAnswer("3/4 cup")).toBe(0.75);
    expect(parseNumericAnswer("72 km/h")).toBe(72);
  });
});
