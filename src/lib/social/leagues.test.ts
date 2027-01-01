/**
 * Data-access tests for leagues.ts against a mocked Supabase client.
 *
 * Item 77 (max-wins): a lower client-computed weekly total must never
 * overwrite a higher stored total for the same week. Item 80: standings
 * fall back to "Someone", never "Unknown", for a missing profile row.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    { ok: true; userId: string } | { ok: false; error: "signed-out"; message: string },
  friendIds: ["user-b"] as string[],
  profilesById: new Map<string, unknown>(),
}));

vi.mock("./social-client", () => {
  const socialError = (error: string, message: string) => ({ ok: false, error, message });
  return {
    getSocialClient: () => mocks.client,
    requireSocialUser: () => Promise.resolve(mocks.auth),
    socialError,
    toSocialErrorCode: () => "unknown",
    wrapQuery: (r: { data: unknown; error: { message?: string } | null }, msg?: string) =>
      r.error
        ? socialError("unknown", r.error.message || msg || "Supabase request failed.")
        : { ok: true, data: r.data },
  };
});

vi.mock("./friendships", () => ({
  getFriendIds: () => Promise.resolve({ ok: true, data: mocks.friendIds }),
}));

vi.mock("./profiles", () => ({
  getProfilesByIds: (ids: string[]) =>
    Promise.resolve({
      ok: true,
      data: ids
        .map((id) => mocks.profilesById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    }),
}));

import { getLeagueStandings, syncWeeklyXp, weeklyXpToPublish } from "./leagues";

/** Thenable query builder that records every call, like supabase-js. */
type Call = [string, ...unknown[]];

class Builder {
  calls: Call[] = [];
  resolveWith: { data: unknown; error: unknown } = { data: null, error: null };
  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  upsert(...args: unknown[]) {
    this.calls.push(["upsert", ...args]);
    return this;
  }
  eq(...args: unknown[]) {
    this.calls.push(["eq", ...args]);
    return this;
  }
  in(...args: unknown[]) {
    this.calls.push(["in", ...args]);
    return this;
  }
  single(...args: unknown[]) {
    this.calls.push(["single", ...args]);
    return this;
  }
  maybeSingle(...args: unknown[]) {
    this.calls.push(["maybeSingle", ...args]);
    return this;
  }
  then(
    onFulfilled: (v: { data: unknown; error: unknown }) => unknown,
    onRejected?: (e: unknown) => unknown,
  ) {
    return Promise.resolve(this.resolveWith).then(onFulfilled, onRejected);
  }
}

const WEEK = "2026-11-30"; // a Monday
const mondayNoon = new Date(2026, 10, 30, 12).getTime();

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  mocks.friendIds = ["user-b"];
  mocks.profilesById = new Map();
  mocks.client = { from: vi.fn(() => new Builder()) };
});

function mockLeagueEntries(existingXp: number | null, upsertedRow: unknown) {
  const builders: Builder[] = [];
  mocks.client.from = vi.fn((table: string) => {
    expect(table).toBe("league_entries");
    const b = new Builder();
    builders.push(b);
    // getMyWeeklyEntry reads first (maybeSingle), then the upsert runs.
    b.resolveWith =
      builders.length === 1
        ? {
            data:
              existingXp === null ? null : { user_id: "user-a", week_start: WEEK, xp: existingXp },
            error: null,
          }
        : { data: upsertedRow, error: null };
    return b;
  });
  return builders;
}

describe("syncWeeklyXp — max-wins guard (Item 77)", () => {
  it("never upserts a lower total over a higher stored total", async () => {
    const builders = mockLeagueEntries(500, {
      user_id: "user-a",
      week_start: WEEK,
      xp: 500,
    });
    const result = await syncWeeklyXp([{ date: mondayNoon, xpEarned: 120 }], WEEK);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 500 });
  });

  it("upserts the computed total when it beats the stored one", async () => {
    const builders = mockLeagueEntries(100, {
      user_id: "user-a",
      week_start: WEEK,
      xp: 300,
    });
    const result = await syncWeeklyXp([{ date: mondayNoon, xpEarned: 300 }], WEEK);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 300 });
  });

  it("upserts the computed total when no row exists yet", async () => {
    const builders = mockLeagueEntries(null, {
      user_id: "user-a",
      week_start: WEEK,
      xp: 80,
    });
    const result = await syncWeeklyXp([{ date: mondayNoon, xpEarned: 80 }], WEEK);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 80 });
  });
});

describe("syncWeeklyXp — inflated-total reconciliation", () => {
  // Ordinary 100 + legacy duel bonus 25 + live-room 30, all in the
  // week; the accumulator (and a previously published row) counted
  // all 155 before bonus/live-room XP was excluded from leagues.
  const history = [
    { date: mondayNoon, xpEarned: 100 },
    { date: mondayNoon, xpEarned: 25, isDuelWinBonus: true },
    { date: mondayNoon, xpEarned: 30, isLiveRoom: true },
  ];
  const accumulator = { [WEEK]: 155 };

  it("lowers a published total inflated by excluded XP to the corrected total", async () => {
    const builders = mockLeagueEntries(155, { user_id: "user-a", week_start: WEEK, xp: 100 });
    const result = await syncWeeklyXp(history, WEEK, accumulator);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 100 });
  });

  it("does not lower again once reconciled (one-time)", async () => {
    const builders = mockLeagueEntries(100, { user_id: "user-a", week_start: WEEK, xp: 100 });
    const result = await syncWeeklyXp(history, WEEK, accumulator);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 100 });
  });

  it("a stale device cannot lower a total whose gap exceeds the excluded XP", async () => {
    const builders = mockLeagueEntries(500, { user_id: "user-a", week_start: WEEK, xp: 500 });
    const result = await syncWeeklyXp(history, WEEK, accumulator);
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 500 });
  });

  it("weeklyXpToPublish: max-wins except an exactly-explained excess", () => {
    expect(weeklyXpToPublish(null, 80, 0)).toBe(80);
    expect(weeklyXpToPublish(100, 300, 0)).toBe(300);
    expect(weeklyXpToPublish(500, 120, 0)).toBe(500); // ordinary stale device
    expect(weeklyXpToPublish(500, 100, 55)).toBe(500); // gap larger than excluded
    expect(weeklyXpToPublish(155, 100, 55)).toBe(100); // exact inflation: evidence
    // A gap merely within the excluded XP is not evidence the stored
    // total contains it: 130 over a local 100 with 55 excluded is
    // just as consistent with 30 legitimate XP from another device.
    expect(weeklyXpToPublish(130, 100, 55)).toBe(130);
    // The CodeRabbit case: local 100, excluded 25, stored 120 keeps
    // the legitimate extra 20.
    expect(weeklyXpToPublish(120, 100, 25)).toBe(120);
    expect(weeklyXpToPublish(125, 100, 25)).toBe(100); // exact: stored held the bonus
  });

  it("preserves a legitimate extra over the local total despite visible excluded XP", async () => {
    // Local history resolves to 100 ordinary + 25 excluded duel
    // bonus; the stored 120 is 20 legitimate XP from another device,
    // not the bonus — syncing must not drag it down to 100.
    const builders = mockLeagueEntries(120, { user_id: "user-a", week_start: WEEK, xp: 120 });
    const result = await syncWeeklyXp(
      [
        { date: mondayNoon, xpEarned: 100 },
        { date: mondayNoon, xpEarned: 25, isDuelWinBonus: true },
      ],
      WEEK,
      { [WEEK]: 100 },
    );
    expect(result.ok).toBe(true);
    const upsert = builders[1].calls.find(([m]) => m === "upsert");
    expect(upsert?.[1]).toEqual({ user_id: "user-a", week_start: WEEK, xp: 120 });
  });
});

describe("getLeagueStandings (Item 80)", () => {
  it("calls a row-less friend Someone, never Unknown", async () => {
    mocks.profilesById = new Map([
      [
        "user-a",
        {
          id: "user-a",
          username: "me",
          display_name: "Me",
          avatar_emoji: "🧑",
          avatar_image: null,
          is_verified: false,
        },
      ],
    ]);
    const builders: Builder[] = [];
    mocks.client.from = vi.fn(() => {
      const b = new Builder();
      builders.push(b);
      b.resolveWith = {
        data: [
          { user_id: "user-a", xp: 100 },
          { user_id: "user-b", xp: 50 },
        ],
        error: null,
      };
      return b;
    });
    const result = await getLeagueStandings(WEEK);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.find((s) => s.user_id === "user-b")?.display_name).toBe("Someone");
      expect(result.data.some((s) => s.display_name === "Unknown")).toBe(false);
    }
  });
});
