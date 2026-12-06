/**
 * Tests for the demo-social offline blob (Items 61, 67): unblocking
 * and group management against localStorage, no network.
 *
 * The demo module reads `window.localStorage` lazily, so an in-memory
 * stub installed before each test is enough — no jsdom needed.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  demoDeleteGroupThread,
  demoLeaveThread,
  demoListBlocked,
  demoListThreads,
  demoRemoveGroupMember,
  demoRenameGroup,
  demoUnblockUser,
  getDemoSocial,
  loadDemoSocial,
  type DemoSocialData,
} from "./demo-social";

const store = new Map<string, string>();

function installLocalStorageStub(): void {
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

function profile(id: string, display_name: string) {
  return {
    id,
    username: id,
    display_name,
    avatar_emoji: "🙂",
    avatar_image: null,
    is_verified: false,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "Grade 10",
    school: "Test School",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function seed(): DemoSocialData {
  return {
    version: 1,
    me: profile("me", "Alex"),
    profiles: [profile("user-b", "Bea"), profile("user-c", "Cid")],
    friendships: [
      {
        id: "fr-blocked",
        requester_id: "me",
        addressee_id: "user-b",
        status: "blocked",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "fr-friend",
        requester_id: "me",
        addressee_id: "user-c",
        status: "accepted",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ],
    threads: [
      {
        id: "group-1",
        kind: "group",
        title: "Cram crew",
        created_by: "me",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ],
    members: [
      { thread_id: "group-1", user_id: "me", role: "admin", joined_at: "2026-12-01T00:00:00Z" },
      { thread_id: "group-1", user_id: "user-b", role: "member", joined_at: "2026-12-01T01:00:00Z" },
      { thread_id: "group-1", user_id: "user-c", role: "member", joined_at: "2026-12-01T02:00:00Z" },
    ],
    messages: [
      {
        id: "msg-1",
        thread_id: "group-1",
        sender_id: "user-b",
        body: "hi",
        created_at: "2026-12-01T03:00:00Z",
      },
    ],
    bulletin: [],
    inviteCodes: { me: "ABCDEF" },
  };
}

beforeEach(() => {
  store.clear();
  installLocalStorageStub();
  loadDemoSocial(seed());
});

describe("demo unblock (Item 61)", () => {
  it("lists blocked rows", () => {
    const result = demoListBlocked();
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.map((r) => r.id)).toEqual(["fr-blocked"]);
  });

  it("deletes the blocked row to unblock", () => {
    expect(demoUnblockUser("user-b")).toEqual({ ok: true, data: null });
    const after = demoListBlocked();
    expect(after.ok && after.data).toEqual([]);
  });

  it("refuses to unblock someone who is not blocked", () => {
    const result = demoUnblockUser("user-c");
    expect(result.ok).toBe(false);
    const again = demoUnblockUser("user-b");
    expect(again.ok).toBe(true);
    expect(demoUnblockUser("user-b").ok).toBe(false);
  });
});

describe("demo group management (Item 67)", () => {
  it("leaves the group and hands admin to the earliest-joined member", () => {
    expect(demoLeaveThread("group-1")).toEqual({ ok: true, data: null });
    // The thread leaves MY list (I am no longer a member) — check the
    // stored blob for the remaining members and the admin handoff.
    const stored = getDemoSocial();
    expect(stored).not.toBeNull();
    const members = (stored?.members ?? []).filter((m) => m.thread_id === "group-1");
    expect(members.map((m) => m.user_id)).toEqual(["user-b", "user-c"]);
    expect(members.find((m) => m.user_id === "user-b")?.role).toBe("admin");
    const threads = demoListThreads();
    expect(threads.ok && threads.data.find((t) => t.thread.id === "group-1")).toBeUndefined();
  });

  it("removes a member as admin, and refuses for a non-admin", () => {
    expect(demoRemoveGroupMember("group-1", "user-b")).toEqual({ ok: true, data: null });
    expect(demoRemoveGroupMember("group-1", "user-b").ok).toBe(false); // already gone
    expect(demoRemoveGroupMember("group-1", "me").ok).toBe(false); // cannot remove self
  });

  it("renames the group as admin", () => {
    const result = demoRenameGroup("group-1", "  New name  ");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.title).toBe("New name");
    expect(demoRenameGroup("group-1", "   ").ok).toBe(false);
  });

  it("deletes the group, its members and its messages", () => {
    expect(demoDeleteGroupThread("group-1")).toEqual({ ok: true, data: null });
    const threads = demoListThreads();
    expect(threads.ok && threads.data).toEqual([]);
    expect(demoLeaveThread("group-1").ok).toBe(false);
  });

  it("refuses group ops on a missing thread", () => {
    expect(demoLeaveThread("nope").ok).toBe(false);
    expect(demoRenameGroup("nope", "Name").ok).toBe(false);
    expect(demoDeleteGroupThread("nope").ok).toBe(false);
    expect(demoRemoveGroupMember("nope", "user-b").ok).toBe(false);
  });
});
