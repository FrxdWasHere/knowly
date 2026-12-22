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
import { EXAM_PALETTES, EXAM_THEMES, THEME_PALETTES } from "./exam-print";
import { documentThemeContrast, documentThemeStyle } from "./document-themes";
import { resolveDocxExamAppearance } from "./docx-paper-design";
import { resolveHex } from "./docx-utils";
import { luminance } from "./themes";
import { printStylesheet } from "../components/print/course-paper";
import { modulePrintStylesheet } from "../components/print/module-paper";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

function readDir(rel: string): string[] {
  return readdirSync(fileURLToPath(new URL(rel, import.meta.url)));
}

describe("print regression: document themes render in paper mode only", () => {
  it('no documentThemeStyle(..., "screen") call in print components or print routes', () => {
    const files = [
      ...readDir("../components/print")
        .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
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
    // The exam paper renders through the same path (paperThemeVars +
    // documentThemeStyle in paper mode + .paper-skin), not just its old
    // three --exam-* tokens.
    const examPaper = read("../components/print/exam-paper.tsx");
    expect(examPaper).toContain('documentThemeStyle(skin.theme.id, "paper"');
    expect(examPaper).toContain("paperThemeVars(options.theme, options.palette)");
    expect(examPaper).toContain("paper-skin");
    expect(examPaper).toContain("paper-theme-${skin.theme.id}");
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
    // Bound Edition: `panel` supplies the sheet radius, replacing
    // rounded-xl. The light-sheet ink scope and every print: override
    // are unchanged, so printed output does not change.
    expect(report).toContain("light-sheet panel");
    expect(report).toContain("print:border-0 print:bg-white print:p-6 print:shadow-none");
    expect(read("../styles.css")).toContain(".light-sheet {");
  });
});

describe("print regression: exam DOCX honours every theme", () => {
  it("resolveDocxExamAppearance resolves all 35 themes and gates palettes", () => {
    const defaults = {
      theme: "classic" as const,
      palette: "theme" as const,
      printStyle: "design" as const,
    };
    for (const theme of EXAM_THEMES) {
      const { design, fontFamily, fontSizeHalfPoints } = resolveDocxExamAppearance(
        {
          theme: theme.id,
          palette: "theme",
          printStyle: "design",
          fontFamily: "default",
          fontSize: "normal",
        },
        defaults,
      );
      expect(design.theme, theme.id).toBe(theme.id);
      expect(design.accent, theme.id).toMatch(/^[0-9A-F]{6}$/);
      expect(design.ink, theme.id).toMatch(/^[0-9A-F]{6}$/);
      expect(fontFamily, theme.id).toBe("Calibri");
      expect(fontSizeHalfPoints, theme.id).toBe(20);
      // Palettes stay gated per theme: a palette the theme does not allow
      // is dropped, never applied.
      for (const palette of EXAM_PALETTES) {
        const gated = resolveDocxExamAppearance(
          {
            theme: theme.id,
            palette: palette.id,
            printStyle: "design",
            fontFamily: "default",
            fontSize: "normal",
          },
          defaults,
        ).design;
        expect(gated.paletteId, `${theme.id}/${palette.id}`).toBe(
          THEME_PALETTES[theme.id].includes(palette.id) ? palette.id : undefined,
        );
      }
    }
  });
});

describe("print regression: one font — papers pin the default font", () => {
  it("exam, course and module papers override both document font vars", () => {
    for (const file of [
      "../components/print/exam-paper.tsx",
      "../components/print/course-paper.tsx",
      "../components/print/module-paper.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("DEFAULT_DOCUMENT_FONT");
      expect(source, file).toContain('"--document-body-font": DEFAULT_DOCUMENT_FONT');
      // Classic/default headings keep Space Grotesk (Paper & Ink);
      // documentHeadingFont pins every other theme to the default.
      expect(source, file).toContain('"--document-heading-font": documentHeadingFont(');
    }
    // The exam paper no longer reads the saved font choice at all…
    const exam = read("../components/print/exam-paper.tsx");
    expect(exam).not.toContain("EXAM_FONTS");
    expect(exam).not.toContain("font.stack");
    // …and the exam page no longer offers a font picker (the field stays
    // on saved papers and the Word export still honours it).
    const page = read("../routes/_authenticated/print.tsx");
    expect(page).not.toContain("EXAM_FONTS");
    // The module/course papers no longer read the saved typeface either.
    expect(read("../components/print/course-paper.tsx")).not.toContain("TYPEFACE_OPTIONS.find");
    expect(read("../components/print/module-paper.tsx")).not.toContain("TYPEFACE_OPTIONS.find");
  });
});

describe("print regression: dark washes stay legible", () => {
  it("the exam print sheet drops dark washes and pale ink in print", () => {
    const css = read("../styles.css");
    expect(css).toContain(".exam-paper.exam-theme-neon::before,");
    expect(css).toContain(".exam-paper.exam-theme-sunset::before,");
    expect(css).toContain(".exam-paper.exam-theme-chalkboard::before {");
    expect(css).toContain(".exam-theme-sunset .exam-question,");
    expect(css).toContain(".exam-theme-chalkboard .exam-question,");
    expect(css).toContain("background-image: none;");
  });

  it("neon/sunset paper skins flip to light ink (design mode only)", () => {
    const css = read("../styles.css");
    expect(css).toContain(".paper-skin.paper-theme-neon:not(.print-friendly),");
    expect(css).toContain(".paper-skin.paper-theme-sunset:not(.print-friendly) {");
    const sheet = printStylesheet({ width: 794, height: 1123 });
    expect(sheet).toContain(
      ".paper-skin.paper-theme-neon:not(.print-friendly) .paper-flow .print-page,",
    );
    expect(sheet).toContain("--document-ink: #f1f5f9;");
    const moduleSheet = modulePrintStylesheet({ width: 794, height: 1123 }, 900);
    expect(moduleSheet).toContain(
      ".paper-skin.paper-theme-sunset:not(.print-friendly) .paper-flow .print-page {",
    );
    expect(moduleSheet).toContain("--document-ink: #f1f5f9;");
  });

  it("dark-design print keeps dark surfaces under the light ink (PR #78)", () => {
    // The base .print-page rule pins light surfaces for friendly
    // printing; the neon/sunset design rule must flip the surfaces with
    // the ink or flowchart labels land near-white on white (~1.10:1).
    const sheets = [
      printStylesheet({ width: 794, height: 1123 }),
      modulePrintStylesheet({ width: 794, height: 1123 }, 900),
    ];
    for (const sheet of sheets) {
      const darkRule = sheet.slice(
        sheet.indexOf(".paper-skin.paper-theme-neon:not(.print-friendly) .paper-flow .print-page,"),
      );
      const block = darkRule.slice(0, darkRule.indexOf("}"));
      expect(block).toContain("--foreground: #f1f5f9;");
      expect(block).toContain("--surface: #1e293b;");
      expect(block).toContain("--surface-2: #273549;");
      expect(block).toContain("--surface-hover: #334155;");
      expect(block).toContain("--card: #1e293b;");
      // Friendly printing keeps the light surfaces: the dark rule is
      // design-mode only and the base rule still pins white.
      expect(sheet).toContain("--surface: #ffffff;");
      expect(sheet).toContain(":not(.print-friendly)");
    }
  });

  it("flashcard sheets inject print-color-adjust so the wash prints", () => {
    const sheet = printStylesheet({ width: 794, height: 1123 });
    expect(sheet).toContain(".deck-flashcards {");
    expect(sheet).toContain("print-color-adjust: exact !important;");
    expect(read("../components/print/deck-flashcards.tsx")).toContain("print-page deck-flashcards");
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

describe("papers render as paper regardless of app mode (PR #78)", () => {
  it("opacity utilities inside paper scopes re-derive from pinned tokens", () => {
    const css = read("../styles.css");
    // Build-time --mix-* vars bypass inline paper pins in a dark app;
    // these overrides are what keep cheat-sheet/print-preview sections
    // from painting dark grey with paper ink.
    expect(css).toContain(".cheat-sheet .bg-surface-2\\/60");
    expect(css).toContain(".paper-skin .bg-surface-2\\/60");
    expect(css).toContain(".paper-skin .bg-primary\\/10");
    expect(css).toContain("color-mix(in srgb, var(--surface-2) 60%, transparent)");
    expect(css).toContain(".light-sheet .bg-primary\\/10");
  });

  it("dark boxed containers match the background exactly, borders blended", () => {
    const css = read("../styles.css");
    const dark = css.slice(css.indexOf(".dark {"), css.indexOf(".contrast-high {"));
    // Surface/card/popover/sidebar/inset steps are the background value.
    expect(dark.match(/oklch\(0\.188 0\.007 75\)/g)?.length).toBeGreaterThanOrEqual(8);
    expect(css).toContain(".dark .panel,");
    expect(css).toContain("border-color: transparent;");
    expect(dark).toContain("--elevation-1: none;");
  });
});
