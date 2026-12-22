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

import { CoverOrnament, coverDesign, coverVars } from "./cover-designs";
import { renderToStaticMarkup } from "react-dom/server";
import { printStylesheet } from "./course-paper";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { defaultModulePrintOptions, modulePrintStylesheet } from "./module-paper";

const A4 = { width: 794, height: 1123 };

describe("coverDesign — the design's own ink decides the title colour", () => {
  it("dark covers carry light ink; classic is Paper & Ink light", () => {
    const classic = coverDesign("classic", "#c1282e");
    expect(classic.dark).toBe(false);
    expect(classic.ink).toBe("#1b1610");
    expect(classic.surface).toContain("#fcf9f3");
    const terminal = coverDesign("terminal", "#3b5bdb");
    expect(terminal.dark).toBe(true);
    expect(terminal.ink).toBe("#c9ffdf");
  });

  it("classic cover colour changes the accent detail, not paper or ink (round 4)", () => {
    const coral = coverDesign("classic", "#c1282e");
    const blue = coverDesign("classic", "#1d4ed8");
    // Paper & Ink identity is fixed…
    expect(blue.surface).toContain("#fcf9f3");
    expect(blue.ink).toBe("#1b1610");
    // …but the chosen cover colour reaches the design: stripe block
    // and chip fill both change with it.
    expect(coral.accent).toBe("#c1282e");
    expect(blue.accent).toBe("#1d4ed8");
    expect(blue.fill).not.toBe(coral.fill);
    const ornament = renderToStaticMarkup(
      <CoverOrnament theme="classic" padX={64} accent="#1d4ed8" design={blue} />,
    );
    expect(ornament).toContain("background:#1d4ed8");
    expect(ornament).toContain("background:#ffe66d");
    expect(ornament).toContain("background:#8a4ada");
    expect(ornament).not.toContain("background:#1b1610");
  });

  it("compact classic stripe clears the hero header (round 4)", () => {
    const design = coverDesign("classic", "#c1282e");
    const compact = renderToStaticMarkup(
      <CoverOrnament theme="classic" padX={32} accent="#c1282e" design={design} compact />,
    );
    // Above the ~26px header padding, not at inset + 30 = 48px where
    // the title's first line sits.
    expect(compact).toContain("top:8px");
    expect(compact).not.toContain("top:48px");
    const full = renderToStaticMarkup(
      <CoverOrnament theme="classic" padX={64} accent="#c1282e" design={design} />,
    );
    expect(full).toContain("top:65px");
  });

  it("light covers carry dark ink", () => {
    const lab = coverDesign("lab-report", "#3b5bdb");
    expect(lab.dark).toBe(false);
    expect(lab.ink).toBe("#1b2430");
    const manuscript = coverDesign("manuscript", "#3b5bdb");
    expect(manuscript.dark).toBe(false);
    expect(manuscript.ink).toBe("#3b2f1c");
  });

  it("friendly mode resets every cover to a white sheet with dark ink", () => {
    for (const theme of ["classic", "module", "terminal", "newspaper", "lab-report"]) {
      const design = coverDesign(theme, "#3b5bdb", true);
      expect(design.dark).toBe(false);
      expect(design.surface).toBe("#ffffff");
      expect(design.ink).toBe("#1b2430");
    }
  });

  it("friendly mode is opt-in: design mode keeps the themed cover", () => {
    expect(coverDesign("terminal", "#3b5bdb").dark).toBe(true);
    expect(coverDesign("terminal", "#3b5bdb", false).dark).toBe(true);
    expect(coverDesign("classic", "#c1282e").surface).toContain("#fcf9f3");
  });

  it("coverVars paints the title with the design's ink", () => {
    const dark = coverDesign("classic", "#c1282e");
    expect(coverVars(dark).color).toBe(dark.ink);
    expect((coverVars(dark) as Record<string, unknown>)["--cover-ink"]).toBe("#1b1610");
    const light = coverDesign("lab-report", "#3b5bdb");
    expect(coverVars(light).color).toBe(light.ink);
    expect((coverVars(light) as Record<string, unknown>)["--cover-ink"]).toBe("#1b2430");
  });
});

describe("default print options — the default cover is Paper & Ink", () => {
  it("course defaults use the classic book cover in design mode", () => {
    expect(defaultCoursePrintOptions.theme).toBe("classic");
    expect(defaultCoursePrintOptions.coverStyle).toBe("book");
    expect(defaultCoursePrintOptions.printStyle).toBe("design");
    // the default cover is classic Paper & Ink: warm paper, espresso title.
    expect(coverDesign(defaultCoursePrintOptions.theme, "#c1282e").ink).toBe("#1b1610");
  });

  it("module defaults use the classic theme in design mode", () => {
    expect(defaultModulePrintOptions.theme).toBe("classic");
    expect(defaultModulePrintOptions.printStyle).toBe("design");
    expect(coverDesign(defaultModulePrintOptions.theme, "#c1282e").ink).toBe("#1b1610");
  });
});

describe("print stylesheets — cover/hero titles keep the cover ink", () => {
  it("course: the cover title rule uses the design's ink, after the dark-forcing rules", () => {
    const css = printStylesheet(A4);
    const titleRule =
      ".paper-flow .print-page .cover-art h1 { color: var(--cover-ink, #ffffff) !important; }";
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
    const titleRule =
      ".paper-flow .print-page .module-hero h1 { color: var(--cover-ink, #ffffff) !important; }";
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

describe("print stylesheets — content never crosses the footer", () => {
  it("course: the sheet content is capped at the footer floor when the content height is passed", () => {
    // A4 with the default 48px margins: 1123 - 48 - max(48, 70) = 1005.
    const css = printStylesheet(A4, 1005);
    expect(css).toContain(".course-paper .paper-content {");
    expect(css).toContain("max-height: 1005px !important;");
    expect(css).toContain("overflow: hidden !important;");
  });

  it("course: without a content height (flashcards) no content ceiling is emitted", () => {
    expect(printStylesheet(A4)).not.toContain(".paper-content");
  });

  it("module: the sheet content is capped at the passed content height", () => {
    const css = modulePrintStylesheet(A4, 900);
    expect(css).toContain(".print-page .paper-content {");
    expect(css).toContain("max-height: 900px !important;");
    expect(css).toContain("overflow: hidden !important;");
  });
});

describe("print stylesheets — trailing sheet break", () => {
  it("identifies the last sheet by a following sheet, not by last child", () => {
    for (const css of [printStylesheet(A4), modulePrintStylesheet(A4, 900)]) {
      expect(css).toContain(
        ".paper-flow > .preview-scale-wrap:not(:has(~ .preview-scale-wrap, ~ .print-page)) .print-page",
      );
      expect(css).toContain(
        ".paper-flow > .print-page:not(:has(~ .preview-scale-wrap, ~ .print-page))",
      );
      expect(css).not.toContain(".preview-scale-wrap:last-child .print-page");
      expect(css).not.toContain(".paper-flow > .print-page:last-child");
    }
  });
});
