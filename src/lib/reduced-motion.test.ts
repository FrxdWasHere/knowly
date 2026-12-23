import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion, smoothScrollBehavior } from "@/lib/reduced-motion";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubMatchMedia(reduced: boolean, htmlClasses: string[] = []) {
  vi.stubGlobal("window", {
    matchMedia: (query: string) => ({
      matches: reduced && query.includes("prefers-reduced-motion"),
      media: query,
    }),
  });
  vi.stubGlobal("document", {
    documentElement: {
      classList: { contains: (name: string) => htmlClasses.includes(name) },
    },
  });
}

describe("reduced motion helpers", () => {
  it("smooth scrolls when no preference is set", () => {
    stubMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(smoothScrollBehavior()).toBe("smooth");
  });

  it("scrolls instantly under prefers-reduced-motion", () => {
    stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(smoothScrollBehavior()).toBe("auto");
  });

  it("scrolls instantly when the in-app Reduce Motion setting is on", () => {
    stubMatchMedia(false, ["reduce-motion"]);
    expect(prefersReducedMotion()).toBe(true);
    expect(smoothScrollBehavior()).toBe("auto");
  });

  it("scrolls instantly in Potato Mode", () => {
    stubMatchMedia(false, ["potato-mode"]);
    expect(prefersReducedMotion()).toBe(true);
    expect(smoothScrollBehavior()).toBe("auto");
  });

  it("defaults to smooth without a window (SSR)", () => {
    vi.stubGlobal("window", undefined);
    expect(prefersReducedMotion()).toBe(false);
    expect(smoothScrollBehavior()).toBe("smooth");
  });
});
