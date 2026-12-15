import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("src/routes/index.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");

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

  it("keeps every subject reachable when marquee motion is off", () => {
    expect(source).toContain("landing-marquee-duplicate");
    for (const marker of [
      ".potato-mode .landing-marquee",
      ".reduce-motion .landing-marquee",
      ".potato-mode .landing-marquee-duplicate",
      ".reduce-motion .landing-marquee-duplicate",
    ]) {
      expect(styles).toContain(marker);
    }
    expect(styles).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.landing-marquee \{[^}]*flex-wrap: wrap/,
    );
  });

  it("gives the tinted privacy and Prompt Forge panels dark-mode text", () => {
    expect(source).toContain("bg-block-sky/30");
    expect(source).toContain("bg-block-pink/40");
    expect(source.match(/dark:text-foreground/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source.match(/dark:text-foreground\/75/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("qualifies the attachment and account-deletion assurances", () => {
    expect(source).toMatch(/older\s+uploads may still be reachable/);
    expect(source).toMatch(/the operator can do it on request/);
  });

  it("preserves functional hooks", () => {
    expect(source).toContain("InstallAppButton");
    expect(source).toContain("DashboardPreview onSecretTap={tapPreviewControl}");
    expect(source).toContain("resolveLandingRedirect");
    expect(source).toContain("CONTACT_ISSUES_URL");
  });
});
