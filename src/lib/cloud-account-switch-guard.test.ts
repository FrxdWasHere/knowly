import { describe, expect, it } from "vitest";
import { decideInitialCloudLoad, isEffectivelyEmptyLibrary } from "./cloud-account-switch";

/**
 * Bug-bash-2 bug #2 (guard): a fresh profile must never `create-from-local`
 * an effectively empty library. The empty upload becomes the account's
 * cloud copy, and signing in on the device with the real library then
 * downloads that empty copy over it. These tests are written against the
 * guard first and must fail on unfixed code.
 */

describe("isEffectivelyEmptyLibrary", () => {
  it("treats a missing or bare snapshot as empty", () => {
    expect(isEffectivelyEmptyLibrary(undefined)).toBe(true);
    expect(isEffectivelyEmptyLibrary(null)).toBe(true);
    expect(isEffectivelyEmptyLibrary({})).toBe(true);
    expect(isEffectivelyEmptyLibrary({ decks: [], courses: [], modules: [] })).toBe(true);
  });

  it("treats malformed (non-array) collections as empty, not content", () => {
    expect(isEffectivelyEmptyLibrary({ decks: null })).toBe(true);
    expect(isEffectivelyEmptyLibrary({ decks: "not-an-array" })).toBe(true);
  });

  it("treats any single deck, course or module as non-empty", () => {
    expect(isEffectivelyEmptyLibrary({ decks: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ courses: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ modules: [{}] })).toBe(false);
  });

  it("treats activity and user content as non-empty", () => {
    expect(isEffectivelyEmptyLibrary({ history: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ results: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ templates: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ journal: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ timetable: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ labels: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ papers: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ readingHighlights: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ savedQuizSessions: [{}] })).toBe(false);
  });

  it("treats notes and restore points as non-empty", () => {
    expect(isEffectivelyEmptyLibrary({ notes: { notebooks: [{}], pages: [] } })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ notes: { notebooks: [], pages: [{}] } })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ notes: { notebooks: [], pages: [] } })).toBe(true);
    expect(isEffectivelyEmptyLibrary({ restorePoints: [{}] })).toBe(false);
  });
});

describe("decideInitialCloudLoad — empty-library guard (bug-bash-2 #2)", () => {
  const base = {
    userId: "user-b",
    cloudUpdatedAt: null,
    lastSeen: null,
    localMatchesCloud: false,
    hasLocalSnapshot: false,
  } as const;

  it("does NOT create-from-local an effectively empty library that belongs to nobody", () => {
    expect(decideInitialCloudLoad({ ...base, activeUserId: null, localIsEmpty: true })).toEqual({
      kind: "defer-empty-local",
    });
  });

  it("does NOT create-from-local an effectively empty library that already belongs to this account", () => {
    expect(decideInitialCloudLoad({ ...base, activeUserId: "user-b", localIsEmpty: true })).toEqual(
      { kind: "defer-empty-local" },
    );
  });

  it("restores this account's own stashed snapshot instead of deferring when one exists", () => {
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        localIsEmpty: true,
        hasLocalSnapshot: true,
      }),
    ).toEqual({ kind: "restore-local-snapshot" });
  });

  it("still starts fresh (create-from-default) when the library belongs to another account", () => {
    // The other-account branch must keep wiping the local library to a
    // fresh one (after stashing it) — deferring there would leave the
    // previous account's library visible to the signing-in account.
    expect(decideInitialCloudLoad({ ...base, activeUserId: "user-a", localIsEmpty: true })).toEqual(
      { kind: "create-from-default" },
    );
  });

  it("still adopts a non-empty local library (preservation)", () => {
    expect(decideInitialCloudLoad({ ...base, activeUserId: null, localIsEmpty: false })).toEqual({
      kind: "create-from-local",
    });
  });

  it("preserves current behaviour when the caller does not report emptiness", () => {
    expect(decideInitialCloudLoad({ ...base, activeUserId: null })).toEqual({
      kind: "create-from-local",
    });
  });

  it("does not interfere when a cloud copy already exists", () => {
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        cloudUpdatedAt: "2026-11-21T00:00:00.000Z",
        localIsEmpty: true,
      }),
    ).toEqual({ kind: "download-cloud" });
  });
});
