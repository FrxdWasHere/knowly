import { describe, expect, it } from "vitest";
import { defaultExamOptions } from "./exam-print";
import {
  createViewerCheatSheetCopy,
  createViewerDeckCopy,
  createViewerModuleCopy,
  buildCheatSheetShareSnapshot,
  buildCourseShareSnapshot,
  buildDeckShareSnapshot,
  buildLessonShareSnapshot,
  buildModuleShareSnapshot,
  buildPrintExamShareSnapshot,
  normalizeInviteEmails,
  parseShareSnapshot,
  repairViewerModuleCopy,
  validateShareSnapshot,
} from "./share-content";
import { buildLearningPath } from "./learning-paths";
import type { CheatSheet } from "./cheat-sheets";
import type { Course, CourseLesson, Deck, Module, Question } from "./types";

const matchingQuestion: Question = {
  id: "matching-1",
  type: "matching",
  question: "Match each term with its meaning.",
  answer: "Photosynthesis — the process plants use to make food.",
  difficulty: "medium",
  pairs: [
    { left: "Photosynthesis", right: "The process plants use to make food." },
    { left: "Respiration", right: "The process that releases energy from food." },
  ],
};

describe("share content", () => {
  it("preserves deck tags and learning aids in its share preview and local copy", () => {
    const question: Question = {
      ...matchingQuestion,
      tags: ["cell biology"],
      incorrectExplanation: "Water moves toward the higher solute concentration.",
      tutor: {
        simple: "Water follows the dissolved particles.",
        mnemonic: "Water follows solute.",
      },
    };
    const baseDeck: Deck = {
      id: "deck-with-learning-aids",
      title: "Osmosis",
      subject: "Biology",
      color: "#3158a7",
      tags: ["cells"],
      isSTEM: true,
      needsEquations: true,
      createdAt: 1,
      favorite: false,
      questions: [question],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    const deck: Deck = {
      ...baseDeck,
      learningPath: buildLearningPath(baseDeck, {
        source: "manual",
        title: "Osmosis pathway",
      }),
    };

    const snapshot = buildDeckShareSnapshot(deck);
    const copy = createViewerDeckCopy(
      { title: deck.title, resourceType: "deck", payload: snapshot },
      "shared-copy",
      123,
    );

    expect(snapshot.tags).toEqual(["cells"]);
    expect(snapshot.isSTEM).toBe(true);
    expect(snapshot.needsEquations).toBe(true);
    expect(snapshot.questions?.[0]?.tutor?.mnemonic).toBe("Water follows solute.");
    expect(snapshot.learningPath?.title).toBe("Osmosis pathway");
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(copy.deck.tags).toEqual(["cells", "shared"]);
    expect(copy.deck.isSTEM).toBe(true);
    expect(copy.deck.needsEquations).toBe(true);
    expect(copy.deck.learningPath?.title).toBe("Osmosis pathway");
    expect(copy.deck.learningPath?.stages[0]?.progress.status).toBe("not-started");
    const originalQuestionIds = new Set(deck.questions.map((q) => q.id));
    const copiedReferences =
      copy.deck.learningPath?.stages.flatMap((stage) =>
        stage.activities.flatMap((activity) => activity.questions),
      ) ?? [];
    expect(copiedReferences.length).toBeGreaterThan(0);
    expect(
      copiedReferences.every((reference) => !originalQuestionIds.has(reference.questionId)),
    ).toBe(true);
    expect(copy.deck.questions[0]?.incorrectExplanation).toBe(
      "Water moves toward the higher solute concentration.",
    );
    expect(copy.deck.questions[0]?.tutor?.simple).toBe("Water follows the dissolved particles.");
  });

  it("preserves a deck's color in its validated share snapshot", () => {
    const deck: Deck = {
      id: "deck-1",
      title: "Biology",
      subject: "Biology",
      color: "#3158a7",
      tags: [],
      createdAt: 1,
      favorite: false,
      questions: [matchingQuestion],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };

    const snapshot = buildDeckShareSnapshot(deck);

    expect(snapshot.color).toBe("#3158a7");
    expect(parseShareSnapshot(snapshot)?.color).toBe("#3158a7");
  });

  it("preserves AI-selected passages when sharing Modules and Courses", () => {
    const block = {
      id: "block-1",
      type: "markdown" as const,
      markdown: "A cell membrane controls what enters and leaves the cell.",
      highlightedText: ["controls what enters and leaves the cell"],
    };
    const module: Module = {
      id: "module-1",
      title: "Cell membranes",
      subject: "Biology",
      color: "#3158a7",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [block],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const course: Course = {
      id: "course-1",
      title: "Cell biology",
      subject: "Biology",
      description: "Explore how cells work.",
      level: "Introductory",
      color: "#3158a7",
      emoji: "🧬",
      tags: ["cells"],
      objectives: ["Explain how cell membranes work."],
      estimatedMinutes: 45,
      sources: [],
      modules: [
        {
          id: "unit-1",
          title: "Membranes",
          objectives: [],
          lessons: [
            {
              id: "lesson-1",
              title: "Cell membranes",
              objectives: [],
              blocks: [block],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
      linkedDeckIds: [],
      createdAt: 1,
      updatedAt: 1,
    };

    const sharedCourse = parseShareSnapshot(buildCourseShareSnapshot(course));
    expect(sharedCourse).toMatchObject({
      color: course.color,
      emoji: course.emoji,
      level: course.level,
      objectives: course.objectives,
      estimatedMinutes: course.estimatedMinutes,
      tags: course.tags,
    });
    expect(
      parseShareSnapshot(buildModuleShareSnapshot(module))?.blocks?.[0]?.highlightedText,
    ).toEqual(block.highlightedText);
    expect(
      parseShareSnapshot(buildCourseShareSnapshot(course))?.modules?.[0]?.lessons[0]?.blocks[0]
        ?.highlightedText,
    ).toEqual(block.highlightedText);
  });

  it("creates an isolated local practice copy without carrying learner progress", () => {
    const deck: Deck = {
      id: "deck-1",
      title: "Biology",
      subject: "Biology",
      color: "#3158a7",
      tags: [],
      createdAt: 1,
      favorite: false,
      questions: [matchingQuestion],
      masteredIds: [matchingQuestion.id],
      bookmarks: [matchingQuestion.id],
      notes: { [matchingQuestion.id]: "Private note" },
    };
    const resource = {
      title: deck.title,
      resourceType: "deck" as const,
      payload: buildDeckShareSnapshot(deck),
    };
    const result = createViewerDeckCopy(resource, "shared-copy", 123);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.deck.id).toBe("shared-copy");
    expect(result.deck.questions[0]?.id).not.toBe(matchingQuestion.id);
    expect(result.deck.color).toBe(deck.color);
    expect(result.deck.createdAt).toBe(123);
    expect(result.deck.masteredIds).toEqual([]);
    expect(result.deck.bookmarks).toEqual([]);
    expect(result.deck.notes).toEqual({});
  });

  it("keeps valid questions when a shared deck contains a malformed word-bank question", () => {
    const malformedQuestion: Question = {
      id: "word-bank-1",
      type: "word-bank",
      question: "___ ___ ___ ___ ___ ___ ___ ___",
      answer: "cell | wall | membrane | nucleus",
      blanks: ["cell", "wall", "membrane", "nucleus"],
      difficulty: "medium",
    };
    const deck: Deck = {
      id: "deck-with-malformed-question",
      title: "Biology",
      subject: "Biology",
      color: "#3158a7",
      tags: [],
      createdAt: 1,
      favorite: false,
      questions: [matchingQuestion, malformedQuestion],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    const result = createViewerDeckCopy(
      {
        title: deck.title,
        resourceType: "deck",
        payload: buildDeckShareSnapshot(deck),
      },
      "shared-copy",
      123,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skippedQuestionCount).toBe(1);
    expect(result.deck.questions).toHaveLength(1);
    expect(result.deck.questions[0]?.type).toBe("matching");
  });

  it("omits exam answers and student details when the answer key is disabled", () => {
    const options = {
      ...defaultExamOptions("Biology Exam", "Biology"),
      includeAnswerKey: false,
      studentName: "Private Student",
      studentClass: "Private Class",
    };

    const snapshot = buildPrintExamShareSnapshot(
      "Fallback title",
      "Fallback subject",
      [matchingQuestion],
      options,
    );
    const sharedQuestion = snapshot.questions?.[0];

    expect(snapshot.title).toBe("Biology Exam");
    expect(snapshot).not.toHaveProperty("studentName");
    expect(snapshot).not.toHaveProperty("studentClass");
    expect(sharedQuestion).not.toHaveProperty("answer");
    expect(sharedQuestion).not.toHaveProperty("pairs");
    // Both lists shuffle when the key is excluded (neither may sit in
    // stored order), so compare as sets, like the rights below.
    expect(sharedQuestion?.matchingLeft?.slice().sort()).toEqual(
      matchingQuestion.pairs?.map((pair) => pair.left).sort(),
    );
    expect(sharedQuestion?.matchingRight?.slice().sort()).toEqual(
      matchingQuestion.pairs?.map((pair) => pair.right).sort(),
    );
  });

  it("keeps answer mappings when an answer key is requested", () => {
    const snapshot = buildPrintExamShareSnapshot(
      "Biology Exam",
      "Biology",
      [matchingQuestion],
      defaultExamOptions("Biology Exam", "Biology"),
    );

    expect(snapshot.questions?.[0]?.pairs).toEqual(matchingQuestion.pairs);
    expect(snapshot.questions?.[0]?.answer).toBe(matchingQuestion.answer);
  });

  it("shares multiple-select keys only when the answer key is included", () => {
    const question: Question = {
      id: "multi-select-1",
      type: "multiple-select",
      question: "Select the membrane-bound organelles.",
      answer: '["Nucleus","Mitochondrion"]',
      options: ["Nucleus", "Mitochondrion", "Ribosome"],
      correctOptions: ["Nucleus", "Mitochondrion"],
      difficulty: "medium",
    };
    const hidden = buildPrintExamShareSnapshot("Biology Exam", "Biology", [question], {
      ...defaultExamOptions("Biology Exam", "Biology"),
      includeAnswerKey: false,
    });
    const included = buildPrintExamShareSnapshot(
      "Biology Exam",
      "Biology",
      [question],
      defaultExamOptions("Biology Exam", "Biology"),
    );

    expect(hidden.questions?.[0]).not.toHaveProperty("answer");
    expect(hidden.questions?.[0]).not.toHaveProperty("correctOptions");
    expect(included.questions?.[0]?.correctOptions).toEqual(question.correctOptions);
  });

  it("validates shared snapshots and normalizes invited addresses", () => {
    const snapshot = buildPrintExamShareSnapshot(
      "Biology Exam",
      "Biology",
      [matchingQuestion],
      defaultExamOptions("Biology Exam", "Biology"),
    );

    expect(parseShareSnapshot(snapshot)).not.toBeNull();
    expect(parseShareSnapshot({ version: 1, resourceType: "unknown" })).toBeNull();
    expect(normalizeInviteEmails([" Student@Example.com ", "student@example.com", " "])).toEqual([
      "student@example.com",
    ]);
  });

  it("creates an isolated local copy of a shared module with remapped checkpoint links", () => {
    const module: Module = {
      id: "module-1",
      title: "Cell membranes",
      subject: "Biology",
      color: "#3158a7",
      emoji: "🧬",
      tags: ["cells"],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: ["Explain how cell membranes work."],
      blocks: [
        { id: "block-1", type: "markdown", markdown: "A cell membrane controls what enters." },
        { id: "block-2", type: "checkpoint", questionId: matchingQuestion.id },
      ],
      questions: [matchingQuestion],
      linkedDeckIds: [],
      estimatedMinutes: 25,
      difficulty: 3,
      createdAt: 1,
      updatedAt: 1,
    };

    const snapshot = buildModuleShareSnapshot(module);
    expect(snapshot.objectives).toEqual(["Explain how cell membranes work."]);
    expect(snapshot.difficulty).toBe(3);
    expect(snapshot.estimatedMinutes).toBe(25);
    expect(parseShareSnapshot(snapshot)).not.toBeNull();

    const copy = createViewerModuleCopy(
      { title: module.title, resourceType: "module", payload: snapshot },
      "shared-module-copy",
      123,
    );

    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(copy.skippedQuestionCount).toBe(0);
    expect(copy.module.id).toBe("shared-module-copy");
    expect(copy.module.title).toBe("Cell membranes");
    expect(copy.module.subject).toBe("Biology");
    expect(copy.module.objectives).toEqual(["Explain how cell membranes work."]);
    expect(copy.module.tags).toEqual(["cells", "shared"]);
    expect(copy.module.emoji).toBe("🧬");
    expect(copy.module.color).toBe("#3158a7");
    expect(copy.module.difficulty).toBe(3);
    expect(copy.module.estimatedMinutes).toBe(25);
    expect(copy.module.createdAt).toBe(123);
    expect(copy.module.updatedAt).toBe(123);
    expect(copy.module.linkedDeckIds).toEqual([]);
    expect(copy.module.questions).toHaveLength(1);
    expect(copy.module.questions[0]?.id).not.toBe(matchingQuestion.id);
    const checkpoint = copy.module.blocks.find((block) => block.type === "checkpoint");
    expect(checkpoint?.questionId).toBe(copy.module.questions[0]?.id);
  });

  it("keeps valid questions when a shared module contains a malformed word-bank question", () => {
    const malformedQuestion: Question = {
      id: "word-bank-1",
      type: "word-bank",
      question: "___ ___ ___ ___ ___ ___ ___ ___",
      answer: "cell | wall | membrane | nucleus",
      blanks: ["cell", "wall", "membrane", "nucleus"],
      difficulty: "medium",
    };
    const module: Module = {
      id: "module-with-malformed-question",
      title: "Cell membranes",
      subject: "Biology",
      color: "#3158a7",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [{ id: "block-1", type: "markdown", markdown: "Reading material." }],
      questions: [matchingQuestion, malformedQuestion],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const result = createViewerModuleCopy(
      {
        title: module.title,
        resourceType: "module",
        payload: buildModuleShareSnapshot(module),
      },
      "shared-module-copy",
      123,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skippedQuestionCount).toBe(1);
    expect(result.module.questions).toHaveLength(1);
    expect(result.module.questions[0]?.type).toBe("matching");
  });

  it("rejects an empty shared module with no blocks and no questions", () => {
    const module: Module = {
      id: "empty-module",
      title: "Empty module",
      subject: "Biology",
      color: "#3158a7",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const result = createViewerModuleCopy(
      {
        title: module.title,
        resourceType: "module",
        payload: buildModuleShareSnapshot(module),
      },
      "shared-module-copy",
      123,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Empty question pack: the bulk validation error is the first error, so
    // it is reported instead of the no-content fallback.
    expect(result.error).toBe("questions: A question pack needs at least one question");
  });

  it("rejects a non-module resource when creating a viewer module copy", () => {
    const deck: Deck = {
      id: "deck-1",
      title: "Biology",
      subject: "Biology",
      color: "#3158a7",
      tags: [],
      createdAt: 1,
      favorite: false,
      questions: [matchingQuestion],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    const result = createViewerModuleCopy(
      {
        title: deck.title,
        resourceType: "deck",
        payload: buildDeckShareSnapshot(deck),
      },
      "shared-module-copy",
      123,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("Only shared modules can be added to your library.");
  });

  it("still parses and copies old module share links without the new optional fields", () => {
    const snapshot = parseShareSnapshot({
      version: 1,
      resourceType: "module",
      title: "Old link",
      blocks: [{ id: "b1", type: "markdown", markdown: "Hello" }],
    });

    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    const copy = createViewerModuleCopy(
      { title: "Old link", resourceType: "module", payload: snapshot },
      "shared-module-copy",
      123,
    );

    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(copy.skippedQuestionCount).toBe(0);
    expect(copy.module.objectives).toEqual([]);
    expect(copy.module.difficulty).toBe(2);
    expect(copy.module.estimatedMinutes).toBe(15);
    expect(copy.module.subject).toBe("General");
    expect(copy.module.tags).toEqual(["shared"]);
    expect(copy.module.blocks).toHaveLength(1);
    expect(copy.module.questions).toHaveLength(0);
  });

  it("round-trips a standalone lesson snapshot, including its id for deep-linking", () => {
    const lesson: CourseLesson = {
      id: "lesson-1",
      title: "Cell membranes",
      summary: "How membranes control what enters.",
      objectives: ["Explain selective permeability."],
      estimatedMinutes: 20,
      blocks: [
        {
          id: "block-1",
          type: "markdown",
          markdown: "A cell membrane controls what enters and leaves the cell.",
        },
      ],
      questions: [matchingQuestion],
      linkedDeckIds: ["deck-1"],
    };

    const parsed = parseShareSnapshot(
      buildLessonShareSnapshot(lesson, "Cell biology", "classic"),
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.resourceType).toBe("lesson");
    expect(parsed?.lessonId).toBe("lesson-1");
    expect(parsed?.title).toBe("Cell membranes");
    expect(parsed?.subject).toBe("Cell biology");
    expect(parsed?.description).toBe("How membranes control what enters.");
    expect(parsed?.objectives).toEqual(["Explain selective permeability."]);
    expect(parsed?.estimatedMinutes).toBe(20);
    expect(parsed?.theme).toBe("classic");
    expect(parsed?.blocks).toHaveLength(1);
    expect(parsed?.blocks?.[0]?.markdown).toBe(
      "A cell membrane controls what enters and leaves the cell.",
    );
    expect(parsed?.questions).toHaveLength(1);
    expect(parsed?.questions?.[0]?.id).toBe("matching-1");
    // linkedDeckIds are NOT carried by the lesson schema.
    expect(parsed).not.toHaveProperty("linkedDeckIds");
  });

  it("carries nested lesson ids in course snapshots", () => {
    const course: Course = {
      id: "course-1",
      title: "Cell biology",
      subject: "Biology",
      description: "Explore how cells work.",
      level: "Introductory",
      color: "#3158a7",
      emoji: "🧬",
      tags: [],
      objectives: [],
      estimatedMinutes: 45,
      sources: [],
      modules: [
        {
          id: "unit-1",
          title: "Membranes",
          objectives: [],
          lessons: [
            {
              id: "lesson-9",
              title: "Cell membranes",
              objectives: [],
              blocks: [],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
      linkedDeckIds: [],
      createdAt: 1,
      updatedAt: 1,
    };

    const parsed = parseShareSnapshot(buildCourseShareSnapshot(course));
    expect(parsed?.modules?.[0]?.lessons[0]?.id).toBe("lesson-9");
  });

  it("round-trips a cheat-sheet snapshot with its sections and points", () => {
    const sheet: CheatSheet = {
      id: "cs-1",
      title: "Photosynthesis",
      subject: "Biology",
      color: "#2f9e44",
      sections: [
        {
          id: "css-1",
          title: "Light reactions",
          points: [
            { id: "csp-1", text: "**Chlorophyll** absorbs light." },
            { id: "csp-2", text: "Water is split, releasing oxygen." },
          ],
        },
        { id: "css-2", title: "Calvin cycle", points: [{ id: "csp-3", text: "CO2 is fixed." }] },
      ],
      createdAt: 1,
      updatedAt: 1,
    };

    const parsed = parseShareSnapshot(buildCheatSheetShareSnapshot(sheet));

    expect(parsed).not.toBeNull();
    expect(parsed?.resourceType).toBe("cheat_sheet");
    expect(parsed?.title).toBe("Photosynthesis");
    expect(parsed?.subject).toBe("Biology");
    expect(parsed?.color).toBe("#2f9e44");
    expect(parsed?.sections).toEqual(sheet.sections);
    expect(parsed).not.toHaveProperty("questions");
    expect(parsed).not.toHaveProperty("blocks");
  });

  it("creates a viewer copy of a shared cheat sheet in the library", () => {
    const sheet: CheatSheet = {
      id: "cs-1",
      title: "Photosynthesis",
      subject: "Biology",
      color: "#2f9e44",
      sections: [
        {
          id: "css-1",
          title: "Light reactions",
          points: [{ id: "csp-1", text: "**Chlorophyll** absorbs light." }],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    const result = createViewerCheatSheetCopy(
      {
        title: sheet.title,
        resourceType: "cheat_sheet",
        payload: buildCheatSheetShareSnapshot(sheet),
      },
      "shared-cheat-copy",
      123,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sheet.id).toBe("shared-cheat-copy");
    expect(result.sheet.title).toBe("Photosynthesis");
    expect(result.sheet.subject).toBe("Biology");
    expect(result.sheet.color).toBe("#2f9e44");
    expect(result.sheet.createdAt).toBe(123);
    expect(result.sheet.updatedAt).toBe(123);
    expect(result.sheet.sections).toEqual(sheet.sections);
  });

  it("rejects a non-cheat-sheet resource and an empty cheat sheet for viewer copies", () => {
    const deck: Deck = {
      id: "deck-1",
      title: "Biology",
      subject: "Biology",
      color: "#3158a7",
      tags: [],
      createdAt: 1,
      favorite: false,
      questions: [matchingQuestion],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    const wrongType = createViewerCheatSheetCopy(
      {
        title: deck.title,
        resourceType: "deck",
        payload: buildDeckShareSnapshot(deck),
      },
      "shared-cheat-copy",
      123,
    );
    expect(wrongType.ok).toBe(false);
    if (wrongType.ok) return;
    expect(wrongType.error).toBe("Only shared cheat sheets can be added to your library.");

    const empty = createViewerCheatSheetCopy(
      {
        title: "Empty sheet",
        resourceType: "cheat_sheet",
        payload: buildCheatSheetShareSnapshot({
          id: "cs-empty",
          title: "Empty sheet",
          subject: "",
          color: "#6d8cff",
          sections: [],
          createdAt: 1,
          updatedAt: 1,
        }),
      },
      "shared-cheat-copy",
      123,
    );
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.error).toBe("The cheat sheet does not contain any sections.");
  });

  it("rejects malformed lesson and cheat-sheet snapshots", () => {
    expect(
      parseShareSnapshot({
        version: 1,
        resourceType: "lesson",
        blocks: [],
        questions: [],
      }),
    ).toBeNull();
    expect(
      parseShareSnapshot({
        version: 1,
        resourceType: "cheat_sheet",
        title: "Bad sections",
        sections: [{ id: "css-1", title: "Broken", points: "not an array" }],
      }),
    ).toBeNull();
    expect(
      parseShareSnapshot({ version: 1, resourceType: "cheat_sheet" }),
    ).toBeNull();
  });

  it("still parses old course links whose nested lessons have no id", () => {
    const parsed = parseShareSnapshot({
      version: 1,
      resourceType: "course",
      title: "Old course",
      modules: [
        {
          title: "Unit",
          objectives: [],
          lessons: [{ title: "Lesson without id", objectives: [], blocks: [], questions: [] }],
        },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.modules?.[0]?.lessons[0]?.id).toBeUndefined();
  });

  it("validateShareSnapshot names unfinished structured fields before publishing", () => {
    const module = {
      id: "m1",
      title: "Draft",
      subject: "History",
      color: "#3158a7",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [
        {
          id: "b1",
          type: "timeline" as const,
          content: {
            events: [
              { date: "1900", label: "Start" },
              { date: "", label: "" },
            ],
          },
        },
      ],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 15,
      difficulty: 2 as const,
      createdAt: 1,
      updatedAt: 1,
    } satisfies Module;
    const errors = validateShareSnapshot(buildModuleShareSnapshot(module));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(" ")).toContain("blocks.0.content.events.1");
    const finished = {
      ...module,
      blocks: [
        {
          id: "b1",
          type: "timeline" as const,
          content: {
            events: [
              { date: "1900", label: "Start" },
              { date: "1950", label: "Later" },
            ],
          },
        },
      ],
    } satisfies Module;
    expect(validateShareSnapshot(buildModuleShareSnapshot(finished))).toEqual([]);
  });

  it("repairViewerModuleCopy restores payloads a legacy copy dropped, keeping edits", () => {
    const snapshotModule = {
      id: "m2",
      title: "Shared",
      subject: "Biology",
      color: "#3158a7",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [
        {
          id: "b1",
          type: "timeline" as const,
          title: "Events",
          content: {
            events: [
              { date: "1900", label: "Start" },
              { date: "1950", label: "Later" },
            ],
          },
        },
        { id: "b2", type: "markdown" as const, markdown: "My edited note" },
      ],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 15,
      difficulty: 2 as const,
      createdAt: 1,
      updatedAt: 1,
    } satisfies Module;
    const resource = {
      title: "Shared",
      resourceType: "module" as const,
      payload: buildModuleShareSnapshot(snapshotModule),
    };
    const legacy: Module = {
      ...snapshotModule,
      id: "shared-x",
      blocks: [
        { id: "b1", type: "markdown", markdown: "1900 — Start" },
        { id: "b2", type: "markdown", markdown: "My edited note" },
      ],
    };
    const repaired = repairViewerModuleCopy(legacy, resource);
    expect(repaired?.blocks[0].type).toBe("timeline");
    expect(repaired?.blocks[0].content).toBeTruthy();
    expect(repaired?.blocks[1].markdown).toBe("My edited note");
    expect(repaired && repairViewerModuleCopy(repaired, resource)).toBeNull();
  });
});
