/**
 * Data-access tests for friendships.ts against a mocked Supabase client.
 *
 * The live DB is never touched: `social-client` is mocked (vi.hoisted
 * state), so these tests cover the query the accept flow actually sends —
 * which side of the pair it filters on, and which status transitions it
 * allows — without a network round-trip.
 *
 * Regression context (Knowly 5.2.1): Fred reported "i cant see where to
 * accept friend requests". The accept UPDATE itself was fine, but the
 * incoming list had to return exactly the pending rows addressed to the
 * caller — and the accept query had to constrain the row to the addressee
 * — for the Friends panel to render an Accept button at all.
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

import {
  acceptFriendRequest,
  declineFriendRequest,
  listBlocked,
  listIncomingRequests,
  listOutgoingRequests,
  sendFriendRequest,
  unblockUser,
} from "./friendships";

/** Thenable query builder that records every call, like supabase-js. */
type Call = [string, ...unknown[]];

class Builder {
  calls: Call[] = [];
  resolveWith: { data: unknown; error: unknown } = { data: null, error: null };

  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  insert(...args: unknown[]) {
    this.calls.push(["insert", ...args]);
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
  or(...args: unknown[]) {
    this.calls.push(["or", ...args]);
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

let lastBuilder: Builder | null = null;

function table(tableName: string) {
  expect(tableName).toBe("friendships");
  lastBuilder = new Builder();
  return lastBuilder;
}

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "f-1",
  requester_id: "user-b",
  addressee_id: "user-a",
  status: "pending",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

function hasCall(builder: Builder, method: string, ...args: unknown[]) {
  return builder.calls.some(
    ([m, ...rest]) => m === method && JSON.stringify(rest) === JSON.stringify(args),
  );
}

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  lastBuilder = null;
  mocks.client = { from: vi.fn(table) };
});

describe("listIncomingRequests", () => {
  it("asks for pending rows addressed to me — and only those", async () => {
    const incoming = row();
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: [incoming], error: null };
      return b;
    });
    const result = await listIncomingRequests();
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual([incoming]);
    expect(lastBuilder).not.toBeNull();
    expect(hasCall(lastBuilder!, "eq", "status", "pending")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "addressee_id", "user-a")).toBe(true);
    // Outgoing rows must never be mixed in: no requester-side filter here.
    expect(hasCall(lastBuilder!, "eq", "requester_id", "user-a")).toBe(false);
  });
});

describe("listOutgoingRequests", () => {
  it("asks for pending rows I sent — the mirror image of incoming", async () => {
    const outgoing = row({ requester_id: "user-a", addressee_id: "user-b" });
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: [outgoing], error: null };
      return b;
    });
    const result = await listOutgoingRequests();
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual([outgoing]);
    expect(hasCall(lastBuilder!, "eq", "status", "pending")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "requester_id", "user-a")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "addressee_id", "user-a")).toBe(false);
  });
});

describe("acceptFriendRequest", () => {
  it("lets the addressee accept a pending request by its friendship id", async () => {
    const accepted = row({ status: "accepted" });
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: accepted, error: null };
      return b;
    });
    const result = await acceptFriendRequest("f-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("accepted");
    expect(hasCall(lastBuilder!, "update", { status: "accepted" })).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "id", "f-1")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "addressee_id", "user-a")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "status", "pending")).toBe(true);
  });

  it("cannot accept an outgoing request: the addressee filter matches no row", async () => {
    // The requester calling accept on their own outgoing row: the query's
    // addressee_id = me filter matches nothing, so PostgREST .single()
    // reports zero rows (PGRST116) and the caller gets not-found — never
    // an accepted row.
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = {
        data: null,
        error: {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
        },
      };
      return b;
    });
    const result = await acceptFriendRequest("f-1");
    expect(result).toEqual({
      ok: false,
      error: "not-found",
      message: "JSON object requested, multiple (or no) rows returned",
    });
    expect(hasCall(lastBuilder!, "eq", "addressee_id", "user-a")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "status", "pending")).toBe(true);
  });
});

describe("declineFriendRequest", () => {
  it("lets the addressee decline a pending request by its friendship id", async () => {
    const declined = row({ status: "declined" });
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: declined, error: null };
      return b;
    });
    const result = await declineFriendRequest("f-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("declined");
    expect(hasCall(lastBuilder!, "update", { status: "declined" })).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "id", "f-1")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "addressee_id", "user-a")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "status", "pending")).toBe(true);
  });
});

describe("sendFriendRequest — declined revival (Item 12)", () => {
  it("revives a declined row to pending instead of failing on the pair slot", async () => {
    // Declined long enough ago that the 30-day re-ask cooldown
    // (FOSS audit item 22) has passed; revival then proceeds.
    const declined = row({
      status: "declined",
      requester_id: "user-a",
      addressee_id: "user-b",
      updated_at: "2026-10-01T00:00:00Z",
    });
    const revived = row({ status: "pending", requester_id: "user-a", addressee_id: "user-b" });
    const builders: Builder[] = [];
    let callCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      // First call is the pair lookup; the second is the revive update.
      b.resolveWith = { data: callCount === 0 ? declined : revived, error: null };
      callCount++;
      builders.push(b);
      return b;
    });
    const result = await sendFriendRequest("user-b");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("pending");
    expect(builders).toHaveLength(2);
    expect(hasCall(builders[0], "maybeSingle")).toBe(true);
    // Party-pin: revive re-states exactly me -> the person asked.
    expect(
      hasCall(builders[1], "update", {
        status: "pending",
        requester_id: "user-a",
        addressee_id: "user-b",
      }),
    ).toBe(true);
    expect(hasCall(builders[1], "eq", "id", "f-1")).toBe(true);
    expect(hasCall(builders[1], "eq", "status", "declined")).toBe(true);
    // No insert: the pair slot was reused, not re-created.
    expect(builders.some((b) => b.calls.some(([m]) => m === "insert"))).toBe(false);
  });

  it("still refuses a blocked pair", async () => {
    const blocked = row({ status: "blocked", requester_id: "user-a", addressee_id: "user-b" });
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: blocked, error: null };
      return b;
    });
    const result = await sendFriendRequest("user-b");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("conflict");
    expect(lastBuilder!.calls.some(([m]) => m === "insert")).toBe(false);
  });

  it("sends a fresh request when no row exists for the pair", async () => {
    const pending = row({ status: "pending", requester_id: "user-a", addressee_id: "user-b" });
    let callCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      // Lookup finds nothing; the insert creates the row.
      b.resolveWith = { data: callCount === 0 ? null : pending, error: null };
      callCount++;
      return b;
    });
    const result = await sendFriendRequest("user-b");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("pending");
    expect(
      hasCall(lastBuilder!, "insert", {
        requester_id: "user-a",
        addressee_id: "user-b",
        status: "pending",
      }),
    ).toBe(true);
  });
});

describe("listBlocked / unblockUser (Item 61)", () => {
  const blocked = row({ status: "blocked", requester_id: "user-a", addressee_id: "user-b" });

  it("asks for blocked rows I am part of — and only those", async () => {
    const b = table("friendships");
    b.resolveWith = { data: [blocked], error: null };
    mocks.client.from = vi.fn(() => b);
    const result = await listBlocked();
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual([blocked]);
    expect(hasCall(b, "eq", "status", "blocked")).toBe(true);
    expect(
      b.calls.some(([m, arg]) => m === "or" && typeof arg === "string" && arg.includes("user-a")),
    ).toBe(true);
  });

  it("deletes the blocked row to unblock", async () => {
    let callCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      // First call: the pair lookup finds the blocked row; second: the delete.
      b.resolveWith =
        callCount === 0 ? { data: blocked, error: null } : { data: null, error: null };
      callCount++;
      return b;
    });
    const result = await unblockUser("user-b");
    expect(result).toEqual({ ok: true, data: null });
    expect(callCount).toBe(2);
    expect(hasCall(lastBuilder!, "delete")).toBe(true);
    expect(hasCall(lastBuilder!, "eq", "id", "f-1")).toBe(true);
  });

  it("refuses to unblock a pair that is not blocked", async () => {
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: row({ status: "accepted" }), error: null };
      return b;
    });
    const result = await unblockUser("user-b");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("unknown");
    // The lookup ran, but no delete was ever issued.
    expect(lastBuilder!.calls.some(([m]) => m === "delete")).toBe(false);
  });

  it("refuses to unblock when there is no row for the pair", async () => {
    mocks.client.from = vi.fn(() => {
      const b = table("friendships");
      b.resolveWith = { data: null, error: null };
      return b;
    });
    const result = await unblockUser("user-b");
    expect(result.ok).toBe(false);
  });
});
