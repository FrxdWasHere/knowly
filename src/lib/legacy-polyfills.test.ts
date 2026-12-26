import { afterEach, describe, expect, it } from "vitest";
import { installLegacyPolyfills } from "./legacy-polyfills";

/**
 * Simulate Safari 15.0-15.3 (un-updated Monterey WKWebView): delete
 * the APIs that only arrived in 15.4+, reinstall, and check the
 * shims behave. Natives are restored after each test.
 */
const saved = {
  hasOwn: Object.hasOwn,
  structuredClone: globalThis.structuredClone,
  at: Array.prototype.at,
  findLast: (Array.prototype as unknown as Record<string, unknown>)["findLast"],
  toSorted: (Array.prototype as unknown as Record<string, unknown>)["toSorted"],
};

afterEach(() => {
  Object.hasOwn = saved.hasOwn;
  globalThis.structuredClone = saved.structuredClone;
  Array.prototype.at = saved.at;
  (Array.prototype as unknown as Record<string, unknown>)["findLast"] = saved.findLast;
  (Array.prototype as unknown as Record<string, unknown>)["toSorted"] = saved.toSorted;
});

describe("installLegacyPolyfills", () => {
  it("restores Object.hasOwn (Astryx Theme calls it during root render)", () => {
    // @ts-expect-error simulating an engine without it
    delete Object.hasOwn;
    installLegacyPolyfills();
    expect(Object.hasOwn({ a: 1 }, "a")).toBe(true);
    expect(Object.hasOwn({ a: 1 }, "b")).toBe(false);
    expect(Object.hasOwn(Object.create({ a: 1 }), "a")).toBe(false);
  });

  it("restores structuredClone for plain data", () => {
    // @ts-expect-error simulating an engine without it
    delete globalThis.structuredClone;
    installLegacyPolyfills();
    const original = { decks: [{ title: "Bio", tags: ["cells"] }] };
    const copy = structuredClone(original);
    expect(copy).toEqual(original);
    expect(copy).not.toBe(original);
    expect(copy.decks[0]).not.toBe(original.decks[0]);
  });

  it("restores Array.prototype.at / findLast / toSorted", () => {
    // @ts-expect-error simulating an engine without it
    delete Array.prototype.at;
    // @ts-expect-error simulating an engine without it
    delete Array.prototype.findLast;
    // @ts-expect-error simulating an engine without it
    delete Array.prototype.toSorted;
    installLegacyPolyfills();
    expect([10, 20, 30].at(-1)).toBe(30);
    expect(
      ([1, 2, 3, 2] as unknown as { findLast: (f: (n: number) => boolean) => number }).findLast(
        (n) => n === 2,
      ),
    ).toBe(2);
    expect(([3, 1, 2] as unknown as { toSorted: () => number[] }).toSorted()).toEqual([1, 2, 3]);
  });

  it("is a no-op when natives exist", () => {
    installLegacyPolyfills();
    expect(Object.hasOwn).toBe(saved.hasOwn);
    expect(Array.prototype.at).toBe(saved.at);
  });
});
