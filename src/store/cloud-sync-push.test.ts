import { beforeEach, describe, expect, it, vi } from "vitest";

// Bug-bash-2 #5: the debounced auto-upload effect checked its entry guard
// once, then a timer fired an async closure with no re-check of the signed-in
// user after any await — an in-flight sync could write/overwrite after
// sign-out or account switch. The push body lives in the exported
// runCloudPush so the identity re-checks after every await are testable
// here (the repo has no DOM test environment, so the timer effect itself
// cannot be rendered in a test).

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
vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  keys: vi.fn(),
}));

import { countSnapshotQuestions, runCloudPush, type CloudPushDeps } from "./cloud-sync";
import type { CloudAppState, CloudSnapshot } from "@/lib/cloud-app-state";

const localSnapshot = { decks: [] } as unknown as CloudSnapshot;
const cloudSnapshot = { decks: [{ id: "cloud-deck" }] } as unknown as CloudSnapshot;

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

describe("runCloudPush (bug-bash-2 #5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pushes local changes and marks synced", async () => {
    const { deps } = buildHarness();

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", localSnapshot, "t1");
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t2", localSnapshot);
    expect(deps.setStatus).toHaveBeenCalledWith("syncing");
    expect(deps.setStatus).toHaveBeenCalledWith("synced");
    expect(deps.setError).toHaveBeenCalledWith(null);
  });

  it("does nothing when the snapshot already matches the last upload", async () => {
    const { deps } = buildHarness({
      getLastUploadedSerialized: vi.fn(() => JSON.stringify({ decks: [] })),
    });

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).not.toHaveBeenCalled();
    expect(deps.setStatus).not.toHaveBeenCalled();
  });

  it("abandons the push when the user signs out while the upload is in flight", async () => {
    const harness = buildHarness();
    vi.mocked(harness.deps.replaceCloudAppState).mockImplementation(async () => {
      harness.signOut();
      return "t2";
    });

    await runCloudPush(harness.deps);

    expect(harness.deps.markSynced).not.toHaveBeenCalled();
    expect(harness.deps.setStatus).not.toHaveBeenCalledWith("synced");
    expect(harness.deps.setError).not.toHaveBeenCalled();
  });

  it("abandons the push when the account switches while capturing the snapshot", async () => {
    const harness = buildHarness();
    vi.mocked(harness.deps.captureSnapshot).mockImplementation(async () => {
      harness.switchUser("user-2");
      return localSnapshot;
    });

    await runCloudPush(harness.deps);

    expect(harness.deps.replaceCloudAppState).not.toHaveBeenCalled();
    expect(harness.deps.setStatus).not.toHaveBeenCalled();
    expect(harness.deps.markSynced).not.toHaveBeenCalled();
  });

  it("downloads the cloud copy on conflict and marks synced", async () => {
    const { deps } = buildHarness({
      replaceCloudAppState: vi.fn(async () => null),
      loadCloudAppState: vi.fn(async () => ({ state: cloudSnapshot, updatedAt: "t9" })),
    });

    await runCloudPush(deps);

    expect(deps.saveRecoveryBackup).toHaveBeenCalledWith("user-1", localSnapshot);
    expect(deps.applySnapshot).toHaveBeenCalledWith(cloudSnapshot, localSnapshot);
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t9", cloudSnapshot);
    expect(deps.setStatus).toHaveBeenCalledWith("synced");
    expect(deps.setNotice).toHaveBeenCalledWith(
      "Cloud copy changed on another device — this device now matches it.",
    );
  });

  it("abandons the conflict download when the user signs out mid-download", async () => {
    const harness = buildHarness({
      replaceCloudAppState: vi.fn(async () => null),
    });
    vi.mocked(harness.deps.loadCloudAppState).mockImplementation(async () => {
      harness.signOut();
      return { state: cloudSnapshot, updatedAt: "t9" };
    });

    await runCloudPush(harness.deps);

    expect(harness.deps.applySnapshot).not.toHaveBeenCalled();
    expect(harness.deps.markSynced).not.toHaveBeenCalled();
    expect(harness.deps.setStatus).not.toHaveBeenCalledWith("synced");
  });

  it("reports the error when the upload fails", async () => {
    const { deps } = buildHarness({
      replaceCloudAppState: vi.fn(async () => {
        throw new Error("network down");
      }),
    });

    await runCloudPush(deps);

    expect(deps.setError).toHaveBeenCalledWith("network down");
    expect(deps.setStatus).toHaveBeenCalledWith("error");
  });

  it("does not report the error when the user signed out before the failure surfaces", async () => {
    const harness = buildHarness();
    vi.mocked(harness.deps.replaceCloudAppState).mockImplementation(async () => {
      harness.signOut();
      throw new Error("network down");
    });

    await runCloudPush(harness.deps);

    expect(harness.deps.setError).not.toHaveBeenCalled();
    expect(harness.deps.setStatus).not.toHaveBeenCalledWith("error");
  });
});

describe("runCloudPush empty-library guard (fix #1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const decksSnapshot = (count: number) =>
    ({
      decks: Array.from({ length: count }, (_, index) => ({ id: `deck-${index}` })),
    }) as unknown as CloudSnapshot;
  const emptySnapshot = { decks: [] } as unknown as CloudSnapshot;

  it("refuses to overwrite a non-empty cloud copy with an empty library", async () => {
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => emptySnapshot),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(decksSnapshot(1))),
    });

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).not.toHaveBeenCalled();
    // Critical: marking synced would make the next empty push look allowed.
    expect(deps.markSynced).not.toHaveBeenCalled();
    expect(deps.setNotice).toHaveBeenCalledWith(
      expect.stringContaining("Your cloud copy was kept"),
    );
  });

  it("allows an empty push when the last upload was empty too", async () => {
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => emptySnapshot),
      // Serialized differently from the new snapshot (extra empty field),
      // so the dedupe check does not short-circuit before the guard.
      getLastUploadedSerialized: vi.fn(() => JSON.stringify({ decks: [], courses: [] })),
    });

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", emptySnapshot, "t1");
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t2", emptySnapshot);
    expect(deps.saveRecoveryBackup).not.toHaveBeenCalled();
  });

  it("backs up the last-uploaded copy before a shrinking push replaces it", async () => {
    const before = decksSnapshot(10);
    const after = decksSnapshot(2);
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => after),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(before)),
    });

    await runCloudPush(deps);

    // The backup must be the copy about to be overwritten, not the new one.
    expect(deps.saveRecoveryBackup).toHaveBeenCalledWith("user-1", before);
    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", after, "t1");
    expect(
      vi.mocked(deps.saveRecoveryBackup).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(deps.replaceCloudAppState).mock.invocationCallOrder[0]);
  });

  it("does not back up a non-shrinking push", async () => {
    const before = decksSnapshot(10);
    const after = {
      decks: Array.from({ length: 10 }, (_, index) => ({ id: `renamed-${index}` })),
    } as unknown as CloudSnapshot;
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => after),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(before)),
    });

    await runCloudPush(deps);

    expect(deps.saveRecoveryBackup).not.toHaveBeenCalled();
    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", after, "t1");
  });

  it("explicit-wipe bypass: an empty library matching the last upload is a no-op, not a refusal", async () => {
    // After eraseCloudCopy marks the empty snapshot synced, the next
    // auto-push of the same empty library must neither push nor warn.
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => emptySnapshot),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(emptySnapshot)),
    });

    await runCloudPush(deps);

    expect(deps.replaceCloudAppState).not.toHaveBeenCalled();
    expect(deps.setNotice).not.toHaveBeenCalled();
  });
});

describe("countSnapshotQuestions with malformed containers (CodeRabbit round 2)", () => {
  it("counts only valid containers in array collections", () => {
    const malformed = {
      decks: [null, { questions: [{}, {}] }, "deck", { questions: "nope" }, undefined],
      modules: [null, { questions: [{}] }],
      papers: [{ questions: [{}, {}, {}] }, null, 42],
    } as unknown as CloudSnapshot;
    expect(countSnapshotQuestions(malformed)).toBe(6);
    const nonArray = {
      decks: { questions: [{}] },
      modules: null,
      papers: "papers",
    } as unknown as CloudSnapshot;
    expect(countSnapshotQuestions(nonArray)).toBe(0);
  });

  it("still pushes the repaired library when the baseline snapshot is malformed", async () => {
    // Baseline retained from a cloud snapshot with null containers; the
    // repaired local library must upload instead of dying in the
    // shrink-check question counter.
    const baseline = {
      decks: [null, { id: "deck-1", questions: Array.from({ length: 10 }, () => ({})) }],
      modules: [null],
      papers: [null],
    };
    const repaired = {
      decks: [{ id: "deck-1", questions: [{}] }],
    } as unknown as CloudSnapshot;
    const { deps } = buildHarness({
      captureSnapshot: vi.fn(async () => repaired),
      getLastUploadedSerialized: vi.fn(() => JSON.stringify(baseline)),
    });
    await runCloudPush(deps);
    expect(deps.replaceCloudAppState).toHaveBeenCalledWith("user-1", repaired, "t1");
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t2", repaired);
    expect(deps.setError).not.toHaveBeenCalledWith(expect.any(String));
  });
});
