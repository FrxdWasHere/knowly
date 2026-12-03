import { describe, expect, it } from "vitest";
import {
  getThemesByDocumentType,
  THEME_CONFIGS,
} from "./print-themes";

describe("theme marketplace — cheat sheets", () => {
  it("every marketplace theme prints for cheat sheets", () => {
    const themes = getThemesByDocumentType("cheat-sheet");
    expect(themes.length).toBe(Object.keys(THEME_CONFIGS).length);
    expect(themes.length).toBeGreaterThan(0);
    for (const theme of Object.values(THEME_CONFIGS)) {
      expect(theme.suitableFor).toContain("cheat-sheet");
    }
  });

  it("cheat-sheet themes support both hero layouts, like every other type", () => {
    for (const theme of getThemesByDocumentType("cheat-sheet")) {
      expect(theme.heroLayouts).toContain("page");
      expect(theme.heroLayouts).toContain("compact");
    }
  });
});
