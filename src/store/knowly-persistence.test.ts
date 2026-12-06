import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canAutosave, loadPersistedState, normalizeState, STORAGE_CORRUPT_KEY } from "./knowly";
import { DECK_COLORS, DEFAULT_STATE, STATE_VERSION } from "@/lib/defaults";
import { getItem, setItem } from "@/lib/storage";

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

const mockedGetItem = vi.mocked(getItem);
const mockedSetItem = vi.mocked(setItem);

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
    pool: [{ id: "q1", type: "flashcard" as const, question: "What is a cell?", answer: "The basic unit of life", difficulty: "easy" as const }],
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
