/**
 * Bound Edition landing essentials guard.
 *
 * The landing needs the router plus auth/cloud/store providers to
 * render, so — like app-shell-a11y.test.ts — this guard reads the
 * source and pins the pieces that must not regress: the signed-out
 * Potato Mode toggle's pressed state and accessible name, the subject
 * marquee's static (calm / reduced-motion) fallback, the screenshot
 * slots' placeholder, and the absence of the retired "Study Forge"
 * name (Prompt Forge is the current feature name).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./index.tsx", import.meta.url), "utf8");

describe("landing Potato Mode toggle", () => {
  it("exposes its pressed state and a state-aware accessible name", () => {
    expect(SOURCE).toContain("aria-pressed={potatoMode}");
    expect(SOURCE).toContain('Potato Mode ${potatoMode ? "on" : "off"}');
    expect(SOURCE).toContain("updateSettings({ potatoMode: !potatoMode })");
  });

  it("is a full 44px target", () => {
    const toggle = SOURCE.slice(SOURCE.indexOf("aria-pressed={potatoMode}"));
    expect(toggle.slice(0, 900)).toContain("min-h-11");
  });
});

describe("landing subject marquee", () => {
  it("renders a static wrapped list when calm or reduced-motion", () => {
    expect(SOURCE).toContain("const still = calm || prefersReduced");
    expect(SOURCE).toContain('window.matchMedia("(prefers-reduced-motion: reduce)")');
    expect(SOURCE).toContain("{row(false, true)}");
    expect(SOURCE).toContain("flex flex-wrap items-center justify-center gap-3");
  });

  it("hides the duplicated loop copy from assistive tech", () => {
    expect(SOURCE).toContain("aria-hidden={hidden || undefined}");
    expect(SOURCE).toContain("{row(true)}");
  });
});

describe("landing screenshot slots", () => {
  it("keeps a styled placeholder until a real capture lands", () => {
    expect(SOURCE).toContain("dot-grid-soft absolute inset-0");
    expect(SOURCE).not.toContain("src/assets/landing/{file}");
    // The placeholder leaves the accessibility tree once the image shows.
    expect(SOURCE).toContain("aria-hidden={showImage || undefined}");
  });
});

describe("landing naming", () => {
  it("never calls the feature Study Forge", () => {
    expect(SOURCE).not.toContain("Study Forge");
    expect(SOURCE).toContain("Prompt Forge");
  });
});
