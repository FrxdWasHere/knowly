import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXAM_THEMES } from "@/lib/exam-print";
import {
  DOCUMENT_THEME_DESIGNS,
  documentHighlightContrast,
  documentThemeContrast,
  documentThemeStyle,
  getDocumentHighlight,
} from "@/lib/document-themes";

describe("document theme designs", () => {
  it("uses Knowly's default font for the classic paper theme", () => {
    expect(DOCUMENT_THEME_DESIGNS.classic.bodyFont).toBe("var(--font-sans-family)");
    expect(DOCUMENT_THEME_DESIGNS.classic.headingFont).toBe("var(--font-sans-family)");
  });

  it("defines a distinct interior design for every existing theme", () => {
    const themeIds = EXAM_THEMES.map((theme) => theme.id);
    const designIds = Object.keys(DOCUMENT_THEME_DESIGNS);
    const signatures = themeIds.map((id) => {
      const design = DOCUMENT_THEME_DESIGNS[id];
      return [
        design.screenPage,
        design.screenSurface,
        design.bodyFont,
        design.headingFont,
        design.titleRule,
        design.headingMarker,
        design.calloutRadius,
        design.quoteStyle,
        design.tableStyle,
        design.pagePattern,
      ].join("|");
    });

    expect(designIds.sort()).toEqual(themeIds.sort());
    expect(new Set(signatures).size).toBe(themeIds.length);
  });

  it("uses readable, theme-derived highlight colors for all themes", () => {
    const backgrounds = EXAM_THEMES.map((theme) => getDocumentHighlight(theme.id).background);

    expect(new Set(backgrounds).size).toBe(EXAM_THEMES.length);
    for (const theme of EXAM_THEMES) {
      expect(documentHighlightContrast(theme.id)).toBeGreaterThanOrEqual(4.5);
      expect(documentThemeContrast(theme.id, "screen")).toBeGreaterThanOrEqual(4.5);
      expect(documentThemeContrast(theme.id, "paper")).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("document reading: muted text stays legible in dark themes", () => {
  it("remaps text-muted-foreground to the theme's muted ink on screen", () => {
    // The lesson/module/shared readers wrap their article in
    // `.document-reading` and use `text-muted-foreground` for summaries and
    // meta — a light-theme grey that was ~2:1 on dark document themes.
    // The print papers already remap it; the screen readers must too.
    const css = readFileSync(fileURLToPath(new URL("../styles.css", import.meta.url)), "utf8");
    expect(css).toContain(".document-reading .text-muted-foreground");
    expect(css).toContain("color: var(--document-muted) !important;");
  });

  it("documentThemeStyle sets --document-muted for every theme on screen", () => {
    for (const theme of EXAM_THEMES) {
      const style = documentThemeStyle(theme.id, "screen") as unknown as Record<string, unknown>;
      expect(style["--document-muted"]).toBeTruthy();
    }
  });
});

describe("document themes in a dark app (15 Dec 2026)", () => {
  const styleOf = (theme: Parameters<typeof documentThemeStyle>[0], appDark: boolean) =>
    documentThemeStyle(theme, "screen", undefined, { appDark }) as unknown as Record<
      string,
      string
    >;

  it("derives a dark sheet for light themes when the app is dark", () => {
    for (const theme of EXAM_THEMES) {
      const dark = styleOf(theme.id, true);
      // Ink must read on the sheet surface in both app modes.
      expect(dark["--document-ink"]).toBeTruthy();
      expect(dark["--surface"]).toBe(dark["--document-surface"]);
      expect(dark["--foreground"]).toBe(dark["--document-ink"]);
      expect(dark["--muted-foreground"]).toBe(dark["--document-muted"]);
    }
    const classicDark = styleOf("classic", true);
    const classicLight = styleOf("classic", false);
    expect(classicDark["--document-page"]).not.toBe(classicLight["--document-page"]);
    expect(classicDark.backgroundColor).toBe(classicDark["--document-page"]);
  });

  it("pins app surface tokens to the document palette in light mode too", () => {
    const classic = styleOf("classic", false);
    expect(classic["--surface"]).toBe("#ffffff");
    expect(classic["--primary"]).toBeTruthy();
    expect(classic["--color-surface"]).toBe(classic["--surface"]);
  });

  it("paper mode is untouched by app darkness", () => {
    const paper = documentThemeStyle("classic", "paper", undefined, {
      appDark: true,
    }) as unknown as Record<string, string>;
    expect(paper["--document-page"]).toBe("#fff");
    expect(paper["--document-ink"]).toBe("#20252b");
  });
});
