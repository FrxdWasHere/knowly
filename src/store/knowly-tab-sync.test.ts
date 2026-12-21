import { describe, expect, it, vi } from "vitest";
import { buildAutosaveSnapshot, nextExternalChange } from "./knowly";
import { DEFAULT_STATE } from "@/lib/defaults";

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

describe("buildAutosaveSnapshot (#20, item 102)", () => {
  it("strips the wallpaper and the avatar but keeps everything else, without mutating the input", () => {
    const state = {
      ...DEFAULT_STATE,
      settings: {
        ...DEFAULT_STATE.settings,
        wallpaper: "data:image/png;base64,abc",
        avatarImage: "data:image/png;base64,avatar",
      },
    };
    const snapshot = buildAutosaveSnapshot(state);
    expect(snapshot.settings.wallpaper).toBeNull();
    // Item 102: the avatar lives in IndexedDB, like the wallpaper — a
    // 2 MB photo must not ride along in every autosave write.
    expect(snapshot.settings.avatarImage).toBeNull();
    expect(snapshot.decks).toEqual(state.decks);
    expect(snapshot).not.toBe(state);
    expect(state.settings.wallpaper).toBe("data:image/png;base64,abc");
    expect(state.settings.avatarImage).toBe("data:image/png;base64,avatar");
  });
});

describe("nextExternalChange (#20)", () => {
  it("returns the previous value (same reference) for an older or equal stamp", () => {
    const prev = { stamp: 100, receivedAt: 1 };
    expect(nextExternalChange(prev, 99, 100)).toBe(prev);
    expect(nextExternalChange(prev, 100, 100)).toBe(prev);
    expect(nextExternalChange(null, 50, 100)).toBeNull();
  });

  it("returns a new change for a newer stamp", () => {
    const before = Date.now();
    const next = nextExternalChange(null, 101, 100);
    expect(next).not.toBeNull();
    expect(next?.stamp).toBe(101);
    expect(next?.receivedAt).toBeGreaterThanOrEqual(before);
    expect(next?.receivedAt).toBeLessThanOrEqual(Date.now());
  });

  it("does not replace the banner on screen with a repeat of the same stamp", () => {
    const prev = { stamp: 101, receivedAt: 1 };
    expect(nextExternalChange(prev, 101, 100)).toBe(prev);
  });

  it("replaces the banner when a still newer stamp arrives", () => {
    const prev = { stamp: 101, receivedAt: 1 };
    const next = nextExternalChange(prev, 102, 100);
    expect(next).not.toBe(prev);
    expect(next?.stamp).toBe(102);
  });

  it("ignores a non-finite stamp", () => {
    const prev = { stamp: 100, receivedAt: 1 };
    expect(nextExternalChange(prev, Number.NaN, 100)).toBe(prev);
    expect(nextExternalChange(null, Number.POSITIVE_INFINITY, 100)).toBeNull();
  });
});

import { shouldPersistSnapshot } from "./knowly";

// P1 data wave: cross-tab autosave overwrite. The banner existed, but the
// debounced autosave / pagehide flush never checked it, so a stale tab
// silently overwrote the other tab's save before the user chose.
describe("shouldPersistSnapshot (P1 cross-tab guard)", () => {
  it("blocks a non-forced save while another tab's newer save is unanswered", () => {
    expect(
      shouldPersistSnapshot({
        force: false,
        externalStamp: 200,
        knownStamp: 100,
        storedStamp: 200,
      }),
    ).toBe(false);
  });

  it("blocks when the stored stamp moved past this tab even without a broadcast", () => {
    expect(
      shouldPersistSnapshot({
        force: false,
        externalStamp: null,
        knownStamp: 100,
        storedStamp: 200,
      }),
    ).toBe(false);
  });

  it("allows the explicit Keep-mine save (force) to win", () => {
    expect(
      shouldPersistSnapshot({ force: true, externalStamp: 200, knownStamp: 100, storedStamp: 200 }),
    ).toBe(true);
  });

  it("allows ordinary saves when this tab is current", () => {
    expect(
      shouldPersistSnapshot({
        force: false,
        externalStamp: null,
        knownStamp: 100,
        storedStamp: 100,
      }),
    ).toBe(true);
    expect(
      shouldPersistSnapshot({
        force: false,
        externalStamp: 100,
        knownStamp: 100,
        storedStamp: 100,
      }),
    ).toBe(true);
  });
});
