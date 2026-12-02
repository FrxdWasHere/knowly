import { describe, expect, it } from "vitest";
import {
  buildCheatSheetPrompt,
  cheatSheetSourceFromCourse,
  cheatSheetSourceFromModule,
  headingsFromBlocks,
  materialFromBlocks,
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
    expect(prompt).toContain("exactly 20 sections");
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

describe("buildCheatSheetPrompt — 'Whatever you see fit' (auto)", () => {
  it("tells the model to decide the shape and never embeds the manual counts", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      auto: true,
    });
    expect(prompt).toContain("You decide how many sections");
    expect(prompt).toContain("pick the counts that fit the material's own outline");
    expect(prompt).toContain("There are no section or point counts to hit");
    expect(prompt).not.toMatch(/exactly \d+ sections/);
    expect(prompt).not.toMatch(/exactly \d+ key points/);
  });

  it("does not print the scope note in auto mode", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      scopeNote: "Modules Cells of 2",
      auto: true,
    });
    expect(prompt).not.toContain("Modules Cells of 2");
    expect(prompt).not.toContain("Scope:");
  });

  it("keeps the manual density flow when auto is off", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      scopeNote: "Modules Cells of 2",
    });
    expect(prompt).toContain("exactly 6 sections");
    expect(prompt).toContain("Modules Cells of 2");
  });

  it("still respects the chosen detail level in auto mode", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      auto: true,
      detail: "detailed",
    });
    expect(prompt).toContain("DETAIL — detailed");
    expect(prompt).toContain("more of the material's own wording");
    expect(prompt).not.toMatch(/exactly \d+ sections/);
  });
});

describe("buildCheatSheetPrompt — detail levels", () => {
  it("defaults to Standard", () => {
    const prompt = buildCheatSheetPrompt({ source: baseSource, sections: 6, pointsPerSection: 4 });
    expect(prompt).toContain("DETAIL — standard");
    expect(prompt).not.toContain("DETAIL — brief");
    expect(prompt).not.toContain("DETAIL — detailed");
  });

  it("Brief is the tightest preview, examples only where the example is the point", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      detail: "brief",
    });
    expect(prompt).toContain("DETAIL — brief");
    expect(prompt).toContain("one short line per point");
    expect(prompt).toContain("only where the example IS the point");
  });

  it("Detailed carries more of the material's own wording with examples inline", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 6,
      pointsPerSection: 4,
      detail: "detailed",
    });
    expect(prompt).toContain("DETAIL — detailed");
    expect(prompt).toContain("more of the material's own wording");
    expect(prompt).toContain("examples inline where the material gives them");
    expect(prompt).toContain("two short lines at most");
  });
});

describe("buildCheatSheetPrompt — objective, source-grounded wording", () => {
  it("frames the sheet as a surface-level preview in both modes", () => {
    for (const auto of [false, true]) {
      const prompt = buildCheatSheetPrompt({
        source: baseSource,
        sections: 6,
        pointsPerSection: 4,
        auto,
      });
      expect(prompt).toContain("surface-level preview");
      expect(prompt).toContain("material's own example");
      expect(prompt).toContain("in the material's own terms");
    }
  });

  it("contains none of the removed subjective phrases in either mode", () => {
    for (const auto of [false, true]) {
      const prompt = buildCheatSheetPrompt({
        source: baseSource,
        sections: 6,
        pointsPerSection: 4,
        auto,
      });
      expect(prompt).not.toContain("Cut anything obvious");
      expect(prompt).not.toContain("would otherwise have to look up");
      expect(prompt).not.toContain("tricky");
      expect(prompt).not.toContain("most needs to recall");
      expect(prompt).not.toContain("most important");
    }
  });

  it("keeps the grounding rule and the exact-counts and bold rules", () => {
    const prompt = buildCheatSheetPrompt({ source: baseSource, sections: 6, pointsPerSection: 4 });
    expect(prompt).toContain("Do not invent facts, dates, numbers or examples");
    expect(prompt).toContain("exactly 6 sections");
    expect(prompt).toContain("exactly 4 key points");
    expect(prompt).toContain("**bold**");
  });
});

describe("buildCheatSheetPrompt — raised density maximums", () => {
  it("accepts 20 sections and 15 points per section without clamping down", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 20,
      pointsPerSection: 15,
    });
    expect(prompt).toContain("exactly 20 sections");
    expect(prompt).toContain("exactly 15 key points");
  });

  it("the old maximums no longer bind", () => {
    const prompt = buildCheatSheetPrompt({
      source: baseSource,
      sections: 12,
      pointsPerSection: 10,
    });
    expect(prompt).toContain("exactly 12 sections");
    expect(prompt).toContain("exactly 10 key points");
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

  it("includes long source material in full — no truncation, infinite tokens", () => {
    const marker = "TAIL MARKER — the very end of a very long module";
    const big = moduleFixture({
      blocks: [
        {
          id: "b1",
          type: "markdown",
          markdown: `## Big\n\n${"x".repeat(20_000)}\n\n${marker}`,
        },
      ] as CourseBlock[],
    });
    const source = cheatSheetSourceFromModule(big);
    expect(source.material.length).toBeGreaterThan(20_000);
    expect(source.material).toContain(marker);
    expect(source.material).not.toContain("truncated");
    const prompt = buildCheatSheetPrompt({ source, sections: 6, pointsPerSection: 4 });
    expect(prompt).toContain(marker);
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
