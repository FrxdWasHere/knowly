import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAvatar } from "./avatar-store";

/**
 * Erase must fail closed: an unavailable IndexedDB is not an empty
 * store. The display loader/saver suppress storage failures into the
 * localStorage fallback; clearAvatar must propagate them instead of
 * reporting success while the image resurrects on recovery.
 */

function localStorageMock() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

function failingIndexedDb() {
  return {
    open: () => {
      const request: Record<string, unknown> = { error: new Error("IDB unavailable") };
      queueMicrotask(() => (request.onerror as () => void)?.());
      return request;
    },
  };
}

function workingIndexedDb(store: Map<string, string>) {
  const request = (result: unknown) => {
    const req: Record<string, unknown> = { result };
    queueMicrotask(() => (req.onsuccess as () => void)?.());
    return req;
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({
      objectStore: () => ({
        delete: (key: string) => {
          store.delete(key);
          return request(undefined);
        },
        get: (key: string) => request(store.get(key)),
      }),
    }),
    close: () => {},
  };
  return {
    open: () => request(db),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("clearAvatar (erase fails closed)", () => {
  it("rejects when IndexedDB cannot be opened, instead of reading as empty", async () => {
    vi.stubGlobal("window", { indexedDB: failingIndexedDb(), localStorage: localStorageMock() });
    await expect(clearAvatar()).rejects.toThrow();
  });

  it("deletes the IndexedDB image and the fallback copy when storage works", async () => {
    const store = new Map([["avatar", "data:image/png;base64,AAA"]]);
    const local = localStorageMock();
    local.setItem("knowly.avatar.v1", "data:image/png;base64,OLD");
    vi.stubGlobal("window", { indexedDB: workingIndexedDb(store), localStorage: local });
    await clearAvatar();
    expect(store.has("avatar")).toBe(false);
    expect(local.values.has("knowly.avatar.v1")).toBe(false);
  });
});
