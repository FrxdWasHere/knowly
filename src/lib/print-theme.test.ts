/**
 * Print stays light always (dark mode Phase 4, §2.1). A printed sheet is
 * paper, not app chrome: no dark token may reach it, whatever the app
 * theme is when the user hits Print or Export.
 *
 * - The print components and the three print routes render document
 *   themes in "paper" mode only — never "screen".
 * - The stylesheet pins light ink on .print-page itself (not only on its
 *   .paper-skin parent), and the report page wraps its printable article
 *   in the .light-sheet scope.
 * - documentThemeStyle(t, "paper") returns a light page with dark ink
 *   for every document theme — including the dark screen themes
 *   (terminal, neon).
 * - resolveDocxDesign takes only theme/palette/accent/style — never an
 *   app-theme value — and resolveHex maps var(--token) colours to their
 *   LIGHT hex, so a .docx exported in dark mode matches one exported in
 *   light mode.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXAM_THEMES } from "./exam-print";
import {
  documentThemeContrast,
  documentThemeStyle,
} from "./document-themes";
import { resolveHex } from "./docx-utils";
import { luminance } from "./themes";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

function readDir(rel: string): string[] {
  return readdirSync(fileURLToPath(new URL(rel, import.meta.url)));
}

describe("print regression: document themes render in paper mode only", () => {
  it("no documentThemeStyle(..., \"screen\") call in print components or print routes", () => {
    const files = [
      ...readDir("../components/print")
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => `../components/print/${f}`),
      "../routes/_authenticated/courses.$courseId.print.tsx",
      "../routes/_authenticated/modules.$moduleId.print.tsx",
      "../routes/_authenticated/print.tsx",
    ];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = read(file);
      expect(source, file).not.toContain('"screen"');
      expect(source, file).not.toContain("'screen'");
    }
    // The two paper components do render document themes — in paper mode.
    expect(read("../components/print/course-paper.tsx")).toContain(
      'documentThemeStyle(skin.theme.id, "paper"',
    );
    expect(read("../components/print/module-paper.tsx")).toContain(
      'documentThemeStyle(skin.theme.id, "paper"',
    );
  });

  it("paper mode is a light page with dark ink for every document theme", () => {
    for (const theme of EXAM_THEMES) {
      const style = documentThemeStyle(theme.id, "paper") as Record<string, string | undefined>;
      const page = style["--document-page"] as string;
      const ink = style["--document-ink"] as string;
      expect(luminance(page), `${theme.id} page`).toBeGreaterThan(0.8);
      expect(luminance(ink), `${theme.id} ink`).toBeLessThan(0.2);
      expect(documentThemeContrast(theme.id, "paper"), theme.id).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("print regression: the stylesheet pins light ink on print sheets", () => {
  it(".print-page carries color-scheme: light on its own", () => {
    const css = read("../styles.css");
    expect(css).toMatch(/\.print-page\s*\{\s*color-scheme: light;\s*\}/);
    expect(css).toContain(".paper-skin {");
  });

  it("the report page wraps its printable article in the light sheet scope", () => {
    const report = read("../routes/_authenticated/report.tsx");
    expect(report).toContain("light-sheet rounded-xl");
    expect(read("../styles.css")).toContain(".light-sheet {");
  });
});

describe("print regression: DOCX export is theme-independent", () => {
  it("resolveDocxDesign takes no app-theme value", () => {
    const design = read("./docx-paper-design.ts");
    const start = design.indexOf("export function resolveDocxDesign(input: {");
    expect(start).toBeGreaterThan(-1);
    const inputType = design.slice(start, design.indexOf("}): DocxPaperDesign {", start));
    expect(inputType).toContain("theme?: ExamTheme;");
    expect(inputType).toContain("palette?: ExamPaletteId");
    expect(inputType).toContain("fallbackAccent?: string;");
    expect(inputType).toContain("style?: DocxPrintStyle;");
    expect(inputType).not.toContain("appTheme");
    expect(inputType).not.toContain("settings");
  });

  it("resolveHex maps var(--token) colours to their LIGHT hex (no DOM needed)", () => {
    expect(resolveHex("var(--deck-1)")).toBe("C1282E");
    expect(resolveHex("var(--deck-2)")).toBe("8A4ADA");
    expect(resolveHex("var(--deck-3)")).toBe("60A5FA");
    expect(resolveHex("var(--deck-4)")).toBe("007750");
    expect(resolveHex("var(--deck-5)")).toBe("EC4899");
    expect(resolveHex("var(--deck-6)")).toBe("9A6500");
    expect(resolveHex("var(--primary)")).toBe("C1282E");
    expect(resolveHex("var(--foreground)")).toBe("1B1610");
    // The map wins over a var() fallback too.
    expect(resolveHex("var(--deck-3, #000000)")).toBe("60A5FA");
  });

  it("resolveHex still passes plain hex through unchanged", () => {
    expect(resolveHex("#c1282e")).toBe("C1282E");
    expect(resolveHex("#fff")).toBe("FFFFFF");
    expect(resolveHex("60A5FA")).toBe("60A5FA");
    expect(resolveHex(undefined)).toBe("3B5BDB");
  });
});
