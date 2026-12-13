/**
 * Print persistence round-trips (Dec 2026 audit follow-up to PR #68).
 *
 * Course print options and module print typed extra pages used to load
 * synchronously from localStorage but save only to IndexedDB, so both
 * reset on reload — and module pages were then deleted by the
 * mount-time persist. These tests pin the localStorage mirror on save
 * and the one-time IndexedDB hydration rescue. The component-level
 * persist gate (no persist until hydration settles for the key) is
 * exercised here through the same helpers the component calls, since
 * the suite has no DOM renderer to run effects.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as storage from "@/lib/storage";
import { STORAGE_KEY_COURSE_PRINT, defaultCoursePrintOptions } from "@/lib/print-options";
import { loadCoursePrintOptionsSync, saveCoursePrintOptions } from "./course-print-studio";
import {
  adoptHydratedExtraPages,
  loadModuleExtraPagesForHydration,
  loadModuleExtraPagesSync,
  persistModuleExtraPages,
} from "./module-paper";

vi.mock("@/lib/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage")>();
  return {
    ...actual,
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    keys: vi.fn(),
  };
});

/** Stands in for IndexedDB, behind the @/lib/storage mock. */
const idbValues = new Map<string, string>();
/** Stands in for window.localStorage. */
const localValues = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => localValues.get(key) ?? null,
  setItem: (key: string, value: string) => {
    localValues.set(key, value);
  },
  removeItem: (key: string) => {
    localValues.delete(key);
  },
  clear: () => localValues.clear(),
};

const PAGES_KEY = "knowly.module-print-pages.v1.module-1";

describe("print persistence", () => {
  beforeEach(() => {
    idbValues.clear();
    localValues.clear();
    vi.stubGlobal("window", { localStorage: localStorageMock });
    vi.mocked(storage.getItem).mockImplementation(async (key) => idbValues.get(key) ?? null);
    vi.mocked(storage.setItem).mockImplementation(async (key, value) => {
      idbValues.set(key, value);
    });
    vi.mocked(storage.removeItem).mockImplementation(async (key) => {
      idbValues.delete(key);
    });
    vi.mocked(storage.keys).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("course print options survive a save → reload round-trip", async () => {
    expect(loadCoursePrintOptionsSync().paper).toBe(defaultCoursePrintOptions.paper);

    saveCoursePrintOptions({
      ...defaultCoursePrintOptions,
      paper: "a3",
      orientation: "landscape",
      includeCover: false,
    });

    // The sync load on the next mount reads the localStorage mirror.
    const loaded = loadCoursePrintOptionsSync();
    expect(loaded.paper).toBe("a3");
    expect(loaded.orientation).toBe("landscape");
    expect(loaded.includeCover).toBe(false);

    // The IndexedDB copy is written too, matching the mirror.
    await vi.waitFor(() =>
      expect(idbValues.get(STORAGE_KEY_COURSE_PRINT)).toContain('"paper":"a3"'),
    );
    expect(localValues.get(STORAGE_KEY_COURSE_PRINT)).toBe(
      idbValues.get(STORAGE_KEY_COURSE_PRINT),
    );
  });

  it("a typed module extra page survives reload, and clearing removes both copies", async () => {
    await persistModuleExtraPages(PAGES_KEY, ["Typed page", "Second page"]);

    // Reload: the sync load sees the page again.
    expect(loadModuleExtraPagesSync(PAGES_KEY)).toEqual(["Typed page", "Second page"]);
    expect(idbValues.get(PAGES_KEY)).toBe(JSON.stringify(["Typed page", "Second page"]));
    expect(localValues.get(PAGES_KEY)).toBe(JSON.stringify(["Typed page", "Second page"]));

    await persistModuleExtraPages(PAGES_KEY, [""]);
    expect(loadModuleExtraPagesSync(PAGES_KEY)).toEqual([""]);
    expect(idbValues.has(PAGES_KEY)).toBe(false);
    expect(localValues.has(PAGES_KEY)).toBe(false);
  });

  it("a blank mount does not delete a stored page before hydration rescues it", async () => {
    // Page typed before the mirror existed: IndexedDB only.
    idbValues.set(PAGES_KEY, JSON.stringify(["Stored typed page"]));

    // Mount: the sync load comes back blank…
    expect(loadModuleExtraPagesSync(PAGES_KEY)).toEqual([""]);

    // …and hydration reads the stored copy without deleting anything.
    const rescued = await loadModuleExtraPagesForHydration(PAGES_KEY);
    expect(rescued).toEqual(["Stored typed page"]);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(idbValues.get(PAGES_KEY)).toBe(JSON.stringify(["Stored typed page"]));

    // Adopting and persisting after hydration mirrors it to
    // localStorage, so the next mount loads it synchronously.
    const adopted = adoptHydratedExtraPages([""], rescued ?? [""]);
    await persistModuleExtraPages(PAGES_KEY, adopted);
    expect(loadModuleExtraPagesSync(PAGES_KEY)).toEqual(["Stored typed page"]);

    // Text typed while hydration was in flight wins over the rescue.
    expect(adoptHydratedExtraPages(["Mine"], ["Stored typed page"])).toEqual(["Mine"]);

    // Nothing to rescue when the sync load already has content, or
    // when IndexedDB is blank too.
    await expect(loadModuleExtraPagesForHydration(PAGES_KEY)).resolves.toBeNull();
    await expect(
      loadModuleExtraPagesForHydration("knowly.module-print-pages.v1.other"),
    ).resolves.toBeNull();
  });
});
