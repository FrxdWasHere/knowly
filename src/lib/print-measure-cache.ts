/**
 * Print pagination without double rendering (report item 150).
 *
 * Print previews render every unit twice and re-measure everything on
 * every option change: dragging the density slider on a long course
 * re-measures every unit for every intermediate value. Two fixes:
 *
 * 1. A height cache keyed by unit id + content hash + the measure
 *    parameters (width, font size, line height, family). Revisiting an
 *    option set measured before is a cache hit — no DOM read at all —
 *    and only units whose content actually changed are re-measured.
 * 2. Oversized markdown units are split at paragraph boundaries before
 *    measuring, so the hidden measure pane only measures what changed:
 *    editing one paragraph re-measures that paragraph, not the whole
 *    lesson block. Code fences are never split (a fence split across
 *    two units would render as two broken code blocks).
 *
 * Pure functions + a small cache class, so all of it is unit-testable
 * without a DOM.
 */

/** Short, stable hash of a unit's content for cache keys. */
export function hashContent(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export interface MeasureParams {
  measureWidth: number;
  fontPx: number;
  lineHeight: number;
  fontFamily: string;
}

/** Everything that decides a unit's measured height. */
export function measureCacheKey(
  unitId: string,
  contentHash: string,
  params: MeasureParams,
): string {
  return [
    unitId,
    contentHash,
    Math.round(params.measureWidth),
    params.fontPx,
    params.lineHeight,
    params.fontFamily,
  ].join("|");
}

/**
 * Bounded LRU height cache. The bound matters: a long course has
 * hundreds of units times many option sets, and an unbounded map
 * would grow with every slider drag.
 */
export class PrintMeasureCache {
  private readonly entries = new Map<string, number>();

  constructor(private readonly maxEntries = 2000) {}

  get(key: string): number | undefined {
    const hit = this.entries.get(key);
    if (hit === undefined) return undefined;
    // Refresh recency: a hit keeps the entry alive for the next drag.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, height: number): void {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, height);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

/**
 * Measures a row of hidden-flow slots, reading the DOM only for cache
 * misses. `fingerprints[i]` is the cache key for `slots[i]`; `read`
 * returns the slot's real height. Returns the heights in slot order.
 * Callers keep one cache per paper component (a ref), so it survives
 * re-renders and option changes.
 */
export function measureWithCache(
  slots: readonly unknown[],
  fingerprints: readonly string[],
  cache: PrintMeasureCache,
  read: (slot: unknown) => number,
): number[] {
  return slots.map((slot, index) => {
    const key = fingerprints[index];
    const cached = key === undefined ? undefined : cache.get(key);
    if (cached !== undefined) return cached;
    const height = read(slot);
    if (key !== undefined) cache.set(key, height);
    return height;
  });
}

/**
 * Splits an oversized markdown block at paragraph boundaries (blank
 * lines) into chunks of at most `maxChars` characters. A single
 * paragraph longer than the limit is kept whole — splitting mid-
 * paragraph would change line-breaking and therefore the measured
 * height. Fenced code blocks are kept whole for the same reason: a
 * fence split across two units renders as two broken code blocks.
 */
export function splitLongMarkdown(text: string, maxChars = 4000): string[] {
  if (text.length <= maxChars) return [text];
  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    const isFence = trimmed.startsWith("```");
    if (isFence || trimmed.length > maxChars) {
      // A fence (or one giant paragraph) can never be split safely:
      // it gets its own chunk, however long it is.
      push();
      chunks.push(trimmed);
      continue;
    }
    if (current && current.length + 2 + trimmed.length > maxChars) push();
    current = current ? `${current}\n\n${trimmed}` : trimmed;
  }
  push();
  return chunks.length > 0 ? chunks : [text];
}
