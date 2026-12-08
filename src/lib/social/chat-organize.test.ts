/**
 * Chat organisation & discovery tests (theme D: drafts, unread jump,
 * mute, search). Pure helpers run against a stubbed window.localStorage;
 * the demo mirrors run against the seeded demo blob
 * (`buildSampleSocial`) — the live DB is never touched (no Supabase env
 * vars in the test env, so `isDemoSocialActive()` reflects the blob
 * alone). Server paths are covered only by their graceful-degradation
 * branches (unavailable when unconfigured).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleSocial } from "../sample-social";
import { loadDemoSocial } from "./demo-social";
import {
  CHAT_SEARCH_LIMIT,
  clearChatDraft,
  escapeIlikePattern,
  findFirstUnreadIndex,
  isThreadMutedForMe,
  listMyMutedThreadIds,
  readChatDraft,
  resolveAuthorIds,
  resolveLastReadAt,
  saveChatDraft,
  searchChatMessages,
  searchChatMessagesLocal,
  searchContacts,
  searchSnippet,
  setThreadMuted,
  shouldNotifyForMessageWithMute,
} from "./chat-organize";
import type { ChatMessage, ChatThreadMember, SocialProfile } from "./types";

const MAYA = "22222222-2222-4222-8222-222222222222";

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m-1",
    thread_id: "thread-1",
    sender_id: "user-b",
    body: "hello",
    created_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

function member(overrides: Partial<ChatThreadMember> = {}): ChatThreadMember {
  return {
    thread_id: "thread-1",
    user_id: "user-a",
    role: "member",
    joined_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function profile(overrides: Partial<SocialProfile> = {}): SocialProfile {
  return {
    id: "user-b",
    username: "jade",
    display_name: "Jade",
    avatar_emoji: "🌊",
    avatar_image: null,
    is_verified: false,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "",
    school: "",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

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

describe("drafts (item 17)", () => {
  it("round-trips a draft per thread and keeps threads separate", () => {
    expect(readChatDraft("thread-1")).toBeNull();
    saveChatDraft("thread-1", "hey, about the bio quiz");
    saveChatDraft("thread-2", "different chat");
    expect(readChatDraft("thread-1")).toBe("hey, about the bio quiz");
    expect(readChatDraft("thread-2")).toBe("different chat");
  });

  it("clears the draft on send (explicit clear) and on whitespace-only save", () => {
    saveChatDraft("thread-1", "draft text");
    clearChatDraft("thread-1");
    expect(readChatDraft("thread-1")).toBeNull();
    saveChatDraft("thread-1", "draft text");
    saveChatDraft("thread-1", "   ");
    expect(readChatDraft("thread-1")).toBeNull();
  });

  it("no-ops without a window (node / SSR)", () => {
    vi.stubGlobal("window", undefined);
    expect(() => saveChatDraft("thread-1", "x")).not.toThrow();
    expect(readChatDraft("thread-1")).toBeNull();
    expect(() => clearChatDraft("thread-1")).not.toThrow();
  });
});

describe("unread jump (item 22)", () => {
  const messages = [
    message({ id: "m-1", sender_id: "user-a", created_at: "2026-12-01T09:00:00Z" }),
    message({ id: "m-2", sender_id: "user-b", created_at: "2026-12-01T09:05:00Z" }),
    message({ id: "m-3", sender_id: "user-a", created_at: "2026-12-01T09:10:00Z" }),
    message({ id: "m-4", sender_id: "user-b", created_at: "2026-12-01T09:15:00Z" }),
  ];

  it("finds the first message from someone else newer than last-read", () => {
    expect(findFirstUnreadIndex(messages, "2026-12-01T09:06:00Z", "user-a")).toBe(3);
  });

  it("treats never-read as everything-unread, skipping my own messages", () => {
    expect(findFirstUnreadIndex(messages, null, "user-a")).toBe(1);
  });

  it("returns -1 when nothing is unread", () => {
    expect(findFirstUnreadIndex(messages, "2026-12-01T09:20:00Z", "user-a")).toBe(-1);
    expect(
      findFirstUnreadIndex(
        [message({ sender_id: "user-a" })],
        null,
        "user-a",
      ),
    ).toBe(-1);
  });

  it("prefers the server last-read over the local one", () => {
    expect(resolveLastReadAt("2026-12-01T08:00:00Z", "thread-1")).toBe("2026-12-01T08:00:00Z");
  });

  it("falls back to the local last-read when the server has none", () => {
    // The local marker lives under knowly:chat:last-read: (chat-logic).
    storage.setItem("knowly:chat:last-read:thread-1", "2026-12-01T09:07:00Z");
    expect(resolveLastReadAt(null, "thread-1")).toBe("2026-12-01T09:07:00Z");
    expect(resolveLastReadAt(undefined, "thread-1")).toBe("2026-12-01T09:07:00Z");
    expect(resolveLastReadAt(null, "thread-9")).toBeNull();
  });
});

describe("mute & notification gate (item 23)", () => {
  const baseOpts = {
    myId: "user-a",
    openThreadId: null as string | null,
    myThreadIds: new Set(["thread-1"]),
    mutedThreadIds: new Set<string>(),
    myMentionTokens: new Set(["me"]),
  };

  it("notifies for an unmuted thread", () => {
    expect(shouldNotifyForMessageWithMute(message(), baseOpts)).toBe(true);
  });

  it("never notifies for a muted thread — except a direct @mention of me", () => {
    const muted = { ...baseOpts, mutedThreadIds: new Set(["thread-1"]) };
    expect(shouldNotifyForMessageWithMute(message(), muted)).toBe(false);
    expect(
      shouldNotifyForMessageWithMute(message({ body: "hey @me check this" }), muted),
    ).toBe(true);
    // A mention of someone else does not unmute the thread.
    expect(
      shouldNotifyForMessageWithMute(message({ body: "hey @jade check this" }), muted),
    ).toBe(false);
  });

  it("still suppresses my own sends and the open thread, muted or not", () => {
    const muted = { ...baseOpts, mutedThreadIds: new Set(["thread-1"]) };
    expect(
      shouldNotifyForMessageWithMute(message({ sender_id: "user-a" }), muted),
    ).toBe(false);
    expect(
      shouldNotifyForMessageWithMute(message(), { ...muted, openThreadId: "thread-1" }),
    ).toBe(false);
  });

  it("reads the muted flag off my member row", () => {
    expect(isThreadMutedForMe([member({ muted: true })], "user-a")).toBe(true);
    expect(isThreadMutedForMe([member({ muted: false })], "user-a")).toBe(false);
    expect(isThreadMutedForMe([member({ user_id: "user-b", muted: true })], "user-a")).toBe(false);
    expect(isThreadMutedForMe([], "user-a")).toBe(false);
  });

  it("demo: mutes and unmutes a thread, and lists muted threads", async () => {
    expect(await listMyMutedThreadIds()).toEqual({ ok: true, data: [] });
    const muted = await setThreadMuted("thread-dm-maya", true);
    expect(muted).toEqual({ ok: true, data: null });
    expect(await listMyMutedThreadIds()).toEqual({ ok: true, data: ["thread-dm-maya"] });
    expect(await setThreadMuted("thread-dm-maya", false)).toEqual({ ok: true, data: null });
    expect(await listMyMutedThreadIds()).toEqual({ ok: true, data: [] });
  });

  it("demo: muting a thread I am not in is not-found", async () => {
    const result = await setThreadMuted("thread-nope", true);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("not-found");
  });
});

describe("search helpers (item 8)", () => {
  it("escapes ilike wildcards", () => {
    expect(escapeIlikePattern("100% sure_under\\score")).toBe("100\\% sure\\_under\\\\score");
  });

  it("searchSnippet windows the match with context", () => {
    const snippet = searchSnippet("the quick brown fox jumps over the lazy dog", "brown fox");
    expect(snippet.match).toBe("brown fox");
    expect(snippet.before).toBe("the quick ");
    expect(snippet.after).toBe(" jumps over the lazy dog");
  });

  it("searchSnippet falls back to the head of the body for filename-only hits", () => {
    expect(searchSnippet("hello there", "notes.pdf")).toEqual({
      before: "hello there",
      match: "",
      after: "",
    });
  });

  it("searchChatMessagesLocal matches body and attachment filenames, newest first", () => {
    const found = searchChatMessagesLocal(
      [
        message({ id: "old", body: "the notes are attached", created_at: "2026-12-01T08:00:00Z" }),
        message({
          id: "file",
          body: "here you go",
          created_at: "2026-12-01T09:00:00Z",
          attachment_meta: { name: "Bio notes.pdf" },
        }),
        message({ id: "other", body: "unrelated", created_at: "2026-12-01T10:00:00Z" }),
      ],
      "notes",
    );
    expect(found.map((m) => m.id)).toEqual(["file", "old"]);
  });

  it("searchChatMessagesLocal is case-insensitive, capped, and empty on blank queries", () => {
    const many = Array.from({ length: CHAT_SEARCH_LIMIT + 5 }, (_, i) =>
      message({ id: `m-${i}`, body: `hit ${i}`, created_at: `2026-12-01T10:${String(i % 60).padStart(2, "0")}:00Z` }),
    );
    expect(searchChatMessagesLocal(many, "HIT").length).toBe(CHAT_SEARCH_LIMIT);
    expect(searchChatMessagesLocal(many, "   ")).toEqual([]);
  });

  it("searchChatMessagesLocal honours the author filter", () => {
    const found = searchChatMessagesLocal(
      [
        message({ id: "a", sender_id: "user-b", body: "cheat sheet" }),
        message({ id: "b", sender_id: "user-c", body: "cheat sheet" }),
      ],
      "cheat sheet",
      { authorIds: ["user-c"] },
    );
    expect(found.map((m) => m.id)).toEqual(["b"]);
  });

  it("resolveAuthorIds matches display name and username, stripping @", () => {
    const profiles = [
      profile({ id: "user-b", username: "jade", display_name: "Jade" }),
      profile({ id: "user-c", username: "cid", display_name: "Cid Reyes" }),
    ];
    expect(resolveAuthorIds(profiles, "@jad")).toEqual(["user-b"]);
    expect(resolveAuthorIds(profiles, "reyes")).toEqual(["user-c"]);
    expect(resolveAuthorIds(profiles, "@nobody")).toEqual([]);
    expect(resolveAuthorIds(profiles, "@")).toEqual([]);
  });

  it("searchContacts finds people by name or username, capped", () => {
    const profiles = [
      profile({ id: "user-b", username: "jade", display_name: "Jade" }),
      profile({ id: "user-c", username: "cid", display_name: "Cid Reyes" }),
    ];
    expect(searchContacts(profiles, "ja").map((p) => p.id)).toEqual(["user-b"]);
    expect(searchContacts(profiles, "@cid").map((p) => p.id)).toEqual(["user-c"]);
    expect(searchContacts(profiles, "zzz")).toEqual([]);
    expect(searchContacts(profiles, "")).toEqual([]);
  });
});

describe("demo cross-thread search (item 8)", () => {
  it("finds messages across my threads, newest first", async () => {
    const result = await searchChatMessages("osmosis");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((m) => m.id)).toEqual([
      "msg-maya-01",
      "msg-maya-18",
      "msg-maya-17",
    ]);
  });

  it("finds PMAT in the DM and the group", async () => {
    const result = await searchChatMessages("pmat");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((m) => m.id)).toEqual([
      "msg-group-06",
      "msg-maya-11",
      "msg-maya-10",
      "msg-maya-29",
    ]);
  });

  it("author search: @maya + 'cheat sheet' finds Maya's messages", async () => {
    const authorIds = resolveAuthorIds(
      [profile({ id: MAYA, username: "maya", display_name: "Maya" })],
      "@maya",
    );
    const result = await searchChatMessages("cheat sheet", { authorIds });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((m) => m.id)).toEqual(["msg-group-07", "msg-maya-39"]);
  });

  it("returns no hits for a query that matches nothing", async () => {
    const result = await searchChatMessages("zzzzqqq");
    expect(result).toEqual({ ok: true, data: [] });
  });

  it("author-only search (@maya with no body text) returns Maya's recent messages", async () => {
    const result = await searchChatMessages("", { authorIds: [MAYA] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((m) => m.id).slice(0, 3)).toEqual([
      "msg-maya-13",
      "msg-group-chem-44",
      "msg-group-lunch-40",
    ]);
    expect(result.data.every((m) => m.sender_id === MAYA)).toBe(true);
  });

  it("blank query returns an empty list without touching storage", async () => {
    expect(await searchChatMessages("   ")).toEqual({ ok: true, data: [] });
  });
});
