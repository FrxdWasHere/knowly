import { describe, expect, it } from "vitest";
import { STEP_META, STEP_TIPS } from "./onboarding";

/**
 * 5.1 social onboarding order: profile first, then friends, then what you
 * study — the pitch and the library come after the people, and the flow
 * ends with one social action instead of an empty dashboard. Written
 * against the redesign; it must fail on the old 8-step order.
 */

describe("onboarding step order (5.1 social redesign)", () => {
  it("has 9 steps in the social-first order", () => {
    expect(STEP_META.map((s) => s.label)).toEqual([
      "Welcome",
      "Your profile",
      "Find friends",
      "Subjects & plan",
      "How it works",
      "What you get",
      "Look & feel",
      "Your library",
      "Your first move",
    ]);
  });

  it("leads with the profile, not the pitch", () => {
    expect(STEP_META[1].label).toBe("Your profile");
    expect(STEP_META[2].label).toBe("Find friends");
    expect(STEP_META[8].label).toBe("Your first move");
  });

  it("keeps the Look & feel step (Potato Mode lives there)", () => {
    expect(STEP_META[6].label).toBe("Look & feel");
  });

  it("keeps the library step before the final step", () => {
    expect(STEP_META[7].label).toBe("Your library");
  });

  it("has one tip per step, in the same order", () => {
    expect(STEP_TIPS).toHaveLength(STEP_META.length);
    expect(STEP_TIPS[1]).toContain("handle");
    expect(STEP_TIPS[2]).toContain("invite-only");
    expect(STEP_TIPS[8]).toContain("local-first");
  });

  it("no longer uses the old 8-step labels", () => {
    const labels = STEP_META.map((s) => s.label);
    expect(labels).not.toContain("About you");
    expect(labels).not.toContain("Study plan");
    expect(labels).not.toContain("Ready");
  });
});
