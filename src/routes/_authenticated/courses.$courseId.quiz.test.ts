/**
 * Course-quiz pool reconciliation (CodeRabbit PR #127): a Reload
 * after another tab edits the course replaces library state without
 * remounting this page. Membership changes reshuffle the pool, so a
 * retained index/value/answers would grade one question's answer
 * against another; same-ID content corrections must not keep
 * displaying/grading the stale object captured at shuffle time.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { orderQuestionsByIds } from "./courses.$courseId.quiz";
import type { Question } from "@/lib/types";

const SOURCE = readFileSync(new URL("./courses.$courseId.quiz.tsx", import.meta.url), "utf8");

function question(id: string, answer: string): Question {
  return { id, type: "short-answer", question: `Q ${id}`, answer } as Question;
}

describe("orderQuestionsByIds", () => {
  it("keeps the frozen shuffled order but resolves live objects", () => {
    const stale = [question("a", "A"), question("b", "B")];
    const order = ["b", "a"];
    expect(orderQuestionsByIds(stale, order).map((q) => q.answer)).toEqual(["B", "A"]);
    // Same IDs, corrected content (another tab + Reload): the
    // corrected object wins, the order does not move.
    const corrected = [question("a", "A"), question("b", "corrected B")];
    expect(orderQuestionsByIds(corrected, order).map((q) => q.answer)).toEqual([
      "corrected B",
      "A",
    ]);
  });

  it("drops IDs no longer in the pool", () => {
    expect(orderQuestionsByIds([question("a", "A")], ["b", "a"]).map((q) => q.id)).toEqual(["a"]);
  });
});

describe("course quiz attempt reconciliation", () => {
  it("shuffles IDs, not question objects", () => {
    expect(SOURCE).toContain("shuffleArray(pool.map((q) => q.id))");
    expect(SOURCE).not.toContain("shuffleArray([...pool])");
  });

  it("resets an in-progress attempt when pool membership changes", () => {
    expect(SOURCE).toContain("seenPoolSignature !== poolSignature");
    expect(SOURCE).toContain('if (!result && (answers.length > 0 || index > 0 || value !== ""))');
  });

  it("refreshes the display copy when the current question's content changes", () => {
    expect(SOURCE).toContain("[current, index, attempt]");
  });
});
