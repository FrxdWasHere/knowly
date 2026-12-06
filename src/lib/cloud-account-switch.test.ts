import { describe, expect, it } from "vitest";
import { decideInitialCloudLoad } from "./cloud-account-switch";

describe("initial cloud load on sign-in (bug 1: account switching)", () => {
  it("does NOT adopt the previous account's library as a new account's first cloud copy", () => {
    // Bug 1 counterexample: A used this device (activeUserId "user-a"), then
    // B signs in with no cloud copy yet. The shipped code uploads the local
    // library — A's data — as B's cloud copy, so B's own session is lost and
    // A's data leaks into B's account.
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-a",
        cloudUpdatedAt: null,
        lastSeen: null,
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "create-from-default" });
  });

  it("restores this account's own stashed snapshot instead of starting fresh", () => {
    // B used this device before (a stashed snapshot exists for B), A has
    // used it since, and B's cloud copy is gone. B's own data must come
    // back — not A's library, and not a blank library.
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-a",
        cloudUpdatedAt: null,
        lastSeen: "2026-11-20T00:00:00.000Z",
        localMatchesCloud: false,
        hasLocalSnapshot: true,
      }),
    ).toEqual({ kind: "restore-local-snapshot" });
  });

  it("adopts the local library when it belongs to nobody (fresh device, preservation)", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: null,
        cloudUpdatedAt: null,
        lastSeen: null,
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "create-from-local" });
  });

  it("adopts the local library when it already belongs to this account (preservation)", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-b",
        cloudUpdatedAt: null,
        lastSeen: null,
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "create-from-local" });
  });

  it("keeps the local library when this device owns an unchanged cloud copy", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-b",
        cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
        lastSeen: "2026-11-20T00:00:00.000Z",
        localMatchesCloud: true,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "already-in-sync" });
  });

  it("uploads local edits when this device owns the cloud copy and changed it", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-b",
        cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
        lastSeen: "2026-11-20T00:00:00.000Z",
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "upload-local" });
  });

  it("downloads the cloud copy when another device changed it", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-b",
        cloudUpdatedAt: "2026-11-21T00:00:00.000Z",
        lastSeen: "2026-11-20T00:00:00.000Z",
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "download-cloud" });
  });

  it("downloads the cloud copy when this device never owned it (switching back)", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-a",
        cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
        lastSeen: "2026-11-20T00:00:00.000Z",
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "download-cloud" });
  });

  it("downloads the cloud copy when this device has never seen this account", () => {
    expect(
      decideInitialCloudLoad({
        userId: "user-b",
        activeUserId: "user-a",
        cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
        lastSeen: null,
        localMatchesCloud: false,
        hasLocalSnapshot: false,
      }),
    ).toEqual({ kind: "download-cloud" });
  });
});

describe("decideInitialCloudLoad with corrupted timestamps (item 100)", () => {
  const ownedUnchanged = {
    userId: "user-b",
    activeUserId: "user-b",
    cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
    lastSeen: "2026-11-20T00:00:00.000Z",
    localMatchesCloud: false,
    hasLocalSnapshot: false,
  };

  it("uploads local edits when both timestamps are valid and equal", () => {
    expect(decideInitialCloudLoad(ownedUnchanged)).toEqual({ kind: "upload-local" });
  });

  it("downloads the cloud copy when lastSeen is garbage, instead of uploading over it", () => {
    // The old code did Date.parse(cloud) > Date.parse("garbage") — NaN,
    // so the comparison was false and a stale local library uploaded
    // over the newer cloud copy.
    expect(decideInitialCloudLoad({ ...ownedUnchanged, lastSeen: "garbage" })).toEqual({
      kind: "download-cloud",
    });
    expect(decideInitialCloudLoad({ ...ownedUnchanged, lastSeen: "" })).toEqual({
      kind: "download-cloud",
    });
  });

  it("downloads the cloud copy when cloudUpdatedAt is garbage", () => {
    expect(decideInitialCloudLoad({ ...ownedUnchanged, cloudUpdatedAt: "garbage" })).toEqual({
      kind: "download-cloud",
    });
  });

  it("still downloads when the cloud is newer, garbage or not", () => {
    expect(
      decideInitialCloudLoad({
        ...ownedUnchanged,
        cloudUpdatedAt: "2026-11-21T00:00:00.000Z",
        lastSeen: "garbage",
      }),
    ).toEqual({ kind: "download-cloud" });
  });
});
