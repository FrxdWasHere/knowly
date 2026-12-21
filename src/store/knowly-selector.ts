/**
 * Selector store for the Knowly app state (Wave D perf/architecture).
 *
 * The monolith context re-rendered every consumer on every state
 * change: 97 of 102 `useKnowly()` call sites destructure `state`, and
 * the context value identity changed whenever any slice did. This
 * tiny external store mirrors the provider's state so components can
 * subscribe to one slice via `useKnowlySelector` (useSyncExternalStore)
 * and re-render only when that slice's identity changes. The provider
 * publishes each committed state here; subscribers are notified only
 * when the snapshot identity actually changed.
 *
 * Pure and framework-free so the notify/bail semantics are unit
 * testable in the node-env suite (no DOM renderer in this repo).
 */

export type KnowlySelectorStore<T> = {
  getSnapshot: () => T;
  subscribe: (listener: () => void) => () => void;
  /** Publish a committed snapshot; no-op when identity is unchanged. */
  publish: (next: T) => void;
};

export function createKnowlySelectorStore<T>(initial: T): KnowlySelectorStore<T> {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (next) => {
      if (Object.is(next, snapshot)) return;
      snapshot = next;
      // Copy first: a listener may unsubscribe while being notified.
      for (const listener of [...listeners]) listener();
    },
  };
}

/**
 * Memoised selector application for useSyncExternalStore's
 * getSnapshot: React requires the returned value to be referentially
 * stable while the underlying snapshot is unchanged, or it loops.
 * The cache is keyed on snapshot identity, so a selector that builds
 * a fresh object per call still returns one stable reference per
 * state version. When the snapshot changes, the previous selection
 * is returned if `isEqual` says it is equivalent, which is what lets
 * a subscriber skip re-rendering for unrelated state changes.
 */
export function createSelectionCache<T, S>(
  selector: (snapshot: T) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): (snapshot: T) => S {
  let hasValue = false;
  let lastSnapshot: T;
  let lastSelection: S;
  return (snapshot) => {
    if (hasValue && Object.is(snapshot, lastSnapshot)) return lastSelection;
    const next = selector(snapshot);
    if (hasValue && isEqual(lastSelection, next)) {
      lastSnapshot = snapshot;
      return lastSelection;
    }
    hasValue = true;
    lastSnapshot = snapshot;
    lastSelection = next;
    return next;
  };
}

/** Shallow equality for selectors returning a small flat object/array. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const aKeys = Object.keys(a as Record<string, unknown>);
  const bKeys = Object.keys(b as Record<string, unknown>);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(b, key) &&
      Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}
