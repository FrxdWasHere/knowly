import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Bug-bash-2 #13: recovery backups were write-only (nothing ever read them,
// no restore UI, keys never pruned) even though the Account page promised
// one. list/prune helpers are tested here; the Account-page listing and the
// restore callback ride on them and on the context (no DOM test env exists
// in this repo, so the page itself is verified by typecheck, not a test).

vi.mock("@/store/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("@/store/knowly", () => ({
  useKnowly: vi.fn(),
  withPreservedExamQuestions: (state: unknown) => state,
  withoutDeviceLocalSettings: (state: { settings?: Record<string, unknown> }) => {
    const { potatoMode: _deviceLocal, ...settings } = state.settings ?? {};
    void _deviceLocal;
    return { ...state, settings };
  },
}));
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
vi.mock("@/lib/cloud-local-content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cloud-local-content")>();
  return {
    exportCloudLocalContent: vi.fn(),
    replaceCloudLocalContent: vi.fn(),
    // Real shared sanitizer: saveRecoveryBackup routes through it.
    stripRestorePointDeviceSettings: actual.stripRestorePointDeviceSettings,
    subscribeCloudLocalContent: vi.fn(() => () => {}),
  };
});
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

import { listRecoveryBackups, pruneRecoveryBackups, saveRecoveryBackup } from "./cloud-sync";
import { setItem } from "@/lib/storage";

const PREFIX = "knowly.cloud-sync.pre-download.v1";

function seedBackup(userId: string, timestamp: number, snapshot: unknown) {
  store.set(`${PREFIX}.${userId}.${timestamp}`, JSON.stringify(snapshot));
}

function snapshotWith(decks: number, courses: number, sessions: number) {
  return {
    decks: Array.from({ length: decks }, (_, i) => i),
    courses: Array.from({ length: courses }, (_, i) => i),
    history: Array.from({ length: sessions }, (_, i) => i),
  };
}

describe("recovery backups (bug-bash-2 #13)", () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists one account's backups newest-first with library sizes", async () => {
    seedBackup("user-1", 1000, snapshotWith(1, 0, 2));
    seedBackup("user-1", 3000, snapshotWith(4, 2, 9));
    seedBackup("user-1", 2000, snapshotWith(2, 1, 5));
    seedBackup("user-2", 4000, snapshotWith(7, 7, 7));

    const backups = await listRecoveryBackups("user-1");

    expect(backups.map((backup) => backup.createdAt)).toEqual([3000, 2000, 1000]);
    expect(backups[0]).toMatchObject({ deckCount: 4, courseCount: 2, sessionCount: 9 });
    expect(backups[2]).toMatchObject({ deckCount: 1, courseCount: 0, sessionCount: 2 });
  });

  it("returns no backups for an account with none", async () => {
    seedBackup("user-2", 4000, snapshotWith(1, 1, 1));

    await expect(listRecoveryBackups("user-1")).resolves.toEqual([]);
  });

  it("still lists a damaged backup, with unknown size", async () => {
    store.set(`${PREFIX}.user-1.1000`, "{not json");

    const backups = await listRecoveryBackups("user-1");

    expect(backups).toEqual([
      {
        key: `${PREFIX}.user-1.1000`,
        createdAt: 1000,
        deckCount: null,
        courseCount: null,
        sessionCount: null,
      },
    ]);
  });

  it("prunes all but the latest two, leaving other accounts alone", async () => {
    seedBackup("user-1", 1000, snapshotWith(1, 0, 0));
    seedBackup("user-1", 2000, snapshotWith(2, 0, 0));
    seedBackup("user-1", 3000, snapshotWith(3, 0, 0));
    seedBackup("user-1", 4000, snapshotWith(4, 0, 0));
    seedBackup("user-2", 5000, snapshotWith(5, 0, 0));

    await pruneRecoveryBackups("user-1");

    const remaining = await listRecoveryBackups("user-1");
    expect(remaining.map((backup) => backup.createdAt)).toEqual([4000, 3000]);
    expect(store.has(`${PREFIX}.user-2.5000`)).toBe(true);
  });

  it("saving a backup prunes older ones to the latest two", async () => {
    seedBackup("user-1", 1000, snapshotWith(1, 0, 0));
    seedBackup("user-1", 2000, snapshotWith(2, 0, 0));
    vi.spyOn(Date, "now").mockReturnValue(3000);

    await saveRecoveryBackup("user-1", snapshotWith(3, 1, 1) as never);

    const remaining = await listRecoveryBackups("user-1");
    expect(remaining.map((backup) => backup.createdAt)).toEqual([3000, 2000]);
  });

  it("rejects when the backup write fails, so callers never replace un-backed-up work", async () => {
    // CodeRabbit, PR #78: the failure used to be logged and swallowed,
    // and the caller imported the cloud snapshot anyway.
    vi.mocked(setItem).mockRejectedValueOnce(new Error("quota exceeded"));
    await expect(saveRecoveryBackup("user-1", snapshotWith(1, 0, 0) as never)).rejects.toThrow(
      "could not be saved, so nothing was replaced",
    );
    await expect(listRecoveryBackups("user-1")).resolves.toEqual([]);
  });
});
