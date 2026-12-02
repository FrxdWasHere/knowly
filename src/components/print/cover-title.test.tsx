/**
 * Cover/title text colour on module and course print.
 *
 * The cover title sits on the cover's own dark gradient in the default view,
 * so it must carry the cover design's ink (white on dark covers, dark on
 * light ones) — never the document ink the print stylesheets force onto
 * everything else. The course cover title once had no colour of its own at
 * all, relying on inheritance through ancestors the print rules recolour.
 */
import { describe, expect, it } from "vitest";

import { coverDesign, coverVars } from "./cover-designs";
import { printStylesheet } from "./course-paper";
import { modulePrintStylesheet } from "./module-paper";

const A4 = { width: 794, height: 1123 };

describe("coverDesign — the design's own ink decides the title colour", () => {
  it("dark covers carry light ink", () => {
    const classic = coverDesign("classic", "#3b5bdb");
    expect(classic.dark).toBe(true);
    expect(classic.ink).toBe("#ffffff");
    const terminal = coverDesign("terminal", "#3b5bdb");
    expect(terminal.dark).toBe(true);
    expect(terminal.ink).toBe("#c9ffdf");
  });

  it("light covers carry dark ink", () => {
    const lab = coverDesign("lab-report", "#3b5bdb");
    expect(lab.dark).toBe(false);
    expect(lab.ink).toBe("#1b2430");
    const manuscript = coverDesign("manuscript", "#3b5bdb");
    expect(manuscript.dark).toBe(false);
    expect(manuscript.ink).toBe("#3b2f1c");
  });

  it("coverVars paints the title with the design's ink", () => {
    const dark = coverDesign("classic", "#3b5bdb");
    expect(coverVars(dark).color).toBe(dark.ink);
    expect((coverVars(dark) as Record<string, unknown>)["--cover-ink"]).toBe("#ffffff");
    const light = coverDesign("lab-report", "#3b5bdb");
    expect(coverVars(light).color).toBe(light.ink);
    expect((coverVars(light) as Record<string, unknown>)["--cover-ink"]).toBe("#1b2430");
  });
});

describe("print stylesheets — cover/hero titles keep the cover ink", () => {
  it("course: the cover title rule uses the design's ink, after the dark-forcing rules", () => {
    const css = printStylesheet(A4);
    const titleRule = ".paper-flow .print-page .cover-art h1 { color: var(--cover-ink, #ffffff) !important; }";
    expect(css).toContain(titleRule);
    // Later in the stylesheet than the rules that force document ink, so it wins.
    expect(css.indexOf(titleRule)).toBeGreaterThan(
      css.indexOf(".paper-flow .print-page .text-foreground"),
    );
    expect(css.indexOf(titleRule)).toBeGreaterThan(
      css.indexOf(".print-friendly .paper-flow .print-page *"),
    );
  });

  it("module: the hero title rule uses the design's ink, after the dark-forcing rules", () => {
    const css = modulePrintStylesheet(A4, 900);
    const titleRule = ".paper-flow .print-page .module-hero h1 { color: var(--cover-ink, #ffffff) !important; }";
    expect(css).toContain(titleRule);
    expect(css.indexOf(titleRule)).toBeGreaterThan(
      css.indexOf(".paper-flow .print-page .text-foreground"),
    );
  });

  it("neither title rule hardcodes white — a light cover still prints dark type", () => {
    const courseCss = printStylesheet(A4);
    const moduleCss = modulePrintStylesheet(A4, 900);
    // The colour comes from --cover-ink, which is the design's own ink:
    // #ffffff on dark covers, a dark ink on light covers.
    expect(courseCss).toContain("var(--cover-ink, #ffffff)");
    expect(moduleCss).toContain("var(--cover-ink, #ffffff)");
    expect(courseCss).not.toContain(".cover-art h1 { color: #ffffff");
    expect(moduleCss).not.toContain(".module-hero h1 { color: #ffffff");
  });
});
