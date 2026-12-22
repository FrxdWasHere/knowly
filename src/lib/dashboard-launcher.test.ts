/**
 * Dashboard launcher ranking: the most-used icons come first, derived
 * from local usage signals only, with the default order as the fallback
 * for anything with no signal.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAUNCHER,
  EMPTY_LAUNCHER,
  LAUNCHER_APP_IDS,
  LAUNCHER_MAX_ICONS,
  addLauncherApp,
  hasCustomLauncherApps,
  launcherIconsForSelection,
  moveLauncherApp,
  normalizeLauncherApps,
  rankLauncherIcons,
  removeLauncherApp,
  resolveLauncherIcons,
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
      "chat",
      "question-bank",
      "papers",
      "notes",
    ]);
  });

  it("lists every new destination in the default order, each with a real route", () => {
    const byId = new Map(DEFAULT_LAUNCHER.map((d) => [d.id, d]));
    expect(ids(DEFAULT_LAUNCHER)).toEqual([
      "review",
      "decks",
      "courses",
      "modules",
      "quiz",
      "exam",
      "chat",
      "question-bank",
      "papers",
      "notes",
      "cheat-sheets",
      "timetable",
      "friends",
      "duels",
      "cards",
      "print",
      "activity",
      "leagues",
      "live",
      "study-rooms",
      "public-library",
      "cram",
      "focus",
      "generate",
      "journal",
      "stats",
      "import",
      "forge",
    ]);
    expect(byId.get("chat")).toMatchObject({ label: "Chat", to: "/chat" });
    expect(byId.get("friends")).toMatchObject({ label: "Friends", to: "/friends" });
    expect(byId.get("activity")).toMatchObject({ label: "Activity", to: "/activity" });
    expect(byId.get("duels")).toMatchObject({ label: "Duels", to: "/duels" });
    expect(byId.get("leagues")).toMatchObject({ label: "Leagues", to: "/leagues" });
    expect(byId.get("live")).toMatchObject({ label: "Live Rooms", to: "/live" });
    expect(byId.get("study-rooms")).toMatchObject({ label: "Study Rooms", to: "/study-rooms" });
    expect(byId.get("question-bank")).toMatchObject({
      label: "Question Bank",
      to: "/question-bank",
    });
    expect(byId.get("cards")).toMatchObject({ label: "Card Browser", to: "/cards" });
    expect(byId.get("print")).toMatchObject({ label: "Print", to: "/print" });
    expect(byId.get("public-library")).toMatchObject({ label: "Public Library", to: "/library" });
    // Every destination has an icon and a tone from the block palette.
    for (const def of DEFAULT_LAUNCHER) {
      expect(def.icon).toBeDefined();
      expect(def.tone).toMatch(/^bg-block-(sky|coral|lemon|mint|grape|pink)$/);
    }
    // No two neighbours share a tone, so adjacent tiles never clash.
    for (let i = 1; i < DEFAULT_LAUNCHER.length; i++) {
      expect(DEFAULT_LAUNCHER[i].tone).not.toBe(DEFAULT_LAUNCHER[i - 1].tone);
    }
  });

  it("puts Daily Review first for a study-heavy user", () => {
    const input = emptyInput();
    input.history = [
      {
        id: "s1",
        date: NOW - 1 * DAY,
        mode: "study",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
      {
        id: "s2",
        date: NOW - 2 * DAY,
        mode: "study",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 9,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 90,
      },
      {
        id: "s3",
        date: NOW - 3 * DAY,
        mode: "quiz",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 5,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 10,
        percentage: 50,
      },
    ];
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("review");
    expect(ids(rankLauncherIcons(input, NOW))[1]).toBe("quiz");
  });

  it("puts Practice Quiz first for a quiz-heavy user (sessions + results both count)", () => {
    const input = emptyInput();
    input.history = [
      {
        id: "s1",
        date: NOW - 1 * DAY,
        mode: "quiz",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
    ];
    input.results = [
      {
        id: "r1",
        createdAt: NOW - 2 * DAY,
        deckIds: ["deck-1"],
        deckTitles: ["Biology"],
        config: {},
        answers: [],
        durationMs: 1000,
        xpEarned: 20,
        score: 8,
        total: 10,
        percentage: 80,
        passed: true,
      } as unknown as QuizResult,
    ];
    expect(ids(rankLauncherIcons(input, NOW))[0]).toBe("quiz");
  });

  it("ranks decks, courses and modules by how recently they were touched", () => {
    const input = emptyInput();
    input.decks = [deck({ id: "d1", lastStudiedAt: NOW - 20 * DAY })];
    input.courseProgress = {
      c1: {
        courseId: "c1",
        startedAt: NOW - 30 * DAY,
        lastStudiedAt: NOW - 1 * DAY,
        lessons: {},
        questionStats: {},
        assessments: {},
      },
    };
    input.moduleProgress = {
      m1: moduleProgress({ moduleId: "m1", openedAt: NOW - 2 * DAY }),
    };
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked.slice(0, 3)).toEqual(["courses", "modules", "decks"]);
  });

  it("ranks exam and papers from paper sittings", () => {
    const input = emptyInput();
    input.papers = [
      paper({
        sittings: [{ id: "sit-1", takenAt: NOW - 1 * DAY, score: 8, total: 10, percentage: 80 }],
      }),
    ];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("exam");
    expect(ranked[1]).toBe("papers");
  });

  it("ranks notebooks and cheat sheets from their last-opened/updated timestamps", () => {
    const input = emptyInput();
    input.notebooks = [notebook({ lastOpenedAt: NOW - 1 * DAY })];
    input.cheatSheets = [
      {
        id: "cs-1",
        title: "Bio",
        subject: "Science",
        color: "red",
        sections: [],
        createdAt: NOW - 30 * DAY,
        updatedAt: NOW - 5 * DAY,
      },
    ];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("notes");
    expect(ranked[1]).toBe("cheat-sheets");
  });

  it("counts recent events double, so one recent session beats several old ones", () => {
    const input = emptyInput();
    input.history = [
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `old-${i}`,
        date: NOW - 20 * DAY,
        mode: "study" as const,
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      })),
      {
        id: "new-1",
        date: NOW - 1 * DAY,
        mode: "quiz" as const,
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
      {
        id: "new-2",
        date: NOW - 2 * DAY,
        mode: "quiz" as const,
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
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
      "chat",
      "question-bank",
      "papers",
      "notes",
    ]);
  });

  it("lets a scored destination outrank the new unscored ones without pushing them out", () => {
    const input = emptyInput();
    input.history = [
      {
        id: "s1",
        date: NOW - 1 * DAY,
        mode: "quiz",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
    ];
    const ranked = ids(rankLauncherIcons(input, NOW));
    expect(ranked[0]).toBe("quiz");
    // Chat and Question Bank have no usage signal, so they keep their
    // default-order slots instead of outranking real use.
    expect(ranked).toContain("chat");
    expect(ranked).toContain("question-bank");
  });

  it("counts module question answers as module use", () => {
    const input = emptyInput();
    input.moduleProgress = {
      m1: moduleProgress({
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
      id: `s-${i}`,
      date: NOW - i * DAY,
      mode: (i % 2 === 0 ? "study" : "quiz") as "study" | "quiz",
      deckTitles: ["Biology"],
      answered: 10,
      correct: 8,
      skipped: 0,
      durationMs: 1000,
      xpEarned: 20,
      percentage: 80,
    }));
    const ranked = rankLauncherIcons(input, NOW);
    expect(ranked).toHaveLength(LAUNCHER_MAX_ICONS);
    expect(new Set(ids(ranked)).size).toBe(ranked.length);
  });
});

describe("custom launcher selection (settings.launcherApps)", () => {
  it("normalizes a saved selection: keeps order, drops unknowns, dedupes, caps at 10", () => {
    expect(normalizeLauncherApps(["chat", "bogus", "friends", "chat", "duels"])).toEqual([
      "chat",
      "friends",
      "duels",
    ]);
    expect(
      normalizeLauncherApps([
        "review",
        "decks",
        "courses",
        "modules",
        "quiz",
        "exam",
        "chat",
        "question-bank",
        "papers",
        "notes",
        "cheat-sheets",
      ]),
    ).toEqual([
      "review",
      "decks",
      "courses",
      "modules",
      "quiz",
      "exam",
      "chat",
      "question-bank",
      "papers",
      "notes",
    ]);
  });

  it("repairs garbage into 'no custom selection'", () => {
    for (const garbage of [undefined, null, "chat", 42, {}, { order: ["chat"] }, [42, null, {}]]) {
      expect(normalizeLauncherApps(garbage)).toEqual([]);
    }
  });

  it("survives a save → load round-trip (JSON, as settings persist it)", () => {
    const saved = ["chat", "friends", "duels", "leagues"];
    const reloaded = normalizeLauncherApps(JSON.parse(JSON.stringify(saved)) as unknown);
    expect(reloaded).toEqual(saved);
    // Normalizing twice is stable, so a repaired save never drifts.
    expect(normalizeLauncherApps(reloaded)).toEqual(saved);
    // A round-tripped list with junk in it repairs to the same clean list.
    expect(
      normalizeLauncherApps(JSON.parse(JSON.stringify(["chat", "nope", "chat"])) as unknown),
    ).toEqual(["chat"]);
  });

  it("maps a selection to icons in the user's order, dropping unknowns", () => {
    const icons = launcherIconsForSelection(["friends", "chat", "nope"]);
    expect(ids(icons)).toEqual(["friends", "chat"]);
    expect(icons[0]).toMatchObject({ label: "Friends", to: "/friends" });
    expect(icons[1]).toMatchObject({ label: "Chat", to: "/chat" });
  });

  it("is the whole launcher: a custom set wins over usage ranking, untouched", () => {
    const input = emptyInput();
    input.history = [
      {
        id: "s1",
        date: NOW - 1 * DAY,
        mode: "study",
        deckTitles: ["Biology"],
        answered: 10,
        correct: 8,
        skipped: 0,
        durationMs: 1000,
        xpEarned: 20,
        percentage: 80,
      },
    ];
    const ranked = rankLauncherIcons(input, NOW);
    // Usage says Daily Review first…
    expect(ids(ranked)[0]).toBe("review");
    // …but the user's explicit pick is exactly what shows, in their order.
    expect(ids(resolveLauncherIcons(["chat", "friends"], ranked))).toEqual(["chat", "friends"]);
    expect(ids(resolveLauncherIcons(["duels"], ranked))).toEqual(["duels"]);
  });

  it("falls back to the ranked set when there is no custom selection", () => {
    const ranked = rankLauncherIcons(emptyInput(), NOW);
    expect(resolveLauncherIcons([], ranked)).toEqual(ranked);
  });

  it("moves an app one slot earlier or later, and no-ops at the ends", () => {
    const list = ["review", "decks", "courses"];
    expect(moveLauncherApp(list, "decks", -1)).toEqual(["decks", "review", "courses"]);
    expect(moveLauncherApp(list, "decks", 1)).toEqual(["review", "courses", "decks"]);
    expect(moveLauncherApp(list, "review", -1)).toEqual(list);
    expect(moveLauncherApp(list, "courses", 1)).toEqual(list);
    expect(moveLauncherApp(list, "nope", 1)).toEqual(list);
    // The input is untouched.
    expect(list).toEqual(["review", "decks", "courses"]);
  });

  it("adds an app at the end, and refuses duplicates, unknowns and a full list", () => {
    expect(addLauncherApp(["chat"], "friends")).toEqual(["chat", "friends"]);
    expect(addLauncherApp(["chat"], "chat")).toEqual(["chat"]);
    expect(addLauncherApp(["chat"], "nope")).toEqual(["chat"]);
    const full = ids(DEFAULT_LAUNCHER).slice(0, LAUNCHER_MAX_ICONS);
    expect(addLauncherApp(full, "forge")).toEqual(full);
  });

  it("removes an app, and no-ops when it is not selected", () => {
    expect(removeLauncherApp(["chat", "friends", "duels"], "friends")).toEqual(["chat", "duels"]);
    expect(removeLauncherApp(["chat"], "friends")).toEqual(["chat"]);
  });

  it("knows every candidate id, and only those", () => {
    expect([...LAUNCHER_APP_IDS]).toEqual(ids(DEFAULT_LAUNCHER));
    expect(LAUNCHER_APP_IDS).toHaveLength(28);
    expect(hasCustomLauncherApps([])).toBe(false);
    expect(hasCustomLauncherApps(["chat"])).toBe(true);
  });
});

describe("EMPTY_LAUNCHER", () => {
  it("is a fixed creation-first set of 13, with no study destinations", () => {
    expect(EMPTY_LAUNCHER).toHaveLength(13);
    expect(ids(EMPTY_LAUNCHER)).toEqual([
      "generate",
      "import",
      "decks",
      "public-library",
      "courses",
      "modules",
      "notes",
      "cheat-sheets",
      "timetable",
      "course-forge",
      "module-forge",
      "friends",
      "chat",
    ]);
    expect(ids(EMPTY_LAUNCHER)).not.toContain("review");
    expect(ids(EMPTY_LAUNCHER)).not.toContain("quiz");
    // Destinations that need content to be useful stay out of the empty grid.
    for (const id of [
      "duels",
      "leagues",
      "live",
      "study-rooms",
      "cards",
      "print",
      "question-bank",
      "activity",
    ]) {
      expect(ids(EMPTY_LAUNCHER)).not.toContain(id);
    }
    // The social additions and the public library are usable with no content.
    expect(ids(EMPTY_LAUNCHER)).toContain("friends");
    expect(ids(EMPTY_LAUNCHER)).toContain("chat");
    expect(ids(EMPTY_LAUNCHER)).toContain("public-library");
    // Every empty-grid entry is also a ranked candidate (except the two
    // forge variants, which are empty-grid-only shortcuts to the forges).
    const candidateIds = new Set(ids(DEFAULT_LAUNCHER));
    for (const id of ids(EMPTY_LAUNCHER)) {
      if (id === "course-forge" || id === "module-forge") continue;
      expect(candidateIds.has(id)).toBe(true);
    }
  });
});
