import { describe, expect, it, vi } from "vitest";

// Erase-everywhere retry (CodeRabbit, PR #93): when the empty manifest
// commits but required chunk cleanup fails, the next erase attempt
// must resume against the committed empty revision instead of losing
// the compare-and-swap against the stale cached revision and
// reporting a false conflict. A non-empty copy at an unexpected
// revision must still be refused.

vi.mock("@/store/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("@/store/knowly", () => ({
  useKnowly: vi.fn(),
  withoutDeviceLocalSettings: (state: unknown) => state,
}));
vi.mock("@/lib/cloud-app-state", () => ({
  createCloudAppState: vi.fn(),
  loadCloudAppState: vi.fn(),
  MAX_CLOUD_SNAPSHOT_BYTES: 10 * 1024 * 1024,
  overwriteCloudAppState: vi.fn(),
  replaceCloudAppState: vi.fn(),
  snapshotByteSize: vi.fn(() => 0),
}));
vi.mock("@/lib/notes/db", () => ({
  exportAllNotes: vi.fn(),
  replaceAllNotes: vi.fn(),
  subscribeNotesChanges: vi.fn(() => () => {}),
}));
vi.mock("@/lib/cloud-local-content", () => ({
  exportCloudLocalContent: vi.fn(),
  isValidCloudLocalContent: vi.fn(() => true),
  replaceCloudLocalContent: vi.fn(),
  subscribeCloudLocalContent: vi.fn(() => () => {}),
}));
vi.mock("@/lib/avatar-store", () => ({ saveAvatar: vi.fn() }));
vi.mock("@/lib/download-or-share", () => ({ downloadOrShare: vi.fn() }));
vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(async () => null),
  setItem: vi.fn(async () => {}),
  removeItem: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
vi.mock("@/lib/sync-conflict", () => ({ buildSyncConflict: vi.fn() }));
vi.mock("@/components/sync-conflict-dialog", () => ({
  SyncConflictDialog: () => null,
}));

import {
  decideAutoPushTimerAction,
  eraseExpectedUpdatedAt,
  eraseWillConflict,
  freshDefaultSnapshot,
  isCommittedEraseRevision,
  isEraseStillCurrent,
  shouldRearmPushAfterEraseFailure,
} from "./cloud-sync";
import type { CloudAppState } from "@/lib/cloud-app-state";

const emptyCopy: CloudAppState = {
  state: freshDefaultSnapshot(),
  updatedAt: "2026-12-17T06:00:00.000Z",
};
const fullCopy: CloudAppState = {
  state: { decks: [{ id: "deck-1" } as never], courses: [], modules: [] },
  updatedAt: "2026-12-17T06:00:00.000Z",
};
const cached = "2026-12-17T05:00:00.000Z";

describe("eraseExpectedUpdatedAt (partially completed erase is retryable)", () => {
  it("resumes against the committed empty revision when cleanup failed", () => {
    expect(eraseExpectedUpdatedAt(cached, emptyCopy)).toBe(emptyCopy.updatedAt);
  });

  it("still refuses a non-empty copy another device wrote since last sync", () => {
    expect(eraseExpectedUpdatedAt(cached, fullCopy)).toBe(cached);
  });

  it("still refuses a cheat-sheet-only copy another device wrote (CodeRabbit, PR #93)", () => {
    const cheatSheetOnly: CloudAppState = {
      state: { ...freshDefaultSnapshot(), cheatSheets: [{ id: "sheet-1" } as never] },
      updatedAt: emptyCopy.updatedAt,
    };
    expect(isCommittedEraseRevision(cheatSheetOnly.state)).toBe(false);
    expect(eraseExpectedUpdatedAt(cached, cheatSheetOnly)).toBe(cached);
  });

  it("still refuses a settings-only copy another device wrote (CodeRabbit, PR #93)", () => {
    const fresh = freshDefaultSnapshot();
    const settingsOnly: CloudAppState = {
      state: {
        ...fresh,
        settings: { ...(fresh.settings as object), displayName: "Someone Else" } as never,
      },
      updatedAt: emptyCopy.updatedAt,
    };
    expect(isCommittedEraseRevision(settingsOnly.state)).toBe(false);
    expect(eraseExpectedUpdatedAt(cached, settingsOnly)).toBe(cached);
  });

  it("recognises only the exact fresh default as the committed erase revision", () => {
    expect(isCommittedEraseRevision(freshDefaultSnapshot())).toBe(true);
    // The real resume path reloads the revision from Supabase jsonb:
    // a JSON round-trip must still match exactly.
    const roundTripped = JSON.parse(JSON.stringify(freshDefaultSnapshot()));
    expect(isCommittedEraseRevision(roundTripped)).toBe(true);
    // A merely effectively-empty snapshot is not proof of our own erase.
    expect(isCommittedEraseRevision({ decks: [], courses: [], modules: [] })).toBe(false);
  });

  it("uses the current revision when it matches the cache or there is no cache", () => {
    expect(eraseExpectedUpdatedAt(emptyCopy.updatedAt, fullCopy)).toBe(fullCopy.updatedAt);
    expect(eraseExpectedUpdatedAt(null, fullCopy)).toBe(fullCopy.updatedAt);
  });
});

describe("eraseWillConflict (refuse before spending a recovery-backup slot)", () => {
  it("conflicts when a successor replaced the partially erased copy", () => {
    // Empty write committed, cleanup failed, another device published
    // a non-default successor: the retry must refuse BEFORE backing
    // the successor up, or repeated retries prune the original backup.
    expect(eraseWillConflict(cached, fullCopy)).toBe(true);
  });

  it("does not conflict when resuming the committed empty revision", () => {
    expect(eraseWillConflict(cached, emptyCopy)).toBe(false);
  });

  it("does not conflict when the copy is the revision this device last saw", () => {
    expect(eraseWillConflict(fullCopy.updatedAt, fullCopy)).toBe(false);
    expect(eraseWillConflict(null, fullCopy)).toBe(false);
  });
});

describe("isEraseStillCurrent (confirmation bound to the erase revision)", () => {
  it("confirms only the exact empty revision this erase committed", () => {
    expect(isEraseStillCurrent(emptyCopy, emptyCopy.updatedAt)).toBe(true);
  });

  it("refuses a successor published while cleanup ran", () => {
    const successor: CloudAppState = {
      ...fullCopy,
      updatedAt: "2026-12-17T06:05:00.000Z",
    };
    expect(isEraseStillCurrent(successor, emptyCopy.updatedAt)).toBe(false);
    // Even an empty successor at a different revision is not this erase.
    expect(
      isEraseStillCurrent(
        { ...emptyCopy, updatedAt: "2026-12-17T06:05:00.000Z" },
        emptyCopy.updatedAt,
      ),
    ).toBe(false);
    expect(isEraseStillCurrent(null, emptyCopy.updatedAt)).toBe(false);
    // Same-millisecond overwrite: equal revision, non-empty state.
    expect(isEraseStillCurrent(fullCopy, fullCopy.updatedAt)).toBe(false);
  });
});

describe("erase-in-progress vs wipe pause (CodeRabbit, PR #127)", () => {
  // The two signals used to be one flag: eraseCloudCopy set the wipe
  // pause up front, so a push timer firing mid-erase consumed it and
  // cleared the dirty marker — and when the erase then failed, the
  // pending cloud push was silently dropped.
  it("defers a timer firing during an erase without consuming the wipe pause", () => {
    expect(decideAutoPushTimerAction({ eraseInProgress: true, wipePause: false })).toBe(
      "defer-for-erase",
    );
    // Even with a wipe pause already set, the erase outcome decides
    // first: the pause must survive until success/failure is known.
    expect(decideAutoPushTimerAction({ eraseInProgress: true, wipePause: true })).toBe(
      "defer-for-erase",
    );
  });

  it("consumes the wipe pause only when no erase is running", () => {
    // Post-success erase / device-only wipe: the wipe supersedes the
    // pending push and its dirty marker.
    expect(decideAutoPushTimerAction({ eraseInProgress: false, wipePause: true })).toBe(
      "consume-wipe-pause",
    );
    expect(decideAutoPushTimerAction({ eraseInProgress: false, wipePause: false })).toBe("push");
  });

  it("re-arms after a failed erase whenever work was pending", () => {
    expect(
      shouldRearmPushAfterEraseFailure({
        dirty: true,
        persistedDirty: false,
        pushDeferredForErase: false,
      }),
    ).toBe(true);
    expect(
      shouldRearmPushAfterEraseFailure({
        dirty: false,
        persistedDirty: true,
        pushDeferredForErase: false,
      }),
    ).toBe(true);
    // A push that stood down for the erase is owed even if it had
    // not failed yet and so never set the dirty marker.
    expect(
      shouldRearmPushAfterEraseFailure({
        dirty: false,
        persistedDirty: false,
        pushDeferredForErase: true,
      }),
    ).toBe(true);
    expect(
      shouldRearmPushAfterEraseFailure({
        dirty: false,
        persistedDirty: false,
        pushDeferredForErase: false,
      }),
    ).toBe(false);
  });
});
