/**
 * Item 93: courses and modules sort like the deck library — favourites
 * first, then recent / title / most-progress / least-progress — and filter
 * by binder label.
 */
import { describe, expect, it } from "vitest";
import {
  courseProgressPercent,
  matchesLabelFilter,
  moduleProgressPercent,
  sortCourses,
  sortModules,
} from "./library-sort";
import type { Course, CourseProgress, Module, ModuleProgress } from "./types";

function makeCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: "course-1",
    title: "Course",
    subject: "Science",
    color: "#5477e8",
    tags: [],
    objectives: [],
    sources: [],
    modules: [
      {
        id: "mod-1",
        title: "Module 1",
        objectives: [],
        lessons: [
          {
            id: "l1",
            title: "Lesson 1",
            objectives: [],
            blocks: [],
            questions: [],
            linkedDeckIds: [],
          },
          {
            id: "l2",
            title: "Lesson 2",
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
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function courseProgressWith(completedLessonIds: string[]): CourseProgress {
  const lessons: CourseProgress["lessons"] = {};
  for (const id of completedLessonIds) {
    lessons[id] = {
      status: "completed",
      openedAt: 1700000000000,
      completedAt: 1700000001000,
      srs: {},
    };
  }
  return {
    courseId: "course-1",
    startedAt: 1700000000000,
    lessons,
    questionStats: {},
    assessments: {},
  };
}

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: "module-1",
    title: "Module",
    subject: "Science",
    color: "#5477e8",
    emoji: "📘",
    tags: [],
    isSTEM: false,
    needsEquations: false,
    needsGraphs: false,
    objectives: [],
    blocks: [],
    questions: [
      { id: "q1", type: "flashcard", question: "Q1", answer: "A1", difficulty: "easy" },
      { id: "q2", type: "flashcard", question: "Q2", answer: "A2", difficulty: "easy" },
    ],
    linkedDeckIds: [],
    estimatedMinutes: 15,
    difficulty: 1,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

describe("courseProgressPercent", () => {
  it("is 0 with no progress and 50 with one of two lessons complete", () => {
    const course = makeCourse();
    expect(courseProgressPercent(course, undefined)).toBe(0);
    expect(courseProgressPercent(course, courseProgressWith(["l1"]))).toBe(50);
    expect(courseProgressPercent(course, courseProgressWith(["l1", "l2"]))).toBe(100);
  });
});

describe("moduleProgressPercent", () => {
  it("is 100 when completed, 0 when untouched, 15 when in progress with no checkpoints", () => {
    const module = makeModule();
    expect(moduleProgressPercent(module, undefined)).toBe(0);
    const completed: ModuleProgress = {
      moduleId: "module-1",
      status: "completed",
      openedAt: 1,
      questionStats: {},
    };
    expect(moduleProgressPercent(module, completed)).toBe(100);
    const inProgress: ModuleProgress = {
      moduleId: "module-1",
      status: "in-progress",
      openedAt: 1,
      questionStats: {},
    };
    expect(moduleProgressPercent(module, inProgress)).toBe(15);
  });

  it("counts correct checkpoints, capped at 90 until complete", () => {
    const module = makeModule();
    const progress: ModuleProgress = {
      moduleId: "module-1",
      status: "in-progress",
      openedAt: 1,
      questionStats: {
        q1: { attempts: 1, correct: 1, lastAnsweredAt: 1 },
        q2: { attempts: 1, correct: 0, lastAnsweredAt: 1 },
      },
    };
    expect(moduleProgressPercent(module, progress)).toBe(50);
  });
});

describe("sortCourses", () => {
  const a = makeCourse({ id: "a", title: "Beta", createdAt: 100, updatedAt: 100 });
  const b = makeCourse({ id: "b", title: "Alpha", createdAt: 200, updatedAt: 200 });
  const progress: Record<string, CourseProgress | undefined> = {
    a: courseProgressWith(["l1", "l2"]),
    b: courseProgressWith([]),
  };

  it("sorts favourites first regardless of the chosen sort", () => {
    const favB = { ...b, favorite: true };
    expect(sortCourses([a, favB], progress, "recent").map((c) => c.id)).toEqual(["b", "a"]);
    expect(sortCourses([a, favB], progress, "title").map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("sorts recent by updatedAt, title A–Z, and by progress both ways", () => {
    expect(sortCourses([a, b], progress, "recent").map((c) => c.id)).toEqual(["b", "a"]);
    expect(sortCourses([a, b], progress, "title").map((c) => c.id)).toEqual(["b", "a"]);
    expect(sortCourses([a, b], progress, "most-progress").map((c) => c.id)).toEqual(["a", "b"]);
    expect(sortCourses([a, b], progress, "least-progress").map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("does not mutate the input array", () => {
    const input = [a, b];
    sortCourses(input, progress, "title");
    expect(input.map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("sortModules", () => {
  const a = makeModule({ id: "a", title: "Beta", createdAt: 100, updatedAt: 100 });
  const b = makeModule({ id: "b", title: "Alpha", createdAt: 200, updatedAt: 200 });
  const progress: Record<string, ModuleProgress | undefined> = {
    a: {
      moduleId: "a",
      status: "completed",
      openedAt: 1,
      questionStats: {},
    },
    b: undefined,
  };

  it("sorts favourites first regardless of the chosen sort", () => {
    const favB = { ...b, favorite: true };
    expect(sortModules([a, favB], progress, "recent").map((m) => m.id)).toEqual(["b", "a"]);
  });

  it("sorts recent by updatedAt, title A–Z, and by progress both ways", () => {
    expect(sortModules([a, b], progress, "recent").map((m) => m.id)).toEqual(["b", "a"]);
    expect(sortModules([a, b], progress, "title").map((m) => m.id)).toEqual(["b", "a"]);
    expect(sortModules([a, b], progress, "most-progress").map((m) => m.id)).toEqual(["a", "b"]);
    expect(sortModules([a, b], progress, "least-progress").map((m) => m.id)).toEqual(["b", "a"]);
  });
});

describe("matchesLabelFilter", () => {
  it("passes everything on 'all', and only labelled items otherwise", () => {
    expect(matchesLabelFilter(undefined, "all")).toBe(true);
    expect(matchesLabelFilter(["l1"], "all")).toBe(true);
    expect(matchesLabelFilter(["l1"], "l1")).toBe(true);
    expect(matchesLabelFilter(["l1"], "l2")).toBe(false);
    expect(matchesLabelFilter(undefined, "l1")).toBe(false);
  });
});
