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

import {
  addGroupMember,
  createDM,
  createGroup,
  deleteGroupThread,
  getThreadMessages,
  leaveThread,
  listThreads,
  removeGroupMember,
  renameGroup,
  sendMessage,
  subscribeToNewMessages,
  subscribeToThread,
} from "./chat";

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

/** Chainable query stub: every builder method returns the stub itself. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function chain(result: unknown): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stub: any = {};
  for (const method of ["select", "eq", "in", "or", "order", "limit", "single", "maybeSingle"]) {
    stub[method] = vi.fn(() => stub);
  }
  stub.then = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(onFulfilled, onRejected);
  return stub;
}

const MEMBER_ROW = {
  thread_id: "thread-1",
  user_id: "user-a",
  role: "admin",
  joined_at: "2026-12-01T00:00:00Z",
};

const MSG_ROW = {
  id: "msg-1",
  thread_id: "thread-1",
  sender_id: "user-b",
  body: "hello",
  created_at: "2026-12-01T10:00:00Z",
};

describe("listThreads (Item 70)", () => {
  function mockListThreads(rpcResult: unknown, legacyMessages: unknown[] = []) {
    const fromCalls: string[] = [];
    mocks.client.from = vi.fn((table: string) => {
      fromCalls.push(table);
      if (table === "chat_thread_members") {
        // First call: my memberships; second: members of the listed threads.
        const first = fromCalls.filter((t) => t === "chat_thread_members").length === 1;
        return chain(singleResult(first ? [{ thread_id: "thread-1" }] : [MEMBER_ROW]));
      }
      if (table === "chat_threads") return chain(singleResult([THREAD_ROW]));
      if (table === "chat_messages") return chain(singleResult(legacyMessages));
      throw new Error(`unexpected table ${table}`);
    });
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve(
        rpcResult instanceof Error
          ? { data: null, error: rpcResult }
          : { data: rpcResult, error: null },
      ),
    );
    return { fromCalls };
  }

  it("fetches one latest message per thread through the RPC — never the 100-per-thread query", async () => {
    const { fromCalls } = mockListThreads([MSG_ROW]);
    const result = await listThreads();
    expect(mocks.client.rpc).toHaveBeenCalledWith("latest_chat_messages_for_threads", {
      p_thread_ids: ["thread-1"],
    });
    expect(fromCalls).not.toContain("chat_messages");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toHaveLength(1);
      expect(result.data[0]?.latest_message?.id).toBe("msg-1");
      expect(result.data[0]?.member_ids).toEqual(["user-a"]);
    }
  });

  it("falls back to a hard-capped legacy query when the RPC is missing", async () => {
    const { fromCalls } = mockListThreads(new Error("function does not exist"), [MSG_ROW]);
    const result = await listThreads();
    expect(fromCalls).toContain("chat_messages");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data[0]?.latest_message?.id).toBe("msg-1");
  });

  it("caps the legacy fallback fetch at 500 rows total", async () => {
    let legacyChain: ReturnType<typeof chain> | null = null;
    mocks.client.from = vi.fn((table: string) => {
      if (table === "chat_thread_members") return chain(singleResult([{ thread_id: "thread-1" }]));
      if (table === "chat_threads") return chain(singleResult([THREAD_ROW]));
      if (table === "chat_messages") {
        legacyChain = chain(singleResult([MSG_ROW]));
        return legacyChain;
      }
      throw new Error(`unexpected table ${table}`);
    });
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: new Error("function does not exist") }),
    );
    const result = await listThreads();
    expect(result.ok).toBe(true);
    expect(legacyChain!.limit).toHaveBeenCalledWith(500);
  });

  it("caps the thread list at 100 threads", async () => {
    const manyIds = Array.from({ length: 150 }, (_, i) => ({ thread_id: `thread-${i}` }));
    let threadsChain: ReturnType<typeof chain> | null = null;
    let memberCalls = 0;
    mocks.client.from = vi.fn((table: string) => {
      if (table === "chat_thread_members") {
        memberCalls += 1;
        return chain(singleResult(memberCalls === 1 ? manyIds : []));
      }
      if (table === "chat_threads") {
        threadsChain = chain(singleResult([]));
        return threadsChain;
      }
      throw new Error(`unexpected table ${table}`);
    });
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: [], error: null }));
    const result = await listThreads();
    expect(result.ok).toBe(true);
    expect(threadsChain!.limit).toHaveBeenCalledWith(100);
  });
});

describe("group management (Item 67)", () => {
  it("leaveThread calls leave_group_thread", async () => {
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const result = await leaveThread("thread-1");
    expect(mocks.client.rpc).toHaveBeenCalledWith("leave_group_thread", {
      p_thread_id: "thread-1",
    });
    expect(result).toEqual({ ok: true, data: null });
  });

  it("leaveThread maps a not-a-member error to forbidden", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { message: "not a member of this group" } }),
    );
    const result = await leaveThread("thread-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
  });

  it("removeGroupMember rejects removing yourself without an RPC call", async () => {
    const result = await removeGroupMember("thread-1", "user-a");
    expect(result.ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });

  it("removeGroupMember calls remove_group_member for someone else", async () => {
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const result = await removeGroupMember("thread-1", "user-b");
    expect(mocks.client.rpc).toHaveBeenCalledWith("remove_group_member", {
      p_thread_id: "thread-1",
      p_user_id: "user-b",
    });
    expect(result).toEqual({ ok: true, data: null });
  });

  it("removeGroupMember maps an admin-only error to forbidden", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { message: "only a group admin can remove members" } }),
    );
    const result = await removeGroupMember("thread-1", "user-b");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("forbidden");
      expect(result.message).toMatch(/Only a group admin/);
    }
  });

  it("renameGroup rejects an empty title before the RPC", async () => {
    const result = await renameGroup("thread-1", "   ");
    expect(result.ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });

  it("renameGroup calls rename_group_thread and re-reads the thread", async () => {
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const result = await renameGroup("thread-1", "  Cram crew  ");
    expect(mocks.client.rpc).toHaveBeenCalledWith("rename_group_thread", {
      p_thread_id: "thread-1",
      p_title: "Cram crew",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.id).toBe("thread-1");
  });

  it("deleteGroupThread calls delete_group_thread", async () => {
    mocks.client.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const result = await deleteGroupThread("thread-1");
    expect(mocks.client.rpc).toHaveBeenCalledWith("delete_group_thread", {
      p_thread_id: "thread-1",
    });
    expect(result).toEqual({ ok: true, data: null });
  });

  it("deleteGroupThread maps a non-group error", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { message: "not a group chat" } }),
    );
    const result = await deleteGroupThread("thread-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("unknown");
  });
});

/** Fake Realtime channel: records .on handlers and the .subscribe callback. */
function fakeChannel() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers: { filter: any; handler: (payload: any) => void }[] = [];
  let subscribeCb: ((status: string) => void) | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const channel: any = {
    handlers,
    on: vi.fn((_event: string, filter: unknown, handler: (payload: unknown) => void) => {
      handlers.push({ filter, handler });
      return channel;
    }),
    subscribe: vi.fn((cb?: (status: string) => void) => {
      subscribeCb = cb ?? null;
      return channel;
    }),
    fireSubscribe: (status: string) => subscribeCb?.(status),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fireMessageEvent: (payload: any) => handlers[0]?.handler(payload),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fireInsert: (row: any) => handlers[0]?.handler({ new: row }),
  };
  return channel;
}

describe("subscribeToThread delete handling (Item 62)", () => {
  it("removes the deleted message directly, without a refetch", async () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const fromSpy = vi.fn();
    mocks.client.from = fromSpy;
    const current = [
      { ...MSG_ROW, id: "msg-1" },
      { ...MSG_ROW, id: "msg-2", sender_id: "user-b" },
    ];
    const seen: unknown[] = [];
    subscribeToThread("thread-1", {
      myId: "user-a",
      getCurrentMessages: () => current,
      onMessagesChange: (next) => seen.push(next),
    });
    channel.fireMessageEvent({ eventType: "DELETE", old: { id: "msg-2" } });
    expect(seen).toHaveLength(1);
    expect((seen[0] as { id: string }[]).map((m) => m.id)).toEqual(["msg-1"]);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("refetches on INSERT and drops the other side's deleted message from the merge", async () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    // getThreadMessages: select -> eq -> order -> limit resolves the fresh list.
    mocks.client.from = vi.fn(() => chain(singleResult([{ ...MSG_ROW, id: "msg-1" }])));
    const current = [
      { ...MSG_ROW, id: "msg-1" },
      { ...MSG_ROW, id: "msg-3", sender_id: "user-b" }, // deleted elsewhere, absent from fetch
      { ...MSG_ROW, id: "msg-9", sender_id: "user-a" }, // my optimistic send: kept
    ];
    const seen: unknown[] = [];
    subscribeToThread("thread-1", {
      myId: "user-a",
      getCurrentMessages: () => current,
      onMessagesChange: (next) => seen.push(next),
    });
    channel.fireMessageEvent({ eventType: "INSERT", new: MSG_ROW });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toHaveLength(1);
    expect((seen[0] as { id: string }[]).map((m) => m.id).sort()).toEqual(["msg-1", "msg-9"]);
  });
});

describe("subscribeToNewMessages SUBSCRIBED refetch (Item 69)", () => {
  it("fires onSubscribed when the channel goes live, and delivers INSERT rows", () => {
    const channel = fakeChannel();
    mocks.client.channel = vi.fn(() => channel);
    const messages: unknown[] = [];
    let subscribed = 0;
    subscribeToNewMessages(
      (message) => messages.push(message),
      () => {
        subscribed += 1;
      },
    );
    channel.fireSubscribe("SUBSCRIBED");
    expect(subscribed).toBe(1);
    channel.fireInsert(MSG_ROW);
    expect(messages).toEqual([MSG_ROW]);
  });
});

describe("getThreadMessages (Item 71)", () => {
  /** Thenable query builder that records every call, like supabase-js. */
  class Builder {
    calls: [string, ...unknown[]][] = [];
    resolveWith: { data: unknown; error: unknown } = { data: [], error: null };
    select(...args: unknown[]) {
      this.calls.push(["select", ...args]);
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
    limit(...args: unknown[]) {
      this.calls.push(["limit", ...args]);
      return this;
    }
    lt(...args: unknown[]) {
      this.calls.push(["lt", ...args]);
      return this;
    }
    then(onF: (v: { data: unknown; error: unknown }) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(this.resolveWith).then(onF, onR);
    }
  }

  const msg = (id: string, created_at: string) => ({
    id,
    thread_id: "thread-1",
    sender_id: "user-a",
    body: id,
    created_at,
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
