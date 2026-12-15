/**
 * Pure Library / Deck / Study revamp logic (Phase 2+3, 15 Dec 2026):
 * faceted-filter maths (bazza/ui pattern, MIT — reimplemented), the
 * device-local grid/list preference, and progress/ring geometry.
 * No data access — unit-tested in library-study-ui.test.ts. The one
 * hook (useLibraryView) lives here so the component file stays
 * fast-refresh clean.
 */
import { useState } from "react";

/* ------------------------------------------------------------------ */
/* Pure facet / filter logic (unit-tested in library-study-ui.test.ts) */
/* ------------------------------------------------------------------ */

export type Facet = { value: string; count: number };

/**
 * Count facet values across items. Values are trimmed, empties dropped,
 * duplicates within one item count once, and casing variants merge under
 * the first-seen spelling ("Biology" + "biology" = one facet). Sorted by
 * count descending, then alphabetically, so the chip row is stable.
 */
export function buildFacets<T>(items: readonly T[], pick: (item: T) => readonly string[]): Facet[] {
  const byKey = new Map<string, Facet>();
  for (const item of items) {
    const seen = new Set<string>();
    for (const raw of pick(item)) {
      const value = raw.trim();
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const existing = byKey.get(key);
      if (existing) existing.count += 1;
      else byKey.set(key, { value, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** Null selection means "all". Matching is case-insensitive. */
export function facetMatches(selected: string | null, values: readonly string[]): boolean {
  if (selected === null) return true;
  const wanted = selected.trim().toLowerCase();
  return values.some((value) => value.trim().toLowerCase() === wanted);
}

/** Case-insensitive substring search across any of the haystacks. */
export function matchesQuery(query: string, haystacks: readonly string[]): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  return haystacks.some((haystack) => haystack.toLowerCase().includes(term));
}

/**
 * Cap a long facet row, but never hide the selected facet behind the
 * "+N more" fold — the active filter must stay visible and removable.
 */
export function visibleFacets(
  facets: readonly Facet[],
  selected: string | null,
  expanded: boolean,
  limit = 12,
): { shown: Facet[]; hiddenCount: number } {
  if (expanded || facets.length <= limit) return { shown: [...facets], hiddenCount: 0 };
  const shown = facets.slice(0, limit);
  if (selected !== null && !shown.some((f) => f.value.toLowerCase() === selected.toLowerCase())) {
    const selectedFacet = facets.find((f) => f.value.toLowerCase() === selected.toLowerCase());
    if (selectedFacet) shown.push(selectedFacet);
  }
  return { shown, hiddenCount: facets.length - shown.length };
}

/* ------------------------------------------------------------------ */
/* Grid / list view, persisted device-locally                          */
/* ------------------------------------------------------------------ */

export type LibraryView = "grid" | "list";

export function parseLibraryView(raw: string | null | undefined): LibraryView {
  return raw === "list" ? "list" : "grid";
}

type ViewStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): ViewStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Device-local view preference, following the theme-dom.ts pattern:
 * a plain localStorage key outside the app-state blob (never synced,
 * never uploaded), with every access guarded so a throwing storage
 * (sandboxed frame, private mode) degrades to in-memory state.
 */
export function readLibraryView(
  key: string,
  storage: ViewStorage | null = defaultStorage(),
): LibraryView {
  try {
    return parseLibraryView(storage?.getItem(key));
  } catch {
    return "grid";
  }
}

export function writeLibraryView(
  key: string,
  view: LibraryView,
  storage: ViewStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(key, view);
  } catch {
    // Preference simply won't stick on this device; the toggle still works.
  }
}

/* ------------------------------------------------------------------ */
/* Progress maths                                                      */
/* ------------------------------------------------------------------ */

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/** 0–1 fraction for scaleX progress bars; empty sessions read as 0. */
export function progressFraction(index: number, total: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(1, index / total));
}

export function ringGeometry(value: number, size: number, stroke: number) {
  const pct = clampPercent(value);
  const r = Math.max(0, (size - stroke) / 2);
  const circumference = 2 * Math.PI * r;
  return { pct, r, circumference, offset: circumference - (pct / 100) * circumference };
}

export function useLibraryView(key: string): [LibraryView, (view: LibraryView) => void] {
  const [view, setView] = useState<LibraryView>(() => readLibraryView(key));
  const update = (next: LibraryView) => {
    setView(next);
    writeLibraryView(key, next);
  };
  return [view, update];
}
