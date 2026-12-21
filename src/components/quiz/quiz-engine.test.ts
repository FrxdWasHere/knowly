import { describe, expect, it } from "vitest";
import {
  remapSavedQuizSession,
  savedQuizSessionComplete,
  totalTimeoutMayFinish,
} from "./quiz-engine";
import type { AnswerRecord, Question, QuizConfig, SavedQuizSession } from "@/lib/types";

const question = (id: string, type: Question["type"] = "short-answer"): Question => ({
  id,
  type,
  question: `${id}?`,
  answer: id,
  difficulty: "medium",
});

const answer = (questionId: string, type: AnswerRecord["type"] = "short-answer"): AnswerRecord => ({
  questionId,
  deckId: "deck",
  type,
  difficulty: "medium",
  correct: true,
  skipped: false,
  timeMs: 1000,
});

const session = (over: Partial<SavedQuizSession>): SavedQuizSession => ({
  id: "saved",
  savedAt: 0,
  pool: [],
  config: {} as QuizConfig,
  answers: [],
  currentIndex: 0,
  totalElapsedMs: 0,
  deckIds: ["deck"],
  deckTitles: ["Deck"],
  combo: 0,
  bestCombo: 0,
  xp: 0,
  ...over,
});

describe("remapSavedQuizSession", () => {
  it("remaps pool, cursor and answers together when a self-marked question drops out", () => {
    // Saved [A, essay, B] with the cursor on B: filtering the pool alone
    // would leave index 2 out of range for [A, B].
    const remapped = remapSavedQuizSession(
      session({
        pool: [question("a"), question("essay", "essay"), question("b")],
        answers: [answer("a"), answer("essay", "essay")],
        currentIndex: 2,
      }),
    );
    expect(remapped.pool.map((q) => q.id)).toEqual(["a", "b"]);
    expect(remapped.currentIndex).toBe(1);
    expect(remapped.pool[remapped.currentIndex].id).toBe("b");
    expect(remapped.answers.map((a) => a.questionId)).toEqual(["a"]);
  });

  it("lands on the next eligible question when the cursor sat on the dropped one", () => {
    const remapped = remapSavedQuizSession(
      session({
        pool: [question("a"), question("essay", "essay"), question("b")],
        answers: [answer("a")],
        currentIndex: 1,
      }),
    );
    expect(remapped.currentIndex).toBe(1);
    expect(remapped.pool[remapped.currentIndex].id).toBe("b");
  });

  it("marks a session complete when only self-marked questions trailed the cursor", () => {
    // Saved [A, essay] with the cursor on the essay: A is answered and
    // nothing eligible remains, so resume must finish with the saved
    // tally instead of dead-ending past the end of pool [A].
    const remapped = remapSavedQuizSession(
      session({
        pool: [question("a"), question("essay", "essay")],
        answers: [answer("a")],
        currentIndex: 1,
      }),
    );
    expect(remapped.pool.map((q) => q.id)).toEqual(["a"]);
    expect(remapped.currentIndex).toBe(1);
    expect(remapped.answers.map((a) => a.questionId)).toEqual(["a"]);
    expect(savedQuizSessionComplete(remapped)).toBe(true);
  });

  it("does not mark an all-self-marked pool complete — no binary tally to record", () => {
    const remapped = remapSavedQuizSession(
      session({
        pool: [question("essay", "essay")],
        answers: [answer("essay", "essay")],
        currentIndex: 0,
      }),
    );
    expect(remapped.pool).toEqual([]);
    expect(remapped.currentIndex).toBe(0);
    expect(remapped.answers).toEqual([]);
    expect(savedQuizSessionComplete(remapped)).toBe(false);
  });

  it("returns the session unchanged when nothing is excluded", () => {
    const saved = session({
      pool: [question("a"), question("b")],
      answers: [answer("a")],
      currentIndex: 1,
    });
    expect(remapSavedQuizSession(saved)).toBe(saved);
  });
});

describe("totalTimeoutMayFinish (PR #94 round 3)", () => {
  it("never finishes an empty remapped pool on timeout", () => {
    // A saved all-self-marked quiz remaps to an empty pool with
    // resumedComplete false; its total timer must not record an
    // empty 0% result and delete the saved quiz.
    const remapped = remapSavedQuizSession(
      session({ pool: [question("essay", "essay")], answers: [], currentIndex: 0 }),
    );
    expect(remapped.pool).toEqual([]);
    expect(savedQuizSessionComplete(remapped)).toBe(false);
    expect(totalTimeoutMayFinish(remapped.pool.length)).toBe(false);
  });

  it("keeps timeout completion for nonempty pools", () => {
    expect(totalTimeoutMayFinish(1)).toBe(true);
    expect(totalTimeoutMayFinish(30)).toBe(true);
  });
});
