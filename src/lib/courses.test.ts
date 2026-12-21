import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SAMPLE_COURSE_JSON, validateCourseJson } from "./course-schema";
import {
  READ_COMPLETE_THRESHOLD,
  SHORT_CONTENT_DWELL_MS,
  allCourseQuestions,
  allLessons,
  bucketReadFraction,
  buildCourseQuizSession,
  contentFitsViewport,
  courseStats,
  findLesson,
  lessonProgress,
  linkedDeckIdsForCourse,
  nextLesson,
  readFractionForScroll,
  validAssessmentAnswers,
} from "./courses";
import type { Course, CourseLesson, Deck, Question } from "./types";

const question = (id: string): Question => ({
  id,
  type: "flashcard",
  question: `Question ${id}`,
  answer: "Answer",
  difficulty: "easy",
});

const lesson = (id: string, questions: Question[] = []): CourseLesson => ({
  id,
  title: `Lesson ${id}`,
  objectives: [],
  blocks: [],
  questions,
  linkedDeckIds: [],
});

const baseCourse = (): Course => ({
  id: "course-1",
  title: "Test Course",
  subject: "Biology",
  color: "#123456",
  tags: [],
  objectives: [],
  sources: [],
  modules: [
    {
      id: "module-1",
      title: "Module 1",
      objectives: [],
      linkedDeckIds: ["deck-a", "deck-b"],
      lessons: [lesson("lesson-1", [question("q1")]), lesson("lesson-2", [question("q2")])],
    },
  ],
  linkedDeckIds: ["deck-a"],
  createdAt: 1,
  updatedAt: 1,
});

describe("validateCourseJson", () => {
  it("accepts the bundled sample course and assigns question ids", () => {
    const result = validateCourseJson(SAMPLE_COURSE_JSON);
    expect(result.ok).toBe(true);
    expect(result.course?.modules).toHaveLength(1);
    expect(result.course?.modules[0].lessons).toHaveLength(1);
    expect(result.course?.modules[0].lessons[0].questions).toHaveLength(3);
    expect(result.course?.modules[0].lessons[0].questions[0].id).toBeTruthy();
    expect(
      result.course?.modules[0].lessons[0].blocks
        .filter((block) => block.highlightedText?.length)
        .map((block) => block.highlightedText),
    ).toEqual([
      ["phospholipid bilayer"],
      ["a fluid sea of lipids"],
      ["cholesterol packs the tails and stiffens the bilayer"],
    ]);
  });

  it("rejects a module without lessons", () => {
    const result = validateCourseJson(
      JSON.stringify({
        title: "Empty course",
        modules: [{ title: "Module", lessons: [] }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/at least one lesson/i);
  });

  it("surfaces checkpoint validation errors with their path", () => {
    const result = validateCourseJson(
      JSON.stringify({
        title: "Bad course",
        modules: [
          {
            title: "Module",
            lessons: [
              {
                title: "Lesson",
                questions: [
                  {
                    type: "multiple-choice",
                    question: "Pick one",
                    options: ["only one"],
                    answer: "missing",
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/modules\[0\]\.lessons\[0\]\.questions/);
  });

  it("rejects malformed JSON syntax", () => {
    const result = validateCourseJson("{ not a course");
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/isn't valid JSON/);
  });
});

describe("course progress helpers", () => {
  it("finds lessons and flattens them in module order", () => {
    const course = baseCourse();
    expect(findLesson(course, "lesson-2")?.module.id).toBe("module-1");
    expect(findLesson(course, "missing")).toBeNull();
    expect(allLessons(course).map((entry) => entry.lesson.id)).toEqual(["lesson-1", "lesson-2"]);
  });

  it("computes completion and question totals", () => {
    const course = baseCourse();
    const stats = courseStats(course, {
      courseId: course.id,
      startedAt: 1,
      lessons: {
        "lesson-1": {
          status: "completed",
          srs: {},
          bookmarks: [],
          openedAt: 10,
        },
        "lesson-2": {
          status: "in-progress",
          srs: {},
          bookmarks: [],
        },
      },
      questionStats: {
        q1: { attempts: 3, correct: 2, lastSeen: 20 },
      },
      assessments: {},
    });

    expect(stats.lessons).toBe(2);
    expect(stats.completedLessons).toBe(1);
    expect(stats.percent).toBe(50);
    expect(stats.questions).toBe(2);
    expect(stats.answered).toBe(3);
    expect(stats.lastStudiedAt).toBe(10);
  });

  it("returns the first lesson that is not complete", () => {
    const course = baseCourse();
    const next = nextLesson(course, {
      courseId: course.id,
      startedAt: 1,
      lessons: {
        "lesson-1": {
          status: "completed",
          srs: {},
          bookmarks: [],
        },
      },
      questionStats: {},
      assessments: {},
    });
    expect(next?.lesson.id).toBe("lesson-2");
  });

  it("treats missing lesson progress as not started", () => {
    expect(lessonProgress(undefined, "lesson-1").status).toBe("not-started");
  });

  it("counts in-progress reading as partial credit in percent, not in the completed count", () => {
    const course = baseCourse();
    const stats = courseStats(course, {
      courseId: course.id,
      startedAt: 1,
      lessons: {
        "lesson-1": { status: "completed", srs: {}, bookmarks: [] },
        // Half-read: worth half a lesson in the bar, still not completed.
        "lesson-2": { status: "in-progress", readFraction: 0.5, srs: {}, bookmarks: [] },
      },
      questionStats: {},
      assessments: {},
    });
    expect(stats.completedLessons).toBe(1);
    expect(stats.percent).toBe(75);
  });

  it("a fully-read but uncompleted lesson counts fully in percent, never as completed", () => {
    const course = baseCourse();
    const stats = courseStats(course, {
      courseId: course.id,
      startedAt: 1,
      lessons: {
        "lesson-1": { status: "in-progress", readFraction: 1, srs: {}, bookmarks: [] },
        "lesson-2": { status: "not-started", srs: {}, bookmarks: [] },
      },
      questionStats: {},
      assessments: {},
    });
    expect(stats.completedLessons).toBe(0);
    expect(stats.percent).toBe(50);
  });

  it("reports lesson percent for a course with no questions at all", () => {
    const course = baseCourse();
    course.modules[0].lessons = [lesson("lesson-1"), lesson("lesson-2")];
    const stats = courseStats(course, {
      courseId: course.id,
      startedAt: 1,
      lessons: {
        "lesson-1": { status: "completed", srs: {}, bookmarks: [] },
      },
      questionStats: {},
      assessments: {},
    });
    expect(stats.questions).toBe(0);
    expect(stats.percent).toBe(50);
  });

  it("defaults a missing lesson's read fraction to 0", () => {
    expect(lessonProgress(undefined, "lesson-1").readFraction).toBe(0);
  });

  describe("reading progress geometry", () => {
    it("buckets fractions to 5% steps and clamps to 0–1", () => {
      expect(bucketReadFraction(0)).toBe(0);
      expect(bucketReadFraction(0.24)).toBe(0.2);
      expect(bucketReadFraction(0.25)).toBe(0.25);
      expect(bucketReadFraction(0.99)).toBe(0.95);
      expect(bucketReadFraction(1)).toBe(1);
      expect(bucketReadFraction(1.4)).toBe(1);
      expect(bucketReadFraction(-0.2)).toBe(0);
    });

    it("measures how far the viewport bottom has travelled through an element", () => {
      // Element spans document y 1000–3000 (height 2000).
      expect(readFractionForScroll(1000, 1000, 2000)).toBe(0);
      expect(readFractionForScroll(2000, 1000, 2000)).toBe(0.5);
      expect(readFractionForScroll(3000, 1000, 2000)).toBe(1);
      expect(readFractionForScroll(5000, 1000, 2000)).toBe(1);
      expect(readFractionForScroll(500, 1000, 2000)).toBe(0);
      expect(readFractionForScroll(2000, 1000, 0)).toBe(0);
    });

    it("auto-completes at 90%, not 100%", () => {
      expect(READ_COMPLETE_THRESHOLD).toBe(0.9);
    });
  });

  it("collects unique linked deck ids across the course tree", () => {
    expect(linkedDeckIdsForCourse(baseCourse()).sort()).toEqual(["deck-a", "deck-b"]);
  });

  it("includes module quizzes and the final exam when counting questions", () => {
    const course = baseCourse();
    course.modules[0].quiz = {
      id: "quiz-1",
      title: "Module quiz",
      passingScore: 80,
      questions: [question("q3")],
    };
    course.finalExam = {
      id: "final-1",
      title: "Final",
      passingScore: 80,
      questions: [question("q4")],
    };
    expect(allCourseQuestions(course).map((item) => item.id)).toEqual(["q1", "q2", "q3", "q4"]);
  });

  it("counts linked decks without duplicates", () => {
    const decks = [{ id: "deck-a" }, { id: "deck-b" }, { id: "deck-c" }] as Deck[];
    expect(linkedDeckIdsForCourse(baseCourse())).toHaveLength(2);
    expect(
      decks.filter((deck) => linkedDeckIdsForCourse(baseCourse()).includes(deck.id)),
    ).toHaveLength(2);
  });
});

describe("buildCourseQuizSession (#25)", () => {
  const q = (id: string, over: Partial<Question> = {}): Question => ({
    id,
    type: "flashcard",
    question: `Question ${id}`,
    answer: "Answer",
    difficulty: "easy",
    ...over,
  });

  const quizCourse = (): Course => ({
    ...baseCourse(),
    modules: [
      {
        id: "module-1",
        title: "Module 1",
        objectives: [],
        linkedDeckIds: [],
        lessons: [
          lesson("lesson-1", [q("q1", { concept: "Cells" })]),
          lesson("lesson-2", [q("q2", { difficulty: "medium", concept: "Cells" })]),
        ],
        quiz: {
          id: "module-quiz-1",
          title: "Module quiz",
          questions: [q("q3", { difficulty: "hard", concept: "Tissues" })],
          passingScore: 80,
        },
      },
    ],
    finalExam: {
      id: "final",
      title: "Final exam",
      questions: [q("q4")],
      passingScore: 80,
    },
  });

  it("routes each answer to its lesson or module and pays per-answer XP", () => {
    const course = quizCourse();
    const session = buildCourseQuizSession(course, [
      { question: q("q1", { concept: "Cells" }), correct: true },
      { question: q("q2", { difficulty: "medium", concept: "Cells" }), correct: true },
      { question: q("q3", { difficulty: "hard", concept: "Tissues" }), correct: false },
      { question: q("q4"), correct: true },
    ]);

    expect(session.lessonRecords).toEqual([
      { lessonId: "lesson-1", questionId: "q1", correct: true, grade: "good" },
      { lessonId: "lesson-2", questionId: "q2", correct: true, grade: "good" },
    ]);
    expect(session.moduleRecords).toEqual([{ moduleId: "module-1", questionId: "q3", correct: false }]);
    // q4 is a final-exam question: no lesson or module to record into.
    expect(session.lessonRecords.map((r) => r.questionId)).not.toContain("q4");
    expect(session.moduleRecords.map((r) => r.questionId)).not.toContain("q4");

    expect(session.conceptStats).toEqual({
      Cells: { correct: 2, total: 2 },
      Tissues: { correct: 0, total: 1 },
    });
    // Per-answer XP with combo, not flat score * 5: 10 (easy) + 12
    // (medium) + 0 (wrong) + 10 (easy, combo reset) = 32.
    expect(session.xpEarned).toBe(32);
    expect(session.bestCombo).toBe(2);
  });

  it("grades a wrong lesson answer as again", () => {
    const course = quizCourse();
    const session = buildCourseQuizSession(course, [
      { question: q("q1", { concept: "Cells" }), correct: false },
    ]);
    expect(session.lessonRecords).toEqual([
      { lessonId: "lesson-1", questionId: "q1", correct: false, grade: "again" },
    ]);
    expect(session.xpEarned).toBe(0);
    expect(session.bestCombo).toBe(0);
  });

  it("handles an empty quiz", () => {
    const session = buildCourseQuizSession(quizCourse(), []);
    expect(session).toEqual({
      lessonRecords: [],
      moduleRecords: [],
      conceptStats: {},
      xpEarned: 0,
      bestCombo: 0,
    });
  });
});

describe("short content auto-complete dwell", () => {
  it("contentFitsViewport: fits when the article is no taller than the viewport", () => {
    expect(contentFitsViewport(400, 800)).toBe(true);
    expect(contentFitsViewport(800, 800)).toBe(true);
    expect(contentFitsViewport(801, 800)).toBe(true); // 1px tolerance
    expect(contentFitsViewport(802, 800)).toBe(false);
    expect(contentFitsViewport(2000, 800)).toBe(false);
  });

  it("the dwell is short enough to feel instant but long enough to require reading", () => {
    expect(SHORT_CONTENT_DWELL_MS).toBeGreaterThanOrEqual(1000);
    expect(SHORT_CONTENT_DWELL_MS).toBeLessThanOrEqual(5000);
  });

  it("both readers use the dwell for viewport-fitting content", () => {
    // A short lesson/module has no scrollbar, so no scroll event ever
    // fires — the dwell timer is what lets it auto-complete at all.
    for (const rel of [
      "../routes/_authenticated/courses.$courseId.lessons.$lessonId.tsx",
      "../routes/_authenticated/modules.$moduleId.index.tsx",
    ]) {
      const source = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
      expect(source).toContain("contentFitsViewport(");
      expect(source).toContain("SHORT_CONTENT_DWELL_MS");
      expect(source).toContain("setTimeout");
    }
  });
});

describe("activity decks (#130)", () => {
  it("counts activity-block decks as linked to the course", () => {
    const course = baseCourse();
    course.modules[0].lessons[0].blocks = [
      { id: "b1", type: "activity", markdown: "deck-activity" },
    ];
    expect(linkedDeckIdsForCourse(course).sort()).toEqual([
      "deck-a",
      "deck-activity",
      "deck-b",
    ]);
  });
});

describe("validAssessmentAnswers (PR #94 round 3)", () => {
  it("drops stale answers after a same-id pool shrink so score cannot exceed total", () => {
    // Two correct answers recorded, then the pool shrinks to one
    // question (e.g. cloud-sync state replacement mid-attempt): the
    // tally must be 1/1, never score=2 total=1 percentage=200.
    const answers = [
      { question: question("q1"), given: "a", correct: true },
      { question: question("q2"), given: "b", correct: true },
    ];
    const valid = validAssessmentAnswers(answers, [question("q1")]);
    expect(valid.map((answer) => answer.question.id)).toEqual(["q1"]);
    expect(valid.filter((answer) => answer.correct).length).toBeLessThanOrEqual(1);
  });

  it("an empty pool tallies nothing, and empty answers stay empty", () => {
    const answers = [{ question: question("q1"), given: "a", correct: true }];
    expect(validAssessmentAnswers(answers, [])).toEqual([]);
    expect(validAssessmentAnswers([], [question("q1")])).toEqual([]);
    expect(validAssessmentAnswers([], [])).toEqual([]);
  });

  it("keeps normal attempts untouched and dedupes repeats", () => {
    const answers = [
      { question: question("q1"), given: "a", correct: true },
      { question: question("q2"), given: "b", correct: false },
      { question: question("q1"), given: "a again", correct: true },
    ];
    expect(validAssessmentAnswers(answers, [question("q1"), question("q2")])).toEqual(
      answers.slice(0, 2),
    );
  });
});
