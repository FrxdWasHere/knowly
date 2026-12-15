import { describe, expect, it } from "vitest";
import {
  clampZoom,
  createZoomController,
  parseStoredZoom,
  zoomForKey,
  zoomForWheel,
} from "./desktop-zoom";
import { claimZoomResetShortcut, isZoomResetClaimed } from "./zoom-reset-claim";

describe("desktop zoom", () => {
  it("clamps to 50%-200% and survives junk", () => {
    expect(clampZoom(0.1)).toBe(0.5);
    expect(clampZoom(9)).toBe(2);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(parseStoredZoom(null)).toBe(1);
    expect(parseStoredZoom("1.3")).toBe(1.3);
    expect(parseStoredZoom("banana")).toBe(1);
  });

  it("maps Ctrl/Cmd plus, minus and 0", () => {
    const ev = (key: string, mods = {}) => ({
      key,
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      ...mods,
    });
    expect(zoomForKey(1, ev("+"))).toBe(1.1);
    expect(zoomForKey(1, ev("="))).toBe(1.1);
    expect(zoomForKey(1, ev("-"))).toBe(0.9);
    expect(zoomForKey(1.5, ev("0"))).toBe(1);
    expect(zoomForKey(1, ev("k"))).toBeNull();
    expect(zoomForKey(1, ev("+", { ctrlKey: false }))).toBeNull();
    expect(zoomForKey(1, ev("+", { altKey: true }))).toBeNull();
    expect(zoomForKey(2, ev("+"))).toBe(2);
  });

  it("maps Ctrl+wheel direction", () => {
    expect(zoomForWheel(1, -120)).toBe(1.1);
    expect(zoomForWheel(1, 120)).toBe(0.9);
    expect(zoomForWheel(1, 0)).toBe(1);
  });
});

describe("desktop zoom controller: requested vs applied (PR #78)", () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  function harness(initial: number, failFor: (value: number) => boolean) {
    const appliedCalls: number[] = [];
    const persisted: number[] = [];
    const notified: number[] = [];
    const failures: number[] = [];
    const controller = createZoomController({
      initial,
      apply: async (value) => {
        appliedCalls.push(value);
        if (failFor(value)) throw new Error("setZoom rejected");
      },
      persist: (value) => persisted.push(value),
      notify: (value) => notified.push(value),
      notifyFailure: (value) => failures.push(value),
    });
    return { controller, appliedCalls, persisted, notified, failures };
  }

  it("startup applies a saved 100% instead of skipping it", async () => {
    const { controller, appliedCalls, notified } = harness(1, () => false);
    controller.start();
    await flush();
    expect(appliedCalls).toEqual([1]);
    expect(controller.applied()).toBe(1);
    expect(notified).toEqual([]);
  });

  it("a rejected reset keeps the preference honest and retries on repeat", async () => {
    let rejectReset = true;
    const { controller, appliedCalls, persisted, notified, failures } = harness(
      1.5,
      (value) => rejectReset && value === 1,
    );
    controller.start();
    await flush();
    expect(controller.applied()).toBe(1.5);

    controller.commit(1);
    await flush();
    // Webview still at 150%: preference/toast must not claim 100%.
    expect(controller.requested()).toBe(1);
    expect(controller.applied()).toBe(1.5);
    expect(persisted).toEqual([1.5]);
    expect(notified).toEqual([]);
    expect(failures).toEqual([1]);

    // Repeating the reset retries rather than no-oping.
    rejectReset = false;
    controller.commit(1);
    await flush();
    expect(appliedCalls).toEqual([1.5, 1, 1]);
    expect(controller.applied()).toBe(1);
    expect(persisted).toEqual([1.5, 1]);
    expect(notified).toEqual([1]);

    // Once confirmed, the same level is a no-op again.
    controller.commit(1);
    await flush();
    expect(appliedCalls).toEqual([1.5, 1, 1]);
  });

  it("steps accumulate from the requested level while applies are in flight", async () => {
    const { controller, appliedCalls, persisted, notified } = harness(1, () => false);
    controller.start();
    controller.commit(
      zoomForKey(controller.requested(), {
        key: "+",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
      })!,
    );
    controller.commit(
      zoomForKey(controller.requested(), {
        key: "+",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
      })!,
    );
    await flush();
    expect(appliedCalls).toEqual([1, 1.1, 1.2]);
    expect(controller.applied()).toBe(1.2);
    expect(persisted.at(-1)).toBe(1.2);
    expect(notified).toEqual([1.2]);
  });
});

describe("Ctrl/Cmd+0 ownership (PR #78)", () => {
  it("the notebook claim holds until released, and release is idempotent", () => {
    expect(isZoomResetClaimed()).toBe(false);
    const release = claimZoomResetShortcut();
    expect(isZoomResetClaimed()).toBe(true);
    const releaseSecond = claimZoomResetShortcut();
    release();
    expect(isZoomResetClaimed()).toBe(true);
    release();
    expect(isZoomResetClaimed()).toBe(true);
    releaseSecond();
    expect(isZoomResetClaimed()).toBe(false);
  });
});
