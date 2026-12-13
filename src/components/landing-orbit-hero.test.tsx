/**
 * LandingOrbitHero tests (renderToStaticMarkup, no jsdom in this repo).
 * The orbit is decorative: panels carry plausible Grade 10 study artifacts,
 * corners state only true things, and none of the source hero's fake social
 * proof or external imagery survives the adaptation.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingOrbitHero } from "./landing-orbit-hero";

describe("LandingOrbitHero", () => {
  const markup = renderToStaticMarkup(<LandingOrbitHero />);

  it("orbits study artifacts around a reviewer-sheet centre", () => {
    expect(markup).toContain("Science 10 reviewer");
    expect(markup).toContain("Science · Flashcard");
    expect(markup).toContain("AP 10 · Deck");
    expect(markup).toContain("Filipino · Cheat sheet");
    expect(markup).toContain("Math · Quiz");
    expect(markup).toContain("4-day streak");
  });

  it("states only true things in the corners", () => {
    expect(markup).toContain("Free forever");
    expect(markup).toContain("Works offline");
  });

  it("carries no fake social proof or external imagery", () => {
    expect(markup).not.toContain("Trusted by");
    expect(markup).not.toContain("creators");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain('src="http');
    expect(markup).not.toContain("data:image");
  });

  it("starts from the static composed angle for reduced motion", () => {
    expect(markup).toContain("rotateY(-16deg)");
    expect(markup).toContain("backface-visibility:hidden");
  });
});
