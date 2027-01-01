/**
 * Duel question cap (CodeRabbit PR #127 #25): the challenge picker
 * must cap at 200 questions — label, count and input maximum — so an
 * oversized duel is never offered (or its snapshot published), even
 * on a deck with far more questions. `createDuel` enforces the same
 * cap in the data layer (see duels.test.ts). Re-review: the `max`
 * attribute does not stop typing past it, so the typed/displayed
 * count is clamped to the same cap submit() sends — what is shown
 * is what is submitted.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clampDuelQuestionCount } from "./duel-views";
import { MAX_DUEL_QUESTIONS } from "@/lib/social/duels";

const SOURCE = readFileSync(new URL("./duel-views.tsx", import.meta.url), "utf8");

describe("CreateDuelForm question cap", () => {
  it("caps maxQuestions at MAX_DUEL_QUESTIONS", () => {
    expect(SOURCE).toContain("MAX_DUEL_QUESTIONS");
    expect(SOURCE).toContain(
      "const maxQuestions = Math.min(deck?.questions.length ?? 0, MAX_DUEL_QUESTIONS);",
    );
  });

  it("derives the label and input maximum from the capped value", () => {
    expect(SOURCE).toContain("Questions (1–{maxQuestions})");
    const input = SOURCE.slice(SOURCE.indexOf('id="duel-count"'));
    expect(input.slice(0, 300)).toContain("max={Math.max(1, maxQuestions)}");
  });

  it("clamps typed input above the cap instead of displaying it", () => {
    // Above MAX_DUEL_QUESTIONS on a huge deck: snaps to the cap.
    expect(clampDuelQuestionCount(MAX_DUEL_QUESTIONS + 799, MAX_DUEL_QUESTIONS)).toBe(
      MAX_DUEL_QUESTIONS,
    );
    // Above a smaller deck's size: snaps to the deck size, matching
    // the count submit() would send.
    expect(clampDuelQuestionCount(50, 10)).toBe(10);
    // At or below the cap: untouched, including the empty-field
    // transient (Number("") === 0) while retyping.
    expect(clampDuelQuestionCount(10, 10)).toBe(10);
    expect(clampDuelQuestionCount(5, 10)).toBe(5);
    expect(clampDuelQuestionCount(0, 10)).toBe(0);
  });

  it("wires the clamp into both the displayed value and onChange", () => {
    const input = SOURCE.slice(SOURCE.indexOf('id="duel-count"'));
    expect(input.slice(0, 600)).toContain(
      "value={clampDuelQuestionCount(questionCount, maxQuestions)}",
    );
    expect(input.slice(0, 600)).toContain(
      "setQuestionCount(clampDuelQuestionCount(Number(e.target.value), maxQuestions))",
    );
    // The submission cap itself is preserved as the backstop.
    expect(SOURCE).toContain(
      "const count = Math.max(1, Math.min(questionCount || 1, Math.max(1, maxQuestions)));",
    );
  });
});
