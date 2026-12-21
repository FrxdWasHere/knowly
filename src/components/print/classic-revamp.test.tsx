/**
 * Classic revamp (Dec 2026): the classic theme looks professional and
 * textbook-like across the whole paper — not just the cover — while keeping
 * its formal black-and-white identity. Structure and typography do the work;
 * the palette is untouched.
 *
 * 1. Lesson headings: small-caps eyebrow kicker ("LESSON 01") in the accent
 *    with a hairline rule under the heading.
 * 2. Question numbers in small accent chips, in the lesson flow and the
 *    answer key, on both papers.
 * 3. Contents strip on the cover listing the lessons (course) / sections
 *    (module), numbered in order.
 * 4. Footer with title + page number and a hairline above it on content
 *    pages (the cover keeps its own treatment).
 * 5. A touch more air before the big structural breaks (textbook rhythm).
 *
 * Everything is classic-only: other themes render exactly as before.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { CoursePaper, SheetShell, classicUnitSpace } from "./course-paper";
import { courseLessonList, defaultCoursePrintOptions, isClassicTheme } from "@/lib/print-options";
import {
  ModulePaper,
  ModuleSheet,
  defaultModulePrintOptions,
  moduleSectionList,
} from "./module-paper";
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

const courseModuleOne: CourseModule = {
  id: "course-module-one",
  title: "First Module",
  objectives: [],
  lessons: [
    {
      id: "lesson-alpha",
      title: "Alpha",
      objectives: [],
      blocks: [],
      questions: [plainQuestion],
      linkedDeckIds: [],
    },
    {
      id: "lesson-beta",
      title: "Beta",
      objectives: [],
      blocks: [],
      questions: [plainQuestion],
      linkedDeckIds: [],
    },
  ],
  linkedDeckIds: [],
};

const courseModuleTwo: CourseModule = {
  id: "course-module-two",
  title: "Second Module",
  objectives: [],
  lessons: [
    {
      id: "lesson-gamma",
      title: "Gamma",
      objectives: [],
      blocks: [],
      questions: [plainQuestion],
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
    modules: [courseModuleOne, courseModuleTwo],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Course;
}

const A4 = { width: 794, height: 1123 };
const PAD = { padLeft: 48, padRight: 48, padTop: 48, padBottom: 48 };

describe("isClassicTheme — classic is the default, other themes are not", () => {
  it("classic and unset are classic", () => {
    expect(isClassicTheme("classic")).toBe(true);
    expect(isClassicTheme(undefined)).toBe(true);
  });

  it("other themes are not classic", () => {
    expect(isClassicTheme("module")).toBe(false);
    expect(isClassicTheme("terminal")).toBe(false);
    expect(isClassicTheme("newspaper")).toBe(false);
  });
});

describe("courseLessonList — the cover strip's lessons, in paper order", () => {
  it("flattens modules in order, numbered 01-based regardless of ids", () => {
    expect(courseLessonList(testCourse())).toEqual([
      { number: 1, title: "Alpha" },
      { number: 2, title: "Beta" },
      { number: 3, title: "Gamma" },
    ]);
  });

  it("is empty when the course has no lessons", () => {
    expect(courseLessonList(testCourse({ modules: [] }))).toEqual([]);
  });
});

describe("moduleSectionList — the title-page strip's sections, in order", () => {
  it("lists level-1 headings in document order", () => {
    expect(moduleSectionList(testModule())).toEqual([
      { number: 1, title: "First section" },
      { number: 2, title: "Second section" },
    ]);
  });

  it("falls back to level-2 headings when there are no level-1 headings", () => {
    const module = testModule({
      blocks: [
        {
          id: "block-markdown",
          type: "markdown",
          markdown: "## One\n\nProse.\n\n## Two\n\nProse.",
        },
      ],
    });
    expect(moduleSectionList(module)).toEqual([
      { number: 1, title: "One" },
      { number: 2, title: "Two" },
    ]);
  });

  it("is empty when the module has no headings", () => {
    const module = testModule({
      blocks: [{ id: "block-markdown", type: "markdown", markdown: "Just prose." }],
    });
    expect(moduleSectionList(module)).toEqual([]);
  });
});

describe("classicUnitSpace — textbook rhythm on the structural breaks", () => {
  it("adds air before lessons and the answer key, classic only", () => {
    expect(classicUnitSpace("lesson-header", "classic")).toBe(36);
    expect(classicUnitSpace("answer-header", "classic")).toBe(36);
    expect(classicUnitSpace("lesson-header", "terminal")).toBe(28);
    expect(classicUnitSpace("answer-header", "terminal")).toBe(28);
  });

  it("leaves the small units alone", () => {
    expect(classicUnitSpace("markdown", "classic")).toBe(8);
    expect(classicUnitSpace("answer-item", "classic")).toBe(6);
    expect(classicUnitSpace("question", "classic")).toBe(16);
    expect(classicUnitSpace("question", "module")).toBe(14);
  });
});

describe("lesson headings — kicker + hairline rule, classic only", () => {
  it("course: classic lessons get a zero-padded kicker in global order", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    // global order across modules, so the kicker matches the cover strip
    expect(markup).toContain("Lesson 01");
    expect(markup).toContain("Lesson 02");
    expect(markup).toContain("Lesson 03");
    // hairline rule under the heading, in the border colour
    expect(markup).toContain('class="mt-2 h-px w-full"');
    expect(markup).toContain("background:var(--exam-border)");
  });

  it("course: other themes keep the old lesson line and no rule", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "terminal" }}
      />,
    );
    expect(markup).toContain("Lesson 1");
    expect(markup).not.toContain("Lesson 01");
    expect(markup).not.toContain('class="mt-2 h-px w-full"');
  });
});

describe("question numbers — small accent chips, classic only", () => {
  it("course: questions and answer-key items wear chips in classic", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(markup).toContain("classic-number-chip");
    // soft fill, accent number, hairline border — no filled badge
    expect(markup).toContain("background:var(--exam-soft)");
    expect(markup).toContain("color:var(--exam-accent)");
  });

  it("course: other themes keep the plain bold number", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "terminal" }}
      />,
    );
    expect(markup).not.toContain("classic-number-chip");
  });

  it("module: checkpoints and answer-key items wear chips in classic", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("classic-number-chip");
    expect(markup).toContain("Checkpoint");
    expect(markup).toContain("Paris");
  });

  it("module: other themes keep the filled accent badges", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, theme: "terminal" }}
      />,
    );
    expect(markup).not.toContain("classic-number-chip");
  });
});

describe("contents strip — on the cover, classic only", () => {
  it("course: the book cover lists the lessons in order", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    // the strip's eyebrow (distinct from the TOC's "Contents" h2)
    expect(markup).toContain('tracking-[0.28em] text-[color:var(--cover-muted)]">Contents</p>');
    // numbered rows: number + title adjacent
    expect(markup).toContain('>01</span><span class="min-w-0">Alpha</span>');
    expect(markup).toContain('>02</span><span class="min-w-0">Beta</span>');
    expect(markup).toContain('>03</span><span class="min-w-0">Gamma</span>');
  });

  it("course: the white classic cover lists them too", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, coverStyle: "classic" }}
      />,
    );
    expect(markup).toContain('>01</span><span class="min-w-0">Alpha</span>');
    expect(markup).toContain('>03</span><span class="min-w-0">Gamma</span>');
  });

  it("course: other themes get no strip", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, theme: "terminal" }}
      />,
    );
    expect(markup).not.toContain('>01</span><span class="min-w-0">Alpha</span>');
  });

  it("module: the title page lists the sections in order", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    // chapter-opener kicker above the title
    expect(markup).toContain('tracking-[0.32em] text-[color:var(--cover-muted)]">Module</p>');
    // the strip's numbered rows
    expect(markup).toContain('>01</span><span class="min-w-0">First section</span>');
    expect(markup).toContain('>02</span><span class="min-w-0">Second section</span>');
  });

  it("module: other themes get no kicker and no strip", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule()}
        decks={[]}
        options={{ ...defaultModulePrintOptions, theme: "terminal" }}
      />,
    );
    expect(markup).not.toContain('>01</span><span class="min-w-0">First section</span>');
  });
});

describe("footer — hairline above title + page number, content pages only", () => {
  it("course: the rule draws when asked, never on the cover", () => {
    const withRule = renderToStaticMarkup(
      <SheetShell
        dims={A4}
        scale={1}
        padding={PAD}
        footer={{ left: "Course", text: "2 / 5", rule: true }}
      >
        <p>body</p>
      </SheetShell>,
    );
    expect(withRule).toContain("classic-footer-rule");
    expect(withRule).toContain("background:var(--exam-border)");
    expect(withRule).toContain("Course");
    expect(withRule).toContain("2 / 5");
    const withoutRule = renderToStaticMarkup(
      <SheetShell dims={A4} scale={1} padding={PAD} footer={{ left: "Course", text: "1 / 5" }}>
        <p>body</p>
      </SheetShell>,
    );
    expect(withoutRule).not.toContain("classic-footer-rule");
  });

  it("module: the rule draws when asked, never without footer text", () => {
    const withRule = renderToStaticMarkup(
      <ModuleSheet
        dims={A4}
        scale={1}
        padding={PAD}
        footer={{ left: "Module", text: "2 / 5", rule: true }}
      >
        <p>body</p>
      </ModuleSheet>,
    );
    expect(withRule).toContain("classic-footer-rule");
    expect(withRule).toContain("border-top:1px solid var(--exam-border)");
    const noText = renderToStaticMarkup(
      <ModuleSheet
        dims={A4}
        scale={1}
        padding={PAD}
        footer={{ left: "Module", text: null, rule: true }}
      >
        <p>body</p>
      </ModuleSheet>,
    );
    expect(noText).not.toContain("classic-footer-rule");
  });
});

describe("density slider — the revamp must not re-break it", () => {
  it("classic papers still carry --paper-gap and no fixed leading", () => {
    const course = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(course).toContain("--paper-gap:0.85");
    expect(course).not.toContain("leading-relaxed");
    const module = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(module).toContain("--paper-gap:0.85");
    expect(module).not.toContain("leading-relaxed");
  });
});

describe("fixes 51–60 — print side", () => {
  it("course figures do not split across pages (fix 53)", () => {
    const imageCourse = testCourse({
      modules: [
        {
          ...courseModuleOne,
          lessons: [
            {
              ...courseModuleOne.lessons[0],
              blocks: [
                {
                  id: "block-image",
                  type: "image",
                  url: "https://example.org/diagram.png",
                  alt: "Diagram",
                  caption: "A diagram",
                },
              ],
            },
          ],
        },
      ],
    });
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={imageCourse}
        progress={undefined}
        decks={[]}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(markup).toContain("A diagram");
    expect(markup).toContain('<figure class="break-inside-avoid text-center">');
  });

  it("module checkpoint pointing at a deleted question renders a marker (fix 55)", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule({
          blocks: [{ id: "block-checkpoint-gone", type: "checkpoint", questionId: "q-missing" }],
          questions: [plainQuestion],
        })}
        decks={[]}
        options={defaultModulePrintOptions}
      />,
    );
    expect(markup).toContain("Checkpoint");
    expect(markup).toContain("question not found in this lesson");
    // The surviving checkpoint still renders its question.
    const intact = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(intact).toContain("Paris");
    expect(intact).not.toContain("question not found in this lesson");
  });

  it("course classic cover says how many objectives were cut (fix 58)", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse({
          objectives: Array.from({ length: 8 }, (_, i) => `Objective ${i + 1}`),
        })}
        progress={undefined}
        decks={[]}
        options={{ ...defaultCoursePrintOptions, coverStyle: "classic" }}
      />,
    );
    // The body lists all eight objectives; only the cover truncates, and
    // it says so exactly once.
    expect(markup).toContain("Objective 5");
    expect(markup.split("+3 more objectives inside").length - 1).toBe(1);
  });

  it("module title page says how many objectives were cut (fix 58)", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule({
          objectives: Array.from({ length: 8 }, (_, i) => `Objective ${i + 1}`),
        })}
        decks={[]}
        options={defaultModulePrintOptions}
      />,
    );
    // The body lists all eight objectives; only the title page truncates,
    // and it says so exactly once.
    expect(markup).toContain("Objective 4");
    expect(markup.split("+4 more objectives inside").length - 1).toBe(1);
  });
});
