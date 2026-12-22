/**
 * Data-access tests for study-rooms.ts against a mocked Supabase client.
 *
 * Item 75 (host migration): a host leaving cleanly passes hosting to the
 * earliest-joined remaining member instead of closing the room, and a
 * crashed host's room can be claimed by the longest-present member still
 * here. Item 76 (join-gap refetch): the subscription refetches room +
 * members when it reaches SUBSCRIBED.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    { ok: true; userId: string } | { ok: false; error: "signed-out"; message: string },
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

import { claimStudyRoomHost, leaveStudyRoom, subscribeToStudyRoom } from "./study-rooms";

/** Thenable query builder that records every call, like supabase-js. */
type Call = [string, ...unknown[]];

class Builder {
  calls: Call[] = [];
  constructor(private resolve: (calls: Call[]) => { data: unknown; error: unknown }) {}
  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  update(...args: unknown[]) {
    this.calls.push(["update", ...args]);
    return this;
  }
  delete(...args: unknown[]) {
    this.calls.push(["delete", ...args]);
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
    return Promise.resolve(this.resolve(this.calls)).then(onFulfilled, onRejected);
  }
}

let builders: Builder[] = [];
let resolver: (table: string, calls: Call[]) => { data: unknown; error: unknown };

const roomRow = (overrides: Record<string, unknown> = {}) => ({
  id: "room-1",
  code: "ABC123",
  host_id: "host-1",
  title: "Night study",
  focus_minutes: 25,
  focus_started_at: null,
  status: "open",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

const memberRow = (overrides: Record<string, unknown> = {}) => ({
  room_id: "room-1",
  user_id: "user-a",
  display_name: "Alex",
  studying: "",
  joined_at: "2026-12-01T08:00:00Z",
  last_seen: "2026-12-01T09:59:00Z",
  ...overrides,
});

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  builders = [];
  resolver = () => ({ data: null, error: null });
  mocks.client = {
    from: vi.fn((table: string) => {
      const b = new Builder((calls) => resolver(table, calls));
      builders.push(b);
      return b;
    }),
    channel: vi.fn(() => channelStub),
    removeChannel: vi.fn(),
  };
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

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

describe("leaveStudyRoom — host migration (Item 75)", () => {
  it("passes hosting to the earliest-joined remaining member", async () => {
    // In join order, as the query's ORDER BY joined_at returns them.
    const remaining = [
      memberRow({ user_id: "user-c", joined_at: "2026-12-01T08:15:00Z" }),
      memberRow({ user_id: "user-b", joined_at: "2026-12-01T08:30:00Z" }),
    ];
    resolver = (table, calls) => {
      if (table === "study_rooms" && calls.some(([m]) => m === "update"))
        return { data: roomRow({ host_id: "user-c" }), error: null };
      if (table === "study_rooms") return { data: roomRow({ host_id: "user-a" }), error: null };
      if (table === "study_room_members" && calls.some(([m]) => m === "delete"))
        return { data: null, error: null };
      return { data: remaining, error: null };
    };
    const result = await leaveStudyRoom("room-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.host_id).toBe("user-c");
    const update = builders.find((b) => b.calls.some(([m]) => m === "update"));
    expect(update?.calls).toContainEqual(["update", { host_id: "user-c" }]);
    // No close: status was never set to closed.
    expect(
      builders.some((b) =>
        b.calls.some(([m, v]) => m === "update" && (v as { status?: string })?.status === "closed"),
      ),
    ).toBe(false);
  });

  it("closes the room when the host was the last member left", async () => {
    resolver = (table, calls) => {
      if (table === "study_rooms" && calls.some(([m]) => m === "update"))
        return { data: roomRow({ host_id: "user-a", status: "closed" }), error: null };
      if (table === "study_rooms") return { data: roomRow({ host_id: "user-a" }), error: null };
      if (table === "study_room_members" && calls.some(([m]) => m === "delete"))
        return { data: null, error: null };
      return { data: [], error: null };
    };
    const result = await leaveStudyRoom("room-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("closed");
    const update = builders.find((b) => b.calls.some(([m]) => m === "update"));
    expect(update?.calls).toContainEqual(["update", { status: "closed" }]);
  });

  it("leaves a non-host's room untouched", async () => {
    resolver = (table, calls) => {
      if (table === "study_rooms") return { data: roomRow({ host_id: "host-1" }), error: null };
      if (table === "study_room_members" && calls.some(([m]) => m === "delete"))
        return { data: null, error: null };
      return { data: [], error: null };
    };
    const result = await leaveStudyRoom("room-1");
    expect(result.ok).toBe(true);
    expect(builders.some((b) => b.calls.some(([m]) => m === "update"))).toBe(false);
  });
});

describe("claimStudyRoomHost (Item 75)", () => {
  // Relative to the real clock: isMemberAway() reads Date.now().
  const fresh = new Date(Date.now() - 60_000).toISOString();
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();

  it("lets the longest-present member claim an away host's room", async () => {
    const members = [
      memberRow({ user_id: "host-1", joined_at: "2026-12-01T08:00:00Z", last_seen: stale }),
      memberRow({ user_id: "user-a", joined_at: "2026-12-01T08:15:00Z", last_seen: fresh }),
      memberRow({ user_id: "user-b", joined_at: "2026-12-01T08:30:00Z", last_seen: fresh }),
    ];
    resolver = (table, calls) => {
      if (table === "study_rooms" && calls.some(([m]) => m === "update"))
        return { data: roomRow({ host_id: "user-a" }), error: null };
      if (table === "study_rooms") return { data: roomRow(), error: null };
      return { data: members, error: null };
    };
    const result = await claimStudyRoomHost("room-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.host_id).toBe("user-a");
    const update = builders.find((b) => b.calls.some(([m]) => m === "update"));
    expect(update?.calls).toContainEqual(["update", { host_id: "user-a" }]);
    expect(update?.calls).toContainEqual(["eq", "host_id", "host-1"]);
  });

  it("refuses when the host's heartbeat is still fresh", async () => {
    const members = [
      memberRow({ user_id: "host-1", joined_at: "2026-12-01T08:00:00Z", last_seen: fresh }),
      memberRow({ user_id: "user-a", joined_at: "2026-12-01T08:15:00Z", last_seen: fresh }),
    ];
    resolver = (table) => {
      if (table === "study_rooms") return { data: roomRow(), error: null };
      return { data: members, error: null };
    };
    const result = await claimStudyRoomHost("room-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("conflict");
    expect(builders.some((b) => b.calls.some(([m]) => m === "update"))).toBe(false);
  });

  it("refuses when someone else is the longest-present member", async () => {
    const members = [
      memberRow({ user_id: "host-1", joined_at: "2026-12-01T08:00:00Z", last_seen: stale }),
      memberRow({ user_id: "user-b", joined_at: "2026-12-01T08:10:00Z", last_seen: fresh }),
      memberRow({ user_id: "user-a", joined_at: "2026-12-01T08:15:00Z", last_seen: fresh }),
    ];
    resolver = (table) => {
      if (table === "study_rooms") return { data: roomRow(), error: null };
      return { data: members, error: null };
    };
    const result = await claimStudyRoomHost("room-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
  });

  it("returns the room as-is when I am already the host", async () => {
    resolver = (table) => {
      if (table === "study_rooms") return { data: roomRow({ host_id: "user-a" }), error: null };
      return { data: [], error: null };
    };
    const result = await claimStudyRoomHost("room-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.host_id).toBe("user-a");
    expect(builders.some((b) => b.calls.some(([m]) => m === "update"))).toBe(false);
  });
});

describe("subscribeToStudyRoom — join-gap refetch (Item 76)", () => {
  it("refetches room + members when the channel reaches SUBSCRIBED", async () => {
    const members = [memberRow()];
    resolver = (table) => {
      if (table === "study_rooms") return { data: roomRow(), error: null };
      return { data: members, error: null };
    };
    let captured: ((status: string) => void) | null = null;
    channelStub.subscribe = vi.fn((cb: (status: string) => void) => {
      captured = cb;
      return channelStub;
    });
    const onRoomChange = vi.fn();
    const onMembersChange = vi.fn();
    const unsubscribe = subscribeToStudyRoom("room-1", "user-a", "Alex", {
      onRoomChange,
      onMembersChange,
    });
    expect(captured).not.toBeNull();
    captured!("SUBSCRIBED");
    await flush();
    expect(channelStub.track).toHaveBeenCalledWith({ user_id: "user-a", display_name: "Alex" });
    expect(onRoomChange).toHaveBeenCalledWith(expect.objectContaining({ id: "room-1" }));
    expect(onMembersChange).toHaveBeenCalledWith(members);
    unsubscribe();
  });
});
