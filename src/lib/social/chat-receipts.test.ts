/**
 * Tests for chat-receipts.ts: the server read marker (mocked client /
 * demo blob) and the pure delivery-state computation. No live DB.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    | { ok: true; userId: string }
    | { ok: false; error: "signed-out"; message: string },
  demo: false,
  demoData: null as {
    members: { thread_id: string; user_id: string; last_read_at?: string | null }[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } | null,
}));

vi.mock("./social-client", () => {
  const socialError = (error: string, message: string) => ({ ok: false, error, message });
  return {
    getSocialClient: () => mocks.client,
    requireSocialUser: () => Promise.resolve(mocks.auth),
    socialError,
    toSocialErrorCode: (e: { status?: number }) =>
      e?.status === 403 ? "forbidden" : e?.status === 404 ? "not-found" : "unknown",
    wrapQuery: (r: { data: unknown; error: { message?: string } | null }) =>
      r.error ? socialError("unknown", r.error.message || "failed") : { ok: true, data: r.data },
  };
});

vi.mock("./demo-social", () => ({
  isDemoSocialActive: () => Promise.resolve(mocks.demo),
  getDemoMyId: () => "user-a",
  updateDemoSocialData: (mutator: (data: unknown) => void) => {
    if (!mocks.demoData) return null;
    mutator(mocks.demoData);
    return mocks.demoData;
  },
}));

import {
  computeDeliveryState,
  deliveryLabel,
  deliveryTitle,
  effectiveLastReadAt,
  isMessageReadByAll,
  isMissingReceiptFunctionError,
  markThreadRead,
  myLastReadAt,
  readersOf,
  shouldMarkRead,
} from "./chat-receipts";
import type { ChatMessage, ChatThreadMember } from "./types";

function member(userId: string, lastReadAt?: string | null): ChatThreadMember {
  return {
    thread_id: "thread-1",
    user_id: userId,
    role: "member",
    joined_at: "2026-12-01T00:00:00Z",
    ...(lastReadAt !== undefined ? { last_read_at: lastReadAt } : {}),
  };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "msg-1",
    thread_id: "thread-1",
    sender_id: "user-a",
    body: "hi",
    created_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  mocks.demo = false;
  mocks.auth = { ok: true, userId: "user-a" };
  mocks.demoData = {
    members: [member("user-a"), member("user-b")],
  };
  mocks.client = {
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
  };
});

describe("isMissingReceiptFunctionError", () => {
  it("recognises the missing-RPC/column errors and nothing else", () => {
    expect(isMissingReceiptFunctionError({ code: "PGRST202" })).toBe(true);
    expect(isMissingReceiptFunctionError({ code: "42883" })).toBe(true);
    expect(
      isMissingReceiptFunctionError({ message: "Could not find the function mark_thread_read" }),
    ).toBe(true);
    expect(isMissingReceiptFunctionError({ message: 'column "last_read_at" does not exist' })).toBe(
      true,
    );
    expect(isMissingReceiptFunctionError({ code: "42501", message: "permission denied" })).toBe(
      false,
    );
    expect(isMissingReceiptFunctionError({})).toBe(false);
  });
});

describe("markThreadRead", () => {
  it("calls the mark_thread_read RPC and reports the server receipt", async () => {
    const result = await markThreadRead("thread-1", "2026-12-01T10:05:00Z");
    expect(mocks.client.rpc).toHaveBeenCalledWith("mark_thread_read", { p_thread_id: "thread-1" });
    expect(result).toEqual({ ok: true, data: { server: true } });
  });

  it("falls back to the local marker (server: false) when the migration has not run", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { code: "PGRST202", message: "not found" } }),
    );
    const result = await markThreadRead("thread-1");
    expect(result).toEqual({ ok: true, data: { server: false } });
  });

  it("returns the error for a real RPC failure", async () => {
    mocks.client.rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: { status: 403, message: "denied" } }),
    );
    const result = await markThreadRead("thread-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
  });

  it("writes the demo blob instead of the RPC in demo mode", async () => {
    mocks.demo = true;
    const result = await markThreadRead("thread-1", "2026-12-01T10:05:00Z");
    expect(mocks.client.rpc).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, data: { server: true } });
    expect(mocks.demoData?.members[0].last_read_at).toBe("2026-12-01T10:05:00Z");
  });

  it("fails signed-out before touching the client", async () => {
    mocks.auth = { ok: false, error: "signed-out", message: "Sign in." };
    const result = await markThreadRead("thread-1");
    expect(result.ok).toBe(false);
    expect(mocks.client.rpc).not.toHaveBeenCalled();
  });
});

describe("shouldMarkRead", () => {
  it("marks the first time and throttles repeats inside the interval", () => {
    expect(shouldMarkRead(10_000, null)).toBe(true);
    expect(shouldMarkRead(10_000, 5_000)).toBe(false);
    expect(shouldMarkRead(15_000, 5_000)).toBe(true);
    expect(shouldMarkRead(15_000, 5_000, 20_000)).toBe(false);
  });
});

describe("effectiveLastReadAt", () => {
  it("takes the later marker, or the only one, or null", () => {
    expect(effectiveLastReadAt("2026-12-01T10:00:00Z", "2026-12-01T09:00:00Z")).toBe(
      "2026-12-01T10:00:00Z",
    );
    expect(effectiveLastReadAt("2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z")).toBe(
      "2026-12-01T10:00:00Z",
    );
    expect(effectiveLastReadAt(null, "2026-12-01T10:00:00Z")).toBe("2026-12-01T10:00:00Z");
    expect(effectiveLastReadAt(undefined, null)).toBeNull();
  });
});

describe("readersOf / isMessageReadByAll / myLastReadAt", () => {
  const members = [
    member("user-a", "2026-12-01T10:00:00Z"),
    member("user-b", "2026-12-01T10:01:00Z"),
    member("user-c", "2026-12-01T09:00:00Z"),
    member("user-d"), // pre-migration row: no marker at all
  ];
  const msg = message();

  it("names the other members whose marker covers the message", () => {
    expect(readersOf(msg, members, "user-a")).toEqual(["user-b"]);
    expect(isMessageReadByAll(msg, members, "user-a")).toBe(false);
    expect(myLastReadAt(members, "user-a")).toBe("2026-12-01T10:00:00Z");
    expect(myLastReadAt(members, "user-z")).toBeNull();
  });

  it("is read-by-all only when every other member's marker covers it", () => {
    const allRead = [
      member("user-a", "2026-12-01T10:00:00Z"),
      member("user-b", "2026-12-01T10:05:00Z"),
      member("user-c", "2026-12-01T10:00:00Z"),
    ];
    expect(isMessageReadByAll(msg, allRead, "user-a")).toBe(true);
    expect(readersOf(msg, allRead, "user-a")).toEqual(["user-b", "user-c"]);
  });
});

describe("computeDeliveryState", () => {
  const members = [member("user-a"), member("user-b", "2026-12-01T10:05:00Z")];
  const msg = message();

  it("is null for other people's messages", () => {
    expect(computeDeliveryState(message({ sender_id: "user-b" }), members, "user-a")).toBeNull();
  });

  it("is Sent for optimistic messages", () => {
    expect(computeDeliveryState(msg, members, "user-a", { optimistic: true })).toBe("sent");
  });

  it("is Read when every other member's marker covers the message", () => {
    expect(computeDeliveryState(msg, members, "user-a")).toBe("read");
  });

  it("is Delivered when someone has not read it yet", () => {
    const unread = [member("user-a"), member("user-b", "2026-12-01T09:00:00Z")];
    expect(computeDeliveryState(msg, unread, "user-a")).toBe("delivered");
  });

  it("is Delivered, never Read, before the migration (no markers)", () => {
    const preMigration = [member("user-a"), member("user-b")];
    expect(computeDeliveryState(msg, preMigration, "user-a")).toBe("delivered");
  });

  it("is Delivered in a solo thread (nobody else can read it)", () => {
    expect(computeDeliveryState(msg, [member("user-a")], "user-a")).toBe("delivered");
  });
});

describe("deliveryLabel / deliveryTitle", () => {
  it("labels the states and names readers for Read", () => {
    expect(deliveryLabel("sent")).toBe("Sent");
    expect(deliveryLabel("delivered")).toBe("Delivered");
    expect(deliveryLabel("read")).toBe("Read");
    expect(deliveryTitle("read", ["Bo"])).toBe("Read by Bo");
    expect(deliveryTitle("read", ["Bo", "Cid"])).toBe("Read by Bo, Cid");
    expect(deliveryTitle("read", [])).toBe("Read");
    expect(deliveryTitle("sent", [])).toBe("Sent — waiting for the server");
  });
});
