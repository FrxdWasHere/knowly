/**
 * Revealed fill-blank/short-answer miss (CodeRabbit PR #127
 * re-review): after reveal the answer input is frozen and Submit is
 * disabled on an empty answer, so an empty revealed card could only
 * Skip — there was no pointer action that recorded the miss. The
 * revealed answer panel now offers "I missed it" for those types,
 * calling commit("incorrect") with no empty-answer gate, while the
 * input freeze and the reveal grade cap stay in place. Source-read,
 * following the route-test pattern in this repo (no jsdom).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./study.$deckId.tsx", import.meta.url), "utf8");

describe("study revealed fill-blank/short-answer miss", () => {
  it("offers I missed it in the revealed panel for fill-blank and short-answer", () => {
    const revealedPanel = SOURCE.slice(SOURCE.indexOf("{revealed && !feedback && ("));
    const missedAt = revealedPanel.indexOf(
      'question.type === "fill-blank" || question.type === "short-answer"',
    );
    expect(missedAt).toBeGreaterThan(-1);
    const missedButton = revealedPanel.slice(missedAt, missedAt + 1200);
    expect(missedButton).toContain('onClick={() => commit("incorrect")}');
    expect(missedButton).toContain("I missed it");
    // No empty-answer gate: the button works with an empty revealed
    // answer, unlike Submit.
    expect(missedButton).not.toContain("disabled={!input.trim()}");
    expect(missedButton).not.toContain("disabled=");
  });

  it("preserves the input freeze while revealed", () => {
    const answerInput = SOURCE.slice(SOURCE.indexOf('aria-label="Your answer"'));
    expect(answerInput.slice(0, 400)).toContain("disabled={!!feedback || revealed}");
    // Submit keeps its empty-answer gate; Missed is the empty path.
    expect(SOURCE).toContain("disabled={!input.trim()}");
  });

  it("preserves the reveal cap inside commit", () => {
    expect(SOURCE).toContain(
      'const revealedBeforeSubmit = (revealed || everRevealed) && question.type !== "flashcard";',
    );
    expect(SOURCE).toContain("capRevealedGrade(grade, revealedBeforeSubmit, question.type)");
  });
});
