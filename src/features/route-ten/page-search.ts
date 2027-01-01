/**
 * Find-on-page text assembly for the Route 10x10 panel.
 *
 * Inline markup splits visible phrases across text nodes ("3 of " +
 * "10" + " cards"), so a separator goes at every content boundary
 * and whitespace runs collapse to one space — otherwise the
 * doubled spaces around the inline node stop "of 10 cards" from
 * matching. The query gets the same normalisation. Callers collect
 * the parts (the panel excludes its own tools subtree while
 * collecting); this module only assembles and counts.
 */
export function pageSearchHaystack(parts: readonly string[]): string {
  return parts.join(" ").replace(/\s+/g, " ").trim().toLowerCase();
}

export function countPageSearchMatches(parts: readonly string[], query: string): number {
  const normalizedQuery = query.replace(/\s+/g, " ").trim().toLowerCase();
  if (!normalizedQuery) return 0;
  return pageSearchHaystack(parts).split(normalizedQuery).length - 1;
}
