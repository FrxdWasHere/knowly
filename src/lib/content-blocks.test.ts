import { describe, expect, it } from "vitest";
import { CONTENT_BLOCK_TYPES, contentBlockPlainText, defaultContentFor } from "./content-blocks";
import { validateCourseJson } from "./course-schema";
import { serializeModuleJson, validateModuleJson } from "./module-schema";
import { buildCoursePrompt } from "./course-prompt";
import { buildModulePrompt } from "./module-prompt";
import { buildPrompt, mathPromptSection } from "./prompt";
import type { CourseBlock } from "./types";

const oneOfEach = CONTENT_BLOCK_TYPES.map((type) => ({
  type,
  title: `${type} title`,
  content: defaultContentFor(type),
}));

describe("content blocks — import validation", () => {
  it("accepts all ten types in a module import", () => {
    const result = validateModuleJson(
      JSON.stringify({ title: "Tour", subject: "Biology", blocks: oneOfEach, questions: [] }),
    );
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.module?.blocks.map((b) => b.type)).toEqual(CONTENT_BLOCK_TYPES);
    for (const block of result.module?.blocks ?? []) {
      expect(block.content).toBeTruthy();
    }
  });

  it("accepts all ten types in a course lesson import", () => {
    const result = validateCourseJson(
      JSON.stringify({
        title: "Tour course",
        subject: "Biology",
        modules: [
          {
            title: "Unit",
            lessons: [{ title: "Lesson", blocks: oneOfEach, questions: [] }],
          },
        ],
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    const blocks = result.course?.modules[0].lessons[0].blocks ?? [];
    expect(blocks.map((b) => b.type)).toEqual(CONTENT_BLOCK_TYPES);
  });

  it("old courses and modules without content blocks still import unchanged", () => {
    const result = validateModuleJson(
      JSON.stringify({
        title: "Old module",
        subject: "History",
        blocks: [
          { type: "markdown", markdown: "## Chapter 1 — Start" },
          { type: "callout", tone: "tip", title: "Note", markdown: "Remember this." },
          { type: "divider" },
        ],
        questions: [],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.module?.blocks).toHaveLength(3);
  });

  it("rejects a content block with no content payload", () => {
    const result = validateModuleJson(
      JSON.stringify({
        title: "Broken",
        blocks: [{ type: "timeline", title: "No events" }],
        questions: [],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain('a "timeline" block needs a "content" object');
  });

  it("rejects a payload that does not match its block type", () => {
    const result = validateModuleJson(
      JSON.stringify({
        title: "Broken",
        blocks: [
          {
            type: "chart",
            title: "Wrong payload",
            content: {
              events: [
                { date: "1900", label: "A" },
                { date: "1950", label: "B" },
              ],
            },
          },
        ],
        questions: [],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("content.chartType");
  });

  it("rejects chart labels/values length mismatch and answers outside options", () => {
    const mismatch = validateModuleJson(
      JSON.stringify({
        title: "Broken",
        blocks: [
          {
            type: "chart",
            content: { chartType: "bar", labels: ["A", "B", "C"], values: [1, 2] },
          },
        ],
        questions: [],
      }),
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.join(" ")).toContain("same length");

    const badAnswer = validateModuleJson(
      JSON.stringify({
        title: "Broken",
        blocks: [
          {
            type: "reading-passage",
            content: {
              passage: "Line one.",
              questions: [{ question: "Q?", options: ["yes", "no"], answer: "maybe" }],
            },
          },
        ],
        questions: [],
      }),
    );
    expect(badAnswer.ok).toBe(false);
    expect(badAnswer.errors.join(" ")).toContain("must exactly match one of its options");
  });

  it("round-trips content blocks through module export and re-import", () => {
    const first = validateModuleJson(
      JSON.stringify({ title: "Tour", subject: "Biology", blocks: oneOfEach, questions: [] }),
    );
    expect(first.ok).toBe(true);
    const exported = serializeModuleJson(first.module!);
    const second = validateModuleJson(exported);
    expect(second.errors).toEqual([]);
    expect(second.ok).toBe(true);
    expect(second.module?.blocks.map((b) => b.type)).toEqual(CONTENT_BLOCK_TYPES);
    expect(second.module?.blocks.map((b) => b.content)).toEqual(
      first.module?.blocks.map((b) => b.content),
    );
  });
});

describe("content blocks — plain text form", () => {
  it("renders every type with answers included (print/DOCX form)", () => {
    for (const type of CONTENT_BLOCK_TYPES) {
      const block: CourseBlock = {
        id: `b-${type}`,
        type,
        title: `${type} title`,
        content: defaultContentFor(type),
      };
      const text = contentBlockPlainText(block);
      expect(text.length).toBeGreaterThan(10);
      expect(text).toContain(`${type} title`);
    }
  });

  it("comparison table plain text is a markdown table", () => {
    const text = contentBlockPlainText({
      id: "b",
      type: "comparison-table",
      title: "Compare",
      content: {
        columns: ["A", "B"],
        rows: [{ label: "Trait", cells: ["x", "y"] }],
      },
    });
    expect(text).toContain("| A | B");
    expect(text).toContain("Trait | x | y");
  });
});

describe("Prompt Forge — add as needed", () => {
  const courseOptions = {
    topic: "Cells",
    material: "",
    title: "Cells",
    subject: "Biology",
    level: "Grade 10",
    moduleCount: 2,
    lessonsPerModule: 2,
    questionsPerLesson: 3,
    types: ["multiple-choice"] as never[],
    distribution: { easy: 1, medium: 1, hard: 1 },
    extra: "",
    includeAssessments: true,
  };

  it("course prompt tells the LLM to add content blocks as needed, with schemas", () => {
    const prompt = buildCoursePrompt(courseOptions as never);
    expect(prompt).toContain("CONTENT BLOCKS — ADD AS NEEDED");
    for (const type of CONTENT_BLOCK_TYPES) expect(prompt).toContain(`"${type}"`);
    expect(prompt).toContain('"content": object');
  });

  it("module prompt tells the LLM to add content blocks as needed, with schemas", () => {
    const prompt = buildModulePrompt({
      title: "Cells",
      subject: "Biology",
      description: "",
      difficulty: "2",
      minutes: "15",
      objectives: "",
      topics: "",
      material: "Cells.",
      extra: "",
      tone: "",
      blurbs: [],
      lengthSliderValue: 50,
    });
    expect(prompt).toContain("CONTENT BLOCKS — ADD AS NEEDED");
    for (const type of CONTENT_BLOCK_TYPES) expect(prompt).toContain(`"${type}"`);
  });

  it("LaTeX instruction is add-as-needed regardless of the toggles", () => {
    const off = mathPromptSection({});
    const on = mathPromptSection({ isSTEM: true, needsEquations: true, needsGraphs: true });
    expect(off).toBe(on);
    expect(off).toContain("Add LaTeX/math/science notation as needed");
  });

  it("deck prompt carries the same add-as-needed LaTeX instruction", () => {
    const prompt = buildPrompt({
      material: "Cells.",
      title: "Cells",
      subject: "Biology",
      count: 5,
      distribution: { easy: 2, medium: 2, hard: 1 },
      types: ["multiple-choice"],
      extra: "",
      isSTEM: false,
      needsEquations: false,
    });
    expect(prompt).toContain("MATH & SCIENCE NOTATION — ADD AS NEEDED");
    expect(prompt).toContain("Add LaTeX/math/science notation as needed");
  });
});
