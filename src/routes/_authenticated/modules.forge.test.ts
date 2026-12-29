/**
 * Empty estimated-minutes field (CodeRabbit PR #127): Number("")
 * is 0, which clamped to 1 instead of the 15-minute default.
 */
import { describe, expect, it } from "vitest";
import { parseEstimatedMinutes } from "./modules.forge";

describe("parseEstimatedMinutes", () => {
  it("preserves the 15-minute default when the field is empty", () => {
    expect(parseEstimatedMinutes("")).toBe(15);
    expect(parseEstimatedMinutes("   ")).toBe(15);
  });

  it("keeps an explicit value, including 1", () => {
    expect(parseEstimatedMinutes("1")).toBe(1);
    expect(parseEstimatedMinutes("45")).toBe(45);
  });

  it("still clamps out-of-range values", () => {
    expect(parseEstimatedMinutes("0")).toBe(1);
    expect(parseEstimatedMinutes("9999")).toBe(600);
    expect(parseEstimatedMinutes("abc")).toBe(15);
  });
});
