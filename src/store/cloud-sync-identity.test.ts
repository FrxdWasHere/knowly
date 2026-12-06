import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Item #2: signing out must release the sync identity keys — active-user,
// last-seen.<userId> and the account's local snapshot — so a later sign-in
// cannot mistake this device's (possibly erased, empty) library for the
// account's own newer edits. The clearing is gated on the library being
// effectively empty: a non-empty library must keep its identity, or
// signing out and back in would stop uploading its newer edits and a
// library belonging to another account would stop being recognisable as
// theirs. The provider's signed-out branch rides on these helpers (no DOM
// test env exists in this repo, so the branch itself is verified by
// typecheck, not a test).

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

import {
  clearAllLocalSnapshots,
  clearCloudSyncIdentity,
  clearSyncIdentityIfLibraryEmpty,
  deleteLocalSnapshot,
  isSyncIdentityUnchanged,
  listLocalSnapshots,
} from "./cloud-sync";

const ACTIVE_USER_KEY = "knowly.cloud-sync.active-user.v1";
const LAST_SEEN_PREFIX = "knowly.cloud-sync.last-seen.v1";
const LOCAL_SNAPSHOT_PREFIX = "knowly.cloud-sync.local-snapshot.v1";

// The test env is node, so localStorage does not exist: the active-user
// and last-seen keys (plain localStorage in cloud-sync.tsx) ride on this
// stub, while snapshots ride on the mocked IndexedDB storage above.
const localStore = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => localStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    localStore.set(key, value);
  },
  removeItem: (key: string) => {
    localStore.delete(key);
  },
};

function seedIdentity(userId: string) {
  localStorageStub.setItem(ACTIVE_USER_KEY, userId);
  localStorageStub.setItem(`${LAST_SEEN_PREFIX}.${userId}`, "2026-11-21T00:00:00.000Z");
  store.set(`${LOCAL_SNAPSHOT_PREFIX}.${userId}`, JSON.stringify({ decks: [{ id: "d1" }] }));
}

describe("clearCloudSyncIdentity (item #2)", () => {
  beforeEach(() => {
    localStore.clear();
    store.clear();
    vi.stubGlobal("localStorage", localStorageStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears all three keys for the account", async () => {
    seedIdentity("user-b");
    await clearCloudSyncIdentity("user-b");
    expect(localStore.get(ACTIVE_USER_KEY)).toBeUndefined();
    expect(localStore.get(`${LAST_SEEN_PREFIX}.user-b`)).toBeUndefined();
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-b`)).toBeUndefined();
  });

  it("leaves another account's keys alone", async () => {
    seedIdentity("user-a");
    // user-b has its own last-seen + snapshot, but the device library
    // belongs to user-a, so the active-user claim stays user-a.
    localStorageStub.setItem(`${LAST_SEEN_PREFIX}.user-b`, "2026-11-21T00:00:00.000Z");
    store.set(`${LOCAL_SNAPSHOT_PREFIX}.user-b`, JSON.stringify({ decks: [{ id: "d1" }] }));
    await clearCloudSyncIdentity("user-b");
    expect(localStore.get(ACTIVE_USER_KEY)).toBe("user-a");
    expect(localStore.get(`${LAST_SEEN_PREFIX}.user-a`)).toBe("2026-11-21T00:00:00.000Z");
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-a`)).toBeDefined();
    expect(localStore.get(`${LAST_SEEN_PREFIX}.user-b`)).toBeUndefined();
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-b`)).toBeUndefined();
  });

  it("is a no-op when the account has no identity keys", async () => {
    await expect(clearCloudSyncIdentity("user-b")).resolves.toBeUndefined();
  });
});

describe("clearSyncIdentityIfLibraryEmpty (item #2)", () => {
  beforeEach(() => {
    localStore.clear();
    store.clear();
    vi.stubGlobal("localStorage", localStorageStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears the three keys when the library is effectively empty", async () => {
    seedIdentity("user-b");
    const cleared = await clearSyncIdentityIfLibraryEmpty("user-b", {
      decks: [],
      courses: [],
      notes: { notebooks: [], pages: [] },
    });
    expect(cleared).toBe(true);
    expect(localStore.get(ACTIVE_USER_KEY)).toBeUndefined();
    expect(localStore.get(`${LAST_SEEN_PREFIX}.user-b`)).toBeUndefined();
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-b`)).toBeUndefined();
  });

  it("keeps all three keys when the library holds content", async () => {
    // A non-empty library signed out and back in must keep uploading its
    // newer edits, and must stay recognisable as its owner's.
    seedIdentity("user-b");
    const cleared = await clearSyncIdentityIfLibraryEmpty("user-b", {
      decks: [
        {
          id: "d1",
          title: "Test deck",
          subject: "Test",
          color: "#000000",
          tags: [],
          createdAt: 0,
          favorite: false,
          questions: [],
          masteredIds: [],
          bookmarks: [],
          notes: {},
        },
      ],
    });
    expect(cleared).toBe(false);
    expect(localStore.get(ACTIVE_USER_KEY)).toBe("user-b");
    expect(localStore.get(`${LAST_SEEN_PREFIX}.user-b`)).toBe("2026-11-21T00:00:00.000Z");
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-b`)).toBeDefined();
  });
});

describe("isSyncIdentityUnchanged (item #86)", () => {
  it("is true when the account is unchanged", () => {
    expect(isSyncIdentityUnchanged("user-a", "user-a")).toBe(true);
  });

  it("is false after a sign-out or an account switch", () => {
    // Signed out mid-sync: there is no current user any more.
    expect(isSyncIdentityUnchanged(null, "user-a")).toBe(false);
    expect(isSyncIdentityUnchanged(undefined, "user-a")).toBe(false);
    // Switched accounts mid-sync: a different user is current.
    expect(isSyncIdentityUnchanged("user-b", "user-a")).toBe(false);
  });
});

describe("local snapshot pruning (item 104)", () => {
  beforeEach(() => {
    localStore.clear();
    store.clear();
    vi.stubGlobal("localStorage", localStorageStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function seedSnapshot(userId: string, deckCount: number) {
    store.set(
      `${LOCAL_SNAPSHOT_PREFIX}.${userId}`,
      JSON.stringify({
        decks: Array.from({ length: deckCount }, (_, i) => ({ id: `d${i}` })),
        courses: [{ id: "c1" }],
      }),
    );
  }

  it("lists every account's stashed copy with counts and size", async () => {
    seedSnapshot("user-a", 2);
    seedSnapshot("user-b", 0);
    const listed = await listLocalSnapshots();
    expect(listed).toHaveLength(2);
    const a = listed.find((s) => s.userId === "user-a");
    expect(a?.deckCount).toBe(2);
    expect(a?.courseCount).toBe(1);
    expect(a?.byteSize).toBeGreaterThan(0);
    expect(listed.find((s) => s.userId === "user-b")?.deckCount).toBe(0);
  });

  it("lists a damaged copy so it can still be pruned", async () => {
    store.set(`${LOCAL_SNAPSHOT_PREFIX}.user-a`, "{not json");
    const listed = await listLocalSnapshots();
    expect(listed).toHaveLength(1);
    expect(listed[0].userId).toBe("user-a");
    expect(listed[0].deckCount).toBeNull();
    expect(listed[0].byteSize).toBeNull();
  });

  it("deletes one account's copy and leaves the others", async () => {
    seedSnapshot("user-a", 1);
    seedSnapshot("user-b", 1);
    await deleteLocalSnapshot("user-a");
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-a`)).toBeUndefined();
    expect(store.get(`${LOCAL_SNAPSHOT_PREFIX}.user-b`)).toBeDefined();
    expect(await listLocalSnapshots()).toHaveLength(1);
  });

  it("clearAllLocalSnapshots removes every stashed copy", async () => {
    seedSnapshot("user-a", 1);
    seedSnapshot("user-b", 3);
    await clearAllLocalSnapshots();
    expect(await listLocalSnapshots()).toHaveLength(0);
  });

  it("clearAllLocalSnapshots leaves non-snapshot keys alone", async () => {
    seedSnapshot("user-a", 1);
    store.set("knowly.cloud-sync.pre-download.v1.user-a.123", "{}");
    await clearAllLocalSnapshots();
    expect(store.get("knowly.cloud-sync.pre-download.v1.user-a.123")).toBe("{}");
  });
});
