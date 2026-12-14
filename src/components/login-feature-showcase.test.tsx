/**
 * LoginFeatureShowcase tests (renderToStaticMarkup, no jsdom in this repo).
 * The showcase is a manual click-through of real Knowly artifacts: six
 * cards, labelled controls, a mono counter, a polite live region, and only
 * true trust claims. Nothing from the supplied base component's fake auth
 * or social proof survives.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LOGIN_FEATURE_CARDS,
  LoginFeatureShowcase,
  getShowcaseIndex,
} from "./login-feature-showcase";

describe("LoginFeatureShowcase", () => {
  const markup = renderToStaticMarkup(<LoginFeatureShowcase />);

  it("shows the six planned feature cards", () => {
    expect(LOGIN_FEATURE_CARDS.map((card) => card.title)).toEqual([
      "Daily Review",
      "Print your flashcards",
      "Reviewers that print beautifully",
      "Courses and modules",
      "Study with your class",
      "Prompt Forge",
    ]);
    expect(markup).toContain("12 due today");
    expect(markup).toContain("4 × A6 landscape");
    expect(markup).toContain("35 themes");
    expect(markup).toContain("Checkpoint quiz");
    expect(markup).toContain("Weekly league");
    expect(markup).toContain("Copy prompt");
  });

  it("exposes carousel semantics and labelled controls", () => {
    expect(markup).toContain('aria-roledescription="carousel"');
    expect(markup).toContain('aria-label="Knowly features"');
    expect(markup).toContain('aria-label="1 of 6: Daily Review"');
    expect(markup).toContain('aria-label="Show previous feature"');
    expect(markup).toContain('aria-label="Show next feature"');
    expect(markup).toContain('aria-label="Show card 3 of 6: Reviewers that print beautifully"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("1 / 6");
  });

  it("hides inactive cards from assistive technology", () => {
    // Five inactive cards are aria-hidden; only the active card is exposed.
    expect(markup.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(5);
    expect(markup).toContain('aria-current="true"');
  });

  it("states only true things in the trust strip", () => {
    expect(markup).toContain("Free forever · Works offline · Your library stays yours");
  });

  it("carries no fake auth, testimonial, or uptime claim", () => {
    expect(markup).not.toContain("Google");
    expect(markup).not.toContain("GitHub");
    expect(markup).not.toContain("Apple");
    expect(markup).not.toContain("magic link");
    expect(markup).not.toContain("uptime");
    expect(markup).not.toContain("<img");
  });

  it("wraps prev/next navigation around the stack", () => {
    expect(getShowcaseIndex(0, -1, 6)).toBe(5);
    expect(getShowcaseIndex(5, 1, 6)).toBe(0);
    expect(getShowcaseIndex(2, 1, 6)).toBe(3);
    expect(getShowcaseIndex(2, -1, 6)).toBe(1);
  });
});
