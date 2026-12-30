import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearRouteTenState,
  emptyRouteTenState,
  getSharedRouteTenState,
  ROUTE_TEN_CLEARED_EVENT,
  ROUTE_TEN_STORAGE_KEY,
  safeRouteAddress,
  saveRouteTenState,
  setNote,
  subscribeRouteTenState,
  updateRouteTenState,
} from "./store";

class FakeStorage {
  map = new Map<string, string>();
  failSet = false;
  failRemove = false;
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error("quota");
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    if (this.failRemove) throw new Error("blocked");
    this.map.delete(key);
  }
}

let storage: FakeStorage;
let fakeWindow: EventTarget & { localStorage: FakeStorage };

beforeEach(() => {
  storage = new FakeStorage();
  fakeWindow = Object.assign(new EventTarget(), { localStorage: storage });
  vi.stubGlobal("window", fakeWindow);
  // Reset the module-level shared owner between tests.
  clearRouteTenState();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared route-ten state owner", () => {
  it("keeps one snapshot for both mounted bars", () => {
    const seen: string[] = [];
    const unsubA = subscribeRouteTenState(() =>
      seen.push(getSharedRouteTenState().notes["/dashboard"] ?? ""),
    );
    const unsubB = subscribeRouteTenState(() => undefined);
    updateRouteTenState((prev) => setNote(prev, "/dashboard", "hello", "Dashboard", 1));
    expect(seen).toContain("hello");
    expect(getSharedRouteTenState().notes["/dashboard"]).toBe("hello");
    unsubA();
    unsubB();
  });

  it("does not resurrect erased data from a stale snapshot", () => {
    updateRouteTenState((prev) => setNote(prev, "/dashboard", "secret", "Dashboard", 1));
    // Another tab erases; our next write happens before any
    // storage-event notification is processed.
    storage.removeItem(ROUTE_TEN_STORAGE_KEY);
    updateRouteTenState((prev) => ({ ...prev, scroll: { "/dashboard": 500 } }));
    const persisted = JSON.parse(storage.getItem(ROUTE_TEN_STORAGE_KEY) ?? "{}") as {
      notes?: Record<string, string>;
      scroll?: Record<string, number>;
    };
    expect(persisted.notes?.["/dashboard"]).toBeUndefined();
    expect(persisted.scroll?.["/dashboard"]).toBe(500);
  });

  it("syncs on cross-tab storage events and signals erasure", () => {
    updateRouteTenState((prev) => setNote(prev, "/dashboard", "secret", "Dashboard", 1));
    const cleared = vi.fn();
    fakeWindow.addEventListener(ROUTE_TEN_CLEARED_EVENT, cleared);
    const unsub = subscribeRouteTenState(() => undefined);
    const event = new Event("storage") as StorageEvent;
    Object.assign(event, { key: ROUTE_TEN_STORAGE_KEY, newValue: null });
    fakeWindow.dispatchEvent(event);
    expect(getSharedRouteTenState().notes["/dashboard"]).toBeUndefined();
    expect(cleared).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("keeps the storage listener while another subscriber remains", () => {
    const seenA = vi.fn();
    const seenB = vi.fn();
    const unsubA = subscribeRouteTenState(seenA);
    const unsubB = subscribeRouteTenState(seenB);
    // One bar unmounting must not detach cross-tab sync for the other.
    unsubA();
    const event = new Event("storage") as StorageEvent;
    Object.assign(event, {
      key: ROUTE_TEN_STORAGE_KEY,
      newValue: JSON.stringify({ ...emptyRouteTenState(), notes: { "/dashboard": "other tab" } }),
    });
    fakeWindow.dispatchEvent(event);
    expect(seenA).not.toHaveBeenCalled();
    expect(seenB).toHaveBeenCalledTimes(1);
    expect(getSharedRouteTenState().notes["/dashboard"]).toBe("other tab");
    // Last unsubscribe removes the listener.
    unsubB();
    const event2 = new Event("storage") as StorageEvent;
    Object.assign(event2, {
      key: ROUTE_TEN_STORAGE_KEY,
      newValue: JSON.stringify({ ...emptyRouteTenState(), notes: { "/dashboard": "third tab" } }),
    });
    fakeWindow.dispatchEvent(event2);
    expect(seenB).toHaveBeenCalledTimes(1);
    expect(getSharedRouteTenState().notes["/dashboard"]).toBe("other tab");
  });

  it("reports failed persistence instead of confirming a save", () => {
    storage.failSet = true;
    expect(saveRouteTenState(emptyRouteTenState())).toBe(false);
    const result = updateRouteTenState((prev) =>
      setNote(prev, "/dashboard", "kept in memory", "Dashboard", 1),
    );
    expect(result.persisted).toBe(false);
    expect(result.state.notes["/dashboard"]).toBe("kept in memory");
    expect(storage.getItem(ROUTE_TEN_STORAGE_KEY)).toBeNull();
  });
});

describe("clearRouteTenState", () => {
  it("propagates removal failures and leaves state intact", () => {
    updateRouteTenState((prev) => setNote(prev, "/dashboard", "secret", "Dashboard", 1));
    storage.failRemove = true;
    expect(() => clearRouteTenState()).toThrow("blocked");
    expect(storage.getItem(ROUTE_TEN_STORAGE_KEY)).not.toBeNull();
    expect(getSharedRouteTenState().notes["/dashboard"]).toBe("secret");
  });

  it("verifies the key is absent before completing", () => {
    updateRouteTenState((prev) => setNote(prev, "/dashboard", "secret", "Dashboard", 1));
    const original = storage.removeItem.bind(storage);
    storage.removeItem = () => undefined; // silently does nothing
    expect(() => clearRouteTenState()).toThrow(/could not be removed/);
    storage.removeItem = original;
  });
});

describe("safeRouteAddress", () => {
  it("preserves resource-selection params", () => {
    expect(safeRouteAddress("https://knowly.example/chat?room=ABC123")).toBe("/chat?room=ABC123");
    expect(safeRouteAddress("/print?type=deck&id=d1&deckId=d2")).toBe(
      "/print?type=deck&id=d1&deckId=d2",
    );
  });

  it("drops credentials, invites, free text, and the hash", () => {
    expect(
      safeRouteAddress("/chat?room=ABC123&access_token=tok&code=xyz&invite=secret&q=private#frag"),
    ).toBe("/chat?room=ABC123");
    expect(safeRouteAddress("/dashboard")).toBe("/dashboard");
  });
});
