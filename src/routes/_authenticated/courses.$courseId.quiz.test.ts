/**
 * Course-quiz pool reconciliation (CodeRabbit PR #127): a Reload
 * after another tab edits the course replaces library state without
 * remounting this page. Membership changes reshuffle the pool, so a
 * retained index/value/answers would grade one question's answer
 * against another; same-ID content corrections must not keep
 * displaying/grading the stale object captured at shuffle time.
 * The frozen order tracks pool positions, not IDs: two questions
 * sharing an ID resolved through an ID Map dropped the first and
 * repeated the last (re-review).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { orderQuestionsByPositions } from "./courses.$courseId.quiz";
import type { Question } from "@/lib/types";

const SOURCE = readFileSync(new URL("./courses.$courseId.quiz.tsx", import.meta.url), "utf8");

function question(id: string, answer: string): Question {
  return { id, type: "short-answer", question: `Q ${id}`, answer } as Question;
}

describe("orderQuestionsByPositions", () => {
  it("keeps the frozen shuffled order but resolves live objects", () => {
    const stale = [question("a", "A"), question("b", "B")];
    const order = [1, 0];
    expect(orderQuestionsByPositions(stale, order).map((q) => q.answer)).toEqual(["B", "A"]);
    // Same IDs, corrected content (another tab + Reload): the
    // corrected object wins, the order does not move.
    const corrected = [question("a", "A"), question("b", "corrected B")];
    expect(orderQuestionsByPositions(corrected, order).map((q) => q.answer)).toEqual([
      "corrected B",
      "A",
    ]);
  });

  it("keeps every question sharing an ID, each in its own slot", () => {
    const pool = [question("dup", "first"), question("dup", "second"), question("a", "A")];
    // Neither duplicate drops out nor repeats, whatever the shuffle.
    expect(orderQuestionsByPositions(pool, [1, 2, 0]).map((q) => q.answer)).toEqual([
      "second",
      "A",
      "first",
    ]);
    expect(orderQuestionsByPositions(pool, [0, 1]).map((q) => q.answer)).toEqual([
      "first",
      "second",
    ]);
    // A same-ID correction at one position replaces only that slot.
    const corrected = [question("dup", "first"), question("dup", "corrected second")];
    expect(orderQuestionsByPositions(corrected, [1, 0]).map((q) => q.answer)).toEqual([
      "corrected second",
      "first",
    ]);
  });

  it("skips positions that no longer point inside the pool", () => {
    const pool = [question("a", "A"), question("b", "B")];
    expect(
      orderQuestionsByPositions(pool, [2, -1, 1.5, Number.NaN, 1, 0]).map((q) => q.id),
    ).toEqual(["b", "a"]);
    expect(orderQuestionsByPositions([], [0, 1])).toEqual([]);
  });
});

describe("course quiz attempt reconciliation", () => {
  it("shuffles pool positions, not IDs or question objects", () => {
    expect(SOURCE).toContain("shuffleArray(pool.map((_, position) => position))");
    expect(SOURCE).not.toContain("shuffleArray(pool.map((q) => q.id))");
    expect(SOURCE).not.toContain("shuffleArray([...pool])");
    expect(SOURCE).toContain("orderQuestionsByPositions(pool, shuffledPositions)");
  });

  it("resets an in-progress attempt when pool membership changes", () => {
    expect(SOURCE).toContain("seenPoolSignature !== poolSignature");
    expect(SOURCE).toContain('if (!result && (answers.length > 0 || index > 0 || value !== ""))');
  });

  it("refreshes the display copy when the current question's content changes", () => {
    expect(SOURCE).toContain("[current, index, attempt]");
  });
});
