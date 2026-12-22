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

// P1 data wave: storage fallback split-brain. IndexedDB and the
// localStorage fallback must never disagree about which copy is current:
// a fallback write is newer than the IndexedDB copy it could not replace,
// a delete must delete everywhere, and keys() must see fallback-only keys.
describe("storage fallback split-brain (P1)", () => {
  let localStorageMock: LocalStorageMock;
  const idbValues = new Map<string, string>();
  let idbDown = false;

  function fakeIndexedDb() {
    return {
      open: () => {
        const request = {
          error: new Error("IndexedDB blocked"),
          result: undefined as unknown,
          onupgradeneeded: null as unknown,
          onsuccess: null as unknown,
          onerror: null as unknown,
        } as unknown as IDBOpenDBRequest & { error: Error };
        queueMicrotask(() => {
          if (idbDown) {
            (request.onerror as unknown as (() => void) | null)?.();
            return;
          }
          const db = {
            objectStoreNames: { contains: () => true },
            close: () => {},
            transaction: () => ({
              objectStore: () => {
                const op = (run: () => unknown) => {
                  const req = {
                    result: undefined as unknown,
                    error: null as unknown,
                    onsuccess: null as unknown,
                    onerror: null as unknown,
                  };
                  queueMicrotask(() => {
                    req.result = run();
                    (req.onsuccess as unknown as (() => void) | null)?.();
                  });
                  return req;
                };
                return {
                  get: (key: string) => op(() => idbValues.get(key)),
                  put: (value: string, key: string) => op(() => idbValues.set(key, value)),
                  delete: (key: string) => op(() => idbValues.delete(key)),
                  clear: () => op(() => idbValues.clear()),
                  getAllKeys: () => op(() => [...idbValues.keys()]),
                };
              },
            }),
          };
          (request as { result: unknown }).result = db;
          (request.onsuccess as unknown as (() => void) | null)?.();
        });
        return request;
      },
    };
  }

  beforeEach(() => {
    localStorageMock = makeLocalStorageMock();
    idbValues.clear();
    idbDown = false;
    vi.stubGlobal("window", { indexedDB: fakeIndexedDb(), localStorage: localStorageMock });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("a fallback write wins over the stale IndexedDB copy once IndexedDB recovers", async () => {
    const { getItem, setItem: set } = await import("./storage");
    await set("k", "old");
    idbDown = true;
    await set("k", "newer-fallback");
    idbDown = false;
    await expect(getItem("k")).resolves.toBe("newer-fallback");
    // Healed: the fallback copy is promoted, so it stays authoritative.
    await expect(getItem("k")).resolves.toBe("newer-fallback");
  });

  it("reads a fallback-only value when IndexedDB has no copy", async () => {
    const { getItem } = await import("./storage");
    localStorageMock.values.set("only-local", "v");
    await expect(getItem("only-local")).resolves.toBe("v");
  });

  it("removeItem deletes the fallback shadow too, so nothing resurrects", async () => {
    const { getItem, removeItem, setItem: set } = await import("./storage");
    idbDown = true;
    await set("k", "fallback");
    idbDown = false;
    await removeItem("k");
    await expect(getItem("k")).resolves.toBeNull();
    idbDown = true;
    await expect(getItem("k")).resolves.toBeNull();
  });

  it("a successful IndexedDB write drops the stale fallback shadow", async () => {
    const { getItem, setItem: set } = await import("./storage");
    localStorageMock.values.set("k", "stale-shadow");
    await set("k", "current");
    idbDown = true;
    // Unavailable is honest; silently serving the stale shadow is not.
    await expect(getItem("k")).resolves.toBeNull();
  });

  it("keys() unions IndexedDB and fallback-only keys", async () => {
    const { keys, setItem: set } = await import("./storage");
    await set("in-idb", "1");
    idbDown = true;
    await set("in-fallback", "2");
    idbDown = false;
    const all = await keys();
    expect(all).toContain("in-idb");
    expect(all).toContain("in-fallback");
  });

  it("clear() removes both stores but preserves unrelated localStorage keys", async () => {
    const { clear, getItem, setItem: set } = await import("./storage");
    await set("in-idb", "1");
    idbDown = true;
    await set("in-fallback", "2");
    idbDown = false;
    localStorageMock.values.set("knowly.potato-mode.v1", "1");
    await clear();
    await expect(getItem("in-idb")).resolves.toBeNull();
    await expect(getItem("in-fallback")).resolves.toBeNull();
    expect(localStorageMock.values.get("knowly.potato-mode.v1")).toBe("1");
  });
});
