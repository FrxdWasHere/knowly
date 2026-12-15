import { describe, expect, it } from "vitest";
import { clampZoom, parseStoredZoom, zoomForKey, zoomForWheel } from "./desktop-zoom";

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
