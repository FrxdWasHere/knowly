import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/store/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("@/store/knowly", () => ({ useKnowly: vi.fn() }));
vi.mock("@/lib/cloud-app-state", () => ({
  createCloudAppState: vi.fn(),
  loadCloudAppState: vi.fn(),
  overwriteCloudAppState: vi.fn(),
  replaceCloudAppState: vi.fn(),
}));
vi.mock("@/lib/notes/db", () => ({
  exportAllNotes: vi.fn(),
  replaceAllNotes: vi.fn(),
  subscribeNotesChanges: vi.fn(() => () => {}),
}));
vi.mock("@/lib/cloud-local-content", () => ({
  exportCloudLocalContent: vi.fn(),
  replaceCloudLocalContent: vi.fn(),
  subscribeCloudLocalContent: vi.fn(() => () => {}),
}));
vi.mock("@/lib/avatar-store", () => ({ saveAvatar: vi.fn() }));

const store = new Map<string, string>();

vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(async (key: string) => store.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  removeItem: vi.fn(async (key: string) => {
    store.delete(key);
  }),
  keys: vi.fn(async () => [...store.keys()]),
}));

import { runCloudPush, type CloudPushDeps } from "./cloud-sync";
import { decideInitialCloudLoad, isEffectivelyEmptyLibrary } from "@/lib/cloud-account-switch";
import type { CloudAppState, CloudSnapshot } from "@/lib/cloud-app-state";

const localSnapshot = { decks: [] } as unknown as CloudSnapshot;
const nonEmptySnapshot = { decks: [{ id: "deck-1" }] } as unknown as CloudSnapshot;
const emptySnapshot = { decks: [], courses: [], modules: [], history: [], results: [], templates: [], journal: [], timetable: [], labels: [], papers: [], readingHighlights: [], savedQuizSessions: [], notes: { notebooks: [], pages: [] }, restorePoints: [] } as unknown as CloudSnapshot;

interface Harness {
  deps: CloudPushDeps;
  currentUser: string | null;
  signOut: () => void;
  switchUser: (id: string) => void;
}

function buildHarness(overrides: Partial<CloudPushDeps> = {}): Harness {
  const harness = {
    currentUser: "user-1" as string | null,
    signOut() {
      harness.currentUser = null;
    },
    switchUser(id: string) {
      harness.currentUser = id;
    },
  } as Harness;
  const deps: CloudPushDeps = {
    userId: "user-1",
    isStillCurrent: () => harness.currentUser === "user-1",
    captureSnapshot: vi.fn(async () => localSnapshot),
    getLastUploadedSerialized: vi.fn(() => ""),
    getRemoteUpdatedAt: vi.fn(() => "t1"),
    replaceCloudAppState: vi.fn(async () => "t2"),
    loadCloudAppState: vi.fn(async (): Promise<CloudAppState | null> => null),
    saveRecoveryBackup: vi.fn(async () => {}),
    applySnapshot: vi.fn(async () => {}),
    markSynced: vi.fn(),
    setStatus: vi.fn(),
    setNotice: vi.fn(),
    setError: vi.fn(),
    ...overrides,
  };
  harness.deps = deps;
  return harness;
}

describe("Item 1: Erase all data while signed in must not wipe cloud copy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
  });

  it("auto-push refuses to upload empty snapshot when last uploaded was non-empty", async () => {
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => emptySnapshot),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(nonEmptySnapshot)),
    });

    await runCloudPush(deps);

    // Should NOT call replaceCloudAppState because the snapshot is effectively empty
    // and the last uploaded was non-empty
    expect(deps.replaceCloudAppState).not.toHaveBeenCalled();
    expect(deps.setStatus).not.toHaveBeenCalled();
  });

  it("auto-push uploads empty snapshot when last uploaded was also empty", async () => {
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => emptySnapshot),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(emptySnapshot)),
    });

    await runCloudPush(deps);

    // Should upload because the last uploaded was also empty (no data loss)
    expect(deps.replaceCloudAppState).toHaveBeenCalled();
  });

  it("auto-push uploads non-empty snapshot normally", async () => {
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => nonEmptySnapshot),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(emptySnapshot)),
    });

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", nonEmptySnapshot, "t1");
  });
});

describe("Item 2: After erase-all, signing back in must not upload empty library over cloud copy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
  });

  it("decideInitialCloudLoad treats empty local library with existing cloud copy as download-cloud", () => {
    // User has a cloud copy (cloudUpdatedAt is set), but local is empty
    const result = decideInitialCloudLoad({
      userId: "user-1",
      activeUserId: "user-1",
      cloudUpdatedAt: "2026-11-20T00:00:00.000Z",
      lastSeen: "2026-11-20T00:00:00.000Z",
      localMatchesCloud: false,
      hasLocalSnapshot: false,
      localIsEmpty: true,
    });

    // Should download the cloud copy, not upload the empty local
    expect(result).toEqual({ kind: "download-cloud" });
  });

  it("decideInitialCloudLoad treats empty local library with no cloud copy as defer-empty-local", () => {
    // No cloud copy yet, local is empty
    const result = decideInitialCloudLoad({
      userId: "user-1",
      activeUserId: "user-1",
      cloudUpdatedAt: null,
      lastSeen: null,
      localMatchesCloud: false,
      hasLocalSnapshot: false,
      localIsEmpty: true,
    });

    expect(result).toEqual({ kind: "defer-empty-local" });
  });

  it("decideInitialCloudLoad restores local snapshot when cloud copy gone but snapshot exists", () => {
    // No cloud copy, local is empty, but we have a stashed snapshot
    const result = decideInitialCloudLoad({
      userId: "user-1",
      activeUserId: "user-1",
      cloudUpdatedAt: null,
      lastSeen: null,
      localMatchesCloud: false,
      hasLocalSnapshot: true,
      localIsEmpty: true,
    });

    expect(result).toEqual({ kind: "restore-local-snapshot" });
  });
});
