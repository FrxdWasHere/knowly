/**
 * Data-access tests for streak-races.ts against a mocked Supabase client.
 *
 * Item 78: creating a race checks friendship first — the picker is not
 * the enforcement.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    { ok: true; userId: string } | { ok: false; error: "signed-out"; message: string },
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

const friendMocks = vi.hoisted(() => ({
  areFriends: true,
}));

vi.mock("./friendships", () => ({
  areFriends: (_id: string) => Promise.resolve({ ok: true, data: friendMocks.areFriends }),
}));

import { createStreakRace } from "./streak-races";

/** Thenable query builder that records every call, like supabase-js. */
class Builder {
  calls: [string, ...unknown[]][] = [];
  resolveWith: { data: unknown; error: unknown } = { data: null, error: null };
  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  insert(...args: unknown[]) {
    this.calls.push(["insert", ...args]);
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

let lastBuilder: Builder | null = null;

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  friendMocks.areFriends = true;
  lastBuilder = null;
  mocks.client = {
    from: vi.fn(() => {
      lastBuilder = new Builder();
      lastBuilder.resolveWith = {
        data: {
          id: "race-1",
          player_a_id: "user-a",
          player_b_id: "user-b",
          duration_days: 7,
          status: "pending",
        },
        error: null,
      };
      return lastBuilder;
    }),
  };
});

describe("createStreakRace — friendship check (Item 78)", () => {
  it("creates the race when the other player is a friend", async () => {
    const result = await createStreakRace({ friend_id: "user-b", duration_days: 7 });
    expect(result.ok).toBe(true);
    expect(lastBuilder?.calls.some(([m]) => m === "insert")).toBe(true);
  });

  it("refuses to race a stranger before touching the table", async () => {
    friendMocks.areFriends = false;
    const result = await createStreakRace({ friend_id: "user-b", duration_days: 7 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
    expect(lastBuilder).toBeNull();
  });
});
