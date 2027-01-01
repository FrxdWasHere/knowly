import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as storage from "@/lib/storage";
import { DEFAULT_STATE } from "@/lib/defaults";
import {
  clearCloudLocalContent,
  clearRestorePoints,
  exportCloudLocalContent,
  loadRestorePoints,
  MODULE_PRINT_PAGES_PREFIX,
  replaceCloudLocalContent,
  saveRestorePoints,
  subscribeCloudLocalContent,
  type RestorePoint,
} from "./cloud-local-content";

vi.mock("@/lib/storage", () => ({
  keys: vi.fn(),
  getItem: vi.fn(),
  removeItem: vi.fn(),
  setItem: vi.fn(),
}));

const localValues = new Map<string, string>();
const localStorageMock = {
  get length() {
    return localValues.size;
  },
  key: (index: number) => [...localValues.keys()][index] ?? null,
  getItem: (key: string) => localValues.get(key) ?? null,
  setItem: (key: string, value: string) => localValues.set(key, value),
  removeItem: (key: string) => localValues.delete(key),
};

const restorePoint: RestorePoint = {
  id: "restore-1",
  label: "1 decks · 2 cards",
  createdAt: 123,
  deckCount: 1,
  cardCount: 2,
  data: { ...DEFAULT_STATE, decks: [] },
};

// Potato Mode is device-local: restore points are stripped of it on every
// read/write path, so round-trips return this shape, not the fixture.
const { potatoMode: _deviceLocal, ...strippedSettings } = restorePoint.data.settings;
void _deviceLocal;
const strippedRestorePoint = {
  ...restorePoint,
  data: { ...restorePoint.data, settings: strippedSettings },
} as unknown as RestorePoint;

describe("cloud local content", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", localStorageMock);
    localValues.clear();
    vi.mocked(storage.keys).mockResolvedValue([`${MODULE_PRINT_PAGES_PREFIX}module-1`]);
    vi.mocked(storage.getItem).mockResolvedValue(JSON.stringify(["Extra page"]));
    vi.mocked(storage.removeItem).mockResolvedValue(undefined);
    vi.mocked(storage.setItem).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("exports restore points and module print pages as cloud content", async () => {
    localValues.set("studyforge.snapshots.v1", JSON.stringify([restorePoint]));

    await expect(exportCloudLocalContent()).resolves.toEqual({
      restorePoints: [strippedRestorePoint],
      modulePrintPages: { "module-1": ["Extra page"] },
      skippedEntries: 0,
    });
  });

  it("exports module pages saved through the localStorage fallback", async () => {
    vi.mocked(storage.keys).mockResolvedValue([]);
    vi.mocked(storage.getItem).mockResolvedValue(null);
    localValues.set(`${MODULE_PRINT_PAGES_PREFIX}module-2`, JSON.stringify(["Fallback page"]));

    await expect(exportCloudLocalContent()).resolves.toMatchObject({
      modulePrintPages: { "module-2": ["Fallback page"] },
    });
  });

  it("replaces device copies and notifies the sync subscriber", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCloudLocalContent(listener);

    await replaceCloudLocalContent({
      restorePoints: [restorePoint],
      modulePrintPages: { "module-2": ["Cloud page"] },
    });

    expect(localValues.get("studyforge.snapshots.v1")).toBe(JSON.stringify([strippedRestorePoint]));
    expect(storage.removeItem).toHaveBeenCalledWith(`${MODULE_PRINT_PAGES_PREFIX}module-1`);
    expect(storage.setItem).toHaveBeenCalledWith(
      `${MODULE_PRINT_PAGES_PREFIX}module-2`,
      JSON.stringify(["Cloud page"]),
    );
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  // Bug-bash-2 #16: export used to throw on any invalid restore point or
  // print-pages entry, and captureSnapshot runs on every sync operation,
  // so one bad entry bricked sync permanently. Invalid entries are now
  // skipped (and counted) instead of throwing.
  it("skips an invalid restore point instead of throwing", async () => {
    const malformed = { id: "bad", label: "no data field" };
    localValues.set("studyforge.snapshots.v1", JSON.stringify([restorePoint, malformed]));

    const content = await exportCloudLocalContent();

    expect(content.restorePoints).toEqual([strippedRestorePoint]);
    expect(content.skippedEntries).toBe(1);
  });

  it("skips malformed module print pages instead of throwing", async () => {
    vi.mocked(storage.keys).mockResolvedValue([
      `${MODULE_PRINT_PAGES_PREFIX}module-1`,
      `${MODULE_PRINT_PAGES_PREFIX}module-2`,
      `${MODULE_PRINT_PAGES_PREFIX}module-3`,
    ]);
    vi.mocked(storage.getItem).mockImplementation(async (key: string) => {
      if (key.endsWith("module-1")) return JSON.stringify(["Good page"]);
      if (key.endsWith("module-2")) return "{not json";
      return JSON.stringify([1, 2]);
    });

    const content = await exportCloudLocalContent();

    expect(content.modulePrintPages).toEqual({ "module-1": ["Good page"] });
    expect(content.skippedEntries).toBe(2);
  });

  it("returns an empty restore-point list when the stored blob is not JSON", async () => {
    localValues.set("studyforge.snapshots.v1", "{not json");

    const content = await exportCloudLocalContent();

    expect(content.restorePoints).toEqual([]);
    expect(content.skippedEntries).toBe(1);
  });
});

describe("loadRestorePoints — one damaged point", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", localStorageMock);
    localValues.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps valid points when another point has non-object settings", () => {
    const damaged = {
      ...restorePoint,
      id: "restore-damaged",
      data: { ...restorePoint.data, settings: "damaged" },
    };
    localValues.set("studyforge.snapshots.v1", JSON.stringify([restorePoint, damaged]));
    const points = loadRestorePoints();
    expect(points).toHaveLength(2);
    expect(points[0].id).toBe("restore-1");
  });
});

describe("saveRestorePoints — quota failure (item #85)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", localStorageMock);
    localValues.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("saves and returns true when storage works", () => {
    expect(saveRestorePoints([restorePoint])).toBe(true);
    expect(loadRestorePoints()).toHaveLength(1);
  });

  it("returns false instead of throwing when localStorage is full", () => {
    vi.stubGlobal("localStorage", {
      ...localStorageMock,
      setItem: () => {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      },
    });
    expect(saveRestorePoints([restorePoint])).toBe(false);
    // Nothing was saved, but the caller survived to offer the fallback.
    expect(loadRestorePoints()).toHaveLength(0);
  });
});

// P1 data wave: erase-everywhere resurrection via restore points.
// resetAll cleared the live library but left studyforge.snapshots.v1
// (full library copies) and module print pages behind; the next cloud
// capture re-exported them, resurrecting the erased library in the
// cloud copy. Erasing must clear this saved content too.
describe("clearCloudLocalContent (P1 erase resurrection)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", localStorageMock);
    localValues.clear();
    vi.mocked(storage.keys).mockResolvedValue([`${MODULE_PRINT_PAGES_PREFIX}module-1`]);
    vi.mocked(storage.getItem).mockResolvedValue(JSON.stringify(["Extra page"]));
    vi.mocked(storage.removeItem).mockResolvedValue(undefined);
    vi.mocked(storage.setItem).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("clearRestorePoints synchronously empties the restore-point store", () => {
    localValues.set("studyforge.snapshots.v1", JSON.stringify([restorePoint]));
    clearRestorePoints();
    expect(loadRestorePoints()).toEqual([]);
    expect(localValues.has("studyforge.snapshots.v1")).toBe(false);
  });

  it("clearCloudLocalContent leaves nothing for the next cloud capture to re-upload", async () => {
    localValues.set("studyforge.snapshots.v1", JSON.stringify([restorePoint]));
    localValues.set(`${MODULE_PRINT_PAGES_PREFIX}module-1`, JSON.stringify(["Fallback page"]));
    const listener = vi.fn();
    const unsubscribe = subscribeCloudLocalContent(listener);

    await clearCloudLocalContent();

    expect(localValues.has("studyforge.snapshots.v1")).toBe(false);
    expect(localValues.has(`${MODULE_PRINT_PAGES_PREFIX}module-1`)).toBe(false);
    expect(storage.removeItem).toHaveBeenCalledWith(`${MODULE_PRINT_PAGES_PREFIX}module-1`);
    expect(listener).toHaveBeenCalled();
    unsubscribe();

    vi.mocked(storage.keys).mockResolvedValue([]);
    vi.mocked(storage.getItem).mockResolvedValue(null);
    await expect(exportCloudLocalContent()).resolves.toMatchObject({
      restorePoints: [],
      modulePrintPages: {},
    });
  });
});
