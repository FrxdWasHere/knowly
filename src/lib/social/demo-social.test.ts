/**
 * Demo-social offline blob tests — Items 61/67 (unblock, group
 * management) plus feature 139 (full offline demo social: duels, leagues,
 * study rooms, streak races, activity feed). Everything runs against a
 * stubbed window.localStorage and local seed data; the live DB is never
 * touched (no Supabase env vars in the test env, so `getCurrentUserId()`
 * returns null and `isDemoSocialActive()` reflects the blob alone).
 *
 * The demo module reads `window.localStorage` lazily, so an in-memory
 * stub installed before each test is enough — no jsdom needed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleSocial } from "../sample-social";
import { currentWeekStart } from "./leagues";
import {
  demoCloseStudyRoom,
  demoDeleteGroupThread,
  demoGetDuel,
  demoGetFriendsFeed,
  demoGetHeadToHead,
  demoGetLeagueStandings,
  demoGetMyWeeklyEntry,
  demoGetShare,
  demoGetStreakRace,
  demoGetStudyRoom,
  demoLeaveStudyRoom,
  demoLeaveThread,
  demoListBlocked,
  demoListMyDuels,
  demoListMyStreakRaces,
  demoListMyStudyRooms,
  demoListOpenRooms,
  demoListStudyRoomMembers,
  demoListThreads,
  demoRemoveGroupMember,
  demoRenameGroup,
  demoSaveShare,
  demoStartFocus,
  demoUnblockUser,
  getDemoSocial,
  isDemoSocialActive,
  loadDemoSocial,
  type DemoSocialData,
} from "./demo-social";

type LocalStorageMock = {
  values: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
  readonly length: number;
};

function makeLocalStorageMock(): LocalStorageMock {
  const values = new Map<string, string>();
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    get length() {
      return values.size;
    },
  };
}

const storage = makeLocalStorageMock();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage: storage });
  loadDemoSocial(buildSampleSocial(Date.parse("2026-12-07T12:00:00Z")));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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
      {
        thread_id: "group-1",
        user_id: "user-b",
        role: "member",
        joined_at: "2026-12-01T01:00:00Z",
      },
      {
        thread_id: "group-1",
        user_id: "user-c",
        role: "member",
        joined_at: "2026-12-01T02:00:00Z",
      },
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
    // Feature 139 arrays: the unblock / group tests predate them, so they
    // start empty here.
    duels: [],
    leagueEntries: [],
    rooms: [],
    roomMembers: [],
    feed: [],
    streakRaces: [],
  };
}

describe("demo duels (feature 139)", () => {
  it("serves the seeded duels, newest first, with a status filter", async () => {
    expect(await isDemoSocialActive()).toBe(true);
    const all = await demoListMyDuels();
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.data.map((d) => d.id)).toEqual([
      "duel-demo-4",
      "duel-demo-1",
      "duel-demo-2",
      "duel-demo-3",
    ]);
    const completed = await demoListMyDuels("completed");
    expect(completed.ok && completed.data).toHaveLength(3);
  });

  it("reads one duel and reports a missing one", async () => {
    const found = await demoGetDuel("duel-demo-1");
    expect(found.ok && found.data.deck_title).toBe("Cell Biology Unit 2");
    const missing = await demoGetDuel("nope");
    expect(missing.ok).toBe(false);
  });

  it("computes head-to-head from the seeded duels", async () => {
    const maya = await demoGetHeadToHead("22222222-2222-4222-8222-222222222222");
    // d1: Alex beat Maya. d3: draw vs Maya. (d2 was Jordan.)
    expect(maya).toEqual({
      ok: true,
      data: { wins: 1, losses: 0, draws: 1, total: 2 },
    });
  });
});

describe("demo leagues (feature 139)", () => {
  it("ranks the seeded week with Alex on top", async () => {
    const week = currentWeekStart(new Date(Date.parse("2026-12-07T12:00:00Z")));
    const standings = await demoGetLeagueStandings(week);
    expect(standings.ok).toBe(true);
    if (!standings.ok) return;
    expect(standings.data).toHaveLength(6);
    expect(standings.data[0].user_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(standings.data[0].rank).toBe(1);
    expect(standings.data[0].is_me).toBe(true);
    expect(standings.data[0].xp).toBe(1240);
  });

  it("reads my weekly entry, and null for a week with no seed", async () => {
    const week = currentWeekStart(new Date(Date.parse("2026-12-07T12:00:00Z")));
    const mine = await demoGetMyWeeklyEntry(week);
    expect(mine.ok && mine.data?.xp).toBe(1240);
    const other = await demoGetMyWeeklyEntry("2026-01-05");
    expect(other.ok && other.data).toBeNull();
  });
});

describe("demo activity feed (feature 139)", () => {
  it("serves the seeded feed newest-first, friends only", async () => {
    const feed = await demoGetFriendsFeed();
    expect(feed.ok).toBe(true);
    if (!feed.ok) return;
    expect(feed.data).toHaveLength(5);
    expect(feed.data[0].event.action_type).toBe("quiz_completed");
    expect(feed.data[0].display_name).toBe("Maya Chen");
    expect(feed.data[1].is_me).toBe(true);
    expect(feed.data[1].event.action_type).toBe("duel_won");
    // The season-end event is in the seed too.
    expect(feed.data.some((item) => item.event.action_type === "rivalry_season_ended")).toBe(true);
  });
});

describe("demo study rooms (feature 139 + 140)", () => {
  it("lists open rooms and my rooms with members", async () => {
    const open = await demoListOpenRooms();
    expect(open.ok && open.data.map((r) => r.id)).toEqual(["room-demo-1", "room-demo-2"]);
    const mine = await demoListMyStudyRooms();
    expect(mine.ok && mine.data).toHaveLength(2);
    const members = await demoListStudyRoomMembers("room-demo-1");
    expect(members.ok && members.data.map((m) => m.display_name)).toEqual([
      "Alex Rivera",
      "Maya Chen",
      "Sofia Delgado",
    ]);
  });

  it("lets the demo host start focus, and forbids a non-host", async () => {
    const started = await demoStartFocus("room-demo-1");
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.data.focus_started_at).not.toBeNull();
    const forbidden = await demoStartFocus("room-demo-2");
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.error).toBe("forbidden");
  });

  it("hands the room over when the demo host leaves", async () => {
    // Alex hosts room-demo-1; Maya joined before Sofia, so she takes over.
    const left = await demoLeaveStudyRoom("room-demo-1");
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    expect(left.data.host_id).toBe("22222222-2222-4222-8222-222222222222");
    const room = await demoGetStudyRoom("room-demo-1");
    expect(room.ok && room.data.host_id).toBe("22222222-2222-4222-8222-222222222222");
    const members = await demoListStudyRoomMembers("room-demo-1");
    expect(members.ok && members.data.some((m) => m.user_id === left.data.host_id)).toBe(true);
    expect(members.ok && members.data.some((m) => m.display_name === "Alex Rivera")).toBe(false);
  });

  it("closing posts a recap to the demo feed", async () => {
    const closed = await demoCloseStudyRoom("room-demo-1");
    expect(closed.ok && closed.data.status).toBe("closed");
    const feed = await demoGetFriendsFeed();
    expect(feed.ok).toBe(true);
    if (!feed.ok) return;
    const recap = feed.data.find((item) => item.event.action_type === "study_room_recap");
    expect(recap?.event.deck_title).toBe("Bio Unit 2 cram");
  });
});

describe("demo streak races (feature 139)", () => {
  it("serves the seeded race", async () => {
    const races = await demoListMyStreakRaces();
    expect(races.ok && races.data.map((r) => r.id)).toEqual(["race-demo-1"]);
    const one = await demoGetStreakRace("race-demo-1");
    expect(one.ok && one.data.status).toBe("active");
    const missing = await demoGetStreakRace("nope");
    expect(missing.ok).toBe(false);
  });
});

describe("old demo blobs (pre-139, no new arrays)", () => {
  it("degrade to empty lists instead of crashing", async () => {
    const seed = buildSampleSocial(Date.parse("2026-12-07T12:00:00Z"));
    const oldBlob = { ...seed } as unknown as Record<string, unknown>;
    delete oldBlob.duels;
    delete oldBlob.leagueEntries;
    delete oldBlob.rooms;
    delete oldBlob.roomMembers;
    delete oldBlob.feed;
    delete oldBlob.streakRaces;
    loadDemoSocial(oldBlob as never);
    expect(await isDemoSocialActive()).toBe(true);
    const duels = await demoListMyDuels();
    expect(duels.ok).toBe(true);
    if (duels.ok) expect(duels.data).toEqual([]);
    expect((await demoListOpenRooms()).ok).toBe(true);
    expect((await demoGetFriendsFeed()).ok).toBe(true);
    expect((await demoGetLeagueStandings("2026-12-07")).ok).toBe(true);
  });
});

describe("demo unblock (Item 61)", () => {
  beforeEach(() => {
    storage.clear();
    loadDemoSocial(seed());
  });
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
  beforeEach(() => {
    storage.clear();
    loadDemoSocial(seed());
  });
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

describe("send-to-chat demo shares", () => {
  const resource = {
    title: "Bio Deck",
    resourceType: "deck" as const,
    payload: { version: 1 as const, resourceType: "deck" as const, title: "Bio Deck" },
  };

  it("round-trips a share through the blob and survives a reload", () => {
    const id = demoSaveShare(resource);
    expect(id.startsWith("share-")).toBe(true);
    expect(demoGetShare(id)).toEqual(resource);
    // A reload re-reads the same localStorage blob: the share is still there.
    const reloaded = getDemoSocial();
    expect(reloaded?.demoShares?.[id]).toEqual(resource);
    expect(demoGetShare(id)).toEqual(resource);
  });

  it("keeps several shares side by side and returns null for unknown ids", () => {
    const first = demoSaveShare(resource);
    const second = demoSaveShare({ ...resource, title: "Chem Deck" });
    expect(first).not.toBe(second);
    expect(demoGetShare(first)?.title).toBe("Bio Deck");
    expect(demoGetShare(second)?.title).toBe("Chem Deck");
    expect(demoGetShare("share-nope")).toBeNull();
  });

  it("stores into a blob that predates demoShares", () => {
    // buildSampleSocial seeds have no demoShares map — saving must not crash.
    expect(getDemoSocial()?.demoShares).toBeUndefined();
    const id = demoSaveShare(resource);
    expect(id.length).toBeGreaterThan(0);
    expect(demoGetShare(id)).toEqual(resource);
  });
});
