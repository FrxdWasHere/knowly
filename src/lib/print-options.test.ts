import { describe, expect, it } from "vitest";
import {
  FONT_SIZE_PT_MAX,
  FONT_SIZE_PT_MIN,
  FONT_SIZE_PT_OPTIONS,
  examFontPx,
  fontPtToPx,
  fontPxToPt,
  formatFontSizePt,
  normalizeFontSizePt,
  printFontPx,
} from "./print-options";

describe("font-size dropdown — the point-size contract", () => {
  it("offers the Word-style sizes 8–72", () => {
    expect(FONT_SIZE_PT_OPTIONS).toEqual([
      8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72,
    ]);
    expect(FONT_SIZE_PT_MIN).toBe(6);
    expect(FONT_SIZE_PT_MAX).toBe(72);
  });

  it("converts points to px at 96dpi", () => {
    // 1pt = 96/72 px: Word 12pt is 16px on screen, 9pt is 12px.
    expect(fontPtToPx(12)).toBe(16);
    expect(fontPtToPx(9)).toBe(12);
    expect(fontPtToPx(72)).toBe(96);
    expect(fontPtToPx(10.5)).toBe(14);
  });

  it("converts px back to points, to the nearest half point", () => {
    // The old preset sizes, read back for display in the dropdown.
    expect(fontPxToPt(12.5)).toBe(9.5);
    expect(fontPxToPt(13)).toBe(10);
    expect(fontPxToPt(16)).toBe(12);
    expect(fontPxToPt(11.5)).toBe(8.5);
  });

  it("formats point sizes without a trailing .0", () => {
    expect(formatFontSizePt(12)).toBe("12");
    expect(formatFontSizePt(9.5)).toBe("9.5");
  });

  it("normalizes a typed point size: clamps to 6–72, rounds to a half point", () => {
    expect(normalizeFontSizePt(12)).toBe(12);
    expect(normalizeFontSizePt(12.3)).toBe(12.5);
    expect(normalizeFontSizePt(12.24)).toBe(12);
    expect(normalizeFontSizePt(3)).toBe(6);
    expect(normalizeFontSizePt(100)).toBe(72);
    expect(normalizeFontSizePt("12")).toBeUndefined();
    expect(normalizeFontSizePt(undefined)).toBeUndefined();
    expect(normalizeFontSizePt(Number.NaN)).toBeUndefined();
  });

  it("falls back when the saved value is unusable", () => {
    expect(normalizeFontSizePt(undefined, 12)).toBe(12);
    expect(normalizeFontSizePt("nope", 12)).toBe(12);
    expect(normalizeFontSizePt(undefined, 200)).toBe(72);
  });
});

describe("printFontPx — course / module body size", () => {
  it("keeps the old fontScale mapping when no point size is chosen", () => {
    // Backward compat is hard: an old save with only fontScale renders
    // identically to before — these are the historic px values.
    expect(printFontPx("small")).toBe(11.5);
    expect(printFontPx("normal")).toBe(12.5);
    expect(printFontPx("large")).toBe(13.5);
    expect(printFontPx("small", undefined)).toBe(11.5);
  });

  it("lets a chosen point size win over the preset", () => {
    expect(printFontPx("small", 12)).toBe(16);
    expect(printFontPx("normal", 12)).toBe(16);
    expect(printFontPx("large", 12)).toBe(16);
    expect(printFontPx("normal", 9)).toBe(12);
  });

  it("falls back to the preset for a non-numeric saved point size, clamps a wild one", () => {
    expect(printFontPx("normal", Number.NaN)).toBe(12.5);
    expect(printFontPx("large", 500)).toBe(96);
  });
});

describe("examFontPx — exam body size", () => {
  it("keeps the old fontSize mapping when no point size is chosen", () => {
    expect(examFontPx("small")).toBe(12);
    expect(examFontPx("normal")).toBe(13);
    expect(examFontPx("large")).toBe(15);
  });

  it("lets a chosen point size win over the preset", () => {
    expect(examFontPx("small", 12)).toBe(16);
    expect(examFontPx("normal", 14)).toBe(19);
    expect(examFontPx("large", 8)).toBe(11);
  });
});
