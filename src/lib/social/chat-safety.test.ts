/**
 * Tests for chat safety (theme E): report validation + demo mirrors,
 * block-in-chat helpers and pure filters, and the Web Push client
 * (subscription storage + key conversion). The live Supabase paths are
 * never touched: no Supabase env vars in the test env, so
 * `isDemoSocialActive()` reflects the localStorage blob alone, and the
 * browser push APIs are stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  blockUserFromChat,
  canMessageUser,
  CHAT_REPORT_REASONS,
  DEMO_PUSH_SUBSCRIPTION_KEY,
  filterBlockedMessages,
  filterBlockedThreads,
  getBlockedUserIds,
  getChatPushStatus,
  getVapidPublicKey,
  isPushSupported,
  isUserBlocked,
  listMyReports,
  reportMessage,
  reportUser,
  subscribeToChatPush,
  unblockUserFromChat,
  unsubscribeFromChatPush,
  urlBase64ToUint8Array,
  validateReportReason,
} from "./chat-safety";
import { loadDemoSocial, type DemoSocialData } from "./demo-social";
import type { ChatMessage, ChatThreadSummary, SocialProfile } from "./types";
import type { SocialResult } from "./social-client";

/** Unwrap an ok result in tests — a failure throws instead of passing silently. */
function data<T>(result: SocialResult<T>): T {
  if (!result.ok) throw new Error(`Expected ok result, got ${result.error}: ${result.message}`);
  return result.data;
}

function makeLocalStorageMock() {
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

function profile(id: string, displayName: string): SocialProfile {
  return {
    id,
    username: id,
    display_name: displayName,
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

function message(overrides: Partial<ChatMessage> & { id: string }): ChatMessage {
  return {
    thread_id: "thread-dm-b",
    sender_id: "user-b",
    body: "hello",
    created_at: "2026-12-07T12:00:00Z",
    ...overrides,
  };
}

function seed(): DemoSocialData {
  return {
    version: 1,
    me: profile("me", "Alex"),
    profiles: [profile("user-b", "Bea"), profile("user-c", "Cid")],
    friendships: [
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
        id: "thread-dm-b",
        kind: "dm",
        title: null,
        created_by: "me",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-07T12:00:00Z",
      },
      {
        id: "thread-group",
        kind: "group",
        title: "Study group",
        created_by: "me",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-07T12:00:00Z",
      },
    ],
    members: [
      {
        thread_id: "thread-dm-b",
        user_id: "me",
        role: "member",
        joined_at: "2026-12-01T00:00:00Z",
      },
      {
        thread_id: "thread-dm-b",
        user_id: "user-b",
        role: "member",
        joined_at: "2026-12-01T00:00:00Z",
      },
      {
        thread_id: "thread-group",
        user_id: "me",
        role: "admin",
        joined_at: "2026-12-01T00:00:00Z",
      },
      {
        thread_id: "thread-group",
        user_id: "user-b",
        role: "member",
        joined_at: "2026-12-01T00:00:00Z",
      },
      {
        thread_id: "thread-group",
        user_id: "user-c",
        role: "member",
        joined_at: "2026-12-01T00:00:00Z",
      },
    ],
    messages: [
      message({ id: "msg-1", sender_id: "user-b", body: "hey from Bea" }),
      message({
        id: "msg-2",
        thread_id: "thread-group",
        sender_id: "user-c",
        body: "hey from Cid",
      }),
      message({
        id: "msg-3",
        thread_id: "thread-group",
        sender_id: "user-b",
        body: "Bea in the group",
      }),
    ],
    reactions: [],
    reports: [],
    bulletin: [],
    inviteCodes: {},
    duels: [],
    leagueEntries: [],
    rooms: [],
    roomMembers: [],
    feed: [],
    streakRaces: [],
  };
}

function summaries(): ChatThreadSummary[] {
  return [
    {
      thread: seed().threads[0],
      member_ids: ["me", "user-b"],
      latest_message: null,
      last_message_at: null,
    },
    {
      thread: seed().threads[1],
      member_ids: ["me", "user-b", "user-c"],
      latest_message: null,
      last_message_at: null,
    },
  ];
}

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage: storage } as unknown as Window & typeof globalThis);
  loadDemoSocial(seed());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("report reason validation", () => {
  it("accepts every picker reason and trims free text", () => {
    for (const reason of CHAT_REPORT_REASONS) {
      expect(validateReportReason(reason)).toEqual({ ok: true, reason });
    }
    expect(validateReportReason("  Something else: details  ")).toEqual({
      ok: true,
      reason: "Something else: details",
    });
  });

  it("rejects empty and over-long reasons", () => {
    expect(validateReportReason("   ").ok).toBe(false);
    expect(validateReportReason("x".repeat(501)).ok).toBe(false);
    expect(validateReportReason("x".repeat(500)).ok).toBe(true);
  });
});

describe("reporting (demo mirror)", () => {
  it("reports a message, naming its sender and thread", async () => {
    const result = await reportMessage("msg-1", "Spam");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.reported_user_id).toBe("user-b");
    expect(result.data.message_id).toBe("msg-1");
    expect(result.data.thread_id).toBe("thread-dm-b");
    expect(result.data.reporter_id).toBe("me");
    const mine = await listMyReports();
    expect(mine.ok).toBe(true);
    if (mine.ok) expect(mine.data.map((r) => r.id)).toContain(result.data.id);
  });

  it("reports a user without a message", async () => {
    const result = await reportUser("user-b", "Harassment or bullying", "thread-dm-b");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.reported_user_id).toBe("user-b");
    expect(result.data.message_id).toBeNull();
    expect(result.data.thread_id).toBe("thread-dm-b");
  });

  it("refuses an unknown message, self-reports, and bad reasons", async () => {
    expect((await reportMessage("nope", "Spam")).ok).toBe(false);
    expect((await reportUser("me", "Spam")).ok).toBe(false);
    expect((await reportMessage("msg-1", "   ")).ok).toBe(false);
  });
});

describe("blocking wired into chat (demo mirror)", () => {
  it("blocks and unblocks through the chat entry points", async () => {
    expect(data(await isUserBlocked("user-b"))).toBe(false);
    const blocked = await blockUserFromChat("user-b");
    expect(blocked.ok).toBe(true);
    expect(data(await isUserBlocked("user-b"))).toBe(true);
    const ids = await getBlockedUserIds();
    expect(ids.ok && ids.data).toEqual(["user-b"]);
    const unblocked = await unblockUserFromChat("user-b");
    expect(unblocked.ok).toBe(true);
    expect(data(await isUserBlocked("user-b"))).toBe(false);
  });

  it("refuses DMs with blocked users, allows friends and groups", async () => {
    expect(data(await canMessageUser("user-c"))).toBe(true);
    expect(data(await canMessageUser("me"))).toBe(false);
    await blockUserFromChat("user-b");
    expect(data(await canMessageUser("user-b"))).toBe(false);
  });

  it("hides blocked senders' messages but keeps the rest", () => {
    const blocked = new Set(["user-b"]);
    const kept = filterBlockedMessages(seed().messages, blocked);
    expect(kept.map((m) => m.id)).toEqual(["msg-2"]);
    expect(filterBlockedMessages(seed().messages, new Set())).toHaveLength(3);
  });

  it("hides DM threads with a blocked user, keeps group threads", () => {
    const blocked = new Set(["user-b"]);
    const kept = filterBlockedThreads(summaries(), blocked, "me");
    expect(kept.map((s) => s.thread.id)).toEqual(["thread-group"]);
    expect(filterBlockedThreads(summaries(), new Set(), "me")).toHaveLength(2);
  });
});

describe("push key conversion", () => {
  it("round-trips a 65-byte VAPID key through base64url", () => {
    const bytes = new Uint8Array(65);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = i;
    const key = Buffer.from(bytes).toString("base64url");
    expect(urlBase64ToUint8Array(key)).toEqual(bytes);
  });

  it("reports no VAPID key in the test build", () => {
    expect(getVapidPublicKey()).toBeNull();
  });

  it("reports push unsupported with no browser globals", () => {
    expect(isPushSupported()).toBe(false);
  });
});

describe("push subscription (demo mirror)", () => {
  const validKey = Buffer.from(new Uint8Array(65).fill(7)).toString("base64url");
  let subscribeCalls = 0;

  function stubPushBrowser() {
    const fakeSubscription = {
      endpoint: "https://push.example.com/sub/123",
      toJSON: () => ({
        endpoint: "https://push.example.com/sub/123",
        keys: { p256dh: "p256dh-key", auth: "auth-key" },
      }),
      unsubscribe: vi.fn(async () => true),
    };
    const pushManager = {
      getSubscription: vi.fn(async () => null),
      subscribe: vi.fn(async () => {
        subscribeCalls += 1;
        return fakeSubscription;
      }),
    };
    vi.stubGlobal("window", {
      localStorage: storage,
      Notification: {
        permission: "granted" as NotificationPermission,
        requestPermission: vi.fn(async () => "granted" as NotificationPermission),
      },
      navigator: {
        serviceWorker: { ready: Promise.resolve({ pushManager }) },
      },
      PushManager: class {},
    } as unknown as Window & typeof globalThis);
    return { pushManager, fakeSubscription };
  }

  beforeEach(() => {
    subscribeCalls = 0;
    vi.stubEnv("VITE_VAPID_PUBLIC_KEY", validKey);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("records a local-only marker in demo mode without contacting the push service", async () => {
    const { pushManager } = stubPushBrowser();
    const result = await subscribeToChatPush();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.demo).toBe(true);
    expect(result.data.endpoint).toBe("demo-local-only");
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(subscribeCalls).toBe(0);
    const stored = JSON.parse(storage.getItem(DEMO_PUSH_SUBSCRIPTION_KEY) ?? "{}") as {
      endpoint?: string;
    };
    expect(stored.endpoint).toBe("demo-local-only");
    const status = await getChatPushStatus();
    expect(status.supported).toBe(true);
    expect(status.subscribed).toBe(true);
    expect(status.demo).toBe(true);
  });

  it("unsubscribes and clears the on-device record", async () => {
    stubPushBrowser();
    await subscribeToChatPush();
    const result = await unsubscribeFromChatPush();
    expect(result.ok).toBe(true);
    expect(storage.getItem(DEMO_PUSH_SUBSCRIPTION_KEY)).toBeNull();
    const status = await getChatPushStatus();
    expect(status.subscribed).toBe(false);
  });

  it("refuses to subscribe with no VAPID key", async () => {
    vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "");
    stubPushBrowser();
    const result = await subscribeToChatPush();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("unavailable");
  });
});
