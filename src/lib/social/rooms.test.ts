/**
 * Data-access tests for rooms.ts against a mocked Supabase client.
 *
 * Regression test for Item 13: refreshing mid-question in a live room
 * let you answer the same question twice for double points — the
 * answers array is the record, and submitRoomAnswer must refuse a
 * second answer for a question already in it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    | { ok: true; userId: string }
    | { ok: false; error: "signed-out"; message: string },
}));

vi.mock("./social-client", () => {
  const toSocialErrorCode = (e: { code?: string; status?: number }) =>
    e?.code === "PGRST116" || e?.status === 404 ? "not-found" : "unknown";
  const socialError = (error: string, message: string) => ({ ok: false, error, message });
  return {
    getSocialClient: () => mocks.client,
    requireSocialUser: () => Promise.resolve(mocks.auth),
    socialError,
    toSocialErrorCode,
    wrapQuery: (
      r: { data: unknown; error: { code?: string; status?: number; message?: string } | null },
      msg?: string,
    ) => {
      if (r.error)
        return socialError(
          toSocialErrorCode(r.error),
          r.error.message || msg || "Supabase request failed.",
        );
      if (r.data === null || r.data === undefined)
        return socialError("not-found", msg ?? "Not found.");
      return { ok: true, data: r.data };
    },
  };
});

import { submitRoomAnswer, subscribeToRoom } from "./rooms";

/** Thenable query builder that records every call, like supabase-js. */
type Call = [string, ...unknown[]];

class Builder {
  calls: Call[] = [];
  resolveWith: { data: unknown; error: unknown } = { data: null, error: null };

  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  update(...args: unknown[]) {
    this.calls.push(["update", ...args]);
    return this;
  }
  eq(...args: unknown[]) {
    this.calls.push(["eq", ...args]);
    return this;
  }
  order(...args: unknown[]) {
    this.calls.push(["order", ...args]);
    return this;
  }
  single(...args: unknown[]) {
    this.calls.push(["single", ...args]);
    return this;
  }
  then(
    onFulfilled: (v: { data: unknown; error: unknown }) => unknown,
    onRejected?: (e: unknown) => unknown,
  ) {
    return Promise.resolve(this.resolveWith).then(onFulfilled, onRejected);
  }
}

let builders: Builder[] = [];

function table(tableName: string) {
  expect(tableName).toBe("live_room_players");
  const b = new Builder();
  builders.push(b);
  return b;
}

const playerRow = (overrides: Record<string, unknown> = {}) => ({
  id: "player-1",
  room_id: "room-1",
  user_id: "user-a",
  display_name: "Alex",
  score: 10,
  correct_count: 1,
  answers: [] as { questionIndex: number; correct: boolean; timeMs: number }[],
  joined_at: "2026-12-01T00:00:00Z",
  last_seen_at: "2026-12-01T00:00:00Z",
  left_at: null,
  ...overrides,
});

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  builders = [];
  mocks.client = { from: vi.fn(table) };
});

describe("submitRoomAnswer — double-answer guard (Item 13)", () => {
  it("refuses a second answer for a question already in the answers array", async () => {
    const row = playerRow({
      answers: [{ questionIndex: 0, correct: true, timeMs: 5000 }],
      score: 15,
    });
    mocks.client.from = vi.fn(() => {
      const b = table("live_room_players");
      b.resolveWith = { data: row, error: null };
      return b;
    });
    const result = await submitRoomAnswer({
      roomId: "room-1",
      answer: { questionIndex: 0, correct: true, timeMs: 3000 },
      questionTimeLimitMs: 30_000,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("conflict");
    // The refusal happens before any write: only the player fetch ran.
    expect(builders).toHaveLength(1);
    expect(builders[0].calls.some(([m]) => m === "update")).toBe(false);
  });

  it("appends a first answer and adds its points", async () => {
    const row = playerRow();
    // Correct in 1000ms of 30000ms: 10 + 5 speed bonus = 15 points.
    const updated = playerRow({
      score: 25,
      correct_count: 2,
      answers: [{ questionIndex: 0, correct: true, timeMs: 1000 }],
    });
    let callCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("live_room_players");
      b.resolveWith = { data: callCount === 0 ? row : updated, error: null };
      callCount++;
      return b;
    });
    const result = await submitRoomAnswer({
      roomId: "room-1",
      answer: { questionIndex: 0, correct: true, timeMs: 1000 },
      questionTimeLimitMs: 30_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.score).toBe(25);
      expect(result.data.correct_count).toBe(2);
      expect(result.data.answers).toHaveLength(1);
    }
    expect(builders).toHaveLength(2);
    const updateCall = builders[1].calls.find(([m]) => m === "update");
    expect(updateCall).toBeDefined();
    const patch = updateCall![1] as { score: number; answers: unknown[] };
    expect(patch.score).toBe(25);
    expect(patch.answers).toHaveLength(1);
  });

  it("allows answering a different question after the first", async () => {
    const row = playerRow({
      answers: [{ questionIndex: 0, correct: true, timeMs: 5000 }],
      score: 15,
    });
    // Correct in 20000ms of 30000ms: 10 + 2 speed bonus = 12 points.
    const updated = playerRow({
      score: 27,
      correct_count: 2,
      answers: [
        { questionIndex: 0, correct: true, timeMs: 5000 },
        { questionIndex: 1, correct: true, timeMs: 20_000 },
      ],
    });
    let callCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("live_room_players");
      b.resolveWith = { data: callCount === 0 ? row : updated, error: null };
      callCount++;
      return b;
    });
    const result = await submitRoomAnswer({
      roomId: "room-1",
      answer: { questionIndex: 1, correct: true, timeMs: 20_000 },
      questionTimeLimitMs: 30_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.score).toBe(27);
      expect(result.data.answers).toHaveLength(2);
    }
  });
});

describe("subscribeToRoom — join-gap refetch (Item 76)", () => {
  it("refetches room + players when the channel reaches SUBSCRIBED", async () => {
    const roomRow = { id: "room-1", host_id: "user-a", status: "lobby" };
    const players = [playerRow()];
    // getRoom / listRoomPlayers resolve per table; the Builder is thenable.
    mocks.client.from = vi.fn((tableName: string) => {
      const b = new Builder();
      b.resolveWith = {
        data: tableName === "live_rooms" ? roomRow : players,
        error: null,
      };
      return b;
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const channelStub: any = {
      on(..._args: unknown[]) {
        return channelStub;
      },
      subscribe: vi.fn((_cb: (status: string) => void) => channelStub),
      track: vi.fn(() => Promise.resolve()),
      presenceState: () => ({}),
    };
    let captured: ((status: string) => void) | null = null;
    channelStub.subscribe = vi.fn((cb: (status: string) => void) => {
      captured = cb;
      return channelStub;
    });
    mocks.client.channel = vi.fn(() => channelStub);
    mocks.client.removeChannel = vi.fn();
    const onRoomChange = vi.fn();
    const onPlayersChange = vi.fn();
    const unsubscribe = subscribeToRoom("room-1", "user-a", "Alex", {
      onRoomChange,
      onPlayersChange,
    });
    expect(captured).not.toBeNull();
    captured!("SUBSCRIBED");
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(channelStub.track).toHaveBeenCalledWith({ user_id: "user-a", display_name: "Alex" });
    expect(onRoomChange).toHaveBeenCalledWith(expect.objectContaining({ id: "room-1" }));
    expect(onPlayersChange).toHaveBeenCalledWith(players);
    unsubscribe();
  });
});
