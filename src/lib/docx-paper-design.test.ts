import { describe, expect, it } from "vitest";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import {
  DOCX_FONT_SIZE_HALF_POINTS,
  docxBodyFontSizeHalfPoints,
  docxTypeScale,
  pageWashSvg,
  coverArtSvg,
  resolveDocxDesign,
  resolveDocxExamAppearance,
} from "./docx-paper-design";
import { examOptionLabel, examQuestionLabel, EXAM_THEMES, THEME_PALETTES } from "./exam-print";

describe("resolveDocxExamAppearance", () => {
  it("uses the landing-inspired color stripe and softer dot grid in classic Word pages", () => {
    const design = resolveDocxDesign({ theme: "classic", style: "design" });
    const page = pageWashSvg(design, { width: 794, height: 1123 });
    const cover = coverArtSvg(design, { width: 794, height: 1123 });

    expect(page).toContain('width="32" height="32"');
    expect(page).toContain('fill-opacity="0.05"');
    expect(page).toContain('height="8" fill="url(#brand-stripe)"');
    expect(cover).toContain("#ffe66d");
    expect(cover).toContain("#8a4ada");
  });

  it("carries theme-specific interior typography and layout into Word exports", () => {
    const designs = EXAM_THEMES.map((theme) =>
      resolveDocxDesign({ theme: theme.id, style: "design" }),
    );

    expect(designs).toHaveLength(35);
    expect(designs.every((design) => design.bodyFont && design.headingFont)).toBe(true);
    expect(new Set(designs.map((design) => design.headingFont)).size).toBeGreaterThan(4);
    expect(new Set(designs.map((design) => design.tableStyle)).size).toBeGreaterThan(4);
    expect(new Set(designs.map((design) => design.headingRule)).size).toBeGreaterThan(2);
  });

  it("uses the quiz theme, palette and print style, but always Calibri for the font", () => {
    const appearance = resolveDocxExamAppearance(
      {
        theme: "blueprint",
        palette: "sky",
        printStyle: "design",
        fontFamily: "serif",
        fontSize: "large",
      },
      defaultCoursePrintOptions,
    );

    expect(appearance.design.theme).toBe("blueprint");
    expect(appearance.design.paletteId).toBe("sky");
    expect(appearance.design.style).toBe("design");
    // The saved serif choice never reaches the .docx: Word files carry
    // no embedded fonts, so every export defaults to Calibri.
    expect(appearance.fontFamily).toBe("Calibri");
    expect(appearance.fontSizeHalfPoints).toBe(22);
  });

  it("a chosen exam point size wins in Word: pt × 2 half-points", () => {
    const appearance = resolveDocxExamAppearance(
      {
        theme: "classic",
        palette: "theme",
        printStyle: "design",
        fontFamily: "default",
        fontSize: "small",
        fontSizePt: 12,
      },
      defaultCoursePrintOptions,
    );
    expect(appearance.fontSizeHalfPoints).toBe(24);
  });

  it("docxBodyFontSizeHalfPoints keeps the old mapping without a point size", () => {
    // Backward compat: an old save exports byte-identically to before.
    expect(docxBodyFontSizeHalfPoints("small")).toBe(DOCX_FONT_SIZE_HALF_POINTS.small);
    expect(docxBodyFontSizeHalfPoints("normal")).toBe(20);
    expect(docxBodyFontSizeHalfPoints("large")).toBe(22);
    expect(docxBodyFontSizeHalfPoints("normal", undefined)).toBe(20);
    // A point size wins: 12pt is 24 half-points, 9pt is 18.
    expect(docxBodyFontSizeHalfPoints("small", 12)).toBe(24);
    expect(docxBodyFontSizeHalfPoints("large", 9)).toBe(18);
    expect(docxBodyFontSizeHalfPoints("normal", 10.5)).toBe(21);
    // A non-numeric saved size falls back to the preset.
    expect(docxBodyFontSizeHalfPoints("normal", Number.NaN)).toBe(20);
  });

  it("resolves every supported theme and compatible palette for Word", () => {
    for (const theme of EXAM_THEMES) {
      for (const palette of THEME_PALETTES[theme.id]) {
        const appearance = resolveDocxExamAppearance(
          {
            theme: theme.id,
            palette,
            printStyle: "design",
            fontFamily: "default",
            fontSize: "normal",
          },
          defaultCoursePrintOptions,
        );

        expect(appearance.design.theme).toBe(theme.id);
        expect(appearance.design.paletteId).toBe(palette);
      }
    }
  });

  it("falls back to the shared paper defaults for older quiz settings", () => {
    const appearance = resolveDocxExamAppearance(
      {
        fontFamily: "default",
        fontSize: "normal",
      },
      { theme: "workbook", palette: "theme", printStyle: "friendly" },
    );

    expect(appearance.design.theme).toBe("workbook");
    expect(appearance.design.style).toBe("friendly");
    expect(appearance.fontFamily).toBe("Calibri");
    expect(appearance.fontSizeHalfPoints).toBe(20);
  });

  it.each([
    ["small", 18],
    ["normal", 20],
    ["large", 22],
  ] as const)("maps %s text to a consistent Word half-point size", (fontSize, wordSize) => {
    const appearance = resolveDocxExamAppearance(
      {
        fontFamily: "default",
        fontSize,
      },
      defaultCoursePrintOptions,
    );

    expect(appearance.fontSizeHalfPoints).toBe(wordSize);
  });

  it.each(["default", "classic", "serif", "sans", "rounded", "mono", "handwritten"] as const)(
    "maps the %s font selection to Calibri — the only Word font",
    (fontFamily) => {
      const appearance = resolveDocxExamAppearance(
        {
          fontFamily,
          fontSize: "normal",
        },
        defaultCoursePrintOptions,
      );

      expect(appearance.fontFamily).toBe("Calibri");
    },
  );

  it("uses the same number and option label formats as the paper preview", () => {
    expect(examQuestionLabel(0, "dot")).toBe("1.");
    expect(examQuestionLabel(0, "q")).toBe("Q1.");
    expect(examQuestionLabel(0, "paren")).toBe("(1)");
    expect(examOptionLabel(0, "upper")).toBe("A");
    expect(examOptionLabel(0, "lower")).toBe("a");
  });
});

describe("docxTypeScale — one typography scale for every export", () => {
  it("derives every size from the body size at the normal scale", () => {
    const scale = docxTypeScale(20);
    expect(scale.body).toBe(20);
    expect(scale.small).toBe(16);
    expect(scale.caption).toBe(18);
    expect(scale.heading1).toBe(36);
    expect(scale.heading2).toBe(28);
    expect(scale.heading3).toBe(24);
    expect(scale.heading4).toBe(20);
    expect(scale.coverTitle).toBe(128);
    expect(scale.coverSubject).toBe(44);
    expect(scale.coverEmoji).toBe(88);
    expect(scale.coverEyebrow).toBe(36);
    expect(scale.coverDescription).toBe(24);
    expect(scale.coverStatValue).toBe(48);
    expect(scale.examTitle).toBe(32);
    expect(scale.examSubject).toBe(18);
  });

  it("scales every size with the body size, so no size is a flat stray", () => {
    const small = docxTypeScale(18);
    const large = docxTypeScale(22);
    // The question number is body-sized at every scale.
    expect(small.body).toBe(18);
    expect(large.body).toBe(22);
    // Headings and cover display move with it.
    expect(small.heading1).toBe(32);
    expect(large.heading1).toBe(40);
    expect(small.coverTitle).toBe(115);
    expect(large.coverTitle).toBe(141);
    expect(small.coverStatValue).toBe(43);
    expect(large.coverStatValue).toBe(53);
    expect(small.small).toBe(14);
    expect(large.small).toBe(18);
  });
});
