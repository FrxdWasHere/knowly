import { describe, expect, it } from "vitest";
import {
  buildFacets,
  clampPercent,
  facetMatches,
  matchesQuery,
  parseLibraryView,
  progressFraction,
  readLibraryView,
  ringGeometry,
  visibleFacets,
  writeLibraryView,
  type Facet,
} from "./library-study-logic";

describe("buildFacets", () => {
  it("counts values, dedupes within an item, and sorts by count then name", () => {
    const decks = [
      { subject: "Biology", tags: ["cells", "exam", "cells"] },
      { subject: "biology", tags: ["Cells"] },
      { subject: "Math", tags: ["exam"] },
      { subject: "  ", tags: ["", "  "] },
    ];
    expect(buildFacets(decks, (d) => [d.subject])).toEqual([
      { value: "Biology", count: 2 },
      { value: "Math", count: 1 },
    ]);
    expect(buildFacets(decks, (d) => d.tags)).toEqual([
      { value: "cells", count: 2 },
      { value: "exam", count: 2 },
    ]);
  });

  it("returns no facets for an empty library", () => {
    expect(buildFacets([], () => ["x"])).toEqual([]);
  });
});

describe("facetMatches / matchesQuery", () => {
  it("treats a null facet as all and matches case-insensitively", () => {
    expect(facetMatches(null, [])).toBe(true);
    expect(facetMatches("Biology", ["biology"])).toBe(true);
    expect(facetMatches("Biology", ["Math"])).toBe(false);
  });

  it("matches a trimmed query against any haystack", () => {
    expect(matchesQuery("  cell ", ["Photosynthesis", "Cell biology"])).toBe(true);
    expect(matchesQuery("", ["anything"])).toBe(true);
    expect(matchesQuery("zzz", ["Cell biology"])).toBe(false);
  });
});

describe("visibleFacets", () => {
  const facets: Facet[] = Array.from({ length: 20 }, (_, i) => ({
    value: `tag-${i}`,
    count: 20 - i,
  }));

  it("caps the row and reports the hidden count", () => {
    const { shown, hiddenCount } = visibleFacets(facets, null, false);
    expect(shown).toHaveLength(12);
    expect(hiddenCount).toBe(8);
  });

  it("never hides the selected facet behind the fold", () => {
    const { shown, hiddenCount } = visibleFacets(facets, "tag-19", false);
    expect(shown.map((f) => f.value)).toContain("tag-19");
    expect(hiddenCount).toBe(7);
  });

  it("shows everything when expanded", () => {
    expect(visibleFacets(facets, null, true)).toEqual({ shown: facets, hiddenCount: 0 });
  });
});

describe("library view persistence", () => {
  it("parses only the two known views", () => {
    expect(parseLibraryView("list")).toBe("list");
    expect(parseLibraryView("grid")).toBe("grid");
    expect(parseLibraryView("banana")).toBe("grid");
    expect(parseLibraryView(null)).toBe("grid");
    expect(parseLibraryView(undefined)).toBe("grid");
  });

  it("round-trips through device-local storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    writeLibraryView("knowly.library-view.decks.v1", "list", storage);
    expect(readLibraryView("knowly.library-view.decks.v1", storage)).toBe("list");
    expect(readLibraryView("knowly.library-view.courses.v1", storage)).toBe("grid");
  });

  it("degrades to grid when storage throws or is absent", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readLibraryView("k", throwing)).toBe("grid");
    expect(() => writeLibraryView("k", "list", throwing)).not.toThrow();
    expect(readLibraryView("k", null)).toBe("grid");
    expect(() => writeLibraryView("k", "list", null)).not.toThrow();
  });
});

describe("progress maths", () => {
  it("clamps percents and fractions", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(progressFraction(1, 4)).toBe(0.25);
    expect(progressFraction(9, 4)).toBe(1);
    expect(progressFraction(0, 0)).toBe(0);
  });

  it("computes ring geometry with a clamped value", () => {
    const half = ringGeometry(50, 112, 9);
    expect(half.pct).toBe(50);
    expect(half.offset).toBeCloseTo(half.circumference / 2);
    expect(ringGeometry(250, 112, 9).offset).toBe(0);
    expect(ringGeometry(-10, 112, 9).offset).toBeCloseTo(ringGeometry(0, 112, 9).circumference);
  });
});
