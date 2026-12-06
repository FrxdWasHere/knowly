/**
 * Course-paper measure helpers tests (#116).
 *
 * The measure effect itself needs a browser (getBoundingClientRect +
 * requestAnimationFrame), but the pieces that decide whether a
 * re-measure does any work — content fingerprints, the no-op layout
 * guard — are pure and tested here.
 */
import { describe, expect, it } from "vitest";
import {
  hashString,
  sameCourseLayout,
  sameCoursePages,
  unitContentFingerprint,
} from "./course-paper";

function markdownUnit(id: string, text: string) {
  return { id, data: { kind: "markdown", text } } as never;
}

describe("hashString (#116)", () => {
  it("is deterministic and distinguishes different content", () => {
    expect(hashString("hello")).toBe(hashString("hello"));
    expect(hashString("hello")).not.toBe(hashString("world"));
    expect(hashString("")).not.toBe(hashString("x"));
  });
});

describe("unitContentFingerprint (#116)", () => {
  it("changes when the unit content changes", () => {
    const a = markdownUnit("unit-1", "first");
    const b = markdownUnit("unit-1", "second");
    expect(unitContentFingerprint(a)).not.toBe(unitContentFingerprint(b));
  });

  it("is stable for identical content", () => {
    const a = markdownUnit("unit-1", "same");
    const b = markdownUnit("unit-1", "same");
    expect(unitContentFingerprint(a)).toBe(unitContentFingerprint(b));
  });

  it("fingerprints deck headers by deck id + question count, not content", () => {
    const deck = (id: string, count: number) =>
      ({
        id: "unit-9",
        data: {
          kind: "deck-header",
          deck: { id, questions: Array.from({ length: count }, (_, i) => ({ id: `q${i}` })) },
          index: 1,
        },
      }) as never;
    expect(unitContentFingerprint(deck("d1", 3))).toBe(unitContentFingerprint(deck("d1", 3)));
    expect(unitContentFingerprint(deck("d1", 3))).not.toBe(unitContentFingerprint(deck("d1", 4)));
    expect(unitContentFingerprint(deck("d1", 3))).not.toBe(unitContentFingerprint(deck("d2", 3)));
  });
});

describe("sameCoursePages / sameCourseLayout (#116)", () => {
  it("treats identical paginations as the same", () => {
    const a = markdownUnit("unit-1", "a");
    const b = markdownUnit("unit-2", "b");
    const pages = [[a], [b]];
    expect(sameCoursePages(pages, [[a], [b]])).toBe(true);
    expect(
      sameCourseLayout({ pages, toc: { "lesson:x": 2 } }, { pages, toc: { "lesson:x": 2 } }),
    ).toBe(true);
  });

  it("detects a unit moving pages", () => {
    const a = markdownUnit("unit-1", "a");
    const b = markdownUnit("unit-2", "b");
    expect(sameCoursePages([[a, b]], [[a], [b]])).toBe(false);
  });

  it("detects a replaced unit object on the same page", () => {
    const a = markdownUnit("unit-1", "a");
    const a2 = markdownUnit("unit-1", "a");
    expect(sameCoursePages([[a]], [[a2]])).toBe(false);
  });

  it("detects a changed TOC even when pages match", () => {
    const a = markdownUnit("unit-1", "a");
    const pages = [[a]];
    expect(
      sameCourseLayout({ pages, toc: { "lesson:x": 2 } }, { pages, toc: { "lesson:x": 3 } }),
    ).toBe(false);
    expect(sameCourseLayout({ pages, toc: { "lesson:x": 2 } }, { pages, toc: {} })).toBe(false);
  });

  it("a null previous layout is never the same", () => {
    expect(sameCourseLayout(null, { pages: [], toc: {} })).toBe(false);
  });
});
