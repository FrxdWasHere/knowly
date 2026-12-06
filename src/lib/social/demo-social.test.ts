/**
 * Feature 139 — full offline demo social: duels, leagues, study rooms,
 * streak races and the activity feed serve seed data from the same
 * localStorage blob as friends and chat. Tests run against a stubbed
 * window.localStorage and the real `buildSampleSocial()` seed; the live
 * DB is never touched (no Supabase env vars in the test env, so
 * `getCurrentUserId()` returns null and `isDemoSocialActive()` reflects
 * the blob alone).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleSocial } from "../sample-social";
import { currentWeekStart } from "./leagues";
import {
  demoCloseStudyRoom,
  demoGetDuel,
  demoGetFriendsFeed,
  demoGetHeadToHead,
  demoGetLeagueStandings,
  demoGetMyWeeklyEntry,
  demoGetStreakRace,
  demoGetStudyRoom,
  demoLeaveStudyRoom,
  demoListMyDuels,
  demoListMyStreakRaces,
  demoListMyStudyRooms,
  demoListOpenRooms,
  demoListStudyRoomMembers,
  demoStartFocus,
  isDemoSocialActive,
  loadDemoSocial,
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
