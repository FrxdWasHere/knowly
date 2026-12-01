import { describe, expect, it } from "vitest";
import { buildGradebook } from "./gradebook";
import type {
  AnswerRecord,
  AppState,
  Course,
  CourseAssessmentResult,
  Deck,
  QuizResult,
} from "./types";

function makeAnswer(overrides: Partial<AnswerRecord>): AnswerRecord {
  return {
    questionId: "q1",
    deckId: "deck-science",
    type: "multiple-choice",
    difficulty: "medium",
    correct: true,
    skipped: false,
    timeMs: 1000,
    ...overrides,
  } as AnswerRecord;
}

function makeResult(overrides: Partial<QuizResult> & { answers: AnswerRecord[] }): QuizResult {
  const answers = overrides.answers;
  const correct = answers.filter((a) => a.correct && !a.skipped).length;
  const answered = answers.filter((a) => !a.skipped).length;
  return {
    id: "r1",
    createdAt: 1000,
    deckIds: ["deck-science"],
    deckTitles: ["Science"],
    config: { passingScore: 70 } as QuizResult["config"],
    durationMs: 60000,
    xpEarned: 0,
    score: correct,
    total: answers.length,
    percentage: answered ? Math.round((correct / answered) * 100) : 0,
    passed: true,
    ...overrides,
    answers,
  };
}

const scienceDeck = {
  id: "deck-science",
  title: "Science Reviewer",
  subject: "Science",
  questions: [
    { id: "q1", type: "multiple-choice", question: "Q1", answer: "A", difficulty: "easy" },
    { id: "q2", type: "multiple-choice", question: "Q2", answer: "B", difficulty: "medium" },
    { id: "q3", type: "multiple-choice", question: "Q3", answer: "C", difficulty: "hard" },
    { id: "q4", type: "multiple-choice", question: "Q4", answer: "D", difficulty: "easy" },
  ],
  masteredIds: ["q1", "q2"],
} as unknown as Deck;

const mathDeck = {
  id: "deck-math",
  title: "Math Reviewer",
  subject: "Math",
  questions: [
    { id: "m1", type: "multiple-choice", question: "M1", answer: "A", difficulty: "easy" },
    { id: "m2", type: "multiple-choice", question: "M2", answer: "B", difficulty: "easy" },
  ],
  masteredIds: [],
} as unknown as Deck;

const scienceCourse = {
  id: "course-science",
  title: "Science Course",
  subject: "Science",
  modules: [
    {
      id: "mod-1",
      title: "Module 1",
      lessons: [
        { id: "les-1", title: "Lesson 1" },
        { id: "les-2", title: "Lesson 2" },
      ],
      quiz: { id: "assess-1", title: "Module 1 Quiz", questions: [], passingScore: 70 },
    },
  ],
  finalExam: { id: "assess-final", title: "Final Exam", questions: [], passingScore: 70 },
} as unknown as Course;

type InputOverrides = Omit<
  Partial<Pick<AppState, "decks" | "courses" | "courseProgress" | "results" | "progress">>,
  "progress"
> & { progress?: Partial<AppState["progress"]> };

function makeInput(overrides: InputOverrides = {}) {
  return {
    decks: [scienceDeck, mathDeck],
    courses: [scienceCourse],
    courseProgress: {},
    results: [],
    progress: { conceptStats: {} },
    ...overrides,
  } as unknown as Pick<AppState, "decks" | "courses" | "courseProgress" | "results" | "progress">;
}

function assessment(overrides: Partial<CourseAssessmentResult>): CourseAssessmentResult {
  return {
    id: "a1",
    assessmentId: "assess-1",
    createdAt: 1000,
    score: 8,
    total: 10,
    percentage: 80,
    passed: true,
    durationMs: 1000,
    ...overrides,
  };
}

describe("buildGradebook", () => {
  it("reports empty state when nothing has been attempted", () => {
    const data = buildGradebook(makeInput());
    expect(data.overall.attempts).toBe(0);
    expect(data.overall.average).toBeNull();
    expect(data.decks).toHaveLength(2);
    expect(data.decks[0].attempts).toBe(0);
    expect(data.decks[0].average).toBeNull();
    expect(data.decks[0].mastery).toBeCloseTo(0.5); // 2 of 4 mastered
    expect(data.weakestConcepts).toEqual([]);
    expect(data.dragSummary).toHaveLength(1);
    expect(data.dragSummary[0]).toMatch(/No graded attempts yet/);
  });

  it("aggregates per-deck accuracy from answer records, question-weighted", () => {
    const results = [
      makeResult({
        id: "r1",
        createdAt: 1000,
        answers: [
          makeAnswer({ questionId: "q1", correct: true }),
          makeAnswer({ questionId: "q2", correct: false }),
        ],
      }),
      makeResult({
        id: "r2",
        createdAt: 2000,
        answers: [
          makeAnswer({ questionId: "q1", correct: true }),
          makeAnswer({ questionId: "q2", correct: true }),
          makeAnswer({ questionId: "q3", correct: true }),
          makeAnswer({ questionId: "q4", correct: true }),
        ],
      }),
    ];
    const data = buildGradebook(makeInput({ results }));
    const science = data.decks.find((d) => d.deckId === "deck-science")!;
    expect(science.attempts).toBe(2);
    // 5 correct of 6 answered across both attempts.
    expect(science.average).toBeCloseTo(83.3, 1);
    expect(science.best).toBe(100);
    expect(science.lastAttemptAt).toBe(2000);
    expect(science.lastPercentage).toBe(100);
    expect(science.passingScore).toBe(70);
    // Untouched deck stays empty.
    const math = data.decks.find((d) => d.deckId === "deck-math")!;
    expect(math.attempts).toBe(0);
    expect(math.average).toBeNull();
  });

  it("attributes each answer to its own deck in a multi-deck result", () => {
    const results = [
      makeResult({
        id: "r1",
        createdAt: 1000,
        deckIds: ["deck-science", "deck-math"],
        deckTitles: ["Science Reviewer", "Math Reviewer"],
        answers: [
          makeAnswer({ questionId: "q1", deckId: "deck-science", correct: true }),
          makeAnswer({ questionId: "m1", deckId: "deck-math", correct: false }),
        ],
      }),
    ];
    const data = buildGradebook(makeInput({ results }));
    const science = data.decks.find((d) => d.deckId === "deck-science")!;
    const math = data.decks.find((d) => d.deckId === "deck-math")!;
    expect(science.average).toBe(100);
    expect(math.average).toBe(0);
    // Both decks count one attempt; subjects split the answers.
    expect(data.subjects.find((s) => s.subject === "Science")?.average).toBe(100);
    expect(data.subjects.find((s) => s.subject === "Math")?.average).toBe(0);
  });

  it("computes trend as recent-3 minus earlier accuracy", () => {
    const fail = (id: string, createdAt: number) =>
      makeResult({
        id,
        createdAt,
        answers: [makeAnswer({ questionId: "q1", correct: false })],
      });
    const pass = (id: string, createdAt: number) =>
      makeResult({
        id,
        createdAt,
        answers: [makeAnswer({ questionId: "q1", correct: true })],
      });
    const data = buildGradebook(
      makeInput({
        results: [
          fail("r1", 1000),
          fail("r2", 2000),
          pass("r3", 3000),
          pass("r4", 4000),
          pass("r5", 5000),
        ],
      }),
    );
    const science = data.decks.find((d) => d.deckId === "deck-science")!;
    // Recent 3 all correct (100%), earlier 2 all wrong (0%).
    expect(science.trend).toBe(100);
    // With no earlier attempts the trend is null.
    const single = buildGradebook(makeInput({ results: [pass("r1", 1000)] }));
    expect(single.decks.find((d) => d.deckId === "deck-science")!.trend).toBeNull();
  });

  it("rolls course assessments into course rows and subject totals", () => {
    const data = buildGradebook(
      makeInput({
        courseProgress: {
          "course-science": {
            courseId: "course-science",
            startedAt: 1,
            lessons: {
              "les-1": { status: "completed", srs: {} },
              "les-2": { status: "in-progress", srs: {} },
            },
            questionStats: {},
            assessments: {
              "assess-1": [
                assessment({ createdAt: 1000 }),
                assessment({ createdAt: 2000, score: 6, percentage: 60 }),
              ],
              "assess-final": [
                assessment({
                  id: "a2",
                  assessmentId: "assess-final",
                  createdAt: 3000,
                  score: 9,
                  percentage: 90,
                }),
              ],
            },
          },
        },
      }),
    );
    const course = data.courses.find((c) => c.courseId === "course-science")!;
    expect(course.attempts).toBe(3);
    expect(course.lessonsCompleted).toBe(1);
    expect(course.lessonsTotal).toBe(2);
    // 8 + 6 + 9 correct of 30.
    expect(course.average).toBeCloseTo(76.7, 1);
    expect(course.best).toBe(90);
    expect(course.assessments).toHaveLength(2);
    expect(course.assessments.find((a) => a.assessmentId === "assess-1")?.title).toBe(
      "Module 1 Quiz",
    );
    expect(course.assessments.find((a) => a.assessmentId === "assess-final")?.title).toBe(
      "Final Exam",
    );
    expect(course.assessments.find((a) => a.assessmentId === "assess-1")?.average).toBe(70);
    const science = data.subjects.find((s) => s.subject === "Science")!;
    expect(science.attempts).toBe(3);
    expect(science.average).toBeCloseTo(76.7, 1);
    expect(data.overall.attempts).toBe(3);
  });

  it("ranks weakest concepts, ignoring concepts with fewer than 3 attempts", () => {
    const data = buildGradebook(
      makeInput({
        progress: {
          conceptStats: {
            Photosynthesis: { correct: 1, total: 10 },
            "Cell Biology": { correct: 9, total: 10 },
            "One-off miss": { correct: 0, total: 1 },
            Mitosis: { correct: 2, total: 5 },
          },
        },
      }),
    );
    expect(data.weakestConcepts.map((c) => c.concept)).toEqual([
      "Photosynthesis",
      "Mitosis",
      "Cell Biology",
    ]);
    expect(data.weakestConcepts[0].accuracy).toBe(10);
  });

  it("writes the drag summary lowest-mastery first", () => {
    const results = [
      makeResult({
        id: "r1",
        createdAt: 1000,
        deckIds: ["deck-science"],
        answers: [makeAnswer({ questionId: "q1", correct: false, concept: "Photosynthesis" })],
      }),
      makeResult({
        id: "r2",
        createdAt: 2000,
        deckIds: ["deck-math"],
        deckTitles: ["Math Reviewer"],
        answers: [makeAnswer({ questionId: "m1", deckId: "deck-math", correct: true })],
      }),
    ];
    const data = buildGradebook(
      makeInput({
        results,
        progress: {
          conceptStats: { Photosynthesis: { correct: 1, total: 10 } },
        },
      }),
    );
    // Science (0%) is the lowest subject and comes first.
    expect(data.dragSummary[0]).toMatch(/Science is your lowest subject at 0%/);
    expect(data.dragSummary.join(" ")).toMatch(/Science Reviewer is below its 70% pass mark/);
    expect(data.dragSummary.join(" ")).toMatch(/Photosynthesis is your weakest topic at 10%/);
    expect(data.dragSummary.length).toBeLessThanOrEqual(4);
  });
});
