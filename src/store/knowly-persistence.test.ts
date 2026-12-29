import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canAutosave,
  loadPersistedState,
  normalizeState,
  normalizeStateWithReport,
  recoverCorruptState,
  loadCorruptState,
  discardCorruptState,
  clearCorruptStateVerified,
  formatDroppedCounts,
  withPreservedExamQuestions,
  PRESERVED_QUESTIONS_KEY,
  STORAGE_CORRUPT_KEY,
  STORAGE_CORRUPT_META_KEY,
} from "./knowly";
import { DECK_COLORS, DEFAULT_STATE, STATE_VERSION } from "@/lib/defaults";
import { buildLearningPath, isWellFormedLearningPath, pathStats } from "@/lib/learning-paths";
import { getItem, setItem, removeItem } from "@/lib/storage";
import type { Deck, LearningPath, LearningStage } from "@/lib/types";

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

const mockedGetItem = vi.mocked(getItem);
const mockedSetItem = vi.mocked(setItem);
const mockedRemoveItem = vi.mocked(removeItem);

function goodDeck(overrides: Record<string, unknown> = {}) {
  return {
    id: "deck-1",
    title: "Biology",
    subject: "Biology",
    color: "var(--deck-1)",
    tags: [],
    createdAt: 1,
    favorite: false,
    questions: [
      {
        id: "q1",
        type: "flashcard",
        question: "What is a cell?",
        answer: "The basic unit of life",
        difficulty: "easy",
      },
    ],
    masteredIds: [],
    bookmarks: [],
    notes: {},
    ...overrides,
  };
}

describe("normalizeState — defensive per-field repair (#1)", () => {
  it("repairs a deck with no color instead of throwing", () => {
    const deck = goodDeck();
    delete (deck as Record<string, unknown>).color;
    const next = normalizeState({ decks: [deck] } as never);
    expect(next.decks).toHaveLength(1);
    expect(DECK_COLORS).toContain(next.decks[0].color);
    expect(next.decks[0].questions).toHaveLength(1);
  });

  it("repairs a deck with no questions array instead of throwing", () => {
    const deck = goodDeck();
    delete (deck as Record<string, unknown>).questions;
    const next = normalizeState({ decks: [deck] } as never);
    expect(next.decks).toHaveLength(1);
    expect(next.decks[0].questions).toEqual([]);
  });

  it("repairs a deck with a non-string color", () => {
    const next = normalizeState({ decks: [goodDeck({ color: 123 })] } as never);
    expect(next.decks).toHaveLength(1);
    expect(DECK_COLORS).toContain(next.decks[0].color);
  });

  it("drops unusable deck entries but keeps the good decks", () => {
    const next = normalizeState({
      decks: [null, "not-a-deck", 42, goodDeck()],
    } as never);
    expect(next.decks).toHaveLength(1);
    expect(next.decks[0].id).toBe("deck-1");
  });

  it("gives an id to a deck that has none, instead of dropping its cards", () => {
    const deck = goodDeck();
    delete (deck as Record<string, unknown>).id;
    const next = normalizeState({ decks: [deck] } as never);
    expect(next.decks).toHaveLength(1);
    expect(typeof next.decks[0].id).toBe("string");
    expect(next.decks[0].id.length).toBeGreaterThan(0);
    expect(next.decks[0].questions).toHaveLength(1);
  });

  it("repairs an old backup with settings: null", () => {
    const next = normalizeState({ settings: null } as never);
    expect(next.settings.accent).toBe(DEFAULT_STATE.settings.accent);
    // The theme setting falls back to the light default.
    expect(next.settings.theme).toBe("light");
  });

  it("honours a saved dark theme from before dark mode was removed", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, theme: "dark" },
    } as never);
    expect(next.settings.theme).toBe("dark");
  });

  it("keeps a saved system theme", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, theme: "system" },
    } as never);
    expect(next.settings.theme).toBe("system");
  });

  it("falls back to light for a garbage saved theme", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, theme: "midnight" },
    } as never);
    expect(next.settings.theme).toBe("light");
  });

  it("fills in theme: light for saves made before the theme setting existed", () => {
    const { theme: _dropped, ...oldSettings } = DEFAULT_STATE.settings;
    void _dropped;
    const next = normalizeState({ settings: oldSettings } as never);
    expect(next.settings.theme).toBe("light");
  });

  it("fills in potatoMode: false for saves made before Potato Mode existed", () => {
    const { potatoMode: _dropped, ...oldSettings } = DEFAULT_STATE.settings;
    void _dropped;
    const next = normalizeState({ settings: oldSettings } as never);
    expect(next.settings.potatoMode).toBe(false);
  });

  it("keeps potatoMode: true from a save that has it", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, potatoMode: true },
    } as never);
    expect(next.settings.potatoMode).toBe(true);
  });

  it("repairs progress: null at version 1", () => {
    const next = normalizeState({ version: 1, progress: null } as never);
    expect(next.version).toBe(STATE_VERSION);
    expect(next.progress.xp).toBe(0);
    expect(next.progress.unlockedAchievements).toEqual([]);
    expect(next.progress.studyDays).toEqual({});
  });

  it("never throws on a battery of malformed shapes", () => {
    const garbage: unknown[] = [
      {},
      { version: 1 },
      { version: "9", decks: "nope" },
      { version: 1, progress: null, settings: null },
      {
        decks: [null, "x", 42, { id: "d" }],
        settings: "nope",
        progress: [],
        history: {},
        courses: null,
        savedQuizSessions: [{ config: null }],
      },
      { decks: [{ ...goodDeck(), color: undefined, questions: undefined }] },
      { decks: "not-an-array", courses: 7, modules: { a: 1 } },
    ];
    for (const input of garbage) {
      let next;
      expect(() => {
        next = normalizeState(input as never);
      }).not.toThrow();
      expect(Array.isArray(next!.decks)).toBe(true);
      expect(Array.isArray(next!.history)).toBe(true);
      expect(Array.isArray(next!.progress.unlockedAchievements)).toBe(true);
    }
  });
});

describe("normalizeState — explicit null collections (#15)", () => {
  it("repairs null history, results, templates and journal to []", () => {
    const next = normalizeState({
      history: null,
      results: null,
      templates: null,
      journal: null,
    } as never);
    expect(next.history).toEqual([]);
    expect(next.results).toEqual([]);
    expect(next.templates).toEqual([]);
    expect(next.journal).toEqual([]);
  });

  it("repairs a null progress.unlockedAchievements to []", () => {
    const next = normalizeState({
      progress: { ...DEFAULT_STATE.progress, unlockedAchievements: null },
    } as never);
    expect(next.progress.unlockedAchievements).toEqual([]);
  });

  it("repairs non-array collections to [] as well", () => {
    const next = normalizeState({ history: {}, results: "x" } as never);
    expect(next.history).toEqual([]);
    expect(next.results).toEqual([]);
  });
});

describe("normalizeState — old snapshot shapes (#9)", () => {
  it("migrates a pre-v3 restore point and keeps its decks", () => {
    const old = {
      version: 1,
      decks: [goodDeck()],
      settings: DEFAULT_STATE.settings,
      progress: DEFAULT_STATE.progress,
      history: [],
    };
    const next = normalizeState(old as never);
    expect(next.version).toBe(STATE_VERSION);
    expect(next.courses).toEqual([]);
    expect(next.courseProgress).toEqual({});
    expect(next.decks).toHaveLength(1);
    expect(next.decks[0].questions).toHaveLength(1);
  });

  it("normalizes a snapshot deck missing color and questions", () => {
    const deck = goodDeck();
    delete (deck as Record<string, unknown>).color;
    delete (deck as Record<string, unknown>).questions;
    const next = normalizeState({ version: 3, decks: [deck] } as never);
    expect(next.decks).toHaveLength(1);
    expect(DECK_COLORS).toContain(next.decks[0].color);
    expect(next.decks[0].questions).toEqual([]);
  });
});

describe("loadPersistedState quarantine (#1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // vitest runs in a node env, so `window` is undefined and
    // loadPersistedState would short-circuit before touching storage.
    // The storage layer itself is mocked, so a bare stub is enough.
    (globalThis as Record<string, unknown>).window = {};
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
  });

  it("quarantines the raw blob and reports loadFailed on unparseable JSON", async () => {
    const raw = '{"decks": [broken';
    mockedGetItem.mockResolvedValue(raw);
    const result = await loadPersistedState();
    expect(result.loadFailed).toBe(true);
    expect(result.state).toEqual(DEFAULT_STATE);
    expect(mockedSetItem).toHaveBeenCalledWith(STORAGE_CORRUPT_KEY, raw);
  });

  it("loads a valid blob without quarantining anything", async () => {
    mockedGetItem.mockResolvedValue(
      JSON.stringify({ version: STATE_VERSION, decks: [goodDeck()] }),
    );
    const result = await loadPersistedState();
    expect(result.loadFailed).toBe(false);
    expect(result.state.decks).toHaveLength(1);
    expect(mockedSetItem).not.toHaveBeenCalled();
  });

  it("reports no failure when there is nothing stored", async () => {
    mockedGetItem.mockResolvedValue(null);
    const result = await loadPersistedState();
    expect(result.loadFailed).toBe(false);
    expect(result.state).toEqual(DEFAULT_STATE);
    expect(mockedSetItem).not.toHaveBeenCalled();
  });
});

describe("canAutosave (#1)", () => {
  it("allows saving only once hydrated with no load failure", () => {
    expect(canAutosave(true, false)).toBe(true);
    expect(canAutosave(false, false)).toBe(false);
    expect(canAutosave(true, true)).toBe(false);
    expect(canAutosave(false, true)).toBe(false);
  });
});

describe("normalizeState — cheat sheets", () => {
  const goodSheet = {
    id: "cs-1",
    title: "Membranes",
    subject: "Biology",
    color: "#6d8cff",
    sections: [
      {
        id: "s1",
        title: "Fluid mosaic",
        points: [{ id: "p1", text: "The membrane is a **bilayer**." }],
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  it("keeps a valid cheat sheet through normalization", () => {
    const next = normalizeState({ cheatSheets: [goodSheet] } as never);
    expect(next.cheatSheets).toHaveLength(1);
    expect(next.cheatSheets[0].title).toBe("Membranes");
    expect(next.cheatSheets[0].sections[0].points).toHaveLength(1);
  });

  it("defaults old saves (no cheatSheets field) to an empty list", () => {
    const next = normalizeState({ version: 9 } as never);
    expect(next.cheatSheets).toEqual([]);
  });

  it("repairs a null cheatSheets collection to []", () => {
    const next = normalizeState({ cheatSheets: null } as never);
    expect(next.cheatSheets).toEqual([]);
  });

  it("drops entries that are not sheets instead of wiping the rest", () => {
    const next = normalizeState({ cheatSheets: [goodSheet, null, "junk"] } as never);
    expect(next.cheatSheets).toHaveLength(1);
    expect(next.cheatSheets[0].id).toBe("cs-1");
  });
});

describe("normalizeState — saved quiz sessions (#3)", () => {
  const goodSession = {
    id: "sess-1",
    savedAt: Date.now(),
    deckIds: ["deck-1"],
    deckTitles: ["Biology"],
    pool: [
      {
        id: "q1",
        type: "flashcard" as const,
        question: "What is a cell?",
        answer: "The basic unit of life",
        difficulty: "easy" as const,
      },
    ],
    config: { questionCount: 30, types: ["flashcard" as const], difficulties: ["easy" as const] },
    answers: [],
    currentIndex: 0,
    hearts: 5,
    totalElapsedMs: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
  };

  it("keeps a valid session through normalization", () => {
    const next = normalizeState({ savedQuizSessions: [goodSession] } as never);
    expect(next.savedQuizSessions).toHaveLength(1);
    expect(next.savedQuizSessions[0].id).toBe("sess-1");
    expect(next.savedQuizSessions[0].config).toBeDefined();
  });

  it("repairs a null savedQuizSessions collection to []", () => {
    const next = normalizeState({ savedQuizSessions: null } as never);
    expect(next.savedQuizSessions).toEqual([]);
  });

  it("drops null/undefined session entries but keeps valid ones", () => {
    const next = normalizeState({ savedQuizSessions: [goodSession, null, undefined] } as never);
    expect(next.savedQuizSessions).toHaveLength(1);
    expect(next.savedQuizSessions[0].id).toBe("sess-1");
  });

  it("repairs a session with a missing config", () => {
    const session = { ...goodSession, config: null };
    const next = normalizeState({ savedQuizSessions: [session] } as never);
    expect(next.savedQuizSessions).toHaveLength(1);
    expect(next.savedQuizSessions[0].config).toBeDefined();
  });

  it("repairs a session with a non-object config", () => {
    const session = { ...goodSession, config: "not-an-object" };
    const next = normalizeState({ savedQuizSessions: [session] } as never);
    expect(next.savedQuizSessions).toHaveLength(1);
    expect(next.savedQuizSessions[0].config).toBeDefined();
  });

  it("migration v8→v9 tolerates null session entries", () => {
    // This tests the migration step that runs before normalizeState
    const input = {
      version: 8,
      savedQuizSessions: [goodSession, null, undefined],
      settings: DEFAULT_STATE.settings,
      decks: [],
      progress: DEFAULT_STATE.progress,
      history: [],
    };
    const next = normalizeState(input as never);
    expect(next.savedQuizSessions).toHaveLength(1);
    expect(next.savedQuizSessions[0].id).toBe("sess-1");
  });
});

describe("normalizeState — explicit-null settings fields (#19)", () => {
  it("repairs null focusSubjects, hiddenWidgets and sidebarGroups to defaults", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        focusSubjects: null,
        hiddenWidgets: null,
        sidebarGroups: null,
      },
    } as never);
    expect(next.settings.focusSubjects).toEqual([]);
    expect(next.settings.hiddenWidgets).toEqual([]);
    expect(next.settings.sidebarGroups).toEqual(DEFAULT_STATE.settings.sidebarGroups);
    // The pages that crashed can now read .length / .slice safely.
    expect(next.settings.focusSubjects.length).toBe(0);
    expect(next.settings.focusSubjects.slice(0, 2)).toEqual([]);
  });

  it("repairs null dailyGoal and fontScale to defaults", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, dailyGoal: null, fontScale: null },
    } as never);
    expect(next.settings.dailyGoal).toBe(DEFAULT_STATE.settings.dailyGoal);
    expect(next.settings.fontScale).toBe(DEFAULT_STATE.settings.fontScale);
  });

  it("clamps out-of-range fontScale to the slider range", () => {
    const high = normalizeState({
      settings: { ...DEFAULT_STATE.settings, fontScale: 2 },
    } as never);
    expect(high.settings.fontScale).toBe(1.3);
    const low = normalizeState({
      settings: { ...DEFAULT_STATE.settings, fontScale: 0.5 },
    } as never);
    expect(low.settings.fontScale).toBe(0.85);
  });

  it("repairs wrong-typed numbers and strings to defaults", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        dailyGoal: "20",
        fontScale: "big",
        displayName: 42,
        radius: Number.NaN,
      },
    } as never);
    expect(next.settings.dailyGoal).toBe(20);
    expect(next.settings.fontScale).toBe(1);
    expect(next.settings.displayName).toBe("Scholar");
    expect(next.settings.radius).toBe(1);
  });

  it("drops non-string entries from focusSubjects and hiddenWidgets", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        focusSubjects: ["Math", 42, null],
        hiddenWidgets: ["goals", {}],
      },
    } as never);
    expect(next.settings.focusSubjects).toEqual(["Math"]);
    expect(next.settings.hiddenWidgets).toEqual(["goals"]);
  });

  it("repairs a null quizWidgets object and null widget flags to defaults", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, quizWidgets: null },
    } as never);
    expect(next.settings.quizWidgets).toEqual(DEFAULT_STATE.settings.quizWidgets);

    const partial = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        quizWidgets: { ...DEFAULT_STATE.settings.quizWidgets, timer: null, xp: "yes" },
      },
    } as never);
    expect(partial.settings.quizWidgets.timer).toBe(true);
    expect(partial.settings.quizWidgets.xp).toBe(true);
  });

  it("repairs a null srs object and null srs fields to defaults", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, srs: null },
    } as never);
    expect(next.settings.srs).toEqual(DEFAULT_STATE.settings.srs);

    const partial = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        srs: { ...DEFAULT_STATE.settings.srs, easyBonus: null, maxIntervalDays: "365" },
      },
    } as never);
    expect(partial.settings.srs.easyBonus).toBe(1.25);
    expect(partial.settings.srs.maxIntervalDays).toBe(365);
  });

  it("repairs a null defaultQuizConfig and null config fields to defaults", () => {
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, defaultQuizConfig: null },
    } as never);
    expect(next.settings.defaultQuizConfig).toEqual(DEFAULT_STATE.settings.defaultQuizConfig);

    const partial = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        defaultQuizConfig: {
          ...DEFAULT_STATE.settings.defaultQuizConfig,
          questionCount: null,
          types: ["multiple-choice", "not-a-type", null],
          perQuestionSeconds: "30",
        },
      },
    } as never);
    expect(partial.settings.defaultQuizConfig.questionCount).toBe(10);
    expect(partial.settings.defaultQuizConfig.types).toEqual(["multiple-choice"]);
    expect(partial.settings.defaultQuizConfig.perQuestionSeconds).toBe(null);
  });

  it("repairs garbage enums, booleans and nullable strings", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        density: "huge",
        buttonSize: "xl",
        potatoMode: "yes",
        avatarImage: 42,
        wallpaper: {},
        colorTheme: null,
      },
    } as never);
    expect(next.settings.density).toBe("cozy");
    expect(next.settings.buttonSize).toBe("default");
    expect(next.settings.potatoMode).toBe(false);
    expect(next.settings.avatarImage).toBe(null);
    expect(next.settings.wallpaper).toBe(null);
    expect(next.settings.colorTheme).toBe("default");
  });

  it("keeps valid non-default settings values intact", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        focusSubjects: ["Math", "Science"],
        dailyGoal: 30,
        fontScale: 1.2,
        quizWidgets: { ...DEFAULT_STATE.settings.quizWidgets, timer: false },
        srs: { ...DEFAULT_STATE.settings.srs, easyBonus: 1.5 },
        displayName: "Fred",
      },
    } as never);
    expect(next.settings.focusSubjects).toEqual(["Math", "Science"]);
    expect(next.settings.dailyGoal).toBe(30);
    expect(next.settings.fontScale).toBe(1.2);
    expect(next.settings.quizWidgets.timer).toBe(false);
    expect(next.settings.srs.easyBonus).toBe(1.5);
    expect(next.settings.displayName).toBe("Fred");
  });

  it("never throws on a settings object that is null on every field", () => {
    const allNull = Object.fromEntries(
      Object.keys(DEFAULT_STATE.settings).map((key) => [key, null]),
    );
    let next;
    expect(() => {
      next = normalizeState({ settings: allNull } as never);
    }).not.toThrow();
    expect(next!.settings.focusSubjects).toEqual([]);
    expect(next!.settings.dailyGoal).toBe(20);
    expect(next!.settings.quizWidgets).toEqual(DEFAULT_STATE.settings.quizWidgets);
    expect(next!.settings.srs).toEqual(DEFAULT_STATE.settings.srs);
    expect(next!.settings.sidebarGroups).toEqual(DEFAULT_STATE.settings.sidebarGroups);
  });
});

describe("normalizeState — malformed saved learning path (#6)", () => {
  it("rebuilds a path whose stages are not an array instead of blanking the deck", () => {
    const next = normalizeState({
      decks: [goodDeck({ learningPath: { stages: "nope" } })],
    } as never);
    expect(next.decks).toHaveLength(1);
    expect(next.decks[0].questions).toHaveLength(1);
    const path = next.decks[0].learningPath;
    expect(path).toBeDefined();
    expect(isWellFormedLearningPath(path)).toBe(true);
    expect(pathStats(path!).totalQuestions).toBe(1);
  });

  it("repairs a path with a stage missing progress, keeping the deck's cards", () => {
    const broken = buildLearningPath(goodDeck() as unknown as Deck);
    delete (broken.stages[0] as Partial<LearningStage>).progress;
    const next = normalizeState({ decks: [goodDeck({ learningPath: broken })] } as never);
    expect(next.decks).toHaveLength(1);
    const path = next.decks[0].learningPath;
    expect(path).toBeDefined();
    expect(isWellFormedLearningPath(path)).toBe(true);
    expect(pathStats(path!).totalQuestions).toBe(1);
  });

  it("repairs a path missing conceptsCovered", () => {
    const broken = buildLearningPath(goodDeck() as unknown as Deck);
    delete (broken as Partial<LearningPath>).conceptsCovered;
    const next = normalizeState({ decks: [goodDeck({ learningPath: broken })] } as never);
    const path = next.decks[0].learningPath;
    expect(path).toBeDefined();
    expect(isWellFormedLearningPath(path)).toBe(true);
    expect(Array.isArray(path!.conceptsCovered)).toBe(true);
  });

  it("rebuilds a path that is a string, and keeps a deck with no path working", () => {
    const next = normalizeState({
      decks: [goodDeck({ learningPath: "garbage" }), goodDeck({ id: "deck-2" })],
    } as never);
    expect(next.decks).toHaveLength(2);
    for (const d of next.decks) {
      expect(isWellFormedLearningPath(d.learningPath)).toBe(true);
    }
  });

  it("keeps a well-formed saved path untouched, including its recorded progress", () => {
    const path = buildLearningPath(goodDeck() as unknown as Deck);
    path.stages[0].progress = {
      status: "in-progress",
      startedAt: 5,
      totalQuestionsAnswered: 1,
      correctAnswers: 1,
      questionsRequiringReinforcement: [],
    };
    const next = normalizeState({ decks: [goodDeck({ learningPath: path })] } as never);
    const kept = next.decks[0].learningPath;
    expect(kept?.id).toBe(path.id);
    expect(kept?.stages[0].id).toBe(path.stages[0].id);
    expect(kept?.stages[0].progress.status).toBe("in-progress");
    expect(kept?.stages[0].progress.totalQuestionsAnswered).toBe(1);
  });

  it("keeps the deck when a container-shaped path has null refs / no reinforcement list", () => {
    // Regression: this shape used to pass isWellFormedLearningPath,
    // throw inside recompute during normalisation, and the whole
    // deck was dropped (and then persisted/synced away).
    const broken = buildLearningPath(goodDeck() as unknown as Deck);
    const stage = broken.stages[0] as unknown as Record<string, unknown>;
    const progress = { ...(broken.stages[0].progress as unknown as Record<string, unknown>) };
    delete progress.questionsRequiringReinforcement;
    stage.progress = progress;
    (broken.stages[0].activities[0] as unknown as Record<string, unknown>).questions = [null, "q1"];
    expect(isWellFormedLearningPath(broken)).toBe(false);
    let next;
    expect(() => {
      next = normalizeState({ decks: [goodDeck({ learningPath: broken })] } as never);
    }).not.toThrow();
    expect(next!.decks).toHaveLength(1);
    expect(next!.decks[0].questions).toHaveLength(1);
    expect(isWellFormedLearningPath(next!.decks[0].learningPath)).toBe(true);
    expect(pathStats(next!.decks[0].learningPath!).totalQuestions).toBe(1);
  });

  it("never throws on a battery of malformed learning paths", () => {
    const shapes: unknown[] = [
      { stages: null },
      { stages: [{ activities: null }] },
      { stages: [{ progress: "done", activities: [] }] },
      { stages: [null, "x", 42] },
      { stages: [{ progress: {}, activities: [{ questions: "nope" }] }] },
      { stages: [{ progress: { status: "halfway" }, activities: [{ questions: [] }] }] },
    ];
    for (const learningPath of shapes) {
      let next;
      expect(() => {
        next = normalizeState({ decks: [goodDeck({ learningPath })] } as never);
      }).not.toThrow();
      expect(next!.decks).toHaveLength(1);
      expect(next!.decks[0].questions).toHaveLength(1);
    }
  });
});

describe("normalizeState — SRS settings range clamp (#27)", () => {
  it("clamps an imported backup's SRS knobs to the slider ranges", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        srs: {
          learningStepMinutes: 0,
          easyBonus: 5,
          intervalModifier: 0,
          maxIntervalDays: 0,
        },
      },
    } as never);
    expect(next.settings.srs).toEqual({
      learningStepMinutes: 1,
      easyBonus: 1.6,
      intervalModifier: 0.5,
      maxIntervalDays: 30,
      dailyNewCardCap: 20,
    });
  });

  it("falls back to the default for non-finite SRS knobs", () => {
    const next = normalizeState({
      settings: {
        ...DEFAULT_STATE.settings,
        srs: {
          learningStepMinutes: Number.NaN,
          easyBonus: "lots",
          intervalModifier: null,
          maxIntervalDays: Number.POSITIVE_INFINITY,
        },
      },
    } as never);
    expect(next.settings.srs).toEqual({
      learningStepMinutes: 10,
      easyBonus: 1.25,
      intervalModifier: 1,
      maxIntervalDays: 365,
      dailyNewCardCap: 20,
    });
  });

  it("keeps valid in-range SRS settings untouched", () => {
    const srs = {
      learningStepMinutes: 20,
      easyBonus: 1.4,
      intervalModifier: 1.5,
      maxIntervalDays: 180,
      dailyNewCardCap: 20,
    };
    const next = normalizeState({
      settings: { ...DEFAULT_STATE.settings, srs },
    } as never);
    expect(next.settings.srs).toEqual(srs);
  });
});

describe("normalizeState — stale deck references are pruned (#38)", () => {
  it("drops mastered, bookmark, suspended, SRS and note ids for questions that are gone", () => {
    const deck = goodDeck({
      masteredIds: ["q1", "q-gone"],
      bookmarks: ["q1", "q-gone"],
      suspended: ["q-gone"],
      srs: {
        q1: { ease: 2.5, interval: 3, due: 1, reps: 2, lapses: 0, lastReviewed: 1, streak: 2 },
        "q-gone": {
          ease: 2.5,
          interval: 1,
          due: 1,
          reps: 1,
          lapses: 0,
          lastReviewed: 1,
          streak: 0,
        },
      },
      notes: { q1: "keep me", "q-gone": "stale" },
    });
    const next = normalizeState({ decks: [deck] } as never);
    const kept = next.decks[0];
    expect(kept.masteredIds).toEqual(["q1"]);
    expect(kept.bookmarks).toEqual(["q1"]);
    expect(kept.suspended).toEqual([]);
    expect(Object.keys(kept.srs ?? {})).toEqual(["q1"]);
    expect(kept.notes).toEqual({ q1: "keep me" });
  });

  it("keeps the deck usable when every reference is stale", () => {
    const deck = goodDeck({
      masteredIds: ["q-gone"],
      bookmarks: ["q-gone"],
      suspended: ["q-gone"],
      srs: {
        "q-gone": {
          ease: 2.5,
          interval: 1,
          due: 1,
          reps: 1,
          lapses: 0,
          lastReviewed: 1,
          streak: 0,
        },
      },
      notes: { "q-gone": "stale" },
    });
    const next = normalizeState({ decks: [deck] } as never);
    expect(next.decks).toHaveLength(1);
    expect(next.decks[0].masteredIds).toEqual([]);
    expect(next.decks[0].questions).toHaveLength(1);
  });
});

describe("normalizeState — league XP accumulator (Item 66)", () => {
  it("keeps a valid per-week accumulator", () => {
    const next = normalizeState({
      leagueXpByWeek: { "2026-11-30": 500, "2026-12-07": 120 },
    } as never);
    expect(next.leagueXpByWeek).toEqual({ "2026-11-30": 500, "2026-12-07": 120 });
  });

  it("defaults a missing accumulator to empty", () => {
    const next = normalizeState({} as never);
    expect(next.leagueXpByWeek).toEqual({});
  });

  it("drops corrupt entries instead of trusting them", () => {
    const next = normalizeState({
      leagueXpByWeek: {
        "2026-11-30": 500,
        garbage: 999,
        "2026-12-07": -10,
        "2026-12-14": "lots",
        "2026-12-21": Number.NaN,
      },
    } as never);
    expect(next.leagueXpByWeek).toEqual({ "2026-11-30": 500 });
  });
});

describe("normalizeState — per-item validation of every collection (#87)", () => {
  const goodCourse = (overrides: Record<string, unknown> = {}) => ({
    id: "course-1",
    title: "Biology 101",
    subject: "Biology",
    color: "blue",
    tags: [],
    objectives: [],
    sources: [],
    modules: [],
    linkedDeckIds: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  });

  it("drops a malformed course but keeps a good one, and counts it", () => {
    const { state, dropped } = normalizeStateWithReport({
      courses: [goodCourse(), "not-a-course", null],
    } as never);
    expect(state.courses).toHaveLength(1);
    expect(state.courses[0].id).toBe("course-1");
    expect(dropped.courses).toBe(2);
  });

  it("repairs a course with a numeric id instead of dropping it", () => {
    const { state, dropped } = normalizeStateWithReport({
      courses: [goodCourse({ id: 42 })],
    } as never);
    expect(state.courses).toHaveLength(1);
    expect(typeof state.courses[0].id).toBe("string");
    expect(dropped.courses).toBeUndefined();
  });

  it("repairs a course with a bad colour type instead of dropping it", () => {
    const { state, dropped } = normalizeStateWithReport({
      courses: [goodCourse({ color: 42 })],
    } as never);
    expect(state.courses).toHaveLength(1);
    expect(state.courses[0].color).toBe("");
    expect(dropped.courses).toBeUndefined();
  });

  it("drops a malformed module, timetable slot, label, paper and journal entry", () => {
    const { state, dropped } = normalizeStateWithReport({
      modules: [
        {
          id: "m1",
          title: "M",
          subject: "S",
          color: "",
          emoji: "",
          tags: [],
          isSTEM: false,
          needsEquations: false,
          needsGraphs: false,
          objectives: [],
          blocks: [],
          questions: [],
          linkedDeckIds: [],
          estimatedMinutes: 10,
          difficulty: 2,
          createdAt: 1,
          updatedAt: 1,
        },
        "not-a-module",
        { title: "No id at all" },
        { id: "m2" },
      ],
      timetable: [
        { id: "t1", day: 1, start: "09:00", end: "10:00", title: "Class" },
        { id: "t2", day: 9, start: "09:00", end: "10:00", title: "No such day" },
      ],
      labels: [{ id: "l1", name: "Exam", color: "blue" }, { id: "l2" }],
      papers: [
        { id: "p1", title: "Paper", createdAt: 1, options: {}, questions: [], sittings: [] },
        { id: "p2", title: 42 },
      ],
      journal: [
        {
          id: "j1",
          createdAt: 1,
          updatedAt: 1,
          title: "",
          body: "Studied.",
          mood: "great",
          tags: [],
        },
        {
          id: "j2",
          createdAt: 1,
          updatedAt: 1,
          title: "",
          body: "Weird mood.",
          mood: "ecstatic",
          tags: [],
        },
        { id: "j3" },
      ],
    } as never);
    expect(state.modules).toHaveLength(3);
    // A module with a title but no id gets one; a module with an id but
    // no title is repaired to "Untitled module". Only non-objects drop.
    expect(typeof state.modules[1].id).toBe("string");
    expect(state.modules[2].title).toBe("Untitled module");
    expect(state.timetable).toHaveLength(1);
    expect(state.labels).toHaveLength(1);
    expect(state.papers).toHaveLength(1);
    expect(state.journal).toHaveLength(2);
    expect(state.journal[1].mood).toBe("okay");
    expect(dropped.modules).toBe(1);
    expect(dropped.timetable).toBe(1);
    expect(dropped.labels).toBe(1);
    expect(dropped.papers).toBe(1);
    expect(dropped.journal).toBe(1);
  });

  it("repairs a label with an unknown colour instead of dropping it", () => {
    const { state } = normalizeStateWithReport({
      labels: [{ id: "l1", name: "Exam", color: "hot-pink" }],
    } as never);
    expect(state.labels).toHaveLength(1);
    expect(state.labels[0].color).toBe("blue");
  });

  it("drops a malformed question inside a deck, module and paper — and counts it", () => {
    const badQuestion = { id: "bad", type: "telepathy", question: "?", answer: "!" };
    const goodQuestion = {
      id: "q1",
      type: "flashcard",
      question: "What is a cell?",
      answer: "The basic unit of life",
      difficulty: "easy",
    };
    const { state, dropped } = normalizeStateWithReport({
      decks: [goodDeck({ questions: [goodQuestion, badQuestion] })],
      modules: [
        {
          id: "m1",
          title: "M",
          subject: "S",
          color: "",
          emoji: "",
          tags: [],
          isSTEM: false,
          needsEquations: false,
          needsGraphs: false,
          objectives: [],
          blocks: [],
          questions: [badQuestion],
          linkedDeckIds: [],
          estimatedMinutes: 10,
          difficulty: 2,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      papers: [
        {
          id: "p1",
          title: "Paper",
          createdAt: 1,
          options: {},
          questions: [badQuestion, goodQuestion],
          sittings: [],
        },
      ],
    } as never);
    expect(state.decks[0].questions).toHaveLength(1);
    expect(state.modules[0].questions).toHaveLength(0);
    expect(state.papers[0].questions).toHaveLength(1);
    expect(dropped.questions).toBe(3);
  });

  it("repairs a question missing its difficulty instead of dropping it", () => {
    const { state, dropped } = normalizeStateWithReport({
      decks: [
        goodDeck({
          questions: [{ id: "q1", type: "flashcard", question: "Q?", answer: "A" }],
        }),
      ],
    } as never);
    expect(state.decks[0].questions).toHaveLength(1);
    expect(state.decks[0].questions[0].difficulty).toBe("medium");
    expect(dropped.questions).toBeUndefined();
  });
});

describe("formatDroppedCounts (#87)", () => {
  it("pluralises and joins per-collection counts", () => {
    expect(formatDroppedCounts({})).toBe("");
    expect(formatDroppedCounts({ courses: 1 })).toBe("1 course");
    expect(formatDroppedCounts({ courses: 2, modules: 1, questions: 3 })).toBe(
      "2 courses, 1 module, 3 questions",
    );
    expect(formatDroppedCounts({ courses: 0, labels: 1 })).toBe("1 label");
  });
});

describe("normalizeState — progress numbers are coerced (#88)", () => {
  it("turns string XP/streak into numbers so later gains add instead of concatenating", () => {
    const next = normalizeState({
      progress: {
        xp: "10",
        lifetimeXp: "10",
        totalAnswered: "4",
        totalCorrect: 3,
        streak: "3",
        bestAccuracy: "87.5",
        studyDays: { "2026-12-01": "2", "2026-12-02": 1 },
        conceptStats: { Biology: { correct: "4", total: 5 } },
      },
    } as never);
    expect(next.progress.xp).toBe(10);
    expect(typeof next.progress.xp).toBe("number");
    expect(next.progress.lifetimeXp).toBe(10);
    expect(next.progress.totalAnswered).toBe(4);
    expect(next.progress.streak).toBe(3);
    expect(next.progress.bestAccuracy).toBe(87.5);
    expect(next.progress.studyDays).toEqual({ "2026-12-01": 2, "2026-12-02": 1 });
    expect(next.progress.conceptStats).toEqual({ Biology: { correct: 4, total: 5 } });
    // And the fixed-point check: adding XP now really adds.
    expect(next.progress.xp + 5).toBe(15);
  });

  it("falls back to defaults for non-numeric progress values", () => {
    const next = normalizeState({
      progress: { xp: "ten", streak: null, totalAnswered: { nope: true } },
    } as never);
    expect(next.progress.xp).toBe(0);
    expect(next.progress.streak).toBe(0);
    expect(next.progress.totalAnswered).toBe(0);
  });
});

describe("corrupt library recovery (#84)", () => {
  it("recovers the parseable decks from a quarantined blob and reports the dropped ones", () => {
    const raw = JSON.stringify({
      version: STATE_VERSION,
      decks: [goodDeck(), "not-a-deck", null],
    });
    const result = recoverCorruptState(raw);
    expect(result.ok).toBe(true);
    expect(result.state?.decks).toHaveLength(1);
    expect(result.dropped?.decks).toBe(2);
  });

  it("refuses a blob that is not JSON at all", () => {
    const result = recoverCorruptState("{not json");
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/could not be parsed/i);
  });

  it("refuses a blob that is valid JSON but not a library", () => {
    const result = recoverCorruptState(JSON.stringify(["a", "list"]));
    expect(result.ok).toBe(false);
  });

  it("reads the quarantined blob with its meta and deck count", async () => {
    const raw = JSON.stringify({ version: STATE_VERSION, decks: [goodDeck(), goodDeck()] });
    mockedGetItem.mockImplementation(async (key: string) => {
      if (key === STORAGE_CORRUPT_KEY) return raw;
      if (key === STORAGE_CORRUPT_META_KEY)
        return JSON.stringify({ savedAt: 1_700_000_000_000, size: raw.length });
      return null;
    });
    (globalThis as Record<string, unknown>).window = {};
    try {
      const info = await loadCorruptState();
      expect(info).not.toBeNull();
      expect(info?.size).toBe(raw.length);
      expect(info?.savedAt).toBe(1_700_000_000_000);
      expect(info?.deckCount).toBe(2);
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });

  it("returns null when nothing is quarantined", async () => {
    mockedGetItem.mockResolvedValue(null);
    (globalThis as Record<string, unknown>).window = {};
    try {
      expect(await loadCorruptState()).toBeNull();
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });

  it("discards the quarantined blob and its meta", async () => {
    (globalThis as Record<string, unknown>).window = {};
    try {
      await discardCorruptState();
      expect(mockedRemoveItem).toHaveBeenCalledWith(STORAGE_CORRUPT_KEY);
      expect(mockedRemoveItem).toHaveBeenCalledWith(STORAGE_CORRUPT_META_KEY);
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });
});

describe("normalizeState — Proper Exams (PR #94 A1/A4, finding 28)", () => {
  const essayQuestion = {
    id: "q-essay",
    type: "essay",
    question: "Discuss membrane transport.",
    answer: "Model answer",
    difficulty: "hard",
    rubric: [{ criterion: "Accuracy", points: 5 }],
  };

  it("refuses a blob from a newer state version instead of pruning it", () => {
    expect(() => normalizeState({ version: STATE_VERSION + 1 } as never)).toThrow(
      /newer version of Knowly/,
    );
  });

  it("migrates a v9 save to v10 with empty exam collections", () => {
    const next = normalizeState({ version: 9 } as never);
    expect(next.version).toBe(STATE_VERSION);
    expect(next.exams).toEqual([]);
    expect(next.examAttempts).toEqual([]);
  });

  it("drops malformed structured fields but keeps the question (finding 28)", () => {
    const deck = goodDeck({
      questions: [
        {
          id: "q-multi",
          type: "multi-part",
          question: "Two parts",
          answer: "a | b",
          difficulty: "medium",
          parts: {},
          rubric: [{ criterion: "x", points: "five" }],
          numeric: { value: "72" },
          stimulusTable: { columns: "nope", rows: [] },
          stimulusChart: { chartType: "bar", labels: ["a"], values: ["1"] },
          grid: { rows: [], columns: [], correct: "A1" },
          checklist: "nope",
          tier2: { question: "why?" },
          points: "3",
        },
      ],
    });
    const next = normalizeState({ decks: [deck] } as never);
    const q = next.decks[0].questions[0];
    expect(q.id).toBe("q-multi");
    expect(q.parts).toBeUndefined();
    expect(q.rubric).toBeUndefined();
    expect(q.numeric).toBeUndefined();
    expect(q.stimulusTable).toBeUndefined();
    expect(q.stimulusChart).toBeUndefined();
    expect(q.grid).toBeUndefined();
    expect(q.checklist).toBeUndefined();
    expect(q.tier2).toBeUndefined();
    expect(q.points).toBeUndefined();
  });

  it("keeps well-formed structured fields through repair", () => {
    const deck = goodDeck({ questions: [essayQuestion] });
    const next = normalizeState({ decks: [deck] } as never);
    expect(next.decks[0].questions[0].rubric).toEqual([{ criterion: "Accuracy", points: 5 }]);
  });

  it("strips self-marked types from a persisted quiz config (A4)", () => {
    const next = normalizeState({
      settings: {
        defaultQuizConfig: { types: ["multiple-choice", "essay", "short-response"] },
      },
    } as never);
    expect(next.settings.defaultQuizConfig.types).toEqual(["multiple-choice"]);
  });

  it("restores exam-grade questions an older client pruned (A1)", () => {
    const state = normalizeState({
      decks: [goodDeck({ questions: [essayQuestion] })],
    } as never);
    const serialised = withPreservedExamQuestions(state) as unknown as Record<string, unknown>;
    expect(serialised[PRESERVED_QUESTIONS_KEY]).toHaveLength(1);
    // Simulate the old client: it drops the essay as malformed, keeps
    // the unknown preserved field, and saves the pruned library.
    const pruned = JSON.parse(JSON.stringify(serialised)) as Record<string, unknown>;
    (pruned.decks as { questions: unknown[] }[])[0].questions = [];
    const restored = normalizeState(pruned as never);
    expect(restored.decks[0].questions.map((q) => q.id)).toEqual(["q-essay"]);
    // The preserved field never lives in the in-memory state.
    expect(
      (restored as unknown as Record<string, unknown>)[PRESERVED_QUESTIONS_KEY],
    ).toBeUndefined();
  });

  it("recomputes path progress after restoring a pruned question (round 4)", () => {
    // Stage holds a mastered legacy card and an unmastered computation
    // question. The old client prunes the computation question, so
    // deck normalisation alone would mark the stage complete over the
    // legacy card; restoration must recompute, leaving the restored
    // unanswered question in an incomplete stage.
    const computation = {
      id: "q-comp",
      type: "computation",
      question: "Speed?",
      answer: "72",
      difficulty: "medium",
      numeric: { value: 72, tolerance: 0.5, unit: "km/h" },
    };
    const full = normalizeState({
      decks: [
        goodDeck({
          questions: [
            {
              id: "q1",
              type: "flashcard",
              question: "What is a cell?",
              answer: "The basic unit of life",
              difficulty: "easy",
            },
            computation,
          ],
        }),
      ],
    } as never);
    const path = buildLearningPath(full.decks[0]);
    for (const stage of path.stages) {
      for (const activity of stage.activities) {
        for (const ref of activity.questions) {
          if (ref.questionId === "q1") {
            ref.mastered = true;
            ref.attempts = 1;
            ref.correctAttempts = 1;
          }
        }
      }
    }
    const serialised = withPreservedExamQuestions({
      ...full,
      decks: [{ ...full.decks[0], learningPath: path }],
    }) as unknown as Record<string, unknown>;
    const pruned = JSON.parse(JSON.stringify(serialised)) as Record<string, unknown>;
    const prunedDeck = (pruned.decks as { questions: { id: string }[] }[])[0];
    prunedDeck.questions = prunedDeck.questions.filter((q) => q.id !== "q-comp");
    const restored = normalizeState(pruned as never);
    expect(restored.decks[0].questions.map((q) => q.id)).toContain("q-comp");
    const restoredPath = restored.decks[0].learningPath!;
    expect(restoredPath.totalMasteryPct).toBeLessThan(100);
    expect(restoredPath.stages.some((s) => s.progress.status === "completed")).toBe(false);
  });

  it("restores attempt paper stamps an older client stripped (PR #95)", () => {
    const state = normalizeState({
      exams: [
        {
          id: "e1",
          title: "Bio",
          subject: "Biology",
          color: "#c1282e",
          tags: [],
          instructions: "",
          passingScore: 60,
          sections: [{ id: "s1", title: "A", questions: [] }],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      examAttempts: [
        {
          id: "a1",
          examId: "e1",
          paperFingerprint: "0123456789abcdef0123456789abcdef",
          startedAt: 1,
          submittedAt: 2,
          durationMs: 1,
          items: [],
          score: 1,
          total: 1,
          percentage: 100,
          passed: true,
        },
      ],
    } as never);
    expect(state.examAttempts[0].paperFingerprint).toBe("0123456789abcdef0123456789abcdef");
    const serialised = withPreservedExamQuestions(state) as unknown as Record<string, unknown>;
    expect(serialised.__knowlyPreservedAttemptPaperFingerprints).toEqual([
      { attemptId: "a1", paperFingerprint: "0123456789abcdef0123456789abcdef" },
    ]);
    // Simulate the pre-stamp client: its attempt normaliser drops the
    // stamp, the unknown preserved field rides through its save.
    const stripped = JSON.parse(JSON.stringify(serialised)) as Record<string, unknown>;
    delete (stripped.examAttempts as Record<string, unknown>[])[0].paperFingerprint;
    const restored = normalizeState(stripped as never);
    expect(restored.examAttempts[0].paperFingerprint).toBe("0123456789abcdef0123456789abcdef");
    expect(
      (restored as unknown as Record<string, unknown>).__knowlyPreservedAttemptPaperFingerprints,
    ).toBeUndefined();
  });

  it("does not resurrect preserved questions into a deleted deck (A1)", () => {
    const state = normalizeState({
      decks: [goodDeck({ questions: [essayQuestion] })],
    } as never);
    const serialised = withPreservedExamQuestions(state) as unknown as Record<string, unknown>;
    const pruned = JSON.parse(JSON.stringify(serialised)) as Record<string, unknown>;
    pruned.decks = [];
    const restored = normalizeState(pruned as never);
    expect(restored.decks).toEqual([]);
  });
});

describe("clearCorruptStateVerified (erase fails closed)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects when IndexedDB is unavailable instead of trusting a tombstone", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
      indexedDB: {
        open: () => {
          const request: Record<string, unknown> = { error: new Error("IDB unavailable") };
          queueMicrotask(() => (request.onerror as () => void)?.());
          return request;
        },
      },
    });
    await expect(clearCorruptStateVerified()).rejects.toThrow(/could not be erased/);
  });
});
