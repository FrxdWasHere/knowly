import { describe, expect, it } from "vitest";

import { countPageSearchMatches, pageSearchHaystack } from "./page-search";

/**
 * Find-on-page haystack assembly (CodeRabbit PR #127 re-review):
 * inline markup splits a visible phrase across text nodes, and the
 * spaces already present at those boundaries must not double up
 * and break the match. The tools-panel exclusion happens in the
 * TreeWalker that collects `parts` (unchanged); these tests cover
 * the assembly of the collected page text.
 */
describe("page search haystack", () => {
  it("matches a phrase split across inline text nodes", () => {
    // "3 of <b>10</b> cards" collects as three nodes.
    const parts = ["3 of ", "10", " cards"];
    expect(pageSearchHaystack(parts)).toBe("3 of 10 cards");
    expect(countPageSearchMatches(parts, "of 10 cards")).toBe(1);
  });

  it("separates text from adjacent elements with no source spacing", () => {
    expect(countPageSearchMatches(["of", "10", "cards"], "of 10 cards")).toBe(1);
    expect(countPageSearchMatches(["of 10", "cards"], "of 10 cards")).toBe(1);
  });

  it("normalises whitespace and case in both haystack and query", () => {
    const parts = ["Progress:\n  3   OF ", "10", "\tcards  total"];
    expect(countPageSearchMatches(parts, "of   10 cards")).toBe(1);
    expect(countPageSearchMatches(parts, "  OF 10 CARDS ")).toBe(1);
  });

  it("counts every occurrence and reports zero for absent or empty queries", () => {
    const parts = ["10 cards, ", "10", " cards"];
    expect(countPageSearchMatches(parts, "10 cards")).toBe(2);
    expect(countPageSearchMatches(parts, "11 cards")).toBe(0);
    expect(countPageSearchMatches(parts, "   ")).toBe(0);
    expect(countPageSearchMatches([], "10 cards")).toBe(0);
  });
});
