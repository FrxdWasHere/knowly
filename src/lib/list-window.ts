/**
 * Bounded list rendering (Wave D perf): long library lists render a
 * capped window plus an explicit "show more" step instead of
 * thousands of DOM buttons (the tags route rendered 1,679 buttons in
 * demo data). Capping — rather than scroll virtualization — keeps
 * every rendered row a real, focusable, screen-reader-visible element
 * in document order, works identically with reduced motion and
 * Potato Mode, and needs no scroll container measurement.
 */

export const LIST_WINDOW_PAGE = 100;

/** Items visible for a given number of "show more" expansions. */
export function windowedItems<T>(items: readonly T[], expansions: number): T[] {
  const limit = LIST_WINDOW_PAGE * (Math.max(0, expansions) + 1);
  return items.length <= limit ? [...items] : items.slice(0, limit);
}

/** True when a "show more" control should be offered. */
export function hasMoreItems(total: number, expansions: number): boolean {
  return total > LIST_WINDOW_PAGE * (Math.max(0, expansions) + 1);
}

/** How many more items the next expansion would reveal. */
export function nextWindowCount(total: number, expansions: number): number {
  const shown = LIST_WINDOW_PAGE * (Math.max(0, expansions) + 1);
  return Math.max(0, Math.min(LIST_WINDOW_PAGE, total - shown));
}
