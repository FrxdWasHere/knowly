import { beforeEach, describe, expect, it, vi } from "vitest";

// CodeRabbit, PR #78: the initial-sync conflict fallback replaced the
// live local library on three unguarded assumptions — the account was
// still current after the recovery-backup await, the backup had
// actually saved, and the library had not been edited since the
// snapshot capture. A mid-apply failure could also split the library
// across versions. These tests pin the guarded replacement
// (applySnapshotWithRecoveryBackup) and the preflight/rollback apply
// (applyCloudSnapshot).

vi.mock("@/store/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("@/store/knowly", () => ({ useKnowly: vi.fn(), withoutDeviceLocalSettings: vi.fn() }));
vi.mock("@/lib/cloud-app-state", () => ({
  createCloudAppState: vi.fn(),
  loadCloudAppState: vi.fn(),
  overwriteCloudAppState: vi.fn(),
  replaceCloudAppState: vi.fn(),
}));
vi.mock("@/lib/notes/db", () => ({
  exportAllNotes: vi.fn(),
  replaceAllNotes: vi.fn(async () => {}),
  subscribeNotesChanges: vi.fn(() => () => {}),
}));
vi.mock("@/lib/cloud-local-content", () => ({
  exportCloudLocalContent: vi.fn(),
  // Mirrors the real shape check closely enough for preflight tests.
  isValidCloudLocalContent: (content: unknown) => {
    if (!content || typeof content !== "object") return false;
    const candidate = content as { restorePoints?: unknown; modulePrintPages?: unknown };
    return (
      Array.isArray(candidate.restorePoints) &&
      candidate.restorePoints.every(
        (point) =>
          point !== null &&
          typeof point === "object" &&
          typeof (point as { id?: unknown }).id === "string",
      ) &&
      candidate.modulePrintPages !== null &&
      typeof candidate.modulePrintPages === "object" &&
      !Array.isArray(candidate.modulePrintPages)
    );
  },
  replaceCloudLocalContent: vi.fn(async () => {}),
  subscribeCloudLocalContent: vi.fn(() => () => {}),
}));
vi.mock("@/lib/avatar-store", () => ({ saveAvatar: vi.fn(async () => {}) }));
vi.mock("@/lib/storage", () => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  keys: vi.fn(),
}));

import {
  applyCloudSnapshot,
  applySnapshotWithRecoveryBackup,
  type SafeSnapshotApplyDeps,
} from "./cloud-sync";
import { replaceAllNotes } from "@/lib/notes/db";
import { replaceCloudLocalContent } from "@/lib/cloud-local-content";
import type { CloudSnapshot } from "@/lib/cloud-app-state";

const localSnapshot = {
  decks: [{ id: "local-deck" }],
  journal: [{ id: "entry-1" }],
  restorePoints: [],
  modulePrintPages: {},
  notes: { notebooks: [{ id: "nb-local" }], pages: [{ id: "page-local" }] },
} as unknown as CloudSnapshot;

const editedSnapshot = {
  ...localSnapshot,
  journal: [{ id: "entry-1" }, { id: "entry-2" }],
} as unknown as CloudSnapshot;

const cloudSnapshot = {
  decks: [{ id: "cloud-deck" }],
  journal: [],
  restorePoints: [],
  modulePrintPages: {},
  notes: { notebooks: [{ id: "nb-cloud" }], pages: [{ id: "page-cloud" }] },
} as unknown as CloudSnapshot;

function buildDeps(overrides: Partial<SafeSnapshotApplyDeps> = {}): SafeSnapshotApplyDeps {
  return {
    userId: "user-1",
    snapshot: cloudSnapshot,
    isStillCurrent: () => true,
    captureSnapshot: vi.fn(async () => localSnapshot),
    saveRecoveryBackup: vi.fn(async () => {}),
    applySnapshot: vi.fn(async () => {}),
    baselineSnapshot: localSnapshot,
    ...overrides,
  };
}

describe("applySnapshotWithRecoveryBackup (CodeRabbit, PR #78)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("backs the outgoing library up, then applies, passing it for rollback", async () => {
    const deps = buildDeps();
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("applied");
    expect(deps.saveRecoveryBackup).toHaveBeenCalledWith("user-1", localSnapshot);
    expect(deps.applySnapshot).toHaveBeenCalledWith(cloudSnapshot, localSnapshot);
    expect(vi.mocked(deps.saveRecoveryBackup).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(deps.applySnapshot).mock.invocationCallOrder[0],
    );
  });

  it("does not apply when the account changes during the backup", async () => {
    let current = true;
    const deps = buildDeps({
      isStillCurrent: () => current,
      saveRecoveryBackup: vi.fn(async () => {
        current = false;
      }),
    });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("cancelled");
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });

  it("does not apply when the recovery backup fails", async () => {
    const deps = buildDeps({
      saveRecoveryBackup: vi.fn(async () => {
        throw new Error("storage full");
      }),
    });
    await expect(applySnapshotWithRecoveryBackup(deps)).rejects.toThrow("storage full");
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });

  it("aborts when the library was edited after the baseline capture", async () => {
    const deps = buildDeps({ captureSnapshot: vi.fn(async () => editedSnapshot) });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("local-changed");
    expect(deps.saveRecoveryBackup).not.toHaveBeenCalled();
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });

  it("aborts when an edit lands during the backup wait (snapshot comparison)", async () => {
    const captureSnapshot = vi
      .fn()
      .mockResolvedValueOnce(localSnapshot)
      .mockResolvedValueOnce(editedSnapshot);
    const deps = buildDeps({ captureSnapshot });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("local-changed");
    expect(deps.saveRecoveryBackup).toHaveBeenCalledWith("user-1", localSnapshot);
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });

  it("aborts when the revision token moves during the backup wait", async () => {
    let revision = 1;
    const deps = buildDeps({
      getLocalRevision: () => revision,
      baselineRevision: 1,
      saveRecoveryBackup: vi.fn(async () => {
        revision = 2;
      }),
    });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("local-changed");
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });

  it("skips a second backup when the baseline backup was already saved", async () => {
    const deps = buildDeps({ baselineBackupSaved: true });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("applied");
    expect(deps.saveRecoveryBackup).not.toHaveBeenCalled();
    expect(deps.applySnapshot).toHaveBeenCalledWith(cloudSnapshot, localSnapshot);
  });

  it("still aborts on drift when the baseline backup was already saved", async () => {
    const deps = buildDeps({
      baselineBackupSaved: true,
      captureSnapshot: vi.fn(async () => editedSnapshot),
    });
    await expect(applySnapshotWithRecoveryBackup(deps)).resolves.toBe("local-changed");
    expect(deps.applySnapshot).not.toHaveBeenCalled();
  });
});

describe("applyCloudSnapshot preflight and rollback (CodeRabbit, PR #78)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(replaceCloudLocalContent).mockResolvedValue(undefined);
    vi.mocked(replaceAllNotes).mockResolvedValue(undefined);
  });

  it("preflights saved content before touching any store", async () => {
    const importState = vi.fn<(json: string) => boolean>(() => true);
    const invalid = {
      ...cloudSnapshot,
      restorePoints: [{ nope: true }],
    } as unknown as CloudSnapshot;
    await expect(applyCloudSnapshot(invalid, importState, localSnapshot)).rejects.toThrow(
      "invalid saved content",
    );
    expect(importState).not.toHaveBeenCalled();
    expect(replaceCloudLocalContent).not.toHaveBeenCalled();
    expect(replaceAllNotes).not.toHaveBeenCalled();
  });

  it("preflights notebooks before touching any store", async () => {
    const importState = vi.fn<(json: string) => boolean>(() => true);
    const invalid = {
      ...cloudSnapshot,
      notes: { notebooks: [{ title: "no id" }], pages: [] },
    } as unknown as CloudSnapshot;
    await expect(applyCloudSnapshot(invalid, importState, localSnapshot)).rejects.toThrow(
      "invalid notebooks",
    );
    expect(importState).not.toHaveBeenCalled();
    expect(replaceCloudLocalContent).not.toHaveBeenCalled();
    expect(replaceAllNotes).not.toHaveBeenCalled();
  });

  it("rolls the core library back when saved content fails mid-apply", async () => {
    const importState = vi.fn<(json: string) => boolean>(() => true);
    vi.mocked(replaceCloudLocalContent)
      .mockRejectedValueOnce(new Error("restore points too large"))
      .mockResolvedValue(undefined);
    await expect(applyCloudSnapshot(cloudSnapshot, importState, localSnapshot)).rejects.toThrow(
      "restore points too large",
    );
    // Core imported from the cloud, then rolled back to the outgoing
    // library; saved content rolled back too; notebooks never touched.
    expect(importState).toHaveBeenCalledTimes(2);
    expect(JSON.parse(importState.mock.calls[0][0]).decks).toEqual([{ id: "cloud-deck" }]);
    expect(JSON.parse(importState.mock.calls[1][0]).decks).toEqual([{ id: "local-deck" }]);
    expect(replaceCloudLocalContent).toHaveBeenLastCalledWith({
      restorePoints: [],
      modulePrintPages: {},
    });
    expect(replaceAllNotes).not.toHaveBeenCalled();
  });

  it("rolls saved content and core back when notebooks fail mid-apply", async () => {
    const importState = vi.fn<(json: string) => boolean>(() => true);
    vi.mocked(replaceAllNotes)
      .mockRejectedValueOnce(new Error("quota"))
      .mockResolvedValue(undefined);
    await expect(applyCloudSnapshot(cloudSnapshot, importState, localSnapshot)).rejects.toThrow(
      "quota",
    );
    expect(replaceAllNotes).toHaveBeenLastCalledWith({
      notebooks: [{ id: "nb-local" }],
      pages: [{ id: "page-local" }],
    });
    expect(importState).toHaveBeenCalledTimes(2);
    expect(JSON.parse(importState.mock.calls[1][0]).decks).toEqual([{ id: "local-deck" }]);
  });

  it("applies every store on the happy path", async () => {
    const importState = vi.fn<(json: string) => boolean>(() => true);
    await applyCloudSnapshot(cloudSnapshot, importState, localSnapshot);
    expect(importState).toHaveBeenCalledTimes(1);
    expect(replaceCloudLocalContent).toHaveBeenCalledWith({
      restorePoints: [],
      modulePrintPages: {},
    });
    expect(replaceAllNotes).toHaveBeenCalledWith({
      notebooks: [{ id: "nb-cloud" }],
      pages: [{ id: "page-cloud" }],
    });
  });
});
