/**
 * Data-access tests for chat.ts against a mocked Supabase client.
 *
 * The live DB is never touched: `social-client` is mocked (vi.hoisted
 * state), so these tests cover the guards and the RPC wiring — client-side
 * validation, self-DM / self-add rejection, group caps, and error mapping
 * — without a network round-trip.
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
    toSocialErrorCode: (e: { status?: number }) =>
      e?.status === 403 ? "forbidden" : e?.status === 404 ? "not-found" : "unknown",
    wrapQuery: (r: { data: unknown; error: { message?: string } | null }, msg?: string) =>
      r.error
        ? socialError("unknown", r.error.message || msg || "Supabase request failed.")
        : { ok: true, data: r.data },
  };
});

import { addGroupMember, createDM, createGroup, getThreadMessages, sendMessage } from "./chat";

const THREAD_ROW = {
  id: "thread-1",
  kind: "dm",
  title: null,
  created_by: "user-a",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function singleResult(data: unknown, error: unknown = null) {
  return { data, error };
}

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  mocks.client = {
    from: vi.fn((table: string) => {
      if (table === "chat_messages") {
        return {
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(() =>
                Promise.resolve(
                  singleResult({
                    id: "msg-1",
                    thread_id: "thread-1",
                    sender_id: "user-a",
                    body: "hello",
                    created_at: "2026-12-01T10:00:00Z",
                  }),
                ),
              ),
            })),
          })),
        };
      }
      if (table === "chat_threads") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn(() => Promise.resolve(singleResult(THREAD_ROW))),
            })),
          })),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
    rpc: vi.fn((_name: string, _args: unknown) =>
      Promise.resolve({ data: "thread-1", error: null }),
    ),
  };
});

describe("sendMessage", () => {
  it("rejects an empty message before touching the client", async () => {
    const insertSpy = vi.fn();
    mocks.client.from = vi.fn(() => ({ insert: insertSpy }));
    const result = await sendMessage("thread-1", "   ");
    expect(result.ok).toBe(false);
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("inserts a valid message and returns the row", async () => {
    const result = await sendMessage("thread-1", "  hello  ");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.body).toBe("hello");
  });

  it("maps a 403 from RLS to forbidden", async () => {
    mocks.client.from = vi.fn(() => ({
      insert: () => ({
        select: () => ({
          single: () =>
            Promise.resolve(singleResult(null, { message: "row-level security", status: 403 })),
        }),
      }),
    }));
    const result = await sendMessage("thread-1", "hello");
    expect(result).toEqual({
      ok: false,
      error: "forbidden",
      message: "You are not a member of this thread.",
    });
  });

  it("returns signed-out when there is no session", async () => {
    mocks.auth = { ok: false, error: "signed-out", message: "Sign in." };
    const result = await sendMessage("thread-1", "hello");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("signed-out");
  });
});

describe("createDM", () => {
  it("rejects messaging yourself without an RPC call", async () => {
    const result = await createDM("user-a");
    expect(result.ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });

  it("calls create_dm_thread and loads the thread it returns", async () => {
    const result = await createDM("user-b");
    expect(mocks.client.rpc).toHaveBeenCalledWith("create_dm_thread", {
      p_friend_id: "user-b",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.id).toBe("thread-1");
  });

  it("maps a not-friends RPC error to a plain-language forbidden", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { message: "users are not friends" } }),
    );
    const result = await createDM("user-b");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("forbidden");
      expect(result.message).toMatch(/friend request/);
    }
  });
});

describe("createGroup", () => {
  it("rejects an empty title and too many picks before the RPC", async () => {
    expect((await createGroup("  ", ["user-b"])).ok).toBe(false);
    const tooMany = Array.from({ length: 20 }, (_, i) => `friend-${i}`);
    expect((await createGroup("Group", tooMany)).ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });

  it("calls create_group_thread with the title and picked ids", async () => {
    const result = await createGroup("Science cram", ["user-b", "user-c"]);
    expect(mocks.client.rpc).toHaveBeenCalledWith("create_group_thread", {
      p_title: "Science cram",
      p_member_ids: ["user-b", "user-c"],
    });
    expect(result.ok).toBe(true);
  });
});

describe("addGroupMember", () => {
  it("rejects adding yourself without an RPC call", async () => {
    const result = await addGroupMember("thread-1", "user-a");
    expect(result.ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });

  it("calls add_group_member for a friend", async () => {
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const result = await addGroupMember("thread-1", "user-b");
    expect(mocks.client.rpc).toHaveBeenCalledWith("add_group_member", {
      p_thread_id: "thread-1",
      p_user_id: "user-b",
    });
    expect(result).toEqual({ ok: true, data: null });
  });
});

describe("getThreadMessages (Item 71)", () => {
  /** Thenable query builder that records every call, like supabase-js. */
  class Builder {
    calls: [string, ...unknown[]][] = [];
    resolveWith: { data: unknown; error: unknown } = { data: [], error: null };
    select(...args: unknown[]) { this.calls.push(["select", ...args]); return this; }
    eq(...args: unknown[]) { this.calls.push(["eq", ...args]); return this; }
    order(...args: unknown[]) { this.calls.push(["order", ...args]); return this; }
    limit(...args: unknown[]) { this.calls.push(["limit", ...args]); return this; }
    lt(...args: unknown[]) { this.calls.push(["lt", ...args]); return this; }
    then(onF: (v: { data: unknown; error: unknown }) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(this.resolveWith).then(onF, onR);
    }
  }

  const msg = (id: string, created_at: string) => ({
    id, thread_id: "thread-1", sender_id: "user-a", body: id, created_at,
  });

  function mockMessages(rows: unknown[]) {
    const builder = new Builder();
    builder.resolveWith = { data: rows, error: null };
    mocks.client.from = vi.fn(() => builder);
    return builder;
  }

  it("loads the latest page newest-first, returned oldest-first", async () => {
    const builder = mockMessages([
      msg("m-2", "2026-12-01T10:01:00Z"),
      msg("m-1", "2026-12-01T10:00:00Z"),
    ]);
    const result = await getThreadMessages("thread-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.map((m) => m.id)).toEqual(["m-1", "m-2"]);
    expect(builder.calls).toContainEqual(["limit", 100]);
    expect(builder.calls.some(([m]) => m === "lt")).toBe(false);
  });

  it("pages older with a before cursor on created_at", async () => {
    const builder = mockMessages([msg("m-0", "2026-12-01T09:59:00Z")]);
    const result = await getThreadMessages("thread-1", "2026-12-01T10:00:00Z");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.map((m) => m.id)).toEqual(["m-0"]);
    expect(builder.calls).toContainEqual(["lt", "created_at", "2026-12-01T10:00:00Z"]);
  });
});
