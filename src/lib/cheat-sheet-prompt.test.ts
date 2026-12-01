import { describe, expect, it } from "vitest";
import {
  buildCheatSheetPrompt,
  cheatSheetSourceFromCourse,
  cheatSheetSourceFromModule,
  headingsFromBlocks,
  materialFromBlocks,
  CHEAT_SHEET_MATERIAL_CHAR_BUDGET,
  type CheatSheetPromptSource,
} from "./cheat-sheet-prompt";
import type { Course, CourseBlock, Module } from "./types";

function moduleFixture(overrides: Partial<Module> = {}): Module {
  return {
    id: "mod-1",
    title: "Cell Membranes",
    subject: "Biology",
    color: "#6d8cff",
    emoji: "🧬",
    tags: [],
    isSTEM: true,
    needsEquations: false,
    needsGraphs: false,
    objectives: ["Explain the fluid mosaic model", "Compare transport mechanisms"],
    blocks: [
      {
        id: "b1",
        type: "markdown",
        markdown: "## Fluid mosaic model\n\nThe membrane is a **phospholipid bilayer**.",
      },
      {
        id: "b2",
        type: "markdown",
        markdown: "### Moving things across\n\nDiffusion needs no energy.",
      },
      {
        id: "b3",
        type: "callout",
        tone: "definition",
        title: "Bilayer",
        markdown: "Heads out, tails in.",
      },
    ] as CourseBlock[],
    questions: [
      {
        id: "q1",
        type: "multiple-choice",
        question: "Which part faces the water?",
        options: ["Head", "Tail"],
        answer: "Head",
        difficulty: "easy",
        concept: "Membranes",
      },
    ],
    linkedDeckIds: [],
    estimatedMinutes: 20,
    difficulty: 2,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function courseFixture(): Course {
  return {
    id: "course-1",
    title: "Biology 101",
    subject: "Biology",
    description: "Intro biology",
    level: "Grade 11",
    color: "#5fd38a",
    emoji: "🧬",
    tags: [],
    objectives: ["Understand cells"],
    estimatedMinutes: 120,
    sources: [],
    linkedDeckIds: [],
    createdAt: 1,
    updatedAt: 1,
    modules: [
      {
        id: "cm-1",
        title: "Cells",
        summary: "Cell basics",
        objectives: ["Name the parts"],
        lessons: [
          {
            id: "cl-1",
            title: "Membranes",
            summary: "The boundary",
            objectives: ["Describe the bilayer"],
            estimatedMinutes: 15,
            blocks: [
              { id: "cb1", type: "markdown", markdown: "The membrane is a **bilayer**." },
            ] as CourseBlock[],
            questions: [],
            linkedDeckIds: [],
          },
        ],
        linkedDeckIds: [],
      },
      {
        id: "cm-2",
        title: "Genetics",
        summary: "Inheritance",
        objectives: ["Explain DNA"],
        lessons: [
          {
            id: "cl-2",
            title: "DNA",
            summary: "The code",
            objectives: ["Describe base pairing"],
            estimatedMinutes: 15,
            blocks: [
              { id: "cb2", type: "markdown", markdown: "DNA pairs A–T and G–C." },
            ] as CourseBlock[],
            questions: [],
            linkedDeckIds: [],
          },
        ],
        linkedDeckIds: [],
      },
    ],
  };
}

const baseSource: CheatSheetPromptSource = {
  kind: "module",
  title: "Cell Membranes",
  subject: "Biology",
  level: "Core (2)",
  objectives: ["Explain the fluid mosaic model"],
  topics: ["Fluid mosaic model", "Moving things across"],
  material: "The membrane is a phospholipid bilayer.",
};

describe("buildCheatSheetPrompt", () => {
  it("composes the prompt from the source: title, level, topics, density", () => {
    const prompt = buildCheatSheetPrompt({ source: baseSource, sections: 6, pointsPerSection: 4 });
    expect(prompt).toContain("Cell Membranes");
    expect(prompt).toContain("Core (2)");
    expect(prompt).toContain("Fluid mosaic model");
    expect(prompt).toContain("exactly 6 sections");
    expect(prompt).toContain("exactly 4 key points");
    expect(prompt).toContain("knowly-cheat-sheet.json");
    expect(prompt).toContain('"sections"');
    expect(prompt).toContain("**bold**");
  });

  it("clamps density to the forge bounds", () => {
    const prompt = buildCheatSheetPrompt({ source: baseSource, sections: 99, pointsPerSection: 0 });
    expect(prompt).toContain("exactly 10 sections");
    expect(prompt).toContain("exactly 2 key points");
  });

  it("prints the scope note and extra instructions when given", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 4,
      pointsPerSection: 3,
      scopeNote: "Modules Cells of 2",
      extra: "Emphasise exam traps.",
    });
    expect(prompt).toContain("Modules Cells of 2");
    expect(prompt).toContain("Emphasise exam traps.");
  });

  it("pitches to the learner level and goal when the profile has them", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 4,
      pointsPerSection: 3,
      audience: "Grade 11",
      purpose: "Exam revision",
    });
    expect(prompt).toContain("Grade 11");
    expect(prompt).toContain("Exam revision");
  });
});

describe("headingsFromBlocks / materialFromBlocks", () => {
  it("pulls ## and ### headings in order, stripping bold markers", () => {
    const blocks = moduleFixture().blocks;
    expect(headingsFromBlocks(blocks)).toEqual(["Fluid mosaic model", "Moving things across"]);
    expect(materialFromBlocks(blocks)).toContain("phospholipid bilayer");
    expect(materialFromBlocks(blocks)).toContain("Bilayer: Heads out, tails in.");
  });
});

describe("cheatSheetSourceFromModule", () => {
  it("uses the module's difficulty, objectives, headings and writing", () => {
    const source = cheatSheetSourceFromModule(moduleFixture());
    expect(source.kind).toBe("module");
    expect(source.level).toBe("Core (2)");
    expect(source.objectives).toHaveLength(2);
    expect(source.topics).toEqual(["Fluid mosaic model", "Moving things across"]);
    expect(source.material).toContain("phospholipid bilayer");
    expect(source.material).toContain("Which part faces the water?");
    expect(source.isSTEM).toBe(true);
  });

  it("caps long source material at the budget", () => {
    const big = moduleFixture({
      blocks: [
        {
          id: "b1",
          type: "markdown",
          markdown: `## Big\n\n${"x".repeat(CHEAT_SHEET_MATERIAL_CHAR_BUDGET + 500)}`,
        },
      ] as CourseBlock[],
    });
    const source = cheatSheetSourceFromModule(big);
    expect(source.material.length).toBeLessThanOrEqual(CHEAT_SHEET_MATERIAL_CHAR_BUDGET + 200);
    expect(source.material).toContain("truncated");
  });
});

describe("cheatSheetSourceFromCourse", () => {
  it("scopes to the chosen modules and names what was left out", () => {
    const { source, scopeNote } = cheatSheetSourceFromCourse(courseFixture(), ["cm-1"]);
    expect(source.kind).toBe("course");
    expect(source.level).toBe("Grade 11");
    expect(source.topics).toContain("Cells");
    expect(source.topics).toContain("  Membranes");
    expect(source.topics).not.toContain("Genetics");
    expect(source.material).toContain("bilayer");
    expect(source.material).not.toContain("base pairing");
    expect(scopeNote).toContain("Cells");
    expect(scopeNote).toContain("1 module");
  });

  it("defaults to the whole course with no scope note", () => {
    const { source, scopeNote } = cheatSheetSourceFromCourse(courseFixture());
    expect(source.topics).toContain("Cells");
    expect(source.topics).toContain("Genetics");
    expect(scopeNote).toBeUndefined();
  });
});
