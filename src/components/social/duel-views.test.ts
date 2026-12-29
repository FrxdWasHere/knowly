/**
 * Duel question cap (CodeRabbit PR #127 #25): the challenge picker
 * must cap at 200 questions — label, count and input maximum — so an
 * oversized duel is never offered (or its snapshot published), even
 * on a deck with far more questions. `createDuel` enforces the same
 * cap in the data layer (see duels.test.ts).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
});
