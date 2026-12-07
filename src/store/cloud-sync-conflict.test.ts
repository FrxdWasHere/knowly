import { beforeEach, describe, expect, it, vi } from "vitest";

// Item 142: when another device wins the push race, runCloudPush asks
// the user instead of silently downloading their copy.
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

import { runCloudPush, type CloudPushDeps } from "./cloud-sync";
import type { CloudAppState, CloudSnapshot } from "@/lib/cloud-app-state";
import type { SyncConflictChoice } from "@/lib/sync-conflict";

const mineSnapshot = {
  decks: [{ id: "mine-deck", title: "Biology", questions: [{}] }],
  courses: [],
  history: [],
} as unknown as CloudSnapshot;
const theirsSnapshot = {
  decks: [{ id: "theirs-deck", title: "Chemistry", questions: [{}] }],
  courses: [],
  history: [],
} as unknown as CloudSnapshot;

function buildHarness(choice: SyncConflictChoice) {
  const seenConflicts: unknown[] = [];
  const onConflict = vi.fn(async (conflict: unknown) => {
    seenConflicts.push(conflict);
    return choice;
  });
  const deps: CloudPushDeps = {
    userId: "user-1",
    isStillCurrent: () => true,
    captureSnapshot: vi.fn(async () => mineSnapshot),
    getLastUploadedSerialized: vi.fn(() => JSON.stringify({ decks: [] })),
    getRemoteUpdatedAt: vi.fn(() => "t1"),
    // First call (the push) loses the race; second call (after the
    // choice) wins.
    replaceCloudAppState: vi.fn(async () => null),
    loadCloudAppState: vi.fn(async (): Promise<CloudAppState | null> => ({
      state: theirsSnapshot,
      updatedAt: "t2",
    })),
    saveRecoveryBackup: vi.fn(async () => {}),
    applySnapshot: vi.fn(async () => {}),
    markSynced: vi.fn(),
    setStatus: vi.fn(),
    setNotice: vi.fn(),
    setError: vi.fn(),
    onConflict,
  };
  return { deps, onConflict, seenConflicts };
}

describe("runCloudPush sync conflict (item 142)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks the user instead of silently downloading their copy", async () => {
    const { deps, onConflict, seenConflicts } = buildHarness("theirs");
    await runCloudPush(deps);
    expect(onConflict).toHaveBeenCalledOnce();
    const conflict = seenConflicts[0] as {
      mine: { deckCount: number };
      theirs: { deckCount: number };
    };
    expect(conflict.mine.deckCount).toBe(1);
    expect(conflict.theirs.deckCount).toBe(1);
    // A recovery backup of my copy is saved before any choice applies.
    expect(deps.saveRecoveryBackup).toHaveBeenCalledWith("user-1", mineSnapshot);
  });

  it("'Take theirs' applies their copy, as before", async () => {
    const { deps } = buildHarness("theirs");
    await runCloudPush(deps);
    expect(deps.applySnapshot).toHaveBeenCalledWith(theirsSnapshot);
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t2", theirsSnapshot);
    expect(deps.setStatus).toHaveBeenCalledWith("synced");
  });

  it("'Keep mine' uploads my copy over theirs", async () => {
    const { deps } = buildHarness("mine");
    vi.mocked(deps.replaceCloudAppState).mockResolvedValueOnce(null).mockResolvedValueOnce("t3");
    await runCloudPush(deps);
    expect(deps.replaceCloudAppState).toHaveBeenLastCalledWith("user-1", mineSnapshot, "t2");
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t3", mineSnapshot);
  });

  it("'Keep both' uploads my library plus their decks as copies", async () => {
    const { deps } = buildHarness("both");
    vi.mocked(deps.replaceCloudAppState).mockResolvedValueOnce(null).mockResolvedValueOnce("t3");
    await runCloudPush(deps);
    const uploaded = vi.mocked(deps.replaceCloudAppState).mock.calls[1][1];
    expect(uploaded.decks).toHaveLength(2);
    expect(uploaded.decks?.[1]?.title).toBe("Chemistry (from other device)");
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t3", uploaded);
  });

  it("without a conflict handler it keeps the old silent-download behaviour", async () => {
    const { deps } = buildHarness("theirs");
    delete deps.onConflict;
    await runCloudPush(deps);
    expect(deps.applySnapshot).toHaveBeenCalledWith(theirsSnapshot);
    expect(deps.markSynced).toHaveBeenCalledWith("user-1", "t2", theirsSnapshot);
  });
});
