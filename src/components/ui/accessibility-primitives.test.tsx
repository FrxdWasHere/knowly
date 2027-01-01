/**
 * Accessibility implementer guards (initiative 29 Dec 2026, audits
 * qa/accessibility + 07): Field describedby integrity, checkbox
 * target size, skip link, math keypad tab stop, reduced-motion
 * anti-flicker rules, colourblind success contrast. Static markup /
 * source only (no jsdom, no screen reader) — rendered AT behaviour
 * remains a manual merge gate.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Field } from "./field";
import { Checkbox } from "./checkbox";
import { Input } from "./input";
import { SkipLink } from "@/components/skip-link";
import { MathKeypad } from "@/components/math/math-text";

const CSS = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

describe("Field aria wiring", () => {
  it("keeps hint rendered (and referenced) alongside an error", () => {
    const html = renderToStaticMarkup(
      <Field label="Email" hint="We never share it" error="That email looks incomplete">
        {(props) => <Input {...props} type="email" />}
      </Field>,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("That email looks incomplete");
    expect(html).toContain("We never share it");
    // Every id in aria-describedby must exist in the markup.
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1] ?? "";
    expect(describedBy.split(" ").length).toBe(2);
    for (const id of describedBy.split(" ")) expect(html).toContain(`id="${id}"`);
  });

  it("label is programmatically associated with the control", () => {
    const html = renderToStaticMarkup(
      <Field label="Title">{(props) => <Input {...props} />}</Field>,
    );
    const forId = html.match(/<label[^>]*for="([^"]+)"/)?.[1];
    expect(forId).toBeTruthy();
    expect(html).toContain(`id="${forId}"`);
    expect(html).not.toContain("aria-invalid");
  });
});

describe("shared primitive targets + names", () => {
  it("checkbox hit area is at least 24px (size-6, WCAG 2.5.8)", () => {
    const html = renderToStaticMarkup(<Checkbox aria-label="Done" />);
    expect(html).toContain("size-6");
    expect(html).not.toContain("size-5");
  });

  it("skip link targets main-content and is focus-revealed", () => {
    const html = renderToStaticMarkup(<SkipLink />);
    expect(html).toContain('href="#main-content"');
    expect(html).toContain("Skip to main content");
    expect(html).toContain("focus:not-sr-only");
  });

  it("math keypad is exactly one tab stop (roving tabindex)", () => {
    const html = renderToStaticMarkup(
      <MathKeypad target={{ current: null }} onValue={() => undefined} />,
    );
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect((html.match(/tabindex="-1"/g) ?? []).length).toBeGreaterThan(1);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Math symbols"');
  });
});

describe("reduced motion cannot flicker (audit A4)", () => {
  it("both .reduce-motion and the OS media query cap iterations and delays", () => {
    const blocks = CSS.match(
      /(?:\.reduce-motion \*|@media \(prefers-reduced-motion: reduce\) \{\s*\*)[^{]*\{[^}]*\}/g,
    );
    const full = (blocks ?? []).filter((b) => b.includes("animation-duration"));
    expect(full.length).toBeGreaterThanOrEqual(2);
    for (const block of full) {
      expect(block).toContain("animation-iteration-count: 1 !important");
      expect(block).toContain("animation-delay: 0ms !important");
      expect(block).toContain("transition-delay: 0ms !important");
      expect(block).toContain("scroll-behavior: auto !important");
    }
  });
});

/** OKLCH -> WCAG contrast ratio (sRGB-clamped), as in audit 07 §5. */
function luminance([l, c, h]: [number, number, number]): number {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ];
  const rgb = [
    4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
    -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
    -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
  ].map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function token(block: string, name: string): [number, number, number] {
  const m = block.match(new RegExp(`${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`));
  if (!m) throw new Error(`token ${name} not found`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function ratio(x: [number, number, number], y: [number, number, number]): number {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

describe("colourblind success contrast (audit A5 regression guard)", () => {
  it("light and dark colourblind --success clear AA 4.5:1 on background", () => {
    const lightBg = token(CSS.slice(0, CSS.indexOf("\n.dark {")), "--background");
    const darkBlock = CSS.slice(CSS.indexOf("\n.dark {"), CSS.indexOf("\n.colorblind {"));
    const darkBg = token(darkBlock, "--background");
    const cb = CSS.slice(CSS.indexOf("\n.colorblind {"), CSS.indexOf("\n.dark.colorblind {"));
    const cbDark = CSS.slice(CSS.indexOf("\n.dark.colorblind {"));
    expect(ratio(token(cb, "--success"), lightBg)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token(cbDark, "--success"), darkBg)).toBeGreaterThanOrEqual(4.5);
  });
});
