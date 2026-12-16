import { describe, expect, it } from "vitest";
import {
  alphaCssColor,
  collectThemeScopes,
  buildComboRawMaps,
  formatOklabColor,
  formatOklabColorLegacy,
  mixCssColors,
  mixOklab,
  parseCssColor,
  resolveMixCallPerCombo,
  resolveThemeColorMix,
} from "./chromium109-color-mix";

// Expected values below were computed with an independent Python reference
// implementation of the same Oklab math and the CSS Color 4 gamut mapping
// algorithm — not with this module — so the tests pin the module to the
// spec, not to itself. In-gamut values also match Lightning CSS's hex
// output for the same inputs (verified against the legacy build).

describe("parseCssColor / formatOklabColor", () => {
  it("converts oklch theme variables to the same hex Lightning CSS emits", () => {
    expect(formatOklabColor(parseCssColor("oklch(0.53 0.188 25)")!)).toBe("#c1282e");
    expect(formatOklabColor(parseCssColor("oklch(0.68 0.12 27)")!)).toBe("#d8796f");
    expect(formatOklabColor(parseCssColor("oklch(0.205 0.014 70)")!)).toBe("#1b1610");
    expect(formatOklabColor(parseCssColor("oklch(0.982 0.008 85)")!)).toBe("#fcf9f3");
    expect(formatOklabColor(parseCssColor("oklch(0.7 0.12 163.2)")!)).toBe("#49b689");
    expect(formatOklabColor(parseCssColor("oklch(0.76 0.1 210)")!)).toBe("#59c2d4");
    expect(formatOklabColor(parseCssColor("oklch(0.5 0.19 270)")!)).toBe("#3c53cd");
  });

  it("gamut-maps out-of-gamut oklch the way a browser does (CSS Color 4)", () => {
    // Tailwind's amber-500 and the dark colourblind destructive are outside
    // sRGB; a naive clamp gives #fe9a00 / #7799ff, the spec algorithm gives
    // these instead.
    expect(formatOklabColor(parseCssColor("oklch(0.769 0.188 70.08)")!)).toBe("#fd9a00");
    expect(formatOklabColor(parseCssColor("oklch(0.72 0.19 270)")!)).toBe("#7c9cff");
    expect(formatOklabColor(parseCssColor("oklch(0.55 0.12 75)")!)).toBe("#9a6500");
    expect(formatOklabColor(parseCssColor("oklch(0.5 0.115 163.2)")!)).toBe("#007750");
    expect(formatOklabColor(parseCssColor("oklch(0.623 0.214 259.815)")!)).toBe("#2b7fff");
  });

  it("parses hex, rgb() and transparent", () => {
    expect(formatOklabColor(parseCssColor("#c1282e")!)).toBe("#c1282e");
    expect(formatOklabColor(parseCssColor("#fff")!)).toBe("#ffffff");
    expect(formatOklabColor(parseCssColor("rgb(193 40 46)")!)).toBe("#c1282e");
    expect(formatOklabColor(parseCssColor("rgb(193, 40, 46)")!)).toBe("#c1282e");
    expect(formatOklabColor(parseCssColor("transparent")!)).toBe("rgb(0 0 0 / 0%)");
    expect(parseCssColor("lab(50% 20 30)")).not.toBeNull();
  });
});

describe("mixOklab", () => {
  it("mixes in srgb", () => {
    const red = parseCssColor("#ff0000")!;
    const white = parseCssColor("#ffffff")!;
    expect(formatOklabColor(mixOklab("srgb", red, 0.5, white))).toBe("#ff8080");
  });

  it("mixing with transparent keeps the colour and scales its alpha", () => {
    const primary = parseCssColor("#c1282e")!;
    const transparent = parseCssColor("transparent")!;
    expect(formatOklabColor(mixOklab("oklab", primary, 0.1, transparent))).toBe(
      "rgb(193 40 46 / 10%)",
    );
    expect(formatOklabColor(mixOklab("oklab", primary, 0.35, transparent))).toBe(
      "rgb(193 40 46 / 35%)",
    );
  });

  it("mixes the contrast-high muted-foreground the same in both themes", () => {
    const fgLight = parseCssColor("#1b1610")!;
    const bgLight = parseCssColor("#fcf9f3")!;
    expect(formatOklabColor(mixOklab("oklab", fgLight, 0.88, bgLight))).toBe("#312c26");
    const fgDark = parseCssColor("#e7e4de")!;
    const bgDark = parseCssColor("#151310")!;
    expect(formatOklabColor(mixOklab("oklab", fgDark, 0.88, bgDark))).toBe("#cac7c2");
  });
});

const THEME_CSS = [
  ":root{--background:oklch(0.982 0.008 85);--foreground:oklch(0.205 0.014 70);--primary:oklch(0.53 0.188 25);--success:oklch(0.5 0.115 163.2);--destructive:oklch(0.527 0.188 24.9);--muted-foreground:oklch(0.445 0.018 72)}",
  ":root,:host{--color-amber-500:oklch(76.9% .188 70.08);--color-black:#000;--color-primary:var(--primary);--color-success:var(--success)}",
  ".dark{--background:oklch(0.188 0.007 75);--foreground:oklch(0.92 0.009 85);--primary:oklch(0.68 0.12 27);--success:oklch(0.7 0.12 163.2);--destructive:oklch(0.66 0.15 24.9);--muted-foreground:oklch(0.72 0.01 82)}",
  ".colorblind{--success:oklch(0.76 0.1 210);--destructive:oklch(0.5 0.19 270)}",
  ".dark.colorblind{--success:oklch(0.76 0.1 210);--destructive:oklch(0.72 0.19 270)}",
  ".contrast-high{--border:var(--foreground);--input:var(--foreground);--muted-foreground:var(--foreground)}",
  "@supports (color:color-mix(in lab, red, red)){.contrast-high{--muted-foreground:color-mix(in oklab, var(--foreground) 88%, var(--background))}}",
].join("\n");

describe("collectThemeScopes / buildComboRawMaps", () => {
  it("collects all five scopes, including :root,:host", () => {
    const scopes = collectThemeScopes(THEME_CSS);
    const selectors = scopes.rules.map((r) => r.selector);
    expect(selectors).toContain(":root");
    expect(selectors).toContain(".dark");
    expect(selectors).toContain(".colorblind");
    expect(selectors).toContain(".dark.colorblind");
    expect(selectors).toContain(".contrast-high");
  });

  it("takes the @supports copy of a variable over its fallback copy", () => {
    // .contrast-high defines --muted-foreground twice: var(--foreground)
    // outside @supports (the fallback) and the real color-mix inside it.
    // The real value must win, or dark+contrast-high resolves wrong.
    const scopes = collectThemeScopes(THEME_CSS);
    const maps = buildComboRawMaps(scopes);
    const darkCh = maps.get("dark+contrast-high")!;
    expect(darkCh.get("--muted-foreground")).toContain("color-mix(");
  });

  it("models colourblind-inherits-from-dark", () => {
    const scopes = collectThemeScopes(THEME_CSS);
    const maps = buildComboRawMaps(scopes);
    // .dark.colorblind redefines only --success/--destructive; --primary
    // falls back to the .dark value.
    expect(maps.get("dark+colorblind")!.get("--primary")).toBe("oklch(0.68 0.12 27)");
    expect(maps.get("dark+colorblind")!.get("--success")).toBe("oklch(0.76 0.1 210)");
    expect(maps.get("dark+colorblind")!.get("--destructive")).toBe("oklch(0.72 0.19 270)");
    // Light colourblind keeps the light primary.
    expect(maps.get("colorblind")!.get("--primary")).toBe("oklch(0.53 0.188 25)");
    expect(maps.get("colorblind")!.get("--success")).toBe("oklch(0.76 0.1 210)");
  });
});

describe("mixCssColors / alphaCssColor / formatOklabColorLegacy", () => {
  it("mixes in oklab to 109-safe CSS (cover gradients, accent ink)", () => {
    // Same maths as color-mix(in oklab, …): the expected values were
    // cross-checked against an independent Python Oklab implementation.
    expect(mixCssColors("#c1282e", 10, "#fcf9f3", "oklab")).toBe("#f9e6de");
    expect(mixCssColors("#3b5bdb", 78, "#171c26", "oklab")).toBe("#324db0");
    expect(mixCssColors("#3b82f6", 10, "#ffffff", "oklab")).toBe("#ebf3ff");
  });

  it("normalises percentages that sum past 100, per spec", () => {
    // color-mix(in oklab, X 78%, #ffffff 24%) scales to 78/102 + 24/102.
    const scaled = mixCssColors("#3b5bdb", 78, "#ffffff", "oklab", 24);
    const direct = mixCssColors("#3b5bdb", (78 / 102) * 100, "#ffffff", "oklab");
    expect(scaled).toBe(direct);
    expect(scaled).not.toBe(mixCssColors("#3b5bdb", 78, "#ffffff", "oklab"));
  });

  it("returns null for var() and currentcolor so callers can fall back", () => {
    expect(mixCssColors("var(--exam-accent)", 50, "#ffffff", "oklab")).toBeNull();
    expect(mixCssColors("#3b5bdb", 50, "currentcolor", "oklab")).toBeNull();
    expect(alphaCssColor("var(--exam-accent)", 10)).toBeNull();
    expect(alphaCssColor("oklch(0.5 0.1 200)", 10)).toBeNull();
  });

  it("alphaCssColor is channel-exact for hex and rgb()", () => {
    expect(alphaCssColor("#3b82f6", 10)).toBe("rgba(59, 130, 246, 0.1)");
    expect(alphaCssColor("#10b981", 10)).toBe("rgba(16, 185, 129, 0.1)");
    expect(alphaCssColor("#fff", 50)).toBe("rgba(255, 255, 255, 0.5)");
    expect(alphaCssColor("rgb(59, 130, 246)", 53)).toBe("rgba(59, 130, 246, 0.53)");
    expect(alphaCssColor("rgba(59, 130, 246, 0.5)", 50)).toBe("rgba(59, 130, 246, 0.25)");
  });

  it("formatOklabColorLegacy emits hex opaque and comma rgba otherwise", () => {
    expect(formatOklabColorLegacy(parseCssColor("#c1282e")!)).toBe("#c1282e");
    expect(
      formatOklabColorLegacy(
        mixOklab("oklab", parseCssColor("#c1282e")!, 0.1, parseCssColor("transparent")!),
      ),
    ).toBe("rgba(193, 40, 46, 0.1)");
    // No space-separated rgb() — that syntax needs Chrome 111.
    expect(formatOklabColorLegacy(parseCssColor("oklch(0.55 0.17 265 / 0.35)")!)).toBe(
      "rgba(63, 105, 211, 0.35)",
    );
  });
});

describe("resolveMixCallPerCombo", () => {
  const comboMaps = buildComboRawMaps(collectThemeScopes(THEME_CSS));

  it("resolves a primary tint once per scope", () => {
    const res = resolveMixCallPerCombo(
      "color-mix(in oklab, var(--primary) 10%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(193 40 46 / 10%)");
    expect(formatOklabColor(res.values.get("dark")!)).toBe("rgb(216 121 111 / 10%)");
    // Colourblind does not redefine --primary, so it matches the base theme.
    expect(formatOklabColor(res.values.get("colorblind")!)).toBe("rgb(193 40 46 / 10%)");
    expect(formatOklabColor(res.values.get("dark+colorblind")!)).toBe("rgb(216 121 111 / 10%)");
  });

  it("resolves a success tint per colourblind scope", () => {
    const res = resolveMixCallPerCombo(
      "color-mix(in oklab, var(--success) 50%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(0 119 80 / 50%)");
    expect(formatOklabColor(res.values.get("dark")!)).toBe("rgb(73 182 137 / 50%)");
    expect(formatOklabColor(res.values.get("colorblind")!)).toBe("rgb(89 194 212 / 50%)");
    expect(formatOklabColor(res.values.get("dark+colorblind")!)).toBe("rgb(89 194 212 / 50%)");
  });

  it("resolves a destructive tint with the out-of-gamut dark colourblind value", () => {
    const res = resolveMixCallPerCombo(
      "color-mix(in oklab, var(--destructive) 50%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(192 39 45 / 50%)");
    expect(formatOklabColor(res.values.get("dark")!)).toBe("rgb(223 104 98 / 50%)");
    expect(formatOklabColor(res.values.get("colorblind")!)).toBe("rgb(60 83 205 / 50%)");
    expect(formatOklabColor(res.values.get("dark+colorblind")!)).toBe("rgb(124 156 255 / 50%)");
  });

  it("resolves a mix over a variable that is itself a color-mix", () => {
    // --muted-foreground in .contrast-high is a mix of --foreground 88%
    // over --background; a mix over it must use the contrast-high value.
    const res = resolveMixCallPerCombo(
      "color-mix(in oklab, var(--muted-foreground) 50%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(90 82 73 / 50%)");
    expect(formatOklabColor(res.values.get("contrast-high")!)).toBe("rgb(50 44 38 / 50%)");
    expect(formatOklabColor(res.values.get("dark+contrast-high")!)).toBe("rgb(203 200 194 / 50%)");
  });

  it("follows single-hop var() chains such as --color-primary", () => {
    const res = resolveMixCallPerCombo(
      "color-mix(in oklab, var(--color-primary) 10%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(193 40 46 / 10%)");
    expect(formatOklabColor(res.values.get("dark")!)).toBe("rgb(216 121 111 / 10%)");
  });

  it("resolves nested color-mix() calls", () => {
    const res = resolveMixCallPerCombo(
      "color-mix(in srgb, color-mix(in oklab, var(--primary) 50%, var(--background)) 50%, transparent)",
      comboMaps,
    );
    expect("values" in res).toBe(true);
    if (!("values" in res)) return;
    expect(formatOklabColor(res.values.get("light")!)).toBe("rgb(231 152 143 / 50%)");
  });

  it("leaves runtime variables, currentcolor and unknown spaces alone", () => {
    expect(
      resolveMixCallPerCombo("color-mix(in oklab, var(--exam-accent) 50%, transparent)", comboMaps),
    ).toMatchObject({ reason: expect.stringContaining("--exam-accent") });
    expect(
      resolveMixCallPerCombo("color-mix(in oklab, currentcolor 50%, transparent)", comboMaps),
    ).toMatchObject({ reason: expect.stringContaining("currentcolor") });
    expect(
      resolveMixCallPerCombo("color-mix(in oklch, var(--primary) 50%, transparent)", comboMaps),
    ).toMatchObject({ reason: expect.stringContaining("unsupported") });
  });
});

describe("resolveThemeColorMix", () => {
  const css = [
    THEME_CSS,
    ".bg-primary\\/10{background-color:var(--primary)}",
    "@supports (color:color-mix(in lab, red, red)){.bg-primary\\/10{background-color:color-mix(in oklab, var(--color-primary) 10%, transparent)}}",
    "@supports (color:color-mix(in lab, red, red)){::selection{background:color-mix(in oklab, var(--primary) 35%, transparent)}}",
    "@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in oklab, var(--primary) 50%, transparent)}50%{box-shadow:0 0 0 6px color-mix(in oklab, var(--primary) 0%, transparent)}}",
    ".exam{border-color:color-mix(in oklab, var(--exam-accent) 50%, transparent)}",
    ".ph{color:color-mix(in oklab, currentcolor 50%, transparent)}",
  ].join("\n");

  it("hoists each call once per scope and leaves the rest untouched", () => {
    const res = resolveThemeColorMix(css);
    expect(res.resolved).toBe(5);
    expect(res.distinctResolved).toBe(5);
    expect(res.left).toBe(2);
    expect(res.featureQueries).toBe(3);
    expect(res.css).not.toContain("color-mix(in oklab, var(--color-primary)");
    expect(res.css).not.toContain("color-mix(in oklab, var(--primary)");
    expect(res.css).toContain("color-mix(in oklab, var(--exam-accent) 50%, transparent)");
    expect(res.css).toContain("color-mix(in oklab, currentcolor 50%, transparent)");
    // The @supports feature-query conditions pass through.
    expect(res.css).not.toContain("@supports (color:color-mix(in lab, red, red)){.bg-primary");
    expect(res.css).toContain(".bg-primary\\/10{background-color:var(--mix-");
    // Keyframe mixes are hoisted too (Chromium 109 drops the raw call).
    expect(res.css).toMatch(/@keyframes pulse\{0%\{box-shadow:0 0 0 0 var\(--mix-\d+\)/);
    expect(res.unresolved.map((u) => u.reason)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("--exam-accent"),
        expect.stringContaining("currentcolor"),
      ]),
    );
  });

  it("parses CIE Lab theme values and unwraps resolved @supports tints", () => {
    const res = resolveThemeColorMix(
      ":root{--primary:lab(43.5704% 59.542 37.4006)}.bg-primary\\/10{background-color:var(--primary)}@supports (color:color-mix(in lab, red, red)){.bg-primary\\/10{background-color:color-mix(in oklab, var(--primary) 10%, transparent)}}",
    );
    expect(res.resolved).toBe(1);
    expect(res.css).not.toContain("@supports");
    expect(res.css).toContain("rgb(193 40 46 / 10%)");
  });

  it("emits only the scope rules a variable needs", () => {
    const res = resolveThemeColorMix(
      `${THEME_CSS}\n.a{color:color-mix(in oklab, var(--color-amber-500) 40%, transparent)}`,
    );
    // --color-amber-500 is identical in every scope, so one :root rule.
    // (--mix-1 is the contrast-high mix inside THEME_CSS; this tint is --mix-2.)
    const rootRules = res.css.match(/:root\{--mix-2:[^}]*\}/g) ?? [];
    expect(rootRules).toHaveLength(1);
    expect(res.css).toContain(":root{--mix-2:rgb(253 154 0 / 40%)}");
    expect(res.css).not.toContain(".dark{--mix-2:");
    expect(res.css).not.toContain(".colorblind{--mix-2:");
  });

  it("emits dark and colourblind rules for a success tint", () => {
    const res = resolveThemeColorMix(
      `${THEME_CSS}\n.a{color:color-mix(in oklab, var(--success) 50%, transparent)}`,
    );
    expect(res.css).toContain(":root{--mix-2:rgb(0 119 80 / 50%)}");
    expect(res.css).toContain(".dark{--mix-2:rgb(73 182 137 / 50%)}");
    expect(res.css).toContain(".colorblind{--mix-2:rgb(89 194 212 / 50%)}");
    // No .dark.colorblind rule: its value equals the .colorblind value,
    // and the .colorblind rule already covers dark+colorblind elements.
    expect(res.css).not.toContain(".dark.colorblind{--mix-2:");
    // Contrast-high does not touch --success, so no such rule.
    expect(res.css).not.toContain(".contrast-high{--mix-2:");
  });

  it("leaves CSS without color-mix() byte-identical", () => {
    const plain = ":root{--primary:#c1282e}.a{color:var(--primary)}";
    expect(resolveThemeColorMix(plain).css).toBe(plain);
  });

  it("never hoists mixes under paper/document token pins (PR #78)", () => {
    // The scoped overrides in styles.css re-derive opacity utilities from
    // the pinned light-paper/document tokens. Hoisting those mixes into
    // app-scope --mix-* variables resolved them against the app theme
    // instead — dark fills on light paper in a dark app. The identical
    // call outside the scope (the plain utility) still hoists.
    const mix = "color-mix(in srgb, var(--primary) 10%, transparent)";
    const scopedCss = [
      THEME_CSS,
      // An escaped quote in an earlier selector must not open a phantom
      // string that swallows the scoped rules after it (the real built
      // CSS has one, from an arbitrary-content utility).
      ".content-\\[\\'\\\\\\]\\:after{content:''}",
      `.bg-primary\\/10{background-color:${mix}}`,
      `.paper-skin .bg-primary\\/10,.cheat-sheet .bg-primary\\/10,.light-sheet .bg-primary\\/10,.document-reading .bg-primary\\/10,.document-markdown .bg-primary\\/10{background-color:var(--primary);background-color:${mix}}`,
      `@media print{.paper-skin .text-foreground\\/70{color:color-mix(in srgb, var(--foreground) 70%, transparent)}}`,
      `.document-reading .hover\\:ring-primary\\/60:hover{--tw-ring-color:color-mix(in srgb, var(--primary) 60%, transparent)}`,
    ].join("\n");
    const res = resolveThemeColorMix(scopedCss);
    // Global utility hoisted (light + dark values), scoped ones untouched.
    expect(res.css).toContain(".bg-primary\\/10{background-color:var(--mix-");
    expect(res.css).toContain(
      `.paper-skin .bg-primary\\/10,.cheat-sheet .bg-primary\\/10,.light-sheet .bg-primary\\/10,.document-reading .bg-primary\\/10,.document-markdown .bg-primary\\/10{background-color:var(--primary);background-color:${mix}}`,
    );
    expect(res.css).toContain(
      ".paper-skin .text-foreground\\/70{color:color-mix(in srgb, var(--foreground) 70%, transparent)}",
    );
    expect(res.css).toContain(
      "--tw-ring-color:color-mix(in srgb, var(--primary) 60%, transparent)",
    );
    expect(res.unresolved.map((u) => u.reason)).toEqual(
      expect.arrayContaining([expect.stringContaining("local token scope")]),
    );
    // A similarly-named class is not a paper scope.
    const lookalike = resolveThemeColorMix(`${THEME_CSS}\n.paper-skinny .a{color:${mix}}`);
    expect(lookalike.css).toContain(".paper-skinny .a{color:var(--mix-");
  });

  it("keeps @supports-wrapped scoped ring mixes wrapped and unhoisted (CodeRabbit, PR #78)", () => {
    // --tw-ring-color is a custom property: Chromium 109 does not drop
    // an unsupported color-mix assigned to it, so the scoped ring mix
    // sits in @supports with a solid fallback outside. The resolver
    // must neither hoist the mix to an app-scope variable nor unwrap
    // the @supports block (unwrapping would re-poison the ring on 109).
    const ringCss = [
      THEME_CSS,
      ".paper-skin .ring-primary\\/30{--tw-ring-color:var(--primary)}",
      "@supports (color:color-mix(in srgb, red, blue)){.paper-skin .ring-primary\\/30{--tw-ring-color:color-mix(in srgb, var(--primary) 30%, transparent)}}",
    ].join("\n");
    const res = resolveThemeColorMix(ringCss);
    expect(res.css).toContain(
      "@supports (color:color-mix(in srgb, red, blue)){.paper-skin .ring-primary\\/30{--tw-ring-color:color-mix(in srgb, var(--primary) 30%, transparent)}}",
    );
    expect(res.css).toContain(".paper-skin .ring-primary\\/30{--tw-ring-color:var(--primary)}");
    expect(res.unresolved.map((u) => u.reason)).toEqual(
      expect.arrayContaining([expect.stringContaining("local token scope")]),
    );
  });
});
