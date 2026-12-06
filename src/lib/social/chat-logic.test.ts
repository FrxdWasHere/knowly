import { describe, expect, it, afterEach } from "vitest";
import {
  GROUP_MEMBER_CAP,
  buildThreadSummaries,
  extractMentionedUsernames,
  fallbackMentionProfile,
  insertMention,
  isThreadUnread,
  markThreadRead,
  mentionTokenFor,
  mergeMessagesById,
  parseMentionQuery,
  readLastReadAt,
  shouldNotifyForMessage,
  sortBulletinPosts,
  sortMessagesForDisplay,
  sortThreadSummaries,
  threadDisplayName,
  threadPreview,
  validateBulletinBody,
  validateGroupMemberIds,
  validateGroupTitle,
  validateMessageBody,
} from "./chat-logic";
import type { ChatMessage, ChatThreadSummary, SocialProfile } from "./types";

function summary(overrides: Partial<ChatThreadSummary> = {}): ChatThreadSummary {
  return {
    thread: {
      id: "thread-1",
      kind: "dm",
      title: null,
      created_by: "user-a",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
    member_ids: ["user-a", "user-b"],
    latest_message: null,
    last_message_at: null,
    ...overrides,
  };
}

describe("validateMessageBody", () => {
  it("trims and accepts a normal message", () => {
    expect(validateMessageBody("  hello  ")).toEqual({ ok: true, body: "hello" });
  });
  it("rejects empty and whitespace-only messages", () => {
    expect(validateMessageBody("   ")).toEqual({ ok: false, error: "Write a message first." });
  });
  it("rejects messages over 2000 chars", () => {
    expect(validateMessageBody("x".repeat(2001)).ok).toBe(false);
    expect(validateMessageBody("x".repeat(2000))).toEqual({ ok: true, body: "x".repeat(2000) });
  });
});

describe("validateBulletinBody", () => {
  it("accepts up to 1000 chars", () => {
    expect(validateBulletinBody("x".repeat(1000)).ok).toBe(true);
    expect(validateBulletinBody("x".repeat(1001)).ok).toBe(false);
  });
  it("rejects empty posts", () => {
    expect(validateBulletinBody("").ok).toBe(false);
  });
});

describe("validateGroupTitle", () => {
  it("requires a name of 1–100 chars", () => {
    expect(validateGroupTitle("").ok).toBe(false);
    expect(validateGroupTitle("  Study group  ")).toEqual({ ok: true, body: "Study group" });
    expect(validateGroupTitle("x".repeat(101)).ok).toBe(false);
  });
});

describe("validateGroupMemberIds", () => {
  it("accepts up to 19 picks (20 members with the caller)", () => {
    const picks = Array.from({ length: 19 }, (_, i) => `friend-${i}`);
    expect(validateGroupMemberIds(picks, "me")).toEqual({ ok: true, memberIds: picks });
    expect(validateGroupMemberIds([...picks, "friend-19"], "me").ok).toBe(false);
  });
  it("requires at least one pick", () => {
    expect(validateGroupMemberIds([], "me").ok).toBe(false);
  });
  it("dedupes and drops the caller", () => {
    expect(validateGroupMemberIds(["a", "a", "me", "b"], "me")).toEqual({
      ok: true,
      memberIds: ["a", "b"],
    });
  });
  it("keeps the cap at 20 members total", () => {
    expect(GROUP_MEMBER_CAP).toBe(20);
  });
});

describe("sortThreadSummaries", () => {
  it("orders by latest message first, no-message threads last", () => {
    const withOld = summary({
      thread: { ...summary().thread, id: "old", updated_at: "2026-11-01T00:00:00Z" },
      last_message_at: "2026-11-02T00:00:00Z",
    });
    const withNew = summary({
      thread: { ...summary().thread, id: "new", updated_at: "2026-11-03T00:00:00Z" },
      last_message_at: "2026-11-04T00:00:00Z",
    });
    const empty = summary({
      thread: { ...summary().thread, id: "empty", updated_at: "2026-12-01T00:00:00Z" },
    });
    expect(sortThreadSummaries([empty, withOld, withNew]).map((s) => s.thread.id)).toEqual([
      "new",
      "old",
      "empty",
    ]);
  });
});

describe("isThreadUnread", () => {
  const withMessage = summary({
    latest_message: {
      id: "m-1",
      thread_id: "thread-1",
      sender_id: "user-b",
      body: "hi",
      created_at: "2026-12-01T10:00:00Z",
    },
    last_message_at: "2026-12-01T10:00:00Z",
  });
  it("is unread when never opened and the latest message is from someone else", () => {
    expect(isThreadUnread(withMessage, "user-a", null)).toBe(true);
  });
  it("is read once opened after the latest message", () => {
    expect(isThreadUnread(withMessage, "user-a", "2026-12-01T10:00:01Z")).toBe(false);
  });
  it("is unread when opened before the latest message", () => {
    expect(isThreadUnread(withMessage, "user-a", "2026-12-01T09:00:00Z")).toBe(true);
  });
  it("is never unread for my own latest message", () => {
    const mine = summary({
      latest_message: { ...withMessage.latest_message!, sender_id: "user-a" },
      last_message_at: "2026-12-01T10:00:00Z",
    });
    expect(isThreadUnread(mine, "user-a", null)).toBe(false);
  });
  it("is never unread with no messages", () => {
    expect(isThreadUnread(summary(), "user-a", null)).toBe(false);
  });
});

describe("threadDisplayName", () => {
  const profiles = new Map<string, SocialProfile>([
    [
      "user-b",
      {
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
        created_at: "",
        updated_at: "",
      },
    ],
  ]);
  it("uses the other person's name for DMs", () => {
    expect(threadDisplayName(summary(), "user-a", profiles)).toBe("Jade");
  });
  it("uses the group title for groups", () => {
    const group = summary({
      thread: { ...summary().thread, kind: "group", title: "Science cram" },
    });
    expect(threadDisplayName(group, "user-a", profiles)).toBe("Science cram");
  });
  it("falls back when the other profile is unknown", () => {
    expect(threadDisplayName(summary(), "user-a", new Map())).toBe("Direct message");
  });
});

describe("threadPreview", () => {
  it("shows the latest message body", () => {
    const s = summary({
      latest_message: {
        id: "m-1",
        thread_id: "thread-1",
        sender_id: "user-b",
        body: "see you at 8",
        created_at: "2026-12-01T10:00:00Z",
      },
    });
    expect(threadPreview(s)).toBe("see you at 8");
  });
  it("says so when a thread has no messages", () => {
    expect(threadPreview(summary())).toBe("No messages yet — say hi.");
  });
});

describe("sortMessagesForDisplay / sortBulletinPosts", () => {
  it("orders messages oldest first", () => {
    const messages = [
      { id: "2", thread_id: "t", sender_id: "a", body: "b", created_at: "2026-12-01T10:01:00Z" },
      { id: "1", thread_id: "t", sender_id: "a", body: "a", created_at: "2026-12-01T10:00:00Z" },
    ];
    expect(sortMessagesForDisplay(messages).map((m) => m.id)).toEqual(["1", "2"]);
  });
  it("orders bulletin posts newest first", () => {
    const posts = [
      {
        id: "1",
        author_id: "a",
        body: "a",
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
      },
      {
        id: "2",
        author_id: "a",
        body: "b",
        created_at: "2026-12-01T10:01:00Z",
        updated_at: "2026-12-01T10:01:00Z",
      },
    ];
    expect(sortBulletinPosts(posts).map((p) => p.id)).toEqual(["2", "1"]);
  });
});

describe("last-read tracking", () => {
  const store = new Map<string, string>();
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
  };
  const originalWindow = (globalThis as unknown as { window?: unknown }).window;
  afterEach(() => {
    store.clear();
    (globalThis as unknown as { window?: unknown }).window = originalWindow;
  });

  it("round-trips through localStorage when a window exists", () => {
    (globalThis as unknown as { window?: unknown }).window = fakeWindow;
    expect(readLastReadAt("thread-1")).toBeNull();
    markThreadRead("thread-1", "2026-12-01T10:00:00Z");
    expect(readLastReadAt("thread-1")).toBe("2026-12-01T10:00:00Z");
  });

  it("no-ops without a window (node / SSR)", () => {
    (globalThis as unknown as { window?: unknown }).window = undefined;
    expect(readLastReadAt("thread-1")).toBeNull();
    expect(() => markThreadRead("thread-1")).not.toThrow();
  });
});

describe("shouldNotifyForMessage", () => {
  const base = {
    id: "m-1",
    thread_id: "thread-1",
    sender_id: "user-b",
    body: "hello",
    created_at: "2026-12-01T10:00:00Z",
  } satisfies ChatMessage;
  const opts = {
    myId: "user-a",
    openThreadId: "thread-2",
    myThreadIds: new Set(["thread-1", "thread-2"]),
  };

  it("notifies for someone else's message in a thread I am not reading", () => {
    expect(shouldNotifyForMessage(base, opts)).toBe(true);
  });
  it("never notifies for my own sends", () => {
    expect(shouldNotifyForMessage({ ...base, sender_id: "user-a" }, opts)).toBe(false);
  });
  it("never notifies for the thread I am currently reading", () => {
    expect(shouldNotifyForMessage(base, { ...opts, openThreadId: "thread-1" })).toBe(false);
  });
  it("never notifies for a thread I am not in", () => {
    expect(
      shouldNotifyForMessage({ ...base, thread_id: "thread-9" }, opts),
    ).toBe(false);
  });
});

describe("mergeMessagesById", () => {
  const msg = (id: string, body: string): ChatMessage => ({
    id,
    thread_id: "thread-1",
    sender_id: "user-a",
    body,
    created_at: "2026-12-01T10:00:00Z",
  });

  it("keeps an optimistic message the fetch predates (first-message race)", () => {
    const optimistic = msg("m-new", "first!");
    const merged = mergeMessagesById([optimistic], []);
    expect(merged).toEqual([optimistic]);
  });
  it("lets the fetched copy win on a conflict and keeps both lists' ids", () => {
    const merged = mergeMessagesById(
      [msg("m-1", "draft"), msg("m-2", "old")],
      [msg("m-2", "server"), msg("m-3", "new")],
    );
    expect(merged.map((m) => m.id)).toEqual(["m-1", "m-2", "m-3"]);
    expect(merged.find((m) => m.id === "m-2")?.body).toBe("server");
  });

  // Item 62: a message deleted by its sender must disappear on other
  // people's screens — the merge used to resurrect it, because the
  // fetch no longer returns it but the on-screen id was kept.
  it("drops someone else's message that the fetch no longer returns (deleted)", () => {
    const mine = msg("m-1", "mine");
    const theirs = { ...msg("m-2", "theirs"), sender_id: "user-b" };
    const merged = mergeMessagesById([mine, theirs], [mine], "user-a");
    expect(merged.map((m) => m.id)).toEqual(["m-1"]);
  });
  it("still keeps my own optimistic message the fetch predates", () => {
    const optimistic = msg("m-new", "first!");
    const merged = mergeMessagesById([optimistic], [], "user-a");
    expect(merged).toEqual([optimistic]);
  });
  it("keeps the old behaviour when no myId is given", () => {
    const theirs = { ...msg("m-2", "theirs"), sender_id: "user-b" };
    expect(mergeMessagesById([theirs], []).map((m) => m.id)).toEqual(["m-2"]);
  });
});

describe("buildThreadSummaries", () => {
  const thread = (id: string, updated_at: string) => ({
    id,
    kind: "group" as const,
    title: `Group ${id}`,
    created_by: "user-a",
    created_at: "2026-12-01T00:00:00Z",
    updated_at,
  });
  const message = (id: string, thread_id: string, created_at: string): ChatMessage => ({
    id,
    thread_id,
    sender_id: "user-b",
    body: `msg ${id}`,
    created_at,
  });

  it("keeps only the newest message per thread", () => {
    const summaries = buildThreadSummaries(
      [thread("t-1", "2026-12-02T00:00:00Z"), thread("t-2", "2026-12-01T00:00:00Z")],
      [
        { thread_id: "t-1", user_id: "user-a", role: "admin", joined_at: "2026-12-01T00:00:00Z" },
        { thread_id: "t-1", user_id: "user-b", role: "member", joined_at: "2026-12-01T00:00:00Z" },
      ],
      [
        message("m-old", "t-1", "2026-12-01T10:00:00Z"),
        message("m-new", "t-1", "2026-12-01T11:00:00Z"),
        message("m-2", "t-2", "2026-12-01T09:00:00Z"),
      ],
    );
    const t1 = summaries.find((s) => s.thread.id === "t-1");
    expect(t1?.latest_message?.id).toBe("m-new");
    expect(t1?.member_ids).toEqual(["user-a", "user-b"]);
    expect(summaries[0].thread.id).toBe("t-1"); // latest message first
  });
  it("gives no-message threads a null latest and sorts them last", () => {
    const summaries = buildThreadSummaries(
      [thread("t-1", "2026-12-02T00:00:00Z"), thread("t-2", "2026-12-01T00:00:00Z")],
      [],
      [message("m-1", "t-2", "2026-12-01T10:00:00Z")],
    );
    expect(summaries.find((s) => s.thread.id === "t-1")?.latest_message).toBeNull();
    expect(summaries[0].thread.id).toBe("t-2");
  });
});

describe("parseMentionQuery", () => {
  it("finds @ at the start of the draft", () => {
    expect(parseMentionQuery("@", 1)).toEqual({ start: 0, end: 1, query: "" });
  });
  it("finds @ after whitespace with the typed query", () => {
    expect(parseMentionQuery("hi @ja", 6)).toEqual({ start: 3, end: 6, query: "ja" });
  });
  it("returns null for an email-style @ mid-word", () => {
    expect(parseMentionQuery("mail a@b", 8)).toBeNull();
  });
  it("returns null when the @ is followed by a space", () => {
    expect(parseMentionQuery("@ ", 2)).toBeNull();
  });
  it("returns null with no @ at all", () => {
    expect(parseMentionQuery("hello", 5)).toBeNull();
  });
});

describe("insertMention", () => {
  it("replaces the query with @username plus a trailing space", () => {
    const query = parseMentionQuery("hi @ja", 6);
    expect(query).not.toBeNull();
    expect(insertMention("hi @ja", query!, "jade")).toEqual({
      text: "hi @jade ",
      caret: 9,
    });
  });
  it("keeps text after the caret", () => {
    const query = parseMentionQuery("hi @ja there", 6);
    expect(insertMention("hi @ja there", query!, "jade")).toEqual({
      text: "hi @jade  there",
      caret: 9,
    });
  });
});

describe("extractMentionedUsernames", () => {
  it("extracts mentions in order, lowercased and deduplicated", () => {
    expect(extractMentionedUsernames("hi @Jade and @me, @jade again")).toEqual([
      "jade",
      "me",
    ]);
  });
  it("ignores email-style @ mid-word", () => {
    expect(extractMentionedUsernames("mail a@b.com please")).toEqual([]);
  });
  it("returns [] when nobody is mentioned", () => {
    expect(extractMentionedUsernames("just a message")).toEqual([]);
  });
});

describe("mentionTokenFor (Items 72-73)", () => {
  it("uses the claimed username when there is one", () => {
    expect(mentionTokenFor({ username: "jade", display_name: "Jade" })).toBe("jade");
  });
  it("falls back to the display name collapsed to one token", () => {
    expect(mentionTokenFor({ username: null, display_name: "Mary Jane" })).toBe("MaryJane");
  });
  it("falls back to Someone when there is no usable name", () => {
    expect(mentionTokenFor({ username: null, display_name: "   " })).toBe("Someone");
  });
  it("lets a display-name mention round-trip through extract + insert", () => {
    const query = parseMentionQuery("hi @Ma", 6);
    expect(query).not.toBeNull();
    const inserted = insertMention("hi @Ma", query!, mentionTokenFor({ username: null, display_name: "Mary Jane" }));
    expect(inserted.text).toBe("hi @MaryJane ");
    expect(extractMentionedUsernames(inserted.text)).toEqual(["maryjane"]);
  });
});

describe("fallbackMentionProfile (Item 73)", () => {
  it("keeps a row-less member mentionable as Someone", () => {
    const fallback = fallbackMentionProfile("user-x");
    expect(fallback.id).toBe("user-x");
    expect(fallback.display_name).toBe("Someone");
    expect(fallback.username).toBeNull();
    expect(mentionTokenFor(fallback)).toBe("Someone");
  });
});
