/**
 * Hydration idle-deferral tests (#120).
 *
 * The library parse is still synchronous, but it now waits for the
 * browser to be idle instead of running in the first task after mount.
 * These tests cover the wait itself (requestIdleCallback when present,
 * a macrotask yield otherwise) — the loadFailed handling around it is
 * unchanged and covered by knowly-persistence.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForHydrationIdle } from "./knowly";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("waitForHydrationIdle (#120)", () => {
  it("resolves immediately outside a browser (no window)", async () => {
    // vitest runs in node: window is undefined, so this must not hang.
    await expect(waitForHydrationIdle()).resolves.toBeUndefined();
  });

  it("uses requestIdleCallback when the browser offers it", async () => {
    const requestIdleCallback = vi.fn((callback: () => void) => {
      callback();
      return 1;
    });
    vi.stubGlobal("window", { requestIdleCallback });

    await expect(waitForHydrationIdle()).resolves.toBeUndefined();
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    // The 1s timeout guarantees hydration on a tab that never idles.
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 1000,
    });
  });

  it("falls back to a macrotask yield without requestIdleCallback", async () => {
    vi.stubGlobal("window", {});
    await expect(waitForHydrationIdle()).resolves.toBeUndefined();
  });
});
