import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as storage from "./storage";
import { getStorageBreakdown } from "./storage-usage";
import { listStoredCopies, pruneStoredCopies } from "./account-devices";

/** Same dual fake as account-devices.test.ts: storage reads window.localStorage. */
function installWindowStorage() {
  const store = new Map<string, string>();
  const fake = {
    get length() {
      return store.size;
    },
    key(index: number): string | null {
      return [...store.keys()][index] ?? null;
    },
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  };
  const prevLocal = (globalThis as Record<string, unknown>).localStorage;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).localStorage = fake;
  (globalThis as Record<string, unknown>).window = { localStorage: fake };
  return () => {
    if (prevLocal === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevLocal;
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  };
}

let cleanup: () => void;
beforeEach(() => {
  cleanup = installWindowStorage();
});
afterEach(() => cleanup());

describe("getStorageBreakdown", () => {
  it("attributes the state blob, snapshots and recovery backups to their buckets", async () => {
    const state = JSON.stringify({ decks: [{ id: "d1" }] });
    await storage.setItem("studyforge.state.v1", state);
    await storage.setItem(
      "knowly.cloud-sync.local-snapshot.v1.user-1",
      JSON.stringify({ decks: [] }),
    );
    await storage.setItem(
      "knowly.cloud-sync.pre-download.v1.user-1.1700000000000",
      JSON.stringify({ decks: [{ id: "d1" }] }),
    );
    const breakdown = await getStorageBreakdown();
    expect(breakdown.stateBytes).toBe(state.length);
    expect(breakdown.snapshotBytes).toBe(JSON.stringify({ decks: [] }).length);
    expect(breakdown.recoveryBackupBytes).toBe(JSON.stringify({ decks: [{ id: "d1" }] }).length);
    expect(breakdown.notebooksBytes).toBeGreaterThanOrEqual(0);
    // Rows add up to the total.
    const known =
      breakdown.stateBytes +
      breakdown.notebooksBytes +
      breakdown.avatarBytes +
      breakdown.wallpaperBytes +
      breakdown.snapshotBytes +
      breakdown.recoveryBackupBytes;
    expect(breakdown.totalBytes).toBe(known + breakdown.otherBytes);
  });
});

describe("pruneStoredCopies", () => {
  it("prunes old recovery backups and abandoned snapshots, never the current account", async () => {
    // Current account: 3 recovery backups (keep 2) + snapshot.
    for (const ts of [1700000000000, 1700000001000, 1700000002000]) {
      await storage.setItem(
        `knowly.cloud-sync.pre-download.v1.user-1.${ts}`,
        JSON.stringify({ decks: [], courses: [], history: [] }),
      );
    }
    await storage.setItem(
      "knowly.cloud-sync.local-snapshot.v1.user-1",
      JSON.stringify({ decks: [] }),
    );
    // Abandoned account: snapshot, no last-seen key anywhere.
    await storage.setItem(
      "knowly.cloud-sync.local-snapshot.v1.user-2",
      JSON.stringify({ decks: [] }),
    );
    // Seen account: snapshot + last-seen key — kept.
    await storage.setItem(
      "knowly.cloud-sync.local-snapshot.v1.user-3",
      JSON.stringify({ decks: [] }),
    );
    localStorage.setItem("knowly.cloud-sync.last-seen.v1.user-3", "2026-12-01T00:00:00Z");

    const removed = await pruneStoredCopies("user-1");
    expect(removed).toBe(2); // 1 old backup + 1 abandoned snapshot
    expect(
      (await listStoredCopies("user-1")).filter((c) => c.kind === "recovery-backup"),
    ).toHaveLength(2);
    expect(await listStoredCopies("user-1")).toHaveLength(3); // 2 backups + snapshot
    expect(await listStoredCopies("user-2")).toHaveLength(0);
    expect(await listStoredCopies("user-3")).toHaveLength(1);
  });
});
