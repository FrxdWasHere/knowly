import { describe, expect, it } from "vitest";
import { gradeQuestionFraction } from "./answers";
import { EXAM_THEMES } from "./exam-print";
import {
  buildExamFromDeck,
  buildSampleExam,
  createExam,
  examAttemptCountsForPaper,
  examAttemptMatchesStored,
  examPaperFingerprint,
  examStats,
  normalizeExam,
  normalizeExamAttempt,
  partitionPersistableExamQuestions,
  validateExamJson,
  SAMPLE_EXAM_JSON,
  type ExamAttempt,
} from "./exams";
import { QUESTION_TYPE_DEFS } from "./question-types";
import { QUESTION_SCHEMA_TEXT } from "./prompt";
import { ASSERTION_REASON_VERDICTS, validateDeckJson, validateQuestionList } from "./schema";
import type { Deck, Question } from "./types";

const q = (partial: Partial<Question>): Question => ({
  id: "q1",
  type: "multiple-choice",
  question: "Q?",
  answer: "A",
  difficulty: "medium",
  ...partial,
});

describe("question type registry", () => {
  it("has the original nine plus all twenty exam-grade types", () => {
    expect(QUESTION_TYPE_DEFS).toHaveLength(29);
    expect(QUESTION_TYPE_DEFS.filter((d) => d.examGrade)).toHaveLength(20);
  });
  it("labels self-marked types as not auto-graded", () => {
    for (const id of ["short-response", "essay", "practical-task"] as const) {
      expect(QUESTION_TYPE_DEFS.find((d) => d.id === id)?.autoGraded).toBe(false);
    }
  });
});

describe("examAttemptMatchesStored — self-mark review revision check (round 4)", () => {
  const submitted: ExamAttempt = {
    id: "exa-1",
    examId: "exam-1",
    startedAt: 100,
    submittedAt: 200,
    durationMs: 100,
    items: [{ questionId: "q1", given: "essay text", earned: 0, possible: 5, correct: false }],
    score: 0,
    total: 5,
    percentage: 0,
    passed: false,
  };
  it("matches an identical stored copy (e.g. after normalisation)", () => {
    expect(examAttemptMatchesStored(submitted, structuredClone(submitted))).toBe(true);
  });
  it("rejects a missing attempt (library replaced with an older copy)", () => {
    expect(examAttemptMatchesStored(submitted, undefined)).toBe(false);
  });
  it("rejects an earlier version of the same attempt", () => {
    const earlier = structuredClone(submitted);
    earlier.items[0].earned = 5;
    earlier.score = 5;
    expect(examAttemptMatchesStored(submitted, earlier)).toBe(false);
    const remarked = structuredClone(submitted);
    remarked.items[0].selfMarked = true;
    expect(examAttemptMatchesStored(submitted, remarked)).toBe(false);
  });
});

describe("examPaperFingerprint — attempts bound to the graded paper (round 5)", () => {
  const paper = () =>
    createExam({
      id: "exam-1",
      title: "Bio",
      passingScore: 60,
      sections: [{ id: "s1", title: "A", questions: [q({ points: 2 })] }],
    });
  it("ignores cosmetic and study-only edits", () => {
    const edited = paper();
    edited.title = "Biology (renamed)";
    edited.theme = "field-notes";
    edited.sections[0].questions[0].explanation = "Because.";
    edited.sections[0].questions[0].concept = "Cells";
    expect(examPaperFingerprint(edited)).toBe(examPaperFingerprint(paper()));
  });
  it("changes when what was asked, what is correct, or the marks change", () => {
    const base = examPaperFingerprint(paper());
    const reworded = paper();
    reworded.sections[0].questions[0].question = "Different Q?";
    const rekeyed = paper();
    rekeyed.sections[0].questions[0].answer = "B";
    const remarked = paper();
    remarked.sections[0].questions[0].points = 5;
    const repassed = paper();
    repassed.passingScore = 50;
    for (const variant of [reworded, rekeyed, remarked, repassed]) {
      expect(examPaperFingerprint(variant)).not.toBe(base);
    }
  });
  it("matches a raw snapshot copy of the same paper (Keep both merges raw)", () => {
    const raw = JSON.parse(JSON.stringify(paper())) as ReturnType<typeof paper>;
    raw.sections[0].questions[0].explanation = "Raw-only annotation";
    expect(examPaperFingerprint(raw)).toBe(examPaperFingerprint(paper()));
    // Defaults normalizeExam fills must not split raw from normalised.
    const sparse = {
      sections: [
        {
          stimulus: "",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer: "A" }],
        },
      ],
    };
    const filled = createExam({
      passingScore: 60,
      sections: [{ id: "s1", title: "A", questions: [q({ points: 1 })] }],
    });
    expect(examPaperFingerprint(sparse)).toBe(examPaperFingerprint(filled));
  });
  it("includes the odd-one-out model justification, which grading reads (PR #95)", () => {
    const odd = (explanation: string) =>
      createExam({
        passingScore: 60,
        sections: [
          {
            id: "s1",
            title: "A",
            questions: [q({ type: "odd-one-out", answer: "banana", explanation, points: 1 })],
          },
        ],
      });
    expect(examPaperFingerprint(odd("apple"))).not.toBe(examPaperFingerprint(odd("banana")));
    // Explanation stays cosmetic for types grading does not read it for.
    const mc = paper();
    mc.sections[0].questions[0].explanation = "Because.";
    expect(examPaperFingerprint(mc)).toBe(examPaperFingerprint(paper()));
  });
  it("canonicalises raw fields the way normalizeExam does (PR #95)", () => {
    const raw = {
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [
            { id: "q1", type: "true-false", question: "Sky is blue.", answer: true },
            {
              id: "q2",
              type: "multi-part",
              question: "Parts",
              parts: [{ label: "a", question: "2+2", answer: "4" }],
            },
            { id: "q3", type: "essay", question: "Discuss." },
          ],
        },
      ],
    };
    const normalised = normalizeExam(raw);
    expect(normalised).not.toBeNull();
    expect(examPaperFingerprint(raw)).toBe(examPaperFingerprint(normalised!));
  });
  it("counts stamped attempts only for their revision; unstamped keep counting", () => {
    const exam = paper();
    const attempt: ExamAttempt = {
      id: "exa-1",
      examId: exam.id,
      paperFingerprint: examPaperFingerprint(exam),
      startedAt: 100,
      submittedAt: 200,
      durationMs: 100,
      items: [],
      score: 2,
      total: 2,
      percentage: 100,
      passed: true,
    };
    expect(examAttemptCountsForPaper(attempt, exam)).toBe(true);
    const revised = paper();
    revised.sections[0].questions[0].points = 5;
    expect(examAttemptCountsForPaper(attempt, revised)).toBe(false);
    const legacy = { ...attempt, paperFingerprint: undefined };
    expect(examAttemptCountsForPaper(legacy, revised)).toBe(true);
    // Normalisation preserves the stamp and drops a malformed one.
    expect(normalizeExamAttempt(attempt)?.paperFingerprint).toBe(attempt.paperFingerprint);
    expect(
      normalizeExamAttempt({ ...attempt, paperFingerprint: 42 })?.paperFingerprint,
    ).toBeUndefined();
  });
});

describe("exam-grade grading", () => {
  it("computation respects tolerance", () => {
    const question = q({
      type: "computation",
      numeric: { value: 72, tolerance: 0.5, unit: "km/h" },
    });
    expect(gradeQuestionFraction(question, "72.4")).toBe(1);
    expect(gradeQuestionFraction(question, "80")).toBe(0);
  });
  it("cloze gives partial credit per blank", () => {
    const question = q({ type: "cloze-passage", blanks: ["sun", "water"] });
    expect(gradeQuestionFraction(question, "sun | fire")).toBe(0.5);
  });
  it("multi-part gives partial credit", () => {
    const question = q({
      type: "multi-part",
      parts: [
        { id: "a", label: "a", question: "2+2", answer: "4", points: 1 },
        { id: "b", label: "b", question: "3+3", answer: "6", points: 3 },
      ],
    });
    expect(gradeQuestionFraction(question, "4 | 7")).toBe(0.25);
  });
  it("ranking partial credit is pair-based", () => {
    const question = q({ type: "ranking", items: ["a", "b", "c"] });
    expect(gradeQuestionFraction(question, "a | b | c")).toBe(1);
    expect(gradeQuestionFraction(question, "c | b | a")).toBe(0);
    expect(gradeQuestionFraction(question, "b | a | c")).toBeCloseTo(2 / 3);
  });
  it("two-tier halves", () => {
    const question = q({
      type: "two-tier",
      answer: "Yes",
      tier2: { question: "Why?", options: ["Because X", "Because Y"], answer: "Because X" },
    });
    expect(gradeQuestionFraction(question, "Yes | Because Y")).toBe(0.5);
  });
  it("confidence weights the mark", () => {
    const question = q({ type: "confidence-mc", answer: "Mars", options: ["Mars", "Venus"] });
    expect(gradeQuestionFraction(question, "Mars | 3")).toBeCloseTo(1);
    expect(gradeQuestionFraction(question, "Mars | 1")).toBeLessThan(1);
    expect(gradeQuestionFraction(question, "Venus | 3")).toBe(0);
  });
  it("grid selection penalises wrong cells", () => {
    const question = q({
      type: "grid-selection",
      grid: { rows: ["R1"], columns: ["C1", "C2"], correct: ["R1 × C1"] },
    });
    expect(gradeQuestionFraction(question, JSON.stringify(["R1 × C1"]))).toBe(1);
    expect(gradeQuestionFraction(question, JSON.stringify(["R1 × C1", "R1 × C2"]))).toBe(0);
  });
  it("essay never auto-passes without self-mark", () => {
    const question = q({ type: "essay", rubric: [{ criterion: "Argument", points: 5 }] });
    expect(gradeQuestionFraction(question, "A long essay…")).toBe(0);
    expect(gradeQuestionFraction(question, "A long essay…", 0.8)).toBe(0.8);
  });
  it("practical checklist fractions by points", () => {
    const question = q({
      type: "practical-task",
      checklist: [
        { step: "Set up", points: 1 },
        { step: "Measure", points: 3 },
      ],
    });
    expect(gradeQuestionFraction(question, JSON.stringify([1]))).toBe(0.75);
  });
});

describe("exam validation and building", () => {
  it("sample exam JSON validates", () => {
    const result = validateExamJson(SAMPLE_EXAM_JSON);
    expect(result.ok).toBe(true);
    expect(result.exam && examStats(result.exam).questions).toBeGreaterThan(0);
  });
  it("old saves without exams normalize to empty via normalizeExam tolerance", () => {
    expect(normalizeExam(null)).toBeNull();
    expect(normalizeExam({ title: "X", sections: [] })?.sections).toEqual([]);
  });
  it("builds an exam from a deck with N and type filter", () => {
    const deck: Deck = {
      id: "d1",
      title: "Bio",
      subject: "Biology",
      color: "#000",
      tags: [],
      createdAt: 0,
      favorite: false,
      masteredIds: [],
      bookmarks: [],
      notes: {},
      questions: [
        q({ id: "1", type: "multiple-choice", options: ["A", "B"] }),
        q({ id: "2", type: "true-false", answer: "true" }),
        q({ id: "3", type: "multiple-choice", options: ["A", "B"] }),
      ],
    };
    const exam = buildExamFromDeck(deck, { count: 1, types: ["multiple-choice"] });
    expect(examStats(exam).questions).toBe(1);
    expect(exam.sections[0].questions[0].type).toBe("multiple-choice");
    expect(exam.source?.kind).toBe("deck");
  });
  it("sample exam is sit-able offline", () => {
    const exam = buildSampleExam(0);
    expect(examStats(exam).questions).toBeGreaterThan(2);
  });
  it("every doc theme is available to exams", () => {
    expect(EXAM_THEMES.length).toBeGreaterThanOrEqual(35);
  });
});

describe("new types validate in decks too (across the app)", () => {
  it("accepts a deck containing exam-grade types", () => {
    const result = validateDeckJson(
      JSON.stringify({
        title: "Mixed",
        subject: "Science",
        questions: [
          {
            type: "computation",
            question: "Speed?",
            numeric: { value: 72, tolerance: 1, unit: "km/h" },
            difficulty: "medium",
          },
          {
            type: "grid-selection",
            question: "Tick the mammals",
            grid: { rows: ["Whale"], columns: ["Mammal"], correct: ["Whale × Mammal"] },
            difficulty: "easy",
          },
          {
            type: "essay",
            question: "Discuss.",
            answer: "Model answer",
            rubric: [{ criterion: "Argument", points: 5 }],
            difficulty: "hard",
          },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.deck?.questions).toHaveLength(3);
  });
});

describe("gauntlet blocker regressions", () => {
  it("exam import rejects malformed nested fields and unknown themes safely", () => {
    const bad = validateExamJson(
      JSON.stringify({
        title: "Bad",
        theme: "not-a-theme",
        sections: [
          {
            title: "A",
            questions: [
              {
                type: "table-interpretation",
                question: "Read the table",
                answer: "x",
                options: ["x", "y"],
                stimulusTable: { columns: "nope", rows: [] },
              },
            ],
          },
        ],
      }),
    );
    expect(bad.ok).toBe(false);
    const normalized = normalizeExam({ title: "T", theme: "nope", sections: [] });
    expect(normalized?.theme).toBe("classic");
  });
  it("exam import enforces per-type rules and assigns a fresh id", () => {
    const result = validateExamJson(
      JSON.stringify({
        id: "exam-existing",
        title: "T",
        sections: [
          {
            title: "A",
            questions: [{ type: "computation", question: "2+2?", answer: "4" }],
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    // The valid sample must carry the id too, or the fresh-id assertion
    // below passes vacuously against a sample that never had one.
    const ok = validateExamJson(
      JSON.stringify({ ...JSON.parse(SAMPLE_EXAM_JSON), id: "exam-existing" }),
    );
    expect(ok.ok).toBe(true);
    expect(ok.exam?.id).not.toBe("exam-existing");
  });
  it("unknown fields are stripped, not smuggled into stored exams", () => {
    const exam = normalizeExam({
      title: "T",
      potatoMode: true,
      sections: [
        {
          title: "A",
          questions: [
            {
              type: "multiple-choice",
              question: "Q?",
              answer: "A",
              options: ["A", "B"],
              potatoMode: true,
            },
          ],
        },
      ],
    });
    expect(JSON.stringify(exam)).not.toContain("potatoMode");
  });
  it("fraction grading never exceeds 1 with duplicate selections", () => {
    const grid = q({
      type: "grid-selection",
      grid: { rows: ["Whale"], columns: ["Mammal", "Fish"], correct: ["Whale × Mammal"] },
    });
    expect(gradeQuestionFraction(grid, JSON.stringify(["Whale × Mammal", "Whale × Mammal"]))).toBe(
      1,
    );
  });
});

describe("CodeRabbit PR #94 regressions", () => {
  const mc = (n: number) => ({
    type: "multiple-choice",
    question: `Question ${n}?`,
    options: ["A", "B"],
    answer: "A",
    difficulty: "medium",
  });

  it("saved exams reload whole past the old 500-per-section truncation", () => {
    const questions = Array.from({ length: 501 }, (_, i) => mc(i));
    const exam = normalizeExam({ title: "Big", sections: [{ title: "A", questions }] });
    expect(exam && examStats(exam).questions).toBe(501);
    // Creation agrees with persistence: a 501-question deck exam keeps 501.
    const deck: Deck = {
      id: "d1",
      title: "Big deck",
      subject: "General",
      color: "#000",
      tags: [],
      createdAt: 0,
      favorite: false,
      masteredIds: [],
      bookmarks: [],
      notes: {},
      questions: questions.map((question, i) => q({ id: `q${i}`, question: question.question })),
    };
    const built = buildExamFromDeck(deck, { count: 501, shuffle: false });
    expect(examStats(built).questions).toBe(501);
    expect(normalizeExam(JSON.parse(JSON.stringify(built)))?.sections[0].questions).toHaveLength(
      501,
    );
  });

  it("exam import rejects a malformed question instead of dropping it silently", () => {
    const result = validateExamJson(
      JSON.stringify({
        title: "Mixed",
        sections: [
          {
            title: "A",
            questions: [
              mc(1),
              {
                type: "table-interpretation",
                question: "Read the table",
                answer: "x",
                options: ["x", "y"],
                stimulusTable: { columns: "nope", rows: [] },
              },
            ],
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("stimulusTable");
  });

  it("prompt documents all five exact assertion-reason verdicts", () => {
    expect(ASSERTION_REASON_VERDICTS).toHaveLength(5);
    for (const verdict of ASSERTION_REASON_VERDICTS)
      expect(QUESTION_SCHEMA_TEXT).toContain(`"${verdict}"`);
  });

  it("multi-part parts need a real answer, among their options when given", () => {
    for (const type of ["passage-set", "case-set", "source-analysis", "multi-part"] as const) {
      const base = {
        type,
        question: "Answer both parts",
        stimulus: "A passage.",
        difficulty: "medium",
      };
      const notAnOption = validateQuestionList([
        {
          ...base,
          parts: [
            { label: "a", question: "Pick", answer: "Z", options: ["X", "Y"] },
            { label: "b", question: "Say", answer: "words" },
          ],
        },
      ]);
      expect(notAnOption.errors.join(" ")).toContain("isn't one of its options");
      const empty = validateQuestionList([
        {
          ...base,
          parts: [
            { label: "a", question: "Pick", answer: "X", options: ["X", "Y"] },
            { label: "b", question: "Say", answer: "  " },
          ],
        },
      ]);
      expect(empty.errors.join(" ")).toContain("missing its correct answer");
    }
  });

  it("diagram-labelling rejects duplicate prompt sides", () => {
    const { errors } = validateQuestionList([
      {
        type: "diagram-labelling",
        question: "Label the diagram",
        pairs: [
          { left: "A", right: "Nucleus" },
          { left: "a", right: "Ribosome" },
        ],
        difficulty: "medium",
      },
    ]);
    expect(errors.join(" ")).toContain("unique prompt sides");
  });

  it("ranking rejects duplicate items", () => {
    const { errors } = validateQuestionList([
      {
        type: "ranking",
        question: "Rank them",
        items: ["Atom", "atom", "Cell"],
        difficulty: "medium",
      },
    ]);
    expect(errors.join(" ")).toContain("ranking items must be unique");
  });

  it("grid-selection rejects correct cells outside rows × columns", () => {
    const { errors } = validateQuestionList([
      {
        type: "grid-selection",
        question: "Tick the mammals",
        grid: { rows: ["Whale"], columns: ["Mammal"], correct: ["Whale × Fish"] },
        difficulty: "medium",
      },
    ]);
    expect(errors.join(" ")).toContain("aren't in the grid");
  });
});

describe("CodeRabbit PR #94 round 2 (A1)", () => {
  it("deck-to-exam excludes questions the persisted-paper reader would drop", () => {
    // A restored deck can hold a prompt past the exam schema's cap; the
    // builder must leave it out up front instead of the paper changing
    // under the same ID on reload.
    const overLong = q({ id: "long", question: "x".repeat(20001) });
    const fine = q({ id: "fine", question: "Fine?", options: ["A", "B"] });
    const partition = partitionPersistableExamQuestions([overLong, fine]);
    expect(partition.excluded.map((entry) => entry.id)).toEqual(["long"]);
    expect(partition.usable).toHaveLength(1);

    const deck: Deck = {
      id: "d1",
      title: "Restored",
      subject: "General",
      color: "#000",
      tags: [],
      createdAt: 0,
      favorite: false,
      masteredIds: [],
      bookmarks: [],
      notes: {},
      questions: [overLong, fine],
    };
    const built = buildExamFromDeck(deck, { count: 2, shuffle: false });
    expect(built.sections[0].questions.map((entry) => entry.question)).toEqual(["Fine?"]);
    // The paper sat is the paper that reloads.
    const reloaded = normalizeExam(JSON.parse(JSON.stringify(built)));
    expect(reloaded?.sections[0].questions).toEqual(built.sections[0].questions);
  });
});
