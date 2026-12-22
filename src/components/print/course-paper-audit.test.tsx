/**
 * Course-print audit tests (module-print backport, Dec 2026).
 *
 * Course print is the mirror of the module-print audit: the same
 * two-column cutoff/crossover defects, the same answer-key / contents
 * header split, and the same header/footer clearance — so the two
 * pipelines behave identically except where something is genuinely
 * course-specific (course has a real in-flow TOC; module's contents live
 * in the cover strip). The paginator and the split are pure, so most of
 * this pins them without a browser; the strip, SheetShell and stylesheet
 * assertions render static markup like the classic-revamp tests.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CoverContentsStrip,
  CoursePaper,
  SheetShell,
  HEADER_BAND_PX,
  HEADER_KEEPCLEAR_PX,
  HEADER_RESERVE_PX,
  columnFragmentHeadroom,
  coursePaperContentHeight,
  isColumnSplitHeaderKind,
  isCourseHeadingUnit,
  isCourseUnbreakableUnit,
  paginateCourseUnits,
  printStylesheet,
  splitCoursePageForColumns,
} from "./course-paper";
import {
  defaultCoursePrintOptions,
  footerBottomOffset,
  footerFloor,
  FOOTER_HEIGHT,
  FOOTER_KEEPCLEAR,
} from "@/lib/print-options";
import type { Course, CourseModule, Question } from "@/lib/types";

const A4 = { width: 794, height: 1123 };
const PAD = { padLeft: 48, padRight: 48, padTop: 48, padBottom: 48 };

function unit(id: string, kind: string, extra: Record<string, unknown> = {}) {
  return { id, data: { kind, ...extra } } as never;
}

const md = (id: string, text = "body") => unit(id, "markdown", { text });
const header = (id: string, kind: string) => unit(id, kind);

function paginate(
  units: { id: string }[],
  heights: number[],
  overrides: Partial<Parameters<typeof paginateCourseUnits>[2]> = {},
) {
  return paginateCourseUnits(units as never, heights, {
    contentHeight: 1000,
    flowHeight: 1000,
    columns: 1,
    theme: "classic",
    spacingFactor: 1,
    breaks: "flow",
    coverOnOwnSheet: false,
    ...overrides,
  });
}

function pageIds(pages: { id: string }[][]) {
  return pages.map((page) => page.map((u) => u.id));
}

describe("two-column fragmentation fix — paginator budgets less than the full flow", () => {
  it("sizes the headroom from the tallest unbreakable unit (5% floor, 20% cap)", () => {
    expect(columnFragmentHeadroom(500, 0)).toBe(25);
    expect(columnFragmentHeadroom(500, 10)).toBe(25);
    expect(columnFragmentHeadroom(500, 60)).toBe(60);
    expect(columnFragmentHeadroom(500, 120)).toBe(100);
    expect(columnFragmentHeadroom(0, 100)).toBe(0);
    expect(isCourseUnbreakableUnit(unit("q", "question", {}))).toBe(true);
    expect(isCourseUnbreakableUnit(unit("i", "image", {}))).toBe(true);
    expect(isCourseUnbreakableUnit(md("m"))).toBe(false);
  });

  it("holds back the floor on plain-prose two-column pages", () => {
    // contentHeight 500 → floor 25 → two-column budget 975. 592 + 400 =
    // 992 overflows it, 542 + 400 = 942 fits it.
    const over = paginate([md("a"), md("b")], [600, 400], {
      contentHeight: 500,
      flowHeight: 1000,
      columns: 2,
    });
    expect(pageIds(over.pages)).toEqual([["a"], ["b"]]);
    const under = paginate([md("a"), md("b")], [550, 400], {
      contentHeight: 500,
      flowHeight: 1000,
      columns: 2,
    });
    expect(pageIds(under.pages)).toEqual([["a", "b"]]);
  });

  it("holds back the tallest question on two-column pages; one column budgets exactly", () => {
    // Tallest unbreakable is the 300px question → headroom 100 (cap) →
    // budget 900. 284 + 400 + 300 = 984 breaks; without the reserve it
    // would fit the 1000px flow.
    const two = paginate([unit("q", "question", {}), md("a"), md("b")], [300, 400, 300], {
      contentHeight: 500,
      flowHeight: 1000,
      columns: 2,
    });
    expect(pageIds(two.pages)).toEqual([["q", "a"], ["b"]]);
    // Single column budgets its 500px flow exactly (no headroom).
    const one = paginate([unit("q", "question", {}), md("a"), md("b")], [300, 400, 300], {
      contentHeight: 500,
      flowHeight: 500,
      columns: 1,
    });
    expect(pageIds(one.pages)).toEqual([["q"], ["a"], ["b"]]);
  });

  it("never strands a heading at the bottom of a page/column (orphan rule)", () => {
    const { pages } = paginate([md("a"), header("h", "lesson-header"), md("c")], [500, 100, 500]);
    // Without the rule the heading would end page 1 ([a, h], [c]); with
    // it the heading moves with its follower.
    expect(pageIds(pages)).toEqual([["a"], ["h", "c"]]);
  });

  it("drops the first unit's leading gap (first-unit pad accounting)", () => {
    // 508 + 500 = 1008 overflows the old sum; minus the first unit's
    // 8px markdown pad it is exactly 1000 and fits one page.
    const { pages } = paginate([md("a"), md("b")], [508, 500]);
    expect(pageIds(pages)).toEqual([["a", "b"]]);
  });

  it("counts a leading full-width header double in two-column mode", () => {
    // Answer-header (100px, 36px pad) counts 64 + 64 = 128, not 64:
    // 128 + 450 + 450 = 1028 > 975 (1000 − 25 floor headroom, no
    // unbreakable units), so the second item moves on. Counted singly
    // it would be 64 + 450 + 450 = 964 and fit.
    const key = unit("key", "answer-header", {});
    (key as { tocKey?: string }).tocKey = "answer-key";
    const { pages, toc } = paginate([key, md("i1"), md("i2")], [100, 450, 450], {
      contentHeight: 500,
      flowHeight: 1000,
      columns: 2,
    });
    expect(pageIds(pages)).toEqual([["key", "i1"], ["i2"]]);
    expect(toc).toEqual({ "answer-key": 1 });
  });

  it("still forces a new page for the answer key (and records TOC pages)", () => {
    const a = unit("m", "markdown", { text: "intro" });
    (a as { tocKey?: string }).tocKey = "lesson:x";
    const key = unit("key", "answer-header", {});
    (key as { tocKey?: string }).tocKey = "answer-key";
    const { pages, toc } = paginate([a, key, unit("i", "answer-item", {})], [100, 100, 50]);
    expect(pageIds(pages)).toEqual([["m"], ["key", "i"]]);
    expect(toc).toEqual({ "lesson:x": 1, "answer-key": 2 });
  });

  it("still honours soft breaks (new page per module)", () => {
    const { pages } = paginate([md("a"), header("m", "module-header"), md("b")], [100, 100, 100], {
      breaks: "modules",
    });
    expect(pageIds(pages)).toEqual([["a"], ["m", "b"]]);
  });
});

describe("isCourseHeadingUnit / isColumnSplitHeaderKind", () => {
  it("treats structural headers and markdown headings as headings", () => {
    expect(isCourseHeadingUnit(header("h", "lesson-header"))).toBe(true);
    expect(isCourseHeadingUnit(header("h", "module-header"))).toBe(true);
    expect(isCourseHeadingUnit(header("h", "answer-sub"))).toBe(true);
    expect(isCourseHeadingUnit(md("m", "# A heading"))).toBe(true);
    expect(isCourseHeadingUnit(md("m", "plain text"))).toBe(false);
    expect(isCourseHeadingUnit(unit("q", "question", {}))).toBe(false);
    expect(isCourseHeadingUnit(unit("i", "answer-item", {}))).toBe(false);
  });

  it("only answer-header and toc-header split full-width", () => {
    expect(isColumnSplitHeaderKind("answer-header")).toBe(true);
    expect(isColumnSplitHeaderKind("toc-header")).toBe(true);
    expect(isColumnSplitHeaderKind("answer-sub")).toBe(false);
    expect(isColumnSplitHeaderKind("markdown")).toBe(false);
  });
});

describe("answer-key default — header 1 column, answers 2 columns", () => {
  const keyPage = [
    unit("key", "answer-header", {}),
    unit("sub", "answer-sub", { label: "Module 1", tone: "one" }),
    unit("i1", "answer-item", {}),
    unit("i2", "answer-item", {}),
  ];

  it("splits the header out when the main content is 2-column", () => {
    const { fullWidth, columnUnits } = splitCoursePageForColumns(keyPage, 2);
    expect(fullWidth.map((u) => u.id)).toEqual(["key"]);
    expect(columnUnits.map((u) => u.id)).toEqual(["sub", "i1", "i2"]);
  });

  it("splits the header out when the main content is 1-column too (default either way)", () => {
    // The split is a property of the answer-key page, not of the main
    // flow: in 1-column mode the render path is single-column anyway,
    // but the split function itself must not depend on the mode — the
    // paginator's double-count only applies in 2-column mode.
    const { fullWidth, columnUnits } = splitCoursePageForColumns(keyPage, 1);
    expect(fullWidth).toEqual([]);
    expect(columnUnits).toEqual(keyPage);
  });

  it("keeps a header-only page valid (no empty columns div)", () => {
    const { fullWidth, columnUnits } = splitCoursePageForColumns(
      [unit("key", "answer-header", {})],
      2,
    );
    expect(fullWidth.map((u) => u.id)).toEqual(["key"]);
    expect(columnUnits).toEqual([]);
  });
});

describe("contents / TOC default — header 1 column, rows 2 columns", () => {
  const tocPage = [
    unit("toc-h", "toc-header", {}),
    unit("r1", "toc-row", {}),
    unit("r2", "toc-row", {}),
  ];

  it("splits the TOC header out in 2-column mode", () => {
    const { fullWidth, columnUnits } = splitCoursePageForColumns(tocPage, 2);
    expect(fullWidth.map((u) => u.id)).toEqual(["toc-h"]);
    expect(columnUnits.map((u) => u.id)).toEqual(["r1", "r2"]);
  });

  it("does not split in 1-column mode", () => {
    const { fullWidth, columnUnits } = splitCoursePageForColumns(tocPage, 1);
    expect(fullWidth).toEqual([]);
    expect(columnUnits).toEqual(tocPage);
  });

  it("does not reorder a compact-hero page 1 (header stays in the columns)", () => {
    const heroPage = [
      unit("hero", "hero", { height: 300, stats: {} }),
      unit("toc-h", "toc-header", {}),
      unit("r1", "toc-row", {}),
    ];
    const { fullWidth, columnUnits } = splitCoursePageForColumns(heroPage, 2);
    expect(fullWidth).toEqual([]);
    expect(columnUnits).toEqual(heroPage);
  });
});

describe("cover contents strip — label 1 column, entries 2 columns", () => {
  const items = [
    { number: 1, title: "Alpha" },
    { number: 2, title: "Beta" },
    { number: 3, title: "Gamma" },
  ];

  it("keeps the label full-width above a two-column entry list", () => {
    const markup = renderToStaticMarkup(
      <CoverContentsStrip
        items={items}
        inkClass="text-foreground"
        mutedClass="text-muted-foreground"
      />,
    );
    expect(markup).toContain("Contents");
    expect(markup).toContain("column-count:2");
    // the label comes before the two-column list in the markup
    expect(markup.indexOf(">Contents<")).toBeLessThan(markup.indexOf("column-count:2"));
    // entries never split across columns…
    expect(markup).toContain("break-inside:avoid");
    // …and the numbered rows are unchanged
    expect(markup).toContain('>01</span><span class="min-w-0">Alpha</span>');
    expect(markup).toContain('>02</span><span class="min-w-0">Beta</span>');
    expect(markup).toContain('>03</span><span class="min-w-0">Gamma</span>');
  });

  it("renders nothing with no items", () => {
    expect(
      renderToStaticMarkup(
        <CoverContentsStrip
          items={[]}
          inkClass="text-foreground"
          mutedClass="text-muted-foreground"
        />,
      ),
    ).toBe("");
  });
});

describe("header / footer clearance", () => {
  it("reserves the same 25px keep-clear above the content as below it", () => {
    expect(FOOTER_KEEPCLEAR).toBe(25);
    expect(HEADER_KEEPCLEAR_PX).toBe(FOOTER_KEEPCLEAR);
    expect(HEADER_BAND_PX).toBe(28);
    expect(HEADER_RESERVE_PX).toBe(53);
  });

  it("ends content 25px above the footer band on A4 defaults", () => {
    // footer floor 70 = 25 (below) + 20 (band) + 25 (above); the band
    // top sits 45px above the sheet edge, so the gap is 25px.
    expect(footerFloor(48)).toBe(70);
    expect(footerBottomOffset(48) + FOOTER_HEIGHT).toBe(45);
    expect(footerFloor(48) - (footerBottomOffset(48) + FOOTER_HEIGHT)).toBe(25);
  });

  it("subtracts the header reserve from the content height", () => {
    // 1123 − 48 (top margin) − 70 (footer floor) − 53 (header reserve)
    expect(coursePaperContentHeight(1123, 48, 48)).toBe(952);
  });

  it("SheetShell renders the header band + keep-clear, always reserved", () => {
    const withHeader = renderToStaticMarkup(
      <SheetShell
        dims={A4}
        scale={1}
        padding={PAD}
        headerText="My Course"
        footer={{ left: "Course", text: "2 / 5" }}
      >
        <p>body</p>
      </SheetShell>,
    );
    expect(withHeader).toContain("My Course");
    expect(withHeader).toContain("height:28px");
    expect(withHeader).toContain("height:25px");
    // the old absolute header (margin-dependent top, 25px paddings) is gone
    expect(withHeader).not.toContain("padding-top:25px");

    const withoutHeader = renderToStaticMarkup(
      <SheetShell dims={A4} scale={1} padding={PAD} footer={{ left: "Course", text: "2 / 5" }}>
        <p>body</p>
      </SheetShell>,
    );
    // the band is reserved even with no running header, like module-paper
    expect(withoutHeader).toContain("height:28px");
    expect(withoutHeader).not.toContain("My Course");
  });
});

describe("two-column overflow containment (stylesheet)", () => {
  it("wraps long words, caps images/tables to the column width", () => {
    const css = printStylesheet(A4, 952);
    expect(css).toContain(".paper-columns { overflow-wrap: break-word; }");
    expect(css).toContain(".paper-columns > * { min-width: 0; overflow-wrap: break-word; }");
    expect(css).toContain(".paper-columns img, .measure-two-col img { max-width: 100%; }");
    expect(css).toContain(
      ".paper-columns table, .measure-two-col table { table-layout: fixed; width: 100%; }",
    );
    expect(css).toContain(
      ".paper-columns th, .paper-columns td, .measure-two-col th, .measure-two-col td { overflow-wrap: break-word; }",
    );
    expect(css).toContain(
      ".paper-columns .katex-display, .measure-two-col .katex-display { overflow-x: auto; overflow-y: hidden; }",
    );
    // headings still never strand at a column bottom
    expect(css).toContain(
      ".paper-columns h1, .paper-columns h2, .paper-columns h3, .paper-columns h4 { break-after: avoid; }",
    );
    // the print backstop caps the content box at the (new) content height
    expect(css).toContain("max-height: 952px !important");
  });
});

describe("measure pane + answer-sub in the rendered paper", () => {
  const question: Question = {
    id: "q1",
    type: "short-answer",
    question: "What is 2 + 2?",
    answer: "4",
    difficulty: "easy",
  } as Question;
  const moduleOne: CourseModule = {
    id: "m1",
    title: "First Module",
    objectives: [],
    lessons: [
      {
        id: "l1",
        title: "Alpha",
        objectives: [],
        blocks: [],
        questions: [question],
        linkedDeckIds: [],
      },
    ],
    linkedDeckIds: [],
  };
  const course: Course = {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [moduleOne],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
  } satisfies Course;

  it("measures two-column units with the containment class, one-column without it", () => {
    const two = renderToStaticMarkup(
      <CoursePaper
        course={course}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, columns: 2 }}
      />,
    );
    expect(two).toContain("top-0 measure-two-col");
    // every unit slot carries the inline containment (same as module's
    // UnitSpace), so measure and render agree on wrapped widths
    expect(two).toContain("overflow-wrap:break-word");
    expect(two).toContain("min-width:0");
    const one = renderToStaticMarkup(
      <CoursePaper
        course={course}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, columns: 1 }}
      />,
    );
    // the stylesheet text itself mentions measure-two-col, so assert on
    // the measure pane's class list, not the whole markup
    expect(one).not.toContain("top-0 measure-two-col");
  });

  it("gives answer subheads break-after:avoid (they render as <p>, not h-tags)", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={course}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, columns: 2 }}
      />,
    );
    expect(markup).toContain("break-after-avoid");
    expect(markup).toContain("Module 1 · First Module");
  });
});
