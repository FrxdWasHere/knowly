import { describe, expect, it } from "vitest";
import {
  blankCheatSheetSection,
  cheatSheetExceedsPageBudget,
  cheatSheetIsEmpty,
  cheatSheetStats,
  createCheatSheet,
  estimateCheatSheetFit,
  normalizeCheatSheet,
  validateCheatSheetJson,
  type CheatSheet,
} from "./cheat-sheets";

describe("createCheatSheet", () => {
  it("starts with three blank sections and a trimmed title", () => {
    const sheet = createCheatSheet("  Photosynthesis  ", "Biology", "#5fd38a");
    expect(sheet.title).toBe("Photosynthesis");
    expect(sheet.subject).toBe("Biology");
    expect(sheet.color).toBe("#5fd38a");
    expect(sheet.sections).toHaveLength(3);
    expect(sheet.sections.every((s) => s.points.length === 1)).toBe(true);
    expect(sheet.id).toMatch(/^cs/);
    expect(sheet.createdAt).toBeGreaterThan(0);
  });

  it("falls back to an untitled sheet for a blank title", () => {
    expect(createCheatSheet("   ").title).toBe("Untitled cheat sheet");
  });
});

describe("normalizeCheatSheet", () => {
  it("repairs a malformed sheet instead of throwing", () => {
    const sheet = normalizeCheatSheet({
      title: "Cells",
      sections: [{ points: [{ text: "Mitochondria make ATP" }, null, 42] }],
    });
    expect(sheet).not.toBeNull();
    expect(sheet!.title).toBe("Cells");
    expect(sheet!.sections).toHaveLength(1);
    expect(sheet!.sections[0].points).toHaveLength(1);
    expect(sheet!.sections[0].points[0].text).toBe("Mitochondria make ATP");
  });

  it("drops entries that are not sheets at all", () => {
    expect(normalizeCheatSheet(null)).toBeNull();
    expect(normalizeCheatSheet("hello")).toBeNull();
    expect(normalizeCheatSheet([1, 2])).toBeNull();
  });

  it("round-trips a full sheet", () => {
    const sheet = createCheatSheet("Membranes", "Biology");
    sheet.sections = [
      { id: "s1", title: "Fluid mosaic", points: [{ id: "p1", text: "**Bilayer** — heads out" }] },
    ];
    const restored = normalizeCheatSheet(JSON.parse(JSON.stringify(sheet)));
    expect(restored).toEqual(sheet);
  });
});

describe("cheatSheetStats / cheatSheetIsEmpty", () => {
  it("counts filled points, not blank structure", () => {
    const sheet = createCheatSheet("Test");
    sheet.sections = [
      {
        id: "s1",
        title: "A",
        points: [
          { id: "p1", text: "one" },
          { id: "p2", text: "  " },
        ],
      },
      { id: "s2", title: "B", points: [] },
    ];
    expect(cheatSheetStats(sheet)).toEqual({ sections: 2, points: 2, filledPoints: 1 });
    expect(cheatSheetIsEmpty(sheet)).toBe(false);
    expect(cheatSheetIsEmpty(createCheatSheet("Blank"))).toBe(true);
  });
});

describe("validateCheatSheetJson — the LLM's file coming back", () => {
  const good = JSON.stringify({
    title: "Cell membranes",
    subject: "Biology",
    color: "#6d8cff",
    sections: [
      { title: "Fluid mosaic", points: ["The membrane is a **bilayer**.", "Proteins drift."] },
      { title: "Transport", points: ["Diffusion needs no energy."] },
    ],
  });

  it("accepts a well-formed sheet", () => {
    const result = validateCheatSheetJson(good);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.sheet?.title).toBe("Cell membranes");
    expect(cheatSheetStats(result.sheet!)).toEqual({ sections: 2, points: 3, filledPoints: 3 });
  });

  it("rejects text that is not JSON, and JSON that is not a sheet", () => {
    expect(validateCheatSheetJson("not json").ok).toBe(false);
    expect(validateCheatSheetJson(JSON.stringify({ hello: "world" })).ok).toBe(false);
    expect(validateCheatSheetJson(JSON.stringify({ title: "Empty", sections: [] })).ok).toBe(false);
  });

  it("unwraps a { cheatSheet } layer with a warning", () => {
    const result = validateCheatSheetJson(JSON.stringify({ cheatSheet: JSON.parse(good) }));
    expect(result.ok).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.sheet?.title).toBe("Cell membranes");
  });

  it("drops empty points and empty sections with warnings, keeps the rest", () => {
    const result = validateCheatSheetJson(
      JSON.stringify({
        title: "Messy",
        sections: [
          { title: "Good", points: ["real point", "   "] },
          { title: "Empty", points: ["  "] },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.sheet?.sections).toHaveLength(1);
    expect(result.sheet?.sections[0].points).toHaveLength(1);
    // One warning for the empty point in "Good", two for "Empty" (its empty
    // point, then the section itself having nothing left).
    expect(result.warnings.length).toBe(3);
    expect(result.warnings.join(" ")).toContain("Good");
    expect(result.warnings.join(" ")).toContain("Empty");
  });

  it("accepts the sample the prompt itself prints", async () => {
    const { SAMPLE_CHEAT_SHEET_JSON } = await import("./cheat-sheet-prompt");
    const result = validateCheatSheetJson(SAMPLE_CHEAT_SHEET_JSON);
    expect(result.ok).toBe(true);
    expect(result.sheet?.sections).toHaveLength(2);
  });

  it("accepts a sheet at the new Forge maximums — 20 sections, 15 points each", () => {
    const big = JSON.stringify({
      title: "Big sheet",
      subject: "Biology",
      color: "#6d8cff",
      sections: Array.from({ length: 20 }, (_, i) => ({
        title: `Section ${i + 1}`,
        points: Array.from({ length: 15 }, (_, j) => `Point ${j + 1}.`),
      })),
    });
    const result = validateCheatSheetJson(big);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(cheatSheetStats(result.sheet!)).toEqual({
      sections: 20,
      points: 300,
      filledPoints: 300,
    });
  });

  it("trims sections past the 20-section cap, with a warning saying what was cut", () => {
    const monster = JSON.stringify({
      title: "Monster sheet",
      subject: "Biology",
      color: "#6d8cff",
      sections: Array.from({ length: 25 }, (_, i) => ({
        title: `Section ${i + 1}`,
        points: [`Point 1.`],
      })),
    });
    const result = validateCheatSheetJson(monster);
    expect(result.ok).toBe(true);
    expect(result.sheet?.sections).toHaveLength(20);
    expect(result.sheet?.sections[19].title).toBe("Section 20");
    expect(result.warnings.join(" ")).toContain("25 sections");
    expect(result.warnings.join(" ")).toContain("dropped 5");
  });

  it("trims points past 15 per section, with a warning, and keeps the rest", () => {
    const dense = JSON.stringify({
      title: "Dense sheet",
      subject: "Biology",
      color: "#6d8cff",
      sections: [
        {
          title: "Packed",
          points: Array.from({ length: 18 }, (_, j) => `Point ${j + 1}.`),
        },
      ],
    });
    const result = validateCheatSheetJson(dense);
    expect(result.ok).toBe(true);
    expect(result.sheet?.sections[0].points).toHaveLength(15);
    expect(result.sheet?.sections[0].points[14].text).toBe("Point 15.");
    expect(result.warnings.join(" ")).toContain("18 points");
    expect(result.warnings.join(" ")).toContain("kept the first 15");
  });
});

describe("cheatSheetExceedsPageBudget — the print studio's one-page hint", () => {
  const sheetAtCap = {
    title: "At cap",
    subject: "Biology",
    color: "#6d8cff",
    sections: Array.from({ length: 20 }, (_, i) => ({
      id: `s${i}`,
      title: `Section ${i + 1}`,
      points: Array.from({ length: 15 }, (_, j) => ({ id: `p${i}-${j}`, text: `Point ${j + 1}.` })),
    })),
    id: "cs",
    createdAt: 0,
    updatedAt: 0,
  };

  it("is false at exactly the caps", () => {
    expect(cheatSheetExceedsPageBudget(sheetAtCap)).toBe(false);
  });

  it("is true past the section cap", () => {
    expect(
      cheatSheetExceedsPageBudget({
        ...sheetAtCap,
        sections: [...sheetAtCap.sections, { id: "s21", title: "One too many", points: [] }],
      }),
    ).toBe(true);
  });

  it("is true when one section has more points than the cap", () => {
    expect(
      cheatSheetExceedsPageBudget({
        ...sheetAtCap,
        sections: [
          {
            id: "s0",
            title: "Packed",
            points: Array.from({ length: 16 }, (_, j) => ({ id: `p${j}`, text: `Point ${j}.` })),
          },
        ],
      }),
    ).toBe(true);
  });
});

describe("blankCheatSheetSection", () => {
  it("starts with one empty point", () => {
    const section = blankCheatSheetSection("Topic");
    expect(section.title).toBe("Topic");
    expect(section.points).toHaveLength(1);
    expect(section.points[0].text).toBe("");
  });
});

describe("estimateCheatSheetFit — feature 133, fits on one page", () => {
  const sheetWithSections = (sectionCount: number, pointsPerSection: number): CheatSheet => {
    const sheet = createCheatSheet("Big sheet");
    sheet.sections = Array.from({ length: sectionCount }, (_, s) => ({
      id: `sec-${s}`,
      title: `Section ${s + 1}`,
      points: Array.from({ length: pointsPerSection }, (_, p) => ({
        id: `pt-${s}-${p}`,
        text: `Key point ${p + 1} with a short bit of text.`,
      })),
    }));
    return sheet;
  };

  it("a small sheet fits on one page", () => {
    const fit = estimateCheatSheetFit(sheetWithSections(3, 3));
    expect(fit.fitsOnePage).toBe(true);
    expect(fit.estimatedPages).toBe(1);
    expect(fit.sectionsOver).toEqual([]);
  });

  it("an 80-section sheet spills over and names the sections", () => {
    const fit = estimateCheatSheetFit(sheetWithSections(80, 5));
    expect(fit.fitsOnePage).toBe(false);
    expect(fit.estimatedPages).toBeGreaterThan(1);
    expect(fit.sectionsOver.length).toBeGreaterThan(0);
    // The first sections fit; the spill starts later in the sheet.
    expect(fit.sectionsOver[0]).toMatch(/^Section /);
    expect(fit.sectionsOver).not.toContain("Section 1");
  });

  it("compact mode pulls a borderline sheet back onto one page", () => {
    // Find a sheet size that overflows normal but fits compact.
    let found: CheatSheet | null = null;
    for (let sections = 6; sections <= 12; sections++) {
      const candidate = sheetWithSections(sections, 8);
      if (
        !estimateCheatSheetFit(candidate).fitsOnePage &&
        estimateCheatSheetFit(candidate, { compact: true }).fitsOnePage
      ) {
        found = candidate;
        break;
      }
    }
    expect(found).not.toBeNull();
    const normal = estimateCheatSheetFit(found!);
    const compact = estimateCheatSheetFit(found!, { compact: true });
    expect(normal.fitsOnePage).toBe(false);
    expect(compact.fitsOnePage).toBe(true);
    expect(compact.estimatedHeightMm).toBeLessThan(normal.estimatedHeightMm);
  });

  it("narrow margins give more room than wide ones", () => {
    const sheet = sheetWithSections(10, 6);
    const narrow = estimateCheatSheetFit(sheet, { margin: "narrow" });
    const wide = estimateCheatSheetFit(sheet, { margin: "wide" });
    expect(narrow.pageHeightMm).toBeGreaterThan(wide.pageHeightMm);
    expect(narrow.sectionsOver.length).toBeLessThanOrEqual(wide.sectionsOver.length);
  });

  it("an empty sheet fits", () => {
    const sheet = createCheatSheet("Empty");
    sheet.sections = [];
    expect(estimateCheatSheetFit(sheet).fitsOnePage).toBe(true);
  });
});
