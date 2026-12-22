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

  it("is a 44px target in the slim landing header", () => {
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

describe("landing signed-in redirect (Fred, 22 Dec 2026)", () => {
  it("wires the cloud-failed state into the landing redirect", () => {
    expect(SOURCE).toContain('cloudFailed: cloudStatus === "error"');
    expect(SOURCE).toContain("resolveLandingRedirect({");
  });

  it("shows an opening splash, not the marketing page, while a signed-in destination is undecided", () => {
    expect(SOURCE).toContain("if (signedIn || (authLoading && storedAuthHint))");
    expect(SOURCE).toContain("Opening your workspace…");
    // The live region wraps only the non-interactive status block; the
    // escape link is a sibling, and nothing is left permanently aria-busy.
    expect(SOURCE).toContain('<div role="status" className="flex flex-col items-center gap-5">');
    expect(SOURCE).not.toContain('aria-busy="true"');
    // Escape hatch to the page that owns retry / continue-offline.
    expect(SOURCE).toContain("Taking a while? Go to sign-in");
    // Spinner respects reduced motion / Potato calm state.
    expect(SOURCE).toContain("motion-safe:animate-spin");
    // Stored-session/demo hint prevents a marketing flash while auth
    // restoration resolves; signed-out visitors get no splash.
    expect(SOURCE).toContain("hasStoredAuthHint(Object.keys(window.localStorage))");
    expect(SOURCE).toContain("isDemoSessionStored()");
  });

  it("keeps the signed-out Potato Mode toggle reachable on the landing page", () => {
    // The splash only replaces the page for signed-in visitors; the
    // header toggle below stays for everyone else.
    expect(SOURCE).toContain("aria-pressed={potatoMode}");
  });
});

describe("landing naming", () => {
  it("never calls the feature Study Forge", () => {
    expect(SOURCE).not.toContain("Study Forge");
    expect(SOURCE).toContain("Prompt Forge");
  });
});

describe("landing CodeRabbit round (PR #79)", () => {
  it("restores reveal observation when OS reduced motion changes", () => {
    expect(SOURCE).toContain('motionQuery.addEventListener("change", syncReveals)');
    expect(SOURCE).toContain('motionQuery.removeEventListener("change", syncReveals)');
    // Stopping observation removes the hiding class so no section can be
    // stranded transparent when the OS preference flips back.
    expect(SOURCE).toContain('reveals.forEach((el) => el.classList.remove("kx-reveal"))');
  });

  it("stops and resumes the tagline rotation as OS reduced motion changes", () => {
    const rotating = SOURCE.slice(
      SOURCE.indexOf("function RotatingLine"),
      SOURCE.indexOf("/** Hero flashcard"),
    );
    // The interval follows live preference changes in both directions,
    // gated by the app's own calm state, and cleanup removes both the
    // listener and any running interval.
    expect(rotating).toContain('query.addEventListener("change", syncRotation)');
    expect(rotating).toContain('query.removeEventListener("change", syncRotation)');
    expect(rotating).toContain("if (calm || query.matches) return;");
    expect(rotating).toContain("window.clearInterval(timer);");
  });

  it("checks OS reduced motion before smooth-scrolling back to top", () => {
    const handler = SOURCE.slice(SOURCE.indexOf('aria-label="Back to top"'));
    expect(handler.slice(0, 500)).toContain(
      'calmTexture || window.matchMedia("(prefers-reduced-motion: reduce)").matches',
    );
  });

  it("gives feature tabs arrow-key navigation, roving tabIndex and a tabpanel", () => {
    // Astryx TabList owns roving-tabindex Arrow/Home/End navigation;
    // the landing wires it to the feature panel.
    expect(SOURCE).toContain('from "@astryxdesign/core/TabList"');
    expect(SOURCE).toContain("<TabList");
    expect(SOURCE).toContain('panelId="feature-panel"');
    expect(SOURCE).toContain('role="tabpanel"');
    expect(SOURCE).toContain('id="feature-panel"');
  });

  it("links the Prompt Forge directory entry to its own section", () => {
    expect(SOURCE).toContain('<section id="prompt-forge"');
    expect(SOURCE).toContain(
      '["Prompt Forge", "Bring your own AI; Knowly checks the result.", "#prompt-forge"]',
    );
    expect(SOURCE).not.toContain(
      '["Prompt Forge", "Bring your own AI; Knowly checks the result.", "#privacy"]',
    );
  });
});
