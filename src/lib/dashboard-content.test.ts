import { describe, expect, it } from "vitest";
import {
  continueTarget,
  hasLibraryContent,
  recentCourses,
  recentModules,
  recentNotebooks,
  recentPapers,
  subjectRowLabel,
  subjectRowProgress,
  subjectRows,
  todaysSlots,
  type LibraryState,
} from "./dashboard-content";
import type { Course, Deck, Module, TimetableSlot } from "./types";
import type { PaperRecord } from "./papers";
import type { NotebookMeta } from "./notes/types";

function emptyState(): LibraryState {
  return {
    decks: [],
    courses: [],
    modules: [],
    papers: [],
    timetable: [],
    journal: [],
    savedQuizSessions: [],
    history: [],
    results: [],
  };
}

function deck(partial: Record<string, unknown>): Deck {
  return {
    id: "deck-1",
    title: "Biology",
    subject: "Science",
    questions: [{}, {}],
    masteredIds: ["q1"],
    lastStudiedAt: 100,
    ...partial,
  } as unknown as Deck;
}

function course(partial: Record<string, unknown>): Course {
  return {
    id: "course-1",
    title: "Cell Biology",
    subject: "Science",
    updatedAt: 100,
    archived: false,
    modules: [
      {
        id: "m1",
        lessons: [
          { id: "l1", questions: [] },
          { id: "l2", questions: [] },
        ],
      },
    ],
    ...partial,
  } as unknown as Course;
}

function module_(partial: Record<string, unknown>): Module {
  return {
    id: "module-1",
    title: "Mitosis",
    subject: "Science",
    questions: [{}, {}],
    updatedAt: 100,
    archived: false,
    ...partial,
  } as unknown as Module;
}

describe("hasLibraryContent", () => {
  it("is false when the library is truly empty", () => {
    expect(hasLibraryContent(emptyState())).toBe(false);
  });

  it("is true for each content type on its own", () => {
    const withDecks = emptyState();
    withDecks.decks = [deck({})];
    expect(hasLibraryContent(withDecks)).toBe(true);

    const withCourses = emptyState();
    withCourses.courses = [course({})];
    expect(hasLibraryContent(withCourses)).toBe(true);

    const withModules = emptyState();
    withModules.modules = [module_({})];
    expect(hasLibraryContent(withModules)).toBe(true);

    const withPapers = emptyState();
    withPapers.papers = [{ id: "p1", title: "Midterm", createdAt: 1 }] as unknown as PaperRecord[];
    expect(hasLibraryContent(withPapers)).toBe(true);

    const withTimetable = emptyState();
    withTimetable.timetable = [
      { id: "t1", day: 0, start: "08:00", end: "09:00", title: "Math" },
    ] as unknown as TimetableSlot[];
    expect(hasLibraryContent(withTimetable)).toBe(true);

    const withJournal = emptyState();
    withJournal.journal = [{ id: "j1" }] as never;
    expect(hasLibraryContent(withJournal)).toBe(true);

    const withSavedQuiz = emptyState();
    withSavedQuiz.savedQuizSessions = [{ id: "s1" }] as never;
    expect(hasLibraryContent(withSavedQuiz)).toBe(true);

    const withHistory = emptyState();
    withHistory.history = [{ id: "h1" }] as never;
    expect(hasLibraryContent(withHistory)).toBe(true);

    const withResults = emptyState();
    withResults.results = [{ id: "r1" }] as never;
    expect(hasLibraryContent(withResults)).toBe(true);
  });

  it("counts notebooks from the async notebook load", () => {
    expect(hasLibraryContent(emptyState(), 0)).toBe(false);
    expect(hasLibraryContent(emptyState(), 1)).toBe(true);
  });
});

describe("recentCourses / recentModules / recentPapers / recentNotebooks", () => {
  it("drops archived courses and sorts by recency", () => {
    const list = recentCourses([
      course({ id: "old", updatedAt: 1 }),
      course({ id: "new", updatedAt: 5 }),
      course({ id: "arch", updatedAt: 9, archived: true }),
    ]);
    expect(list.map((c) => c.id)).toEqual(["new", "old"]);
  });

  it("caps at four", () => {
    const many = Array.from({ length: 6 }, (_, i) => course({ id: `c${i}`, updatedAt: i }));
    expect(recentCourses(many)).toHaveLength(4);
  });

  it("drops archived modules and sorts by recency", () => {
    const list = recentModules([
      module_({ id: "old", updatedAt: 1 }),
      module_({ id: "new", updatedAt: 5 }),
      module_({ id: "arch", updatedAt: 9, archived: true }),
    ]);
    expect(list.map((m) => m.id)).toEqual(["new", "old"]);
  });

  it("sorts papers newest first", () => {
    const list = recentPapers([
      { id: "old", createdAt: 1 },
      { id: "new", createdAt: 5 },
    ] as unknown as PaperRecord[]);
    expect(list.map((p) => p.id)).toEqual(["new", "old"]);
  });

  it("sorts notebooks by last opened", () => {
    const list = recentNotebooks([
      { id: "old", lastOpenedAt: 1 },
      { id: "new", lastOpenedAt: 5 },
    ] as unknown as NotebookMeta[]);
    expect(list.map((n) => n.id)).toEqual(["new", "old"]);
  });
});

describe("todaysSlots", () => {
  it("returns only today's slots, in time order", () => {
    // 30 November 2026 is a Monday (day 0).
    const monday = new Date(2026, 10, 30, 12, 0, 0);
    const slots = [
      { id: "tue", day: 1, start: "08:00", end: "09:00", title: "Tue" },
      { id: "mon-late", day: 0, start: "10:00", end: "11:00", title: "Late" },
      { id: "mon-early", day: 0, start: "08:00", end: "09:00", title: "Early" },
    ] as unknown as TimetableSlot[];
    expect(todaysSlots(slots, monday).map((s) => s.id)).toEqual(["mon-early", "mon-late"]);
  });
});

describe("continueTarget", () => {
  function base() {
    return {
      decks: [] as Deck[],
      courses: [] as Course[],
      modules: [] as Module[],
      courseProgress: {},
      moduleProgress: {},
    };
  }

  it("returns undefined when there is nothing to continue", () => {
    expect(continueTarget(base())).toBeUndefined();
  });

  it("prefers a deck over a course", () => {
    const target = continueTarget({
      ...base(),
      decks: [deck({})],
      courses: [course({})],
    });
    expect(target?.kind).toBe("deck");
    expect(target?.title).toBe("Biology");
  });

  it("falls back to a course with a next lesson when there is no deck", () => {
    const target = continueTarget({ ...base(), courses: [course({})] });
    expect(target?.kind).toBe("course");
    expect(target?.title).toBe("Cell Biology");
    expect(target?.subtitle).toBe("Not started yet · Science");
    if (target?.kind === "course") {
      expect(target.progress).toEqual({ done: 0, total: 2 });
    }
  });

  it("falls back to a module when there is no deck or course", () => {
    const target = continueTarget({ ...base(), modules: [module_({})] });
    expect(target?.kind).toBe("module");
    expect(target?.title).toBe("Mitosis");
    expect(target?.subtitle).toBe("2 questions · Science");
  });
});

describe("subjectRows", () => {
  it("counts decks and courses together per subject", () => {
    const rows = subjectRows(
      ["Science"],
      [deck({ subject: "Science" }), deck({ subject: "Math" })],
      [course({ subject: "Science" }), course({ subject: "Math", id: "c2" })],
      {},
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.deckCount).toBe(1);
    expect(row.courseCount).toBe(1);
    expect(row.total).toBe(2);
    expect(row.mastered).toBe(1);
    expect(row.courseLessons).toBe(2);
    expect(row.courseCompleted).toBe(0);
    expect(subjectRowLabel(row)).toBe("1 deck · 1 course · 1/2 mastered");
    expect(subjectRowProgress(row)).toEqual({ done: 1, total: 2 });
  });

  it("labels a course-only subject by lessons", () => {
    const rows = subjectRows(["Science"], [], [course({ subject: "Science" })], {});
    const row = rows[0];
    expect(row.deckCount).toBe(0);
    expect(row.courseCount).toBe(1);
    expect(subjectRowLabel(row)).toBe("1 course · 0/2 lessons complete");
    expect(subjectRowProgress(row)).toEqual({ done: 0, total: 2 });
  });

  it("labels an empty subject as having nothing yet", () => {
    const rows = subjectRows(["Science"], [], [], {});
    expect(subjectRowLabel(rows[0])).toBe("Nothing here yet");
    expect(subjectRowProgress(rows[0])).toBeNull();
  });
});

describe("dashboard toned widgets: brand blocks keep black ink in dark mode", () => {
  it("has no dark: text/fill overrides on the fixed-bright widgets", async () => {
    // The toned widgets (Today's goal, Level & XP, Streak, Cards due) are
    // brand blocks that stay bright in dark mode. A dark:text-foreground
    // override there is light-on-light (measured 1.0–2.0:1); black ink
    // reads 5.3–16.8:1 on every block tone. Tracks/fills stay bg-ink for
    // the same reason (cream fill on sky is 2.0:1; black is 8.3:1).
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const source = readFileSync(
      fileURLToPath(new URL("../routes/_authenticated/dashboard.tsx", import.meta.url)),
      "utf8",
    );
    expect(source).not.toContain("dark:text-foreground");
    expect(source).not.toContain("dark:bg-foreground");
    expect(source).not.toContain("dark:bg-black/15");
  });
});
