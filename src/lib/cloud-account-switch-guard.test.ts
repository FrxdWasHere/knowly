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

  it("treats cheat sheets and module print pages as non-empty (CodeRabbit, PR #93)", () => {
    expect(isEffectivelyEmptyLibrary({ cheatSheets: [{}] })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ cheatSheets: [] })).toBe(true);
    expect(isEffectivelyEmptyLibrary({ modulePrintPages: { "module-1": ["page"] } })).toBe(false);
    expect(isEffectivelyEmptyLibrary({ modulePrintPages: { "module-1": [] } })).toBe(true);
    expect(isEffectivelyEmptyLibrary({ modulePrintPages: {} })).toBe(true);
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

describe("decideInitialCloudLoad — empty-library guard, existing cloud copy (item #2)", () => {
  // After "erase all data" the stale identity keys still claim this device
  // owns the cloud copy (activeUserId === userId, lastSeen ===
  // cloudUpdatedAt), which used to plan "upload-local" and wipe the good
  // cloud copy with nothing. An empty local library must always adopt the
  // cloud copy instead.
  const cloudAt = "2026-11-21T00:00:00.000Z";
  const base = {
    userId: "user-b",
    cloudUpdatedAt: cloudAt,
    localMatchesCloud: false,
    hasLocalSnapshot: false,
  } as const;

  it("plans download-cloud, never upload-local, when lastSeen equals cloudUpdatedAt", () => {
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        lastSeen: cloudAt,
        localIsEmpty: true,
      }),
    ).toEqual({ kind: "download-cloud" });
  });

  it("plans download-cloud when lastSeen is older than the cloud copy", () => {
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        lastSeen: "2026-11-20T00:00:00.000Z",
        localIsEmpty: true,
      }),
    ).toEqual({ kind: "download-cloud" });
  });

  it("plans download-cloud when the empty library matches the cloud copy", () => {
    // Both sides empty: downloading the empty cloud copy is a no-op, and
    // must still win over already-in-sync so no empty upload is ever
    // planned from this state.
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        lastSeen: cloudAt,
        localMatchesCloud: true,
        localIsEmpty: true,
      }),
    ).toEqual({ kind: "download-cloud" });
  });

  it("still plans upload-local for a NON-empty library with lastSeen equal to cloudUpdatedAt", () => {
    // The guard is scoped to effectively empty libraries: a device that
    // owns the copy and holds real newer edits must keep uploading them.
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        lastSeen: cloudAt,
        localIsEmpty: false,
      }),
    ).toEqual({ kind: "upload-local" });
  });

  it("preserves upload-local when the caller does not report emptiness", () => {
    expect(
      decideInitialCloudLoad({
        ...base,
        activeUserId: "user-b",
        lastSeen: cloudAt,
      }),
    ).toEqual({ kind: "upload-local" });
  });
});
