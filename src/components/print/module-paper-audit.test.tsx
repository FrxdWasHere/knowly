/**
 * Module print audit (Dec 2026): two-column cutoff/crossover fix, answer-key
 * header-1-column / answers-2-column default, header/footer keep-clear.
 *
 * The paginator and the page-body partition are pure and tested here without
 * a browser; the render assertions use renderToStaticMarkup, which exercises
 * the same UnitSpace / ModulePageBody code the preview runs.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  MODULE_CONTENT_BOTTOM_CLEAR_PX,
  MODULE_CONTENT_TOP_CLEAR_PX,
  MODULE_FOOTER_BAND_PX,
  ModulePageBody,
  ModulePaper,
  columnFragmentHeadroom,
  defaultModulePrintOptions,
  moduleContentHeight,
  modulePrintStylesheet,
  paginateModuleUnits,
  partitionAnswerKeyUnits,
} from "./module-paper";
import { FOOTER_HEIGHT, FOOTER_KEEPCLEAR, footerFloor } from "@/lib/print-options";
import type { Module, Question } from "@/lib/types";

function q(overrides: Partial<Question> & { id: string }): Question {
  return {
    type: "short-answer",
    question: "Question?",
    answer: "Answer",
    difficulty: "easy",
    ...overrides,
  } satisfies Question;
}

const plainQuestion = q({
  id: "q-plain",
  type: "short-answer",
  question: "What is the capital of France?",
  answer: "Paris",
  explanation: "Paris is the capital of France.",
});

function testModule(overrides: Partial<Module> = {}): Module {
  return {
    id: "module",
    title: "Module",
    subject: "Math",
    color: "#123456",
    emoji: "📘",
    tags: [],
    isSTEM: false,
    needsEquations: false,
    needsGraphs: false,
    objectives: [],
    blocks: [
      {
        id: "block-markdown",
        type: "markdown",
        markdown: "# First section\n\nSome prose.\n\n# Second section\n\nMore prose.",
      },
      { id: "block-checkpoint", type: "checkpoint", questionId: "q-plain" },
    ],
    questions: [plainQuestion],
    linkedDeckIds: [],
    estimatedMinutes: 10,
    difficulty: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Module;
}

/** Paginator units: heights are the measured box heights, pad included. */
const unit = (id: string, kind: string, extra: Record<string, unknown> = {}) =>
  ({ id, data: { kind, ...extra } }) as never;

const para = (id: string, height: number) => ({
  unit: unit(id, "markdown", { text: "Prose." }),
  height,
});
const blurb = (id: string, height: number) => ({
  unit: unit(id, "markdown", { text: "| a | b |", blurb: true }),
  height,
});

describe("columnFragmentHeadroom", () => {
  it("keeps a 5% floor so plain-prose pages still hold slack for a heading hop", () => {
    expect(columnFragmentHeadroom(1000, 0)).toBe(50);
    expect(columnFragmentHeadroom(1000, 20)).toBe(50);
  });

  it("tracks the largest unbreakable unit — the waste one forced move can leave", () => {
    expect(columnFragmentHeadroom(1000, 120)).toBe(120);
  });

  it("caps at 20% of a column so one giant table chunk cannot starve a page", () => {
    expect(columnFragmentHeadroom(1000, 500)).toBe(200);
  });

  it("is zero without a content height", () => {
    expect(columnFragmentHeadroom(0, 300)).toBe(0);
  });
});

describe("paginateModuleUnits — two-column headroom", () => {
  it("splits a page the old exact-2x budget would have kept whole (the cutoff)", () => {
    // 16 paragraphs + one 300px table chunk: the flow lands at 1967px of a
    // 2000px two-column budget, so the old paginator kept it on one sheet
    // and the balanced columns then clipped the excess at the ceiling.
    const paras = Array.from({ length: 16 }, (_, i) => para(`p${i}`, 100));
    const table = blurb("table", 300);
    const units = [...paras.map((p) => p.unit), table.unit];
    const heights = [...paras.map((p) => p.height), table.height];
    const args = { units, heights, contentHeight: 1000, flowHeight: 2000, columns: 2 as const };
    // headroom is 200 (the 300px table, capped at 20%), so the budget is 1800
    expect(paginateModuleUnits(args)).toHaveLength(2);
    // …while the same flow under a single-column budget of 2000 stays whole,
    // proving the reserve applies to two-column pages only
    expect(paginateModuleUnits({ ...args, columns: 1 as const })).toHaveLength(1);
  });

  it("still fills a plain-prose two-column page to the reserved budget", () => {
    const paras = Array.from({ length: 19 }, (_, i) => para(`p${i}`, 100));
    const pages = paginateModuleUnits({
      units: paras.map((p) => p.unit),
      heights: paras.map((p) => p.height),
      contentHeight: 1000,
      flowHeight: 2000,
      columns: 2,
    });
    expect(pages).toHaveLength(1);
    expect(pages[0]).toHaveLength(19);
  });

  it("keeps the answer-header forced break: the key always starts a fresh page", () => {
    const units = [
      unit("p1", "markdown", { text: "Prose." }),
      unit("ah", "answer-header"),
      unit("a1", "answer-item", { number: 1, questionId: "q-plain" }),
    ];
    const pages = paginateModuleUnits({
      units,
      heights: [100, 60, 40],
      contentHeight: 1000,
      flowHeight: 1000,
      columns: 1,
    });
    expect(pages).toHaveLength(2);
    expect(pages[1][0].data.kind).toBe("answer-header");
  });

  it("keeps the heading-orphan rule at the page boundary", () => {
    const units = [
      unit("p1", "markdown", { text: "Prose." }),
      unit("h", "markdown", { text: "## Heading" }),
      unit("p2", "markdown", { text: "Following prose." }),
    ];
    // the heading lands at 492px; heading + what follows (560px) does not
    // fit in the 1000px page, so the heading moves to the next page too
    const pages = paginateModuleUnits({
      units,
      heights: [500, 60, 500],
      contentHeight: 1000,
      flowHeight: 1000,
      columns: 1,
    });
    expect(pages).toHaveLength(2);
    expect(pages[1][0].data.kind).toBe("markdown");
    expect((pages[1][0].data as { text: string }).text).toBe("## Heading");
  });
});

describe("partitionAnswerKeyUnits", () => {
  it("splits the leading answer-header off the rest of the page", () => {
    const header = unit("ah", "answer-header");
    const a1 = unit("a1", "answer-item", { number: 1, questionId: "q-plain" });
    const a2 = unit("a2", "answer-item", { number: 2, questionId: "q-plain" });
    expect(partitionAnswerKeyUnits([header, a1, a2])).toEqual({ header: [header], rest: [a1, a2] });
  });

  it("leaves a lesson page untouched — no header, everything stays in the flow", () => {
    const p1 = unit("p1", "markdown", { text: "Prose." });
    expect(partitionAnswerKeyUnits([p1])).toEqual({ header: [], rest: [p1] });
    expect(partitionAnswerKeyUnits([])).toEqual({ header: [], rest: [] });
  });
});

describe("ModulePageBody — answer key default (header 1 column, answers 2)", () => {
  const keyUnits = [
    unit("ah", "answer-header"),
    unit("a1", "answer-item", { number: 1, questionId: "q-plain" }),
  ];

  it("columns=2: the header renders full-width ABOVE .paper-columns, items inside it", () => {
    const markup = renderToStaticMarkup(
      <ModulePageBody
        pageUnits={keyUnits}
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, columns: 2 }}
        spacingFactor={1}
      />,
    );
    expect(markup).toContain("Answer key");
    expect(markup).toContain('class="paper-columns"');
    // header text first, then the columns div, then the answer item text
    expect(markup.indexOf("Answer key")).toBeLessThan(markup.indexOf('class="paper-columns"'));
    expect(markup.indexOf("capital of France")).toBeGreaterThan(
      markup.indexOf('class="paper-columns"'),
    );
  });

  it("columns=1: the same answer-key page has no columns div at all", () => {
    const markup = renderToStaticMarkup(
      <ModulePageBody
        pageUnits={keyUnits}
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, columns: 1 }}
        spacingFactor={1}
      />,
    );
    expect(markup).toContain("Answer key");
    expect(markup).toContain("capital of France");
    expect(markup).not.toContain('class="paper-columns"');
  });

  it("columns=2: a lesson page (no answer-header) flows whole into the columns", () => {
    const markup = renderToStaticMarkup(
      <ModulePageBody
        pageUnits={[unit("p1", "markdown", { text: "Some prose." })]}
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, columns: 2 }}
        spacingFactor={1}
      />,
    );
    expect(markup).toContain('class="paper-columns"');
    expect(markup).toContain("Some prose.");
  });

  it("every unit is width-constrained: no content can paint across the gap", () => {
    const markup = renderToStaticMarkup(
      <ModulePageBody
        pageUnits={keyUnits}
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, columns: 2 }}
        spacingFactor={1}
      />,
    );
    expect(markup).toContain("overflow-wrap:break-word");
    expect(markup).toContain("min-width:0");
  });
});

describe("header/footer clearance — the shared keep-clear model", () => {
  it("uses the shared values: 25px clear top and bottom, 20px footer band", () => {
    expect(MODULE_CONTENT_TOP_CLEAR_PX).toBe(FOOTER_KEEPCLEAR);
    expect(MODULE_CONTENT_BOTTOM_CLEAR_PX).toBe(FOOTER_KEEPCLEAR);
    expect(FOOTER_KEEPCLEAR).toBe(25);
    expect(MODULE_FOOTER_BAND_PX).toBe(FOOTER_HEIGHT);
    expect(FOOTER_HEIGHT).toBe(20);
  });

  it("A4, default 48px margins: content is 929px tall (was 957px)", () => {
    // 1123 - 48 (top margin) - max(48 + 20 + 25, footerFloor(48) = 70)
    //      - 28 (header band) - 25 (top keep-clear) = 929
    expect(footerFloor(48)).toBe(70);
    expect(moduleContentHeight(1123, 48, 48)).toBe(929);
  });

  it("a tiny bottom margin still respects footerFloor, not just margin + band + clear", () => {
    // max(10 + 20 + 25, footerFloor(10) = 70) = 70, so 1123 - 48 - 70 - 28 - 25
    expect(moduleContentHeight(1123, 48, 10)).toBe(952);
  });
});

describe("print stylesheet — two-column containment, footer ceiling intact", () => {
  const css = modulePrintStylesheet({ width: 794, height: 1123 }, 929);

  it("keeps the PR #50 hard ceiling: content is clipped at the budget, never overprinted", () => {
    expect(css).toContain(".print-page .paper-content {");
    expect(css).toContain("max-height: 929px !important;");
    expect(css).toContain("overflow: hidden !important;");
  });

  it("keeps long words, URLs and tables inside their own column", () => {
    expect(css).toContain(".paper-columns { overflow-wrap: break-word; }");
    expect(css).toContain(".paper-columns > * { min-width: 0; overflow-wrap: break-word; }");
    expect(css).toContain(
      ".paper-columns table, .measure-two-col table { table-layout: fixed; width: 100%; }",
    );
    expect(css).toContain(
      ".paper-columns th, .paper-columns td, .measure-two-col th, .measure-two-col td { overflow-wrap: break-word; }",
    );
  });

  it("caps images and display math at the column width (ported from course-paper)", () => {
    expect(css).toContain(".paper-columns img, .measure-two-col img { max-width: 100%; }");
    expect(css).toContain(
      ".paper-columns .katex-display, .measure-two-col .katex-display { overflow-x: auto; overflow-y: hidden; }",
    );
  });

  it("keeps the heading rule that moves a stranded heading to the next column", () => {
    expect(css).toContain(
      ".paper-columns h1, .paper-columns h2, .paper-columns h3, .paper-columns h4 { break-after: avoid; }",
    );
  });
});

describe("contents — on the cover, not a contents page (the module difference)", () => {
  it("module has no includeContents option and no contents page", () => {
    expect("includeContents" in defaultModulePrintOptions).toBe(false);
  });

  it("the cover renders the contents strip from the module's sections", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("Contents");
    expect(markup).toContain("First section");
    expect(markup).toContain("Second section");
  });
});
