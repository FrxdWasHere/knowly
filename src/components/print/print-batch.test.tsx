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
import { normalizeAnswerLines } from "@/components/print/course-paper";
import { ModulePaper, defaultModulePrintOptions } from "./module-paper";
import { ExamPaper } from "./exam-paper";
import { defaultExamOptions } from "@/lib/exam-print";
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
  it("course cover title is espresso with the default options", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    // the book cover paints --cover-ink from the classic Paper & Ink design…
    expect(markup).toContain("--cover-ink:#1b1610");
    // …and the title reads that var, so it prints espresso in default mode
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
    const markdownLineHeight = /\.document-markdown p,\s*\.document-markdown li\s*\{[^}]*\}/.exec(
      css,
    );
    expect(markdownLineHeight?.[0]).toContain("var(--paper-gap");
    const markdownGap = /\.document-markdown p\s*\{[^}]*margin-block[^}]*\}/.exec(css);
    expect(markdownGap?.[0]).toContain("var(--paper-gap");
    const paperMarkdown =
      /\.paper-skin\[data-document-theme\] \.print-page \.paper-markdown\s*\{[^}]*\}/.exec(css);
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

/* --------------------------------------------------------------------- *
 * Print polish (Dec 2026): one font, exam options ported to module and
 * course, covers all-white by default.
 * --------------------------------------------------------------------- */

const mcQuestion = q({
  id: "q-mc",
  type: "multiple-choice",
  question: "Which city is the capital of France?",
  options: ["Paris", "London", "Rome"],
  answer: "Paris",
});

const shortQuestion = q({
  id: "q-short",
  type: "short-answer",
  question: "What is the capital of France?",
  answer: "Paris",
});

/** One lesson, one question — so ruled-line counts are exact. */
function singleQuestionCourse(question: Question): Course {
  return testCourse({
    modules: [
      {
        id: "course-module",
        title: "Course Module",
        objectives: [],
        lessons: [
          {
            id: "lesson",
            title: "Lesson",
            objectives: [],
            blocks: [],
            questions: [question],
            linkedDeckIds: [],
          },
        ],
        linkedDeckIds: [],
      },
    ],
  });
}

/** One checkpoint, one question — so ruled-line counts are exact. */
function singleCheckpointModule(question: Question): Module {
  return testModule({
    blocks: [{ id: "block-checkpoint", type: "checkpoint", questionId: question.id }],
    questions: [question],
  });
}

/** Exact ruled-line divs (section headers carry an extra pb-2, so they never match). */
function ruledLineCount(markup: string): number {
  return markup.split('class="border-b border-border"').length - 1;
}

describe("one font — every theme prints in the default font", () => {
  it("exam paper pins both document font vars, whatever font is saved", () => {
    for (const fontFamily of ["mono", "handwritten"] as const) {
      const markup = renderToStaticMarkup(
        <ExamPaper
          questions={[shortQuestion]}
          options={{ ...defaultExamOptions(), theme: "terminal", fontFamily }}
        />,
      );
      expect(markup).toContain("--document-body-font:var(--font-sans-family)");
      expect(markup).toContain("--document-heading-font:var(--font-sans-family)");
      // the saved font never reaches the paper — not even as an inline stack
      expect(markup).not.toContain("Courier New");
      expect(markup).not.toContain("Comic Sans");
    }
  });

  it("course paper pins the default font for a non-default theme", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "lab-report", typeface: "serif" }}
      />,
    );
    expect(markup).toContain("--document-body-font:var(--font-sans-family)");
    expect(markup).toContain("--document-heading-font:var(--font-sans-family)");
    // the lab-report theme's own body font is Arial; the saved typeface is
    // Georgia — neither may survive on the paper
    expect(markup).toContain("font-family:var(--font-sans-family)");
    expect(markup).not.toContain("Georgia");
    expect(markup).not.toContain("Arial, Helvetica");
  });

  it("module paper pins the default font for a non-default theme", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, theme: "terminal", typeface: "serif" }}
      />,
    );
    expect(markup).toContain("--document-body-font:var(--font-sans-family)");
    expect(markup).toContain("--document-heading-font:var(--font-sans-family)");
    expect(markup).toContain("font-family:var(--font-sans-family)");
    expect(markup).not.toContain("Georgia");
  });

  it("the saved typeface field still exists for old saves (paper ignores it)", () => {
    expect(defaultCoursePrintOptions.typeface).toBe("theme");
    expect(defaultModulePrintOptions.typeface).toBe("sans");
    expect(defaultExamOptions().fontFamily).toBe("default");
  });
});

describe("ported exam options — question numbering", () => {
  it("course: Q1. and (1) styles reach the lesson questions and the key", () => {
    for (const [numberStyle, label] of [
      ["dot", "1."],
      ["q", "Q1."],
      ["paren", "(1)"],
    ] as const) {
      const markup = renderToStaticMarkup(
        <CoursePaper
          course={singleQuestionCourse(shortQuestion)}
          progress={undefined}
          decks={[]}
          options={{ ...defaultCoursePrintOptions, theme: "module", numberStyle }}
        />,
      );
      expect(markup).toContain(`>${label}</span>`);
    }
  });

  it("course: the classic chip shows Q1 / (1) instead of the bare number", () => {
    const qStyle = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(shortQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, numberStyle: "q" }}
      />,
    );
    expect(qStyle).toContain("classic-number-chip");
    expect(qStyle).toContain(">Q1</span>");
    const parenStyle = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(shortQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, numberStyle: "paren" }}
      />,
    );
    expect(parenStyle).toContain(">(1)</span>");
  });

  it("module: Q1. and (1) styles reach the checkpoint and the key", () => {
    for (const [numberStyle, label] of [
      ["dot", "1."],
      ["q", "Q1."],
      ["paren", "(1)"],
    ] as const) {
      const markup = renderToStaticMarkup(
        <ModulePaper
          module={singleCheckpointModule(shortQuestion)}
          decks={[]}
          options={{ ...defaultModulePrintOptions, theme: "module", numberStyle }}
        />,
      );
      // the answer-key prefix always carries the full label…
      expect(markup).toContain(`>${label}</span>`);
      // …and the badge/chip carries the same style without the dot
      expect(markup).toContain(`>${label.replace(".", "")}</span>`);
    }
  });

  it("module: the classic chip shows Q1 instead of the bare number", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={singleCheckpointModule(shortQuestion)}
        decks={[]}
        options={{ ...defaultModulePrintOptions, numberStyle: "q" }}
      />,
    );
    expect(markup).toContain("classic-number-chip");
    expect(markup).toContain(">Q1</span>");
  });
});

describe("ported exam options — option letters and answer lines", () => {
  it("course: lowercase choice letters reach multiple-choice options", () => {
    const lower = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(mcQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "module", optionCase: "lower" }}
      />,
    );
    expect(lower).toContain(">a.</span>");
    expect(lower).toContain(">b.</span>");
    expect(lower).not.toContain(">A.</span>");
    const upper = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(mcQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "module", optionCase: "upper" }}
      />,
    );
    expect(upper).toContain(">A.</span>");
    expect(upper).toContain(">B.</span>");
  });

  it("module: lowercase choice letters reach checkpoint options", () => {
    const lower = renderToStaticMarkup(
      <ModulePaper
        module={singleCheckpointModule(mcQuestion)}
        decks={[]}
        options={{ ...defaultModulePrintOptions, theme: "module", optionCase: "lower" }}
      />,
    );
    expect(lower).toContain(">a.</span>");
    expect(lower).not.toContain(">A.</span>");
  });

  it("normalizeAnswerLines clamps to the 1–8 slider, default 2", () => {
    expect(normalizeAnswerLines(5)).toBe(5);
    expect(normalizeAnswerLines(1)).toBe(1);
    expect(normalizeAnswerLines(8)).toBe(8);
    expect(normalizeAnswerLines(99)).toBe(8);
    expect(normalizeAnswerLines(0)).toBe(1);
    expect(normalizeAnswerLines(undefined)).toBe(2);
    expect(normalizeAnswerLines("nope")).toBe(2);
    expect(defaultCoursePrintOptions.answerLines).toBe(2);
    expect(defaultModulePrintOptions.answerLines).toBe(2);
  });

  it("course: answerLines sets the ruled lines after an open question", () => {
    const five = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(shortQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, answerLines: 5 }}
      />,
    );
    expect(ruledLineCount(five)).toBe(5);
    const two = renderToStaticMarkup(
      <CoursePaper
        course={singleQuestionCourse(shortQuestion)}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, answerLines: 2 }}
      />,
    );
    expect(ruledLineCount(two)).toBe(2);
  });

  it("module: answerLines sets the ruled lines after a checkpoint", () => {
    const five = renderToStaticMarkup(
      <ModulePaper
        module={singleCheckpointModule(shortQuestion)}
        decks={[]}
        options={{ ...defaultModulePrintOptions, answerLines: 5 }}
      />,
    );
    expect(ruledLineCount(five)).toBe(5);
  });
});

describe("ported exam options — cover title alignment (course)", () => {
  it("centred aligns the book-cover title block", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, headerAlign: "center" }}
      />,
    );
    expect(markup).toContain('class="my-auto py-10 text-center"');
  });

  it("left (the default) keeps the book-cover title block left-aligned", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(markup).toContain('class="my-auto py-10"');
    expect(markup).not.toContain('class="my-auto py-10 text-center"');
    expect(defaultCoursePrintOptions.headerAlign).toBe("left");
  });

  it("centred aligns the classic cover title block too", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{
          ...defaultCoursePrintOptions,
          coverStyle: "classic",
          headerAlign: "center",
        }}
      />,
    );
    expect(markup).toContain("items-center text-center");
  });

  it("centred aligns the compact hero title", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{
          ...defaultCoursePrintOptions,
          heroLayout: "compact",
          headerAlign: "center",
        }}
      />,
    );
    expect(markup).toContain("text-[color:var(--cover-ink)] text-center");
  });
});

describe("covers read cover ink by default, classic is Paper & Ink", () => {
  it("course: every line on the default cover reads the cover ink", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    // the default cover is classic Paper & Ink, so its ink is espresso…
    expect(markup).toContain("--cover-ink:#1b1610");
    // …and the stat values pin that ink explicitly instead of inheriting it
    expect(markup).toContain('tabular-nums text-[color:var(--cover-ink)]">');
    // no cover line falls back to the document ink: everything from the
    // cover-art div on is cover tokens (the measure pane before it is the
    // only place document ink classes may appear)
    const coverStart = markup.indexOf('class="cover-art');
    const cover = markup.slice(coverStart, markup.indexOf("Printed study pack", coverStart));
    expect(cover).not.toContain("text-foreground");
    expect(cover).not.toContain("text-muted-foreground");
  });

  it("module: every line on the default title page reads the cover ink", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("--cover-ink:#1b1610");
    const cover = markup.slice(markup.indexOf('class="module-hero'));
    expect(cover).not.toContain("text-foreground");
    expect(cover).not.toContain("text-muted-foreground");
  });

  it("course: the classic cover style is untouched — white page, dark title", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, coverStyle: "classic" }}
      />,
    );
    // no themed cover art at all on the plain white title page…
    expect(markup).not.toContain('class="cover-art');
    // …and the title + contents strip read the dark document ink
    expect(markup).toContain('class="text-[2.7em] font-bold leading-[1.06] tracking-tight"');
    expect(markup).toContain("leading-snug text-foreground");
  });
});

describe("exam accent text — contrast-adjusted token (round 4)", () => {
  it("classic + mustard: masthead/Total text reads --document-accent, not the raw accent", () => {
    const markup = renderToStaticMarkup(
      <ExamPaper
        questions={[plainQuestion]}
        options={{
          ...defaultExamOptions(),
          theme: "classic",
          palette: "mustard",
          headerText: "Knowly",
          showPoints: true,
        }}
      />,
    );
    // Raw mustard stays available for borders…
    expect(markup).toContain("--exam-accent:#a9760a");
    // …but no text site reads it (3.78:1 on classic paper); the
    // document accent is deepened to AA by documentThemeStyle.
    expect(markup).not.toContain("text-[var(--exam-accent)]");
    expect(markup).toContain("text-[var(--document-accent)]");
    const documentAccent = markup.match(/--document-accent:([^;]+);/)?.[1];
    expect(documentAccent).toBeDefined();
    expect(documentAccent).not.toBe("#a9760a");
  });
});

describe("exam footer — never split across pages in print", () => {
  it("the exam print CSS keeps the footer (and the answer-key heading) intact", () => {
    const markup = renderToStaticMarkup(
      <ExamPaper
        questions={[shortQuestion]}
        options={{ ...defaultExamOptions(), includeAnswerKey: true }}
      />,
    );
    expect(markup).toContain(".exam-footer { break-inside: avoid;");
    expect(markup).toContain(".exam-answer-key h3 { break-after: avoid;");
    expect(markup).toContain("exam-footer");
  });
});
