import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as storage from "./storage";
import { deleteStoredCopy, listKnownAccounts, listStoredCopies } from "./account-devices";

/**
 * The storage lib reads `window.localStorage` when IndexedDB is
 * missing (node env), while account-devices reads bare `localStorage`
 * for the last-seen keys — so the fake has to live on both.
 */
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

const SNAPSHOT = JSON.stringify({
  decks: [{ id: "d1" }, { id: "d2" }],
  courses: [{ id: "c1" }],
  history: [{}, {}, {}],
});

describe("listStoredCopies", () => {
  it("lists the local snapshot and recovery backups with sizes", async () => {
    await storage.setItem("knowly.cloud-sync.local-snapshot.v1.user-1", SNAPSHOT);
    await storage.setItem(
      "knowly.cloud-sync.pre-download.v1.user-1.1700000000000",
      JSON.stringify({ decks: [{ id: "d1" }], courses: [], history: [] }),
    );
    const copies = await listStoredCopies("user-1");
    expect(copies).toHaveLength(2);
    const snapshot = copies.find((c) => c.kind === "local-snapshot");
    expect(snapshot?.deckCount).toBe(2);
    expect(snapshot?.courseCount).toBe(1);
    expect(snapshot?.sessionCount).toBe(3);
    expect(snapshot?.sizeBytes).toBeGreaterThan(0);
    const backup = copies.find((c) => c.kind === "recovery-backup");
    expect(backup?.deckCount).toBe(1);
    expect(backup?.createdAt).toBe(1700000000000);
  });

  it("returns nothing for an account with no stored copies", async () => {
    expect(await listStoredCopies("nobody")).toEqual([]);
  });
});

describe("deleteStoredCopy", () => {
  it("removes the copy so it no longer lists", async () => {
    await storage.setItem("knowly.cloud-sync.local-snapshot.v1.user-1", SNAPSHOT);
    expect(await listStoredCopies("user-1")).toHaveLength(1);
    await deleteStoredCopy("knowly.cloud-sync.local-snapshot.v1.user-1");
    expect(await listStoredCopies("user-1")).toHaveLength(0);
  });
});

describe("listKnownAccounts", () => {
  it("lists accounts from last-seen keys and marks the active one", () => {
    localStorage.setItem("knowly.cloud-sync.last-seen.v1.user-1", "2026-12-06T00:00:00Z");
    localStorage.setItem("knowly.cloud-sync.last-seen.v1.user-2", "2026-12-01T00:00:00Z");
    localStorage.setItem("knowly.cloud-sync.active-user.v1", "user-2");
    const accounts = listKnownAccounts();
    expect(accounts).toHaveLength(2);
    expect(accounts.find((a) => a.userId === "user-1")?.isActive).toBe(false);
    expect(accounts.find((a) => a.userId === "user-2")?.isActive).toBe(true);
    expect(accounts.find((a) => a.userId === "user-1")?.lastSeenAt).toBe("2026-12-06T00:00:00Z");
  });
});
