/**
 * Append-mode count guidance (CodeRabbit PR #127): the count is
 * capped at 2,000, but the help text still promised "No upper
 * limit" and the input had no maximum.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./generate.tsx", import.meta.url), "utf8");

describe("generate question-count limit", () => {
  it("states the 2,000-question limit instead of promising none", () => {
    expect(SOURCE).not.toContain("No upper limit");
    expect(SOURCE).toContain("up to 2,000 questions");
  });

  it("carries the matching input maximum", () => {
    const input = SOURCE.slice(SOURCE.indexOf('id="question-count"'));
    expect(input.slice(0, 300)).toContain("max={2000}");
  });
});
