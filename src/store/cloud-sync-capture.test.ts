import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Data/Sync P0 regressions:
 * - capture fails closed on an incomplete snapshot (damaged saved
 *   content / unavailable notebooks) instead of CAS-pushing emptiness
 *   over the cloud copy;
 * - push retry backoff is capped exponential;
 * - the sync mutex serialises operations (single-flight) and a
 *   rejection never wedges the queue;
 * - erase-everywhere's recovery-backup clear removes every account's
 *   backups and verifies none remain;
 * - Potato Mode is stripped from stashed/downloaded snapshots.
 */

vi.mock("@/store/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("@/store/knowly", () => ({
  useKnowly: vi.fn(),
  withPreservedExamQuestions: (state: unknown) => state,
  withoutDeviceLocalSettings: (state: { settings: Record<string, unknown> }) => {
    const { potatoMode: _deviceLocal, ...settings } = state.settings;
    void _deviceLocal;
    return { ...state, settings };
  },
}));
vi.mock("@/lib/cloud-app-state", () => ({
  createCloudAppState: vi.fn(),
  describeSnapshotSize: vi.fn(() => "0 B"),
  loadCloudAppState: vi.fn(),
  MAX_CLOUD_SNAPSHOT_BYTES: 10 * 1024 * 1024,
  overwriteCloudAppState: vi.fn(),
  replaceCloudAppState: vi.fn(),
  snapshotByteSize: vi.fn(() => 0),
}));
vi.mock("@/lib/notes/db", () => ({
  exportAllNotes: vi.fn(async () => ({ notebooks: [], pages: [] })),
  replaceAllNotes: vi.fn(),
  subscribeNotesChanges: vi.fn(() => () => {}),
}));
vi.mock("@/lib/cloud-local-content", async (importOriginal) => {
  // The real shared sanitizer: stripSnapshotDeviceSettings and
  // captureSnapshot must route restore points through it, malformed
  // settings included, so the tests exercise the genuine guard.
  const actual = await importOriginal<typeof import("@/lib/cloud-local-content")>();
  return {
    exportCloudLocalContent: vi.fn(async () => ({
      restorePoints: [],
      modulePrintPages: {},
      skippedEntries: 0,
    })),
    isValidCloudLocalContent: vi.fn(() => true),
    replaceCloudLocalContent: vi.fn(),
    stripRestorePointDeviceSettings: actual.stripRestorePointDeviceSettings,
    subscribeCloudLocalContent: vi.fn(() => () => {}),
  };
});
vi.mock("@/lib/avatar-store", () => ({ saveAvatar: vi.fn() }));

const storageValues = new Map<string, string>();
vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(async (key: string) => storageValues.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => {
    storageValues.set(key, value);
  }),
  removeItem: vi.fn(async (key: string) => {
    storageValues.delete(key);
  }),
  keys: vi.fn(async () => [...storageValues.keys()]),
}));

import {
  captureSnapshot,
  clearAllRecoveryBackups,
  createSyncMutex,
  saveRecoveryBackup,
  stripSnapshotDeviceSettings,
  syncRetryDelayMs,
} from "./cloud-sync";
import { exportAllNotes } from "@/lib/notes/db";
import { exportCloudLocalContent } from "@/lib/cloud-local-content";
import type { AppState } from "@/lib/types";
import type { CloudSnapshot } from "@/lib/cloud-app-state";

const state = {
  decks: [],
  settings: { potatoMode: true, displayName: "Fred" },
} as unknown as AppState;

describe("captureSnapshot fail-closed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exportAllNotes).mockResolvedValue({ notebooks: [], pages: [] });
    vi.mocked(exportCloudLocalContent).mockResolvedValue({
      restorePoints: [],
      modulePrintPages: {},
      skippedEntries: 0,
    });
  });

  it("captures a complete snapshot with Potato Mode stripped", async () => {
    const snapshot = await captureSnapshot(state);
    expect(JSON.stringify(snapshot)).not.toContain("potatoMode");
    expect(snapshot.notes).toEqual({ notebooks: [], pages: [] });
  });

  it("aborts when saved content was skipped as damaged", async () => {
    vi.mocked(exportCloudLocalContent).mockResolvedValue({
      restorePoints: [],
      modulePrintPages: {},
      skippedEntries: 2,
    });
    await expect(captureSnapshot(state)).rejects.toThrow(/Sync paused/);
  });

  it("aborts when the notebooks database is unavailable", async () => {
    vi.mocked(exportAllNotes).mockRejectedValue(new Error("notes unavailable"));
    await expect(captureSnapshot(state)).rejects.toThrow(/notes unavailable/);
  });
});

describe("syncRetryDelayMs", () => {
  it("backs off exponentially and caps at five minutes", () => {
    expect(syncRetryDelayMs(0)).toBe(5_000);
    expect(syncRetryDelayMs(1)).toBe(10_000);
    expect(syncRetryDelayMs(2)).toBe(20_000);
    expect(syncRetryDelayMs(20)).toBe(300_000);
    expect(syncRetryDelayMs(0, 500)).toBe(5_500);
  });
});

describe("createSyncMutex (single-flight)", () => {
  it("runs operations one at a time in arrival order", async () => {
    const runExclusive = createSyncMutex();
    const order: string[] = [];
    let releaseFirst: () => void = () => {};
    const first = runExclusive(async () => {
      order.push("first-start");
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      order.push("first-end");
    });
    const second = runExclusive(async () => {
      order.push("second");
    });
    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });

  it("a rejected operation does not wedge the queue", async () => {
    const runExclusive = createSyncMutex();
    await expect(
      runExclusive(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await expect(runExclusive(async () => "ok")).resolves.toBe("ok");
  });
});

describe("clearAllRecoveryBackups (erase-everywhere)", () => {
  beforeEach(() => {
    storageValues.clear();
  });

  it("removes every account's backups and leaves other keys alone", async () => {
    storageValues.set("knowly.cloud-sync.pre-download.v1.user-1.111", "{}");
    storageValues.set("knowly.cloud-sync.pre-download.v1.user-2.222", "{}");
    storageValues.set("knowly.cloud-sync.local-snapshot.v1.user-1", "{}");
    await clearAllRecoveryBackups();
    expect([...storageValues.keys()]).toEqual(["knowly.cloud-sync.local-snapshot.v1.user-1"]);
  });

  it("rejects when IndexedDB cannot be inspected, instead of confirming erasure blind", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        get length() {
          return values.size;
        },
        key: (index: number) => [...values.keys()][index] ?? null,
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
    try {
      await expect(clearAllRecoveryBackups()).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("stripSnapshotDeviceSettings", () => {
  it("strips potatoMode from state and restore points", () => {
    const snapshot = {
      decks: [],
      settings: { potatoMode: true },
      restorePoints: [{ id: "rp", data: { decks: [], settings: { potatoMode: false } } }],
      modulePrintPages: {},
      notes: { notebooks: [], pages: [] },
    } as unknown as CloudSnapshot;
    expect(JSON.stringify(stripSnapshotDeviceSettings(snapshot))).not.toContain("potatoMode");
  });

  it("survives malformed restore-point settings via the shared sanitizer", () => {
    // The old inline `"potatoMode" in point.data.settings` threw a
    // TypeError on non-object settings, taking the recovery backup /
    // cloud-backup download down with it. The shared
    // stripRestorePointDeviceSettings guards the shape instead.
    const snapshot = {
      decks: [],
      settings: { potatoMode: true, displayName: "Fred" },
      restorePoints: [
        { id: "string-settings", data: { decks: [], settings: "damaged" } },
        { id: "number-settings", data: { decks: [], settings: 42 } },
        { id: "array-settings", data: { decks: [], settings: ["potatoMode"] } },
        { id: "no-data", data: null },
        null,
        { id: "good", data: { decks: [], settings: { potatoMode: true, theme: "dark" } } },
      ],
      modulePrintPages: {},
      notes: { notebooks: [], pages: [] },
    } as unknown as CloudSnapshot;
    const stripped = stripSnapshotDeviceSettings(snapshot);
    const points = stripped.restorePoints as unknown as Array<{
      id?: string;
      data?: { settings?: unknown } | null;
    } | null>;
    // The valid point is sanitized, everything else preserved as-is.
    expect(points[5]?.data?.settings).toEqual({ theme: "dark" });
    expect(points[0]?.data?.settings).toBe("damaged");
    expect(points[4]).toBeNull();
    expect(JSON.stringify(stripped.settings)).not.toContain("potatoMode");
  });

  it("recovery backups use the same sanitizer and survive malformed points", async () => {
    storageValues.clear();
    const snapshot = {
      decks: [],
      settings: { potatoMode: true },
      restorePoints: [
        { id: "damaged", data: { decks: [], settings: "damaged" } },
        { id: "good", data: { decks: [], settings: { potatoMode: false, theme: "light" } } },
      ],
      modulePrintPages: {},
      notes: { notebooks: [], pages: [] },
    } as unknown as CloudSnapshot;
    await saveRecoveryBackup("user-1", snapshot);
    const saved = [...storageValues.values()];
    expect(saved).toHaveLength(1);
    expect(saved[0]).not.toContain("potatoMode");
    expect(saved[0]).toContain("damaged");
  });
});
