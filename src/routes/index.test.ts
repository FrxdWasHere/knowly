import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("src/routes/index.tsx", "utf8");

describe("landing page", () => {
  it("keeps the eleven-section structure with Knowly content", () => {
    for (const marker of [
      "A study app",
      "Reviewers for the subjects you actually take",
      "Put your whole study life in one place",
      "You are studying, but the needle is not moving",
      "Made for term reviewers, not demos",
      "For every kind of studier",
      "Your study life stays yours",
      "Learn more about studying with Knowly",
      "Bring your own AI, keep your material",
      "Frequently asked questions about Knowly",
    ]) {
      expect(source).toContain(marker);
    }
  });

  it("carries no borrowed branding, testimonials, or remote imagery", () => {
    expect(source.toLowerCase()).not.toContain("jasper");
    expect(source).not.toMatch(/src=["']https?:\/\//);
    expect(source).not.toMatch(/assets\.21st\.dev/);
  });

  it("bundles licensed photos locally with alt text", () => {
    expect(source).toContain("@/assets/landing/hero-classmates.webp");
    expect(source).toContain("Three classmates studying together");
  });

  it("preserves functional hooks", () => {
    expect(source).toContain("InstallAppButton");
    expect(source).toContain("DashboardPreview onSecretTap={tapPreviewControl}");
    expect(source).toContain("resolveLandingRedirect");
    expect(source).toContain("CONTACT_ISSUES_URL");
  });
});
