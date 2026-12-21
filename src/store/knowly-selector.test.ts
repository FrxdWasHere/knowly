/**
 * Selector store tests (Wave D perf/architecture): these pin the
 * semantics useKnowlySelector relies on to cut re-renders — notify
 * only on snapshot identity change, referentially stable selections
 * per state version, and previous-selection reuse when a slice is
 * unchanged across an unrelated state update.
 */
import { describe, expect, it, vi } from "vitest";
import { createKnowlySelectorStore, createSelectionCache, shallowEqual } from "./knowly-selector";

type FakeState = { settings: { density: string }; decks: string[] };

describe("createKnowlySelectorStore", () => {
  it("notifies subscribers only when the snapshot identity changes", () => {
    const initial: FakeState = { settings: { density: "compact" }, decks: [] };
    const store = createKnowlySelectorStore(initial);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.publish(initial);
    expect(listener).not.toHaveBeenCalled();

    const next = { ...initial, decks: ["a"] };
    store.publish(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(next);

    unsubscribe();
    store.publish({ ...next, decks: ["a", "b"] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("survives a listener unsubscribing during notification", () => {
    const store = createKnowlySelectorStore(0);
    const second = vi.fn();
    const unsubFirst = store.subscribe(() => unsubFirst());
    store.subscribe(second);
    store.publish(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("createSelectionCache", () => {
  it("returns a stable reference per snapshot, even for object selectors", () => {
    const select = createSelectionCache((s: FakeState) => ({ density: s.settings.density }));
    const state: FakeState = { settings: { density: "compact" }, decks: [] };
    expect(select(state)).toBe(select(state));
  });

  it("reuses the previous selection when the slice is unchanged", () => {
    const select = createSelectionCache((s: FakeState) => s.settings);
    const settings = { density: "compact" };
    const before: FakeState = { settings, decks: [] };
    const afterDecksChange: FakeState = { settings, decks: ["new"] };
    // Same settings identity => same selection => subscriber bails.
    expect(select(afterDecksChange)).toBe(select(before));

    const afterSettingsChange: FakeState = {
      settings: { density: "spacious" },
      decks: ["new"],
    };
    expect(select(afterSettingsChange)).not.toBe(select(before));
  });

  it("shallowEqual lets flat-object selectors bail on unrelated changes", () => {
    const select = createSelectionCache(
      (s: FakeState) => ({ density: s.settings.density, deckCount: s.decks.length }),
      shallowEqual,
    );
    const before: FakeState = { settings: { density: "compact" }, decks: ["a"] };
    const unrelated: FakeState = { settings: { density: "compact" }, decks: ["b"] };
    expect(select(unrelated)).toBe(select(before));
    const related: FakeState = { settings: { density: "compact" }, decks: ["a", "b"] };
    expect(select(related)).not.toBe(select(before));
  });
});

describe("shallowEqual", () => {
  it("handles primitives, null and key mismatches", () => {
    expect(shallowEqual(1, 1)).toBe(true);
    expect(shallowEqual(null, {})).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual({ a: 1 }, { b: 1 })).toBe(false);
    expect(shallowEqual([1, 2], [1, 2])).toBe(true);
  });
});
