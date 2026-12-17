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

import { eraseExpectedUpdatedAt } from "./cloud-sync";
import type { CloudAppState } from "@/lib/cloud-app-state";

const emptyCopy: CloudAppState = {
  state: { decks: [], courses: [], modules: [], restorePoints: [] },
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

  it("uses the current revision when it matches the cache or there is no cache", () => {
    expect(eraseExpectedUpdatedAt(emptyCopy.updatedAt, fullCopy)).toBe(fullCopy.updatedAt);
    expect(eraseExpectedUpdatedAt(null, fullCopy)).toBe(fullCopy.updatedAt);
  });
});
