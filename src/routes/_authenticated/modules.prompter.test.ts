/**
 * Empty estimated-minutes field in the Module Prompter (CodeRabbit
 * PR #127): Number("") is 0, which clamped to 1 instead of the
 * 15-minute default Module Forge already used. The prompter now
 * shares `parseEstimatedMinutes` (forge-base) at both the prompt
 * build and the field blur, so a cleared field means 15 everywhere.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseEstimatedMinutes } from "@/lib/forge-base";

const SOURCE = readFileSync(new URL("./modules.prompter.tsx", import.meta.url), "utf8");

describe("Module Prompter estimated minutes", () => {
  it("empty minutes resolve to the 15-minute default", () => {
    expect(parseEstimatedMinutes("")).toBe(15);
    expect(parseEstimatedMinutes("   ")).toBe(15);
    expect(parseEstimatedMinutes("1")).toBe(1);
  });

  it("uses parseEstimatedMinutes for the prompt and on blur, never Number(minutes)", () => {
    expect(SOURCE).toContain("minutes: String(parseEstimatedMinutes(minutes))");
    expect(SOURCE).toContain("setMinutes(String(parseEstimatedMinutes(e.target.value)))");
    expect(SOURCE).not.toContain("Number(minutes)");
    expect(SOURCE).not.toContain("clampForgeNumber(Number(e.target.value)");
  });
});
