/**
 * Study-time selection vs hydration (CodeRabbit PR #127): resuming
 * onboarding at the subjects/plan step let a learner pick a study
 * time before hydration completed; hydration then replaced the
 * settings object and discarded the selection. The control is
 * disabled until hydration completes. Re-review: after a load
 * failure hydration completes on the empty fallback while autosave
 * stays paused, so the chip must stay disabled then too — a
 * selection would sit unsaved — and the learner is directed to
 * Snapshots recovery instead. Source-read, following the route-test
 * pattern in this repo (no jsdom).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./onboarding.tsx", import.meta.url), "utf8");

describe("onboarding study-time hydration guard", () => {
  it("disables the study-time chips until hydrated and after a load failure", () => {
    const studyTimes = SOURCE.slice(SOURCE.indexOf("STUDY_TIMES.map"));
    expect(studyTimes.slice(0, 1200)).toContain("disabled={!hydrated || loadFailed}");
    // loadFailed is read from the store, not assumed.
    expect(SOURCE).toContain("loadFailed,");
  });

  it("directs the learner to recovery when the load failed", () => {
    const studyTimes = SOURCE.slice(SOURCE.indexOf("STUDY_TIMES.map"));
    const notice = studyTimes.slice(0, 2600);
    expect(notice).toContain("{loadFailed && (");
    expect(notice).toContain("Your saved library couldn&apos;t be loaded.");
    expect(notice).toContain('navigate({ to: "/snapshots" })');
  });

  it("Chip forwards disabled to the button", () => {
    expect(SOURCE).toContain("disabled={disabled}");
  });
});
