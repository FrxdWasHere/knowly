/**
 * Dashboard launcher ranking: the most-used icons come first, derived
 * from local usage signals only, with the default order as the fallback
 * for anything with no signal.
 */
import { describe, expect, it } from "vitest";
import {
  EMPTY_LAUNCHER,
  LAUNCHER_MAX_ICONS,
  rankLauncherIcons,
  type LauncherUsageInput,
} from "./dashboard-launcher";
import type { Deck, ModuleProgress, QuizResult, TimetableSlot } from "./types";
import type { PaperRecord } from "./papers";
import type { NotebookMeta } from "./notes/types";

/** A Monday, so mondayIndex(now) is 0. */
const NOW = new Date("2026-12-07T10:00:00").getTime();
const DAY = 24 * 60 * 60 * 1000;

function emptyInput(): LauncherUsageInput {
  return {
    history: [],
    results: [],
    decks: [],
    courseProgress: {},
    moduleProgress: {},
    papers: [],
    cheatSheets: [],
    timetable: [],
    journal: [],
    templates: [],
    notebooks: [],
  };
}

function deck(partial: Record<string, unknown>): Deck {
  return {
    id: "deck-1",
    title: "Biology",
    subject: "Science",
    questions: [{}, {}],
    masteredIds: [],
    ...partial,
  } as unknown as Deck;
}

function paper(partial: Record<string, unknown>): PaperRecord {
  return {
    id: "paper-1",
    title: "Mock 1",
    createdAt: NOW - 30 * DAY,
    questions: [],
    sittings: [],
    ...partial,
  } as unknown as PaperRecord;
}

function notebook(partial: Record<string, unknown>): NotebookMeta {
  return {
    id: "nb-1",
    title: "Lab notes",
    lastOpenedAt: NOW - 30 * DAY,
    pageIds: ["p1"],
    ...partial,
  } as unknown as NotebookMeta;
}

function slot(partial: Record<string, unknown>): TimetableSlot {
  return {
    id: "slot-1",
    day: 0,
    start: "08:00",
    end: "09:00",
    title: "Math",
    ...partial,
  } as unknown as TimetableSlot;
}

function moduleProgress(partial: Record<string, unknown>): ModuleProgress {
  return {
    moduleId: "mod-1",
    status: "in-progress",
    openedAt: NOW - 30 * DAY,
    questionStats: {},
    ...partial,
  } as unknown as ModuleProgress;
}

function ids(icons: { id: string }[]): string[] {
  return icons.map((i) => i.id);
}

describe("rankLauncherIcons", () => {
  it("returns the default order, capped at 10, when nothing was ever used", () => {
    const ranked = rankLauncherIcons(emptyInput(), NOW);
    expect(ranked).toHaveLength(LAUNCHER_MAX_ICONS);
    expect(ids(ranked)).toEqual([
      "review",
      "decks",
      "courses",
      "modules",
      "quiz",
      "exam",
      "papers",
      "notes",
      "cheat-sheets",
      "timetable",
    ]);
  });

  it("puts Daily Review first for a study-heavy user", () => {
    const input = emptyInput();
    input.history = [
      { id: "s1", date: NOW - 1 * DAY, mode: "study", deckTitles: ["Biology"], answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80 },
      { id: "s2", date: NOW - 2 * DAY, mode: "study", deckTitles: ["Biology"], answered: 10, correct: 9, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 90 },
      { id: "s3", date: NOW - 3 * DAY, mode: "quiz", deckTitles: ["Biology"], answered: 10, correct: 5, skipped: 0, durationMs: 1000, xpEarned: 10, percentage: 50 },
    ];
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("review");
    expect(ids(rankLauncherIcons(input, NOW))[1]).toBe("quiz");
  });

  it("puts Practice Quiz first for a quiz-heavy user (sessions + results both count)", () => {
    const input = emptyInput();
    input.history = [
      { id: "s1", date: NOW - 1 * DAY, mode: "quiz", deckTitles: ["Biology"], answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80 },
    ];
    input.results = [
      { id: "r1", createdAt: NOW - 2 * DAY, deckIds: ["deck-1"], deckTitles: ["Biology"], config: {}, answers: [], durationMs: 1000, xpEarned: 20, score: 8, total: 10, percentage: 80, passed: true } as unknown as QuizResult,
    ];
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("quiz");
  });

  it("ranks decks, courses and modules by how recently they were touched", () => {
    const input = emptyInput();
    input.decks = [deck({ id: "d1", lastStudiedAt: NOW - 20 * DAY })];
    input.courseProgress = {
      "c1": { courseId: "c1", startedAt: NOW - 30 * DAY, lastStudiedAt: NOW - 1 * DAY, lessons: {}, questionStats: {}, assessments: {} },
    };
    input.moduleProgress = {
      "m1": moduleProgress({ moduleId: "m1", openedAt: NOW - 2 * DAY }),
    };
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked.slice(0, 3)).toEqual(["courses", "modules", "decks"]);
  });

  it("ranks exam and papers from paper sittings", () => {
    const input = emptyInput();
    input.papers = [
      paper({ sittings: [{ id: "sit-1", takenAt: NOW - 1 * DAY, score: 8, total: 10, percentage: 80 }] }),
    ];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("exam");
    expect(ranked[1]).toBe("papers");
  });

  it("ranks notebooks and cheat sheets from their last-opened/updated timestamps", () => {
    const input = emptyInput();
    input.notebooks = [notebook({ lastOpenedAt: NOW - 1 * DAY })];
    input.cheatSheets = [
      { id: "cs-1", title: "Bio", subject: "Science", color: "red", sections: [], createdAt: NOW - 30 * DAY, updatedAt: NOW - 5 * DAY },
    ];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("notes");
    expect(ranked[1]).toBe("cheat-sheets");
  });

  it("counts recent events double, so one recent session beats several old ones", () => {
    const input = emptyInput();
    input.history = [
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `old-${i}`, date: NOW - 20 * DAY, mode: "study" as const, deckTitles: ["Biology"],
        answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80,
      })),
      { id: "new-1", date: NOW - 1 * DAY, mode: "quiz" as const, deckTitles: ["Biology"], answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80 },
      { id: "new-2", date: NOW - 2 * DAY, mode: "quiz" as const, deckTitles: ["Biology"], answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80 },
    ];
    // 3 old study sessions = 3 points; 2 recent quiz sessions = 4 points.
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("quiz");
  });

  it("fills unused slots from the default order", () => {
    const input = emptyInput();
    input.decks = [deck({ lastStudiedAt: NOW - 1 * DAY })];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("decks");
    expect(ranked.slice(1)).toEqual([
      "review",
      "courses",
      "modules",
      "quiz",
      "exam",
      "papers",
      "notes",
      "cheat-sheets",
      "timetable",
    ]);
  });

  it("counts module question answers as module use", () => {
    const input = emptyInput();
    input.moduleProgress = {
      "m1": moduleProgress({
        openedAt: NOW - 30 * DAY,
        questionStats: { q1: { attempts: 2, correct: 1, lastAnsweredAt: NOW - 1 * DAY } },
      }),
    };
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("modules");
  });

  it("counts a class today as weak timetable use, and templates as weak Prompt Studio use", () => {
    const input = emptyInput();
    input.timetable = [slot({})];
    input.templates = [{ id: "t1", name: "Bio prompt", body: "…" }];
    const ranked = ids(rankLauncherIcons(input, NOW));
    // Both score 1; neither outranks a real event, and both keep their
    // default-order positions relative to each other (timetable first).
    expect(ranked.indexOf("timetable")).toBeLessThan(ranked.indexOf("generate"));
  });

  it("never returns more than the cap, and never duplicates an icon", () => {
    const input = emptyInput();
    input.history = Array.from({ length: 20 }, (_, i) => ({
      id: `s-${i}`, date: NOW - i * DAY, mode: (i % 2 === 0 ? "study" : "quiz") as "study" | "quiz",
      deckTitles: ["Biology"], answered: 10, correct: 8, skipped: 0, durationMs: 1000, xpEarned: 20, percentage: 80,
    }));
    const ranked = rankLauncherIcons(input, NOW);
    expect(ranked).toHaveLength(LAUNCHER_MAX_ICONS);
    expect(new Set(ids(ranked)).size).toBe(ranked.length);
  });
});

describe("EMPTY_LAUNCHER", () => {
  it("is a fixed creation-first set of 10, with no study destinations", () => {
    expect(EMPTY_LAUNCHER).toHaveLength(10);
    expect(ids(EMPTY_LAUNCHER)).toEqual([
      "generate",
      "import",
      "decks",
      "courses",
      "modules",
      "notes",
      "cheat-sheets",
      "timetable",
      "course-forge",
      "module-forge",
    ]);
    expect(ids(EMPTY_LAUNCHER)).not.toContain("review");
    expect(ids(EMPTY_LAUNCHER)).not.toContain("quiz");
  });
});
