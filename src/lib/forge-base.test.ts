import { describe, expect, it } from "vitest";
import {
  DEFAULT_FORGE_BASE,
  loadForgeBase,
  saveForgeBase,
  FORGE_SOURCE_CHAR_CAP,
  forgeBaseSection,
  normalizeForgeBase,
  resolveForgeSource,
  type ForgeBaseState,
  type ForgeSourceLibrary,
} from "./forge-base";
import { buildPrompt } from "./prompt";
import { buildCoursePrompt } from "./course-prompt";
import { buildModulePrompt } from "./module-prompt";
import { buildCheatSheetPrompt } from "./cheat-sheet-prompt";
import { buildExamPrompt } from "./exam-prompt";
import type { Course, Deck, Module } from "./types";

const base: ForgeBaseState = {
  ...DEFAULT_FORGE_BASE,
  title: "Cell Energy",
  subject: "Biology",
  topic: "Photosynthesis and respiration",
  level: "Grade 10",
  language: "Filipino",
  purpose: "CSanSci entrance",
  tone: "warm and direct",
  tags: "cells, energy",
  includeTraps: true,
  extra: "Emphasise ATP accounting.",
};

const deck = {
  id: "deck-1",
  title: "Bio Deck",
  subject: "Biology",
  color: "#fff",
  tags: [],
  createdAt: 0,
  favorite: false,
  questions: [
    {
      id: "q1",
      type: "multiple-choice",
      question: "Where does photosynthesis happen?",
      answer: "Chloroplast",
      options: ["Chloroplast", "Nucleus"],
      explanation: "Chlorophyll sits in chloroplasts.",
      difficulty: "easy",
      concept: "Photosynthesis",
    },
  ],
  masteredIds: [],
  bookmarks: [],
  notes: {},
} as unknown as Deck;

const course = {
  id: "course-1",
  title: "Bio Course",
  subject: "Biology",
  level: "Grade 10",
  color: "#fff",
  tags: [],
  objectives: ["Explain ATP"],
  sources: [],
  modules: [
    {
      id: "cm1",
      title: "Energy",
      objectives: [],
      lessons: [
        {
          id: "l1",
          title: "ATP",
          objectives: [],
          blocks: [{ id: "b1", type: "text", markdown: "ATP stores energy." }],
          questions: [],
          linkedDeckIds: [],
        },
      ],
      linkedDeckIds: [],
    },
  ],
  linkedDeckIds: [],
  createdAt: 0,
} as unknown as Course;

const mod = {
  id: "mod-1",
  title: "ATP Module",
  subject: "Biology",
  color: "#fff",
  emoji: "🧬",
  tags: [],
  isSTEM: true,
  needsEquations: false,
  needsGraphs: false,
  objectives: ["Explain ATP"],
  blocks: [{ id: "b1", type: "text", markdown: "ATP stores energy." }],
  questions: [],
  linkedDeckIds: [],
  estimatedMinutes: 15,
  difficulty: 2,
  createdAt: 0,
  updatedAt: 0,
} as unknown as Module;

const library: ForgeSourceLibrary = {
  decks: [deck],
  courses: [course],
  modules: [mod],
  exams: [
    {
      id: "exam-1",
      title: "Bio Exam",
      subject: "Biology",
      color: "#fff",
      tags: [],
      instructions: "Answer all.",
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "Section A",
          questions: [
            {
              id: "eq1",
              type: "multiple-choice",
              question: "ATP stands for?",
              answer: "Adenosine triphosphate",
              options: ["Adenosine triphosphate", "Adenine"],
              difficulty: "easy",
            },
          ],
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    } as never,
  ],
  cheatSheets: [
    {
      id: "sheet-1",
      title: "Bio Sheet",
      subject: "Biology",
      color: "#fff",
      sections: [
        { id: "cs1", title: "Energy", points: [{ id: "p1", text: "ATP stores energy." }] },
      ],
      createdAt: 0,
      updatedAt: 0,
    } as never,
  ],
};

describe("forge base layer", () => {
  it("normalizes malformed saved state instead of breaking", () => {
    const normalized = normalizeForgeBase({
      title: 42,
      sourceKind: "nope",
      lengthSliderValue: 999,
      distribution: { easy: "x" },
    });
    expect(normalized.title).toBe("");
    expect(normalized.sourceKind).toBe("paste");
    expect(normalized.lengthSliderValue).toBe(100);
    expect(normalized.distribution.easy).toBe(DEFAULT_FORGE_BASE.distribution.easy);
    expect(normalizeForgeBase(null)).toEqual(DEFAULT_FORGE_BASE);
  });

  it("resolves paste, deck, course and module sources", () => {
    expect(
      resolveForgeSource(library, { sourceKind: "paste", sourceId: "", pastedSource: "hello" })
        ?.text,
    ).toBe("hello");
    const fromDeck = resolveForgeSource(library, {
      sourceKind: "deck",
      sourceId: "deck-1",
      pastedSource: "",
    });
    expect(fromDeck?.label).toContain("Bio Deck");
    expect(fromDeck?.text).toContain("Chloroplast");
    expect(
      resolveForgeSource(library, { sourceKind: "course", sourceId: "course-1", pastedSource: "" })
        ?.text,
    ).toContain("ATP stores energy");
    expect(
      resolveForgeSource(library, { sourceKind: "module", sourceId: "mod-1", pastedSource: "" })
        ?.subject,
    ).toBe("Biology");
    expect(
      resolveForgeSource(library, { sourceKind: "deck", sourceId: "missing", pastedSource: "" }),
    ).toBeNull();
  });

  it("caps source text and announces truncation honestly", () => {
    const big = "x".repeat(FORGE_SOURCE_CHAR_CAP + 5000);
    const resolved = resolveForgeSource(library, {
      sourceKind: "paste",
      sourceId: "",
      pastedSource: big,
    });
    expect(resolved?.truncated).toBe(true);
    expect(resolved?.text.length).toBe(FORGE_SOURCE_CHAR_CAP);
    const section = forgeBaseSection({ base, source: resolved }, "deck");
    expect(section).toContain("truncated");
    expect(section).toContain("do not invent the missing tail");
  });

  it("prints the same base labels for every content type", () => {
    for (const label of ["deck", "course", "module", "exam", "cheat sheet"]) {
      const section = forgeBaseSection({ base, source: null, showShapeSettings: true }, label);
      expect(section).toContain("SHARED BRIEF");
      expect(section).toContain('title: "Cell Energy"');
      expect(section).toContain("output language: write all learner-facing text in Filipino");
      expect(section).toContain("traps & mind tricks");
      expect(section).toContain("difficulty mix:");
    }
  });

  it("every builder embeds the base layer when given one", () => {
    const source = resolveForgeSource(library, {
      sourceKind: "deck",
      sourceId: "deck-1",
      pastedSource: "",
    });
    const input = { base, source, sourceEmbeddedElsewhere: true };
    const prompts = [
      buildPrompt({
        material: "ATP stores energy.",
        title: base.title,
        subject: base.subject,
        count: 10,
        distribution: base.distribution,
        types: ["multiple-choice"],
        extra: "",
        base: input,
      }),
      buildCoursePrompt({
        topic: base.topic,
        material: "ATP stores energy.",
        title: base.title,
        subject: base.subject,
        level: base.level,
        moduleCount: 2,
        lessonsPerModule: 2,
        questionsPerLesson: 3,
        types: ["multiple-choice"],
        distribution: base.distribution,
        extra: "",
        includeAssessments: true,
        base: input,
      }),
      buildModulePrompt({
        title: base.title,
        subject: base.subject,
        description: "",
        difficulty: "2",
        minutes: "15",
        objectives: "",
        topics: "",
        material: "ATP stores energy.",
        extra: "",
        tone: "",
        blurbs: [],
        lengthSliderValue: 50,
        base: input,
      }),
      buildCheatSheetPrompt({
        source: {
          kind: "deck",
          title: "Bio Deck",
          subject: "Biology",
          level: "Grade 10",
          objectives: [],
          topics: ["ATP"],
          material: "ATP stores energy.",
        },
        sections: 4,
        pointsPerSection: 4,
        base: input,
      }),
      buildExamPrompt({ topic: base.topic, subject: base.subject, base: { base, source } }),
    ];
    for (const prompt of prompts) {
      expect(prompt).toContain("SHARED BRIEF");
      expect(prompt).toContain("CSanSci entrance");
      expect(prompt).toContain("deck Bio Deck");
    }
    // Exam embeds the source text itself (no separate material block).
    expect(prompts[4]).toContain("Where does photosynthesis happen?");
  });

  it("resolves exam and cheat-sheet sources", () => {
    expect(
      resolveForgeSource(library, { sourceKind: "exam", sourceId: "exam-1", pastedSource: "" })
        ?.text,
    ).toContain("Adenosine triphosphate");
    expect(
      resolveForgeSource(library, {
        sourceKind: "cheat-sheet",
        sourceId: "sheet-1",
        pastedSource: "",
      })?.text,
    ).toContain("ATP stores energy");
  });

  it("base answers persist across a type switch (localStorage round-trip)", () => {
    const store = new Map<string, string>();
    const fakeWindow = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    };
    const original = globalThis.window;
    // @ts-expect-error test double
    globalThis.window = fakeWindow;
    try {
      saveForgeBase({
        ...base,
        sourceKind: "deck",
        sourceId: "deck-1",
        pastedSource: "secret notes",
      });
      const loaded = loadForgeBase();
      expect(loaded.title).toBe("Cell Energy");
      expect(loaded.sourceKind).toBe("deck");
      expect(loaded.sourceId).toBe("deck-1");
      // Pasted source is session-only, never persisted.
      expect(loaded.pastedSource).toBe("");
      expect(loaded.language).toBe("Filipino");
    } finally {
      globalThis.window = original;
    }
  });

  it("empty paste resolves to no source, and shape lines need opt-in", () => {
    expect(
      resolveForgeSource(library, { sourceKind: "paste", sourceId: "", pastedSource: "  " }),
    ).toBeNull();
    const plain = forgeBaseSection({ base, source: null }, "cheat sheet");
    expect(plain).not.toContain("difficulty mix:");
    const shaped = forgeBaseSection({ base, source: null, showShapeSettings: true }, "deck");
    expect(shaped).toContain("difficulty mix:");
  });

  it("exam sections and passing score are clamped", () => {
    const prompt = buildExamPrompt({ topic: "ATP", sectionCount: 999, passingScore: 500 });
    expect(prompt).toContain("across 12 sections");
    expect(prompt).toContain("Passing score: 100%");
    expect(buildExamPrompt({ topic: "ATP", sectionCount: Number.NaN })).toContain("2–4 sections");
  });

  it("builders without base are unchanged in shape (backward compatible)", () => {
    const prompt = buildExamPrompt({ topic: "ATP" });
    expect(prompt).not.toContain("SHARED BRIEF");
    expect(prompt).toContain("Create a proper exam paper about: ATP");
  });
});
