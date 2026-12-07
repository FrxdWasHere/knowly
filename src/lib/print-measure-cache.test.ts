import { describe, expect, it } from "vitest";
import {
  PrintMeasureCache,
  hashContent,
  measureCacheKey,
  measureWithCache,
  splitLongMarkdown,
} from "./print-measure-cache";

describe("hashContent", () => {
  it("is stable for the same text and differs for different text", () => {
    expect(hashContent("hello")).toBe(hashContent("hello"));
    expect(hashContent("hello")).not.toBe(hashContent("goodbye"));
  });
});

describe("measureCacheKey", () => {
  it("changes when content or measure params change, not otherwise", () => {
    const params = { measureWidth: 500, fontPx: 16, lineHeight: 1.5, fontFamily: "DM Sans" };
    const base = measureCacheKey("u1", hashContent("text"), params);
    expect(measureCacheKey("u1", hashContent("text"), params)).toBe(base);
    expect(measureCacheKey("u1", hashContent("other"), params)).not.toBe(base);
    expect(measureCacheKey("u1", hashContent("text"), { ...params, fontPx: 18 })).not.toBe(base);
    expect(measureCacheKey("u2", hashContent("text"), params)).not.toBe(base);
  });
});

describe("PrintMeasureCache", () => {
  it("stores and returns heights, and evicts the oldest past the bound", () => {
    const cache = new PrintMeasureCache(2);
    cache.set("a", 10);
    cache.set("b", 20);
    expect(cache.get("a")).toBe(10);
    cache.set("c", 30);
    // "a" was refreshed by the get, so "b" is the oldest and evicted.
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(10);
    expect(cache.get("c")).toBe(30);
    expect(cache.size).toBe(2);
  });
});

describe("measureWithCache", () => {
  it("reads the DOM only for cache misses and reuses hits", () => {
    const cache = new PrintMeasureCache();
    let reads = 0;
    const read = () => {
      reads += 1;
      return 42;
    };
    const slots = [{}, {}, {}];
    const keys = ["k1", "k2", "k3"];
    expect(measureWithCache(slots, keys, cache, read)).toEqual([42, 42, 42]);
    expect(reads).toBe(3);
    // Second pass with the same keys: no DOM reads at all.
    expect(measureWithCache(slots, keys, cache, read)).toEqual([42, 42, 42]);
    expect(reads).toBe(3);
    // One unit changed: only it is re-measured.
    expect(measureWithCache(slots, ["k1", "k2-changed", "k3"], cache, read)).toEqual([42, 42, 42]);
    expect(reads).toBe(4);
  });
});

describe("splitLongMarkdown", () => {
  it("leaves short blocks alone", () => {
    expect(splitLongMarkdown("short text")).toEqual(["short text"]);
  });

  it("splits at paragraph boundaries under the limit", () => {
    const text = `${"a".repeat(50)}\n\n${"b".repeat(50)}\n\n${"c".repeat(50)}`;
    const chunks = splitLongMarkdown(text, 60);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toBe("a".repeat(50));
    expect(chunks.join("\n\n")).toBe(text);
  });

  it("keeps a fenced code block whole even past the limit", () => {
    const fence = "```\n" + "x".repeat(100) + "\n```";
    const text = `${"a".repeat(10)}\n\n${fence}\n\n${"b".repeat(10)}`;
    const chunks = splitLongMarkdown(text, 30);
    expect(chunks).toContain(fence);
    expect(chunks.join("\n\n")).toBe(text);
  });

  it("keeps one giant paragraph whole instead of splitting mid-paragraph", () => {
    const text = "word ".repeat(100).trim();
    expect(splitLongMarkdown(text, 50)).toEqual([text]);
  });
});
