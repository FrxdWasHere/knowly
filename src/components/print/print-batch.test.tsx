/**
 * Print batch (Dec 2026): density slider, friendly cover reset, LaTeX answer key.
 *
 * Item 1 — the default cover title is white: with the default options the
 * book cover paints --cover-ink from the classic dark navy design, and the
 * title reads that var. Friendly mode resets the cover to a white sheet
 * with dark ink instead.
 * Item 2 — spacing is a 60–150 slider (default 85): old string saves map
 * onto it exactly, the paper root carries --paper-gap, and the line height
 * is 1.55 × the factor.
 * Item 4 — LaTeX in an answer ($…$) or its explanation typesets in the
 * answer key exactly like the question does; no literal $ survives.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

import { CoursePaper } from "./course-paper";
import {
  SPACING_DEFAULT,
  SPACING_MAX,
  SPACING_MIN,
  SPACING_STEP,
  defaultCoursePrintOptions,
  normalizeSpacing,
} from "@/lib/print-options";
import { ModulePaper, defaultModulePrintOptions } from "./module-paper";
import type { Course, CourseModule, Module, Question } from "@/lib/types";

function q(overrides: Partial<Question> & { id: string }): Question {
  return {
    type: "short-answer",
    question: "Question?",
    answer: "Answer",
    difficulty: "easy",
    ...overrides,
  } satisfies Question;
}

const latexQuestion = q({
  id: "q-latex",
  type: "short-answer",
  question: "What is $x^2 + 1$ when $x = 2$?",
  answer: "$5$",
  explanation: "Because $2^2 + 1 = 5$.",
});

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
      { id: "block-markdown", type: "markdown", markdown: "Some prose.\n\nSecond paragraph." },
      { id: "block-checkpoint", type: "checkpoint", questionId: "q-latex" },
    ],
    questions: [latexQuestion, plainQuestion],
    linkedDeckIds: [],
    estimatedMinutes: 10,
    difficulty: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Module;
}

const courseModule: CourseModule = {
  id: "course-module",
  title: "Course Module",
  objectives: [],
  lessons: [
    {
      id: "lesson",
      title: "Lesson",
      objectives: [],
      blocks: [],
      questions: [latexQuestion, plainQuestion],
      linkedDeckIds: [],
    },
  ],
  linkedDeckIds: [],
};

function testCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [courseModule],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Course;
}

describe("normalizeSpacing — old saves keep working on the numeric slider", () => {
  it("maps old string saves to their exact factors", () => {
    expect(normalizeSpacing("compact")).toBe(90);
    expect(normalizeSpacing("normal")).toBe(100);
    expect(normalizeSpacing("relaxed")).toBe(114);
  });

  it("passes numbers through, clamped to the slider range", () => {
    expect(normalizeSpacing(85)).toBe(85);
    expect(normalizeSpacing(60)).toBe(60);
    expect(normalizeSpacing(150)).toBe(150);
    expect(normalizeSpacing(10)).toBe(SPACING_MIN);
    expect(normalizeSpacing(999)).toBe(SPACING_MAX);
    expect(normalizeSpacing(87.6)).toBe(88);
  });

  it("falls back to the default for anything else", () => {
    expect(normalizeSpacing(undefined)).toBe(SPACING_DEFAULT);
    expect(normalizeSpacing(null)).toBe(SPACING_DEFAULT);
    expect(normalizeSpacing("nope")).toBe(SPACING_DEFAULT);
    expect(normalizeSpacing(Number.NaN)).toBe(SPACING_DEFAULT);
  });

  it("the slider range and default are what the UI shows", () => {
    expect(SPACING_MIN).toBe(60);
    expect(SPACING_MAX).toBe(150);
    expect(SPACING_STEP).toBe(5);
    expect(SPACING_DEFAULT).toBe(85);
    expect(defaultCoursePrintOptions.spacing).toBe(85);
    expect(defaultModulePrintOptions.spacing).toBe(85);
  });
});

describe("density on the paper", () => {
  it("course paper sets --paper-gap from the slider and tightens the default line height", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(markup).toContain("--paper-gap:0.85");
    // default 85% of the 1.55 rhythm (computed, not a literal, so float
    // formatting can never drift the assertion)
    expect(markup).toContain(`line-height:${1.55 * 0.85}`);
    // the flow gaps scale off the same var
    expect(markup).toContain("calc(0.5rem*var(--paper-gap,1))");
  });

  it("module paper sets --paper-gap from the slider too", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("--paper-gap:0.85");
    expect(markup).toContain(`line-height:${1.55 * 0.85}`);
    // the flow gaps scale off the same var: question lines in rem…
    expect(markup).toContain("calc(0.5rem*var(--paper-gap,1))");
    // …and markdown paragraphs in em
    expect(markup).toContain("calc(0.55em*var(--paper-gap,1))");
  });

  it("a 60% slider value tightens both papers", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, spacing: 60 }}
      />,
    );
    expect(markup).toContain("--paper-gap:0.6");
    expect(markup).toContain(`line-height:${1.55 * 0.6}`);
  });
});

describe("cover title on the default path", () => {
  it("course cover title is white with the default options", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    // the book cover paints --cover-ink from the classic dark navy design…
    expect(markup).toContain("--cover-ink:#ffffff");
    // …and the title reads that var, so it prints white in default mode
    expect(markup).toContain("text-[color:var(--cover-ink)]");
  });

  it("module title page resets to a white sheet with dark ink in friendly mode", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, printStyle: "friendly" }}
      />,
    );
    expect(markup).toContain("--cover-ink:#1b2430");
    expect(markup).toContain("background:#ffffff");
  });
});

describe("LaTeX in the answer key", () => {
  it("course answers and explanations typeset instead of printing raw", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(markup).toContain("katex");
    // no literal $ survives anywhere on the paper — question, answer and
    // explanation all typeset
    expect(markup).not.toContain("$");
    // the plain answer still renders as plain text
    expect(markup).toContain("Paris");
  });

  it("module answers and explanations typeset instead of printing raw", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("katex");
    expect(markup).not.toContain("$");
    expect(markup).toContain("Paris");
  });
});

describe("density scales paragraph text, not just blocks", () => {
  it("the theme paragraph rules in styles.css scale with --paper-gap", () => {
    // WHY this test exists (Dec 2026, Fred's live-app finding): the slider
    // moved block gaps but paragraphs of text never moved. The cause was
    // src/styles.css pinning paragraph line-height and margins to the
    // theme's fixed values — .document-markdown p / li and the
    // .paper-markdown container — which beat the sheet's scaling line
    // height (inheritance) and the Tailwind [ &_p ] utilities (unlayered
    // author CSS beats the utilities layer). These rules must multiply the
    // theme values by --paper-gap (fallback 1, so screen rendering is
    // unchanged) or the density slider can never reach paragraph text.
    const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
    const markdownLineHeight = /\.document-markdown p,\s*\.document-markdown li\s*\{[^}]*\}/.exec(css);
    expect(markdownLineHeight?.[0]).toContain("var(--paper-gap");
    const markdownGap = /\.document-markdown p\s*\{[^}]*margin-block[^}]*\}/.exec(css);
    expect(markdownGap?.[0]).toContain("var(--paper-gap");
    const paperMarkdown = /\.paper-skin\[data-document-theme\] \.print-page \.paper-markdown\s*\{[^}]*\}/.exec(css);
    expect(paperMarkdown?.[0]).toContain("var(--paper-gap");
  });

  it("module checkpoint questions and answer-key items inherit the paper line height", () => {
    // WHY: both paragraphs pinned a fixed leading-relaxed (1.625), so they
    // never responded to the slider while the blocks around them did. They
    // must inherit the sheet's 1.55 × density line height, like the course
    // paper's question and answer text already do.
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).not.toContain("font-medium leading-relaxed text-pretty");
    expect(markup).not.toContain("min-w-0 text-[0.95em] leading-relaxed text-pretty");
    // …and the question + answer still render
    expect(markup).toContain("Checkpoint");
    expect(markup).toContain("Paris");
  });
});
