import { describe, expect, it } from "vitest";
import { remapSavedQuizSession } from "./quiz-engine";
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

  it("returns the session unchanged when nothing is excluded", () => {
    const saved = session({
      pool: [question("a"), question("b")],
      answers: [answer("a")],
      currentIndex: 1,
    });
    expect(remapSavedQuizSession(saved)).toBe(saved);
  });
});
