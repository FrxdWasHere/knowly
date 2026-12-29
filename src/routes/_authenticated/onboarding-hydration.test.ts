/**
 * Study-time selection vs hydration (CodeRabbit PR #127): resuming
 * onboarding at the subjects/plan step let a learner pick a study
 * time before hydration completed; hydration then replaced the
 * settings object and discarded the selection. The control is
 * disabled until hydration completes. Source-read, following the
 * route-test pattern in this repo (no jsdom).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./onboarding.tsx", import.meta.url), "utf8");

describe("onboarding study-time hydration guard", () => {
  it("disables the study-time chips until hydrated", () => {
    const studyTimes = SOURCE.slice(SOURCE.indexOf("STUDY_TIMES.map"));
    expect(studyTimes.slice(0, 600)).toContain("disabled={!hydrated}");
  });

  it("Chip forwards disabled to the button", () => {
    expect(SOURCE).toContain("disabled={disabled}");
  });
});
