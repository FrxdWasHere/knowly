/**
 * normalizeState coverage for the 91–100 batch:
 *
 * - Item 93: courses/modules normalise `favorite` to false and keep
 *   `labelIds` when present (old saves predate both flags).
 * - Item 97: `settings.profileSyncPending` defaults to false, survives
 *   a round-trip when true, and drops garbage.
 * - Item 98: `settings.documentTheme` keeps a valid theme and drops a
 *   garbage value (so the Settings picker can never persist junk).
 */
import { describe, expect, it } from "vitest";
import { normalizeState } from "./knowly";

function course(overrides: Record<string, unknown> = {}) {
  return {
    id: "course-1",
    title: "Biology",
    subject: "Science",
    color: "#5477e8",
    tags: [],
    objectives: [],
    sources: [],
    modules: [],
    linkedDeckIds: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function module(overrides: Record<string, unknown> = {}) {
  return {
    id: "module-1",
    title: "Cells",
    subject: "Science",
    color: "#5477e8",
    emoji: "📘",
    tags: [],
    isSTEM: false,
    needsEquations: false,
    needsGraphs: false,
    objectives: [],
    blocks: [],
    questions: [],
    linkedDeckIds: [],
    estimatedMinutes: 15,
    difficulty: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe("normalizeState — course / module favourites and labels (item 93)", () => {
  it("defaults a missing favourite to false on courses and modules", () => {
    const next = normalizeState({
      courses: [course()],
      modules: [module()],
    } as never);
    expect(next.courses[0].favorite).toBe(false);
    expect(next.modules[0].favorite).toBe(false);
  });

  it("keeps a starred course / module starred, and a falsy favourite becomes false", () => {
    const next = normalizeState({
      courses: [course({ favorite: true }), course({ id: "c2", favorite: 0 })],
      modules: [module({ favorite: true })],
    } as never);
    expect(next.courses[0].favorite).toBe(true);
    expect(next.courses[1].favorite).toBe(false);
    expect(next.modules[0].favorite).toBe(true);
  });

  it("keeps labelIds when present and drops a non-array value", () => {
    const next = normalizeState({
      courses: [course({ labelIds: ["l1", "l2"] })],
      modules: [module({ labelIds: ["l1"] }), module({ id: "m2", labelIds: "l1" })],
    } as never);
    expect(next.courses[0].labelIds).toEqual(["l1", "l2"]);
    expect(next.modules[0].labelIds).toEqual(["l1"]);
    expect(next.modules[1].labelIds).toBeUndefined();
  });
});

describe("normalizeState — profileSyncPending (item 97)", () => {
  it("defaults to false, preserves true, and drops garbage", () => {
    expect(normalizeState({} as never).settings.profileSyncPending).toBe(false);
    expect(
      normalizeState({ settings: { profileSyncPending: true } } as never).settings
        .profileSyncPending,
    ).toBe(true);
    expect(
      normalizeState({ settings: { profileSyncPending: "yes" } } as never).settings
        .profileSyncPending,
    ).toBe(false);
  });
});

describe("normalizeState — documentTheme (item 98)", () => {
  it("keeps a valid document theme and drops a garbage value", () => {
    expect(
      normalizeState({ settings: { documentTheme: "classic" } } as never).settings.documentTheme,
    ).toBe("classic");
    expect(
      normalizeState({ settings: { documentTheme: "not-a-theme" } } as never).settings
        .documentTheme,
    ).toBeUndefined();
  });
});
