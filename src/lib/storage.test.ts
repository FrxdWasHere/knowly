import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setItem } from "./storage";

// Bug-bash-2 #17: setItem used to swallow every failure (warn + normal
// return), so the autosave's "Couldn't save your work" toast could never
// fire. It must reject when the write did not land anywhere.

type LocalStorageMock = {
  values: Map<string, string>;
  throwOnSet: boolean;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
  readonly length: number;
};

function makeLocalStorageMock(): LocalStorageMock {
  const values = new Map<string, string>();
  const mock: LocalStorageMock = {
    values,
    throwOnSet: false,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (mock.throwOnSet) throw new Error("QuotaExceededError");
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    get length() {
      return values.size;
    },
  };
  return mock;
}

function failingIndexedDb() {
  return {
    open: () => {
      const request = {
        error: new Error("IndexedDB blocked"),
        onupgradeneeded: null as unknown,
        onsuccess: null as unknown,
        onerror: null as unknown,
      } as unknown as IDBOpenDBRequest & { error: Error };
      queueMicrotask(() => {
        (request.onerror as unknown as (() => void) | null)?.();
      });
      return request;
    },
  };
}

describe("storage.setItem (bug-bash-2 #17)", () => {
  let localStorageMock: LocalStorageMock;

  beforeEach(() => {
    localStorageMock = makeLocalStorageMock();
    vi.stubGlobal("window", { localStorage: localStorageMock });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves when the localStorage write lands", async () => {
    await expect(setItem("key-1", "value-1")).resolves.toBeUndefined();
    expect(localStorageMock.values.get("key-1")).toBe("value-1");
  });

  it("rejects when localStorage throws (quota / private mode)", async () => {
    localStorageMock.throwOnSet = true;
    await expect(setItem("key-1", "value-1")).rejects.toThrow();
    expect(localStorageMock.values.has("key-1")).toBe(false);
  });

  it("rejects when IndexedDB fails and the localStorage fallback also fails", async () => {
    localStorageMock.throwOnSet = true;
    vi.stubGlobal("window", {
      indexedDB: failingIndexedDb(),
      localStorage: localStorageMock,
    });
    await expect(setItem("key-1", "value-1")).rejects.toThrow();
  });

  it("resolves via the localStorage fallback when IndexedDB fails but the fallback lands", async () => {
    vi.stubGlobal("window", {
      indexedDB: failingIndexedDb(),
      localStorage: localStorageMock,
    });
    await expect(setItem("key-1", "value-1")).resolves.toBeUndefined();
    expect(localStorageMock.values.get("key-1")).toBe("value-1");
  });
});
