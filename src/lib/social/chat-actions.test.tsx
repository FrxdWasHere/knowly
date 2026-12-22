/**
 * Chat message actions tests (chat features, theme B) — quoted
 * replies / threads, editing, delete-for-me / unsend window,
 * forwarding, pins, plus the demo mirrors.
 *
 * Pure helpers run with no setup. Demo mirrors run against a stubbed
 * window.localStorage seeded with `buildSampleSocial()` — the live DB
 * is never touched (no Supabase env vars in the test env, so
 * `getCurrentUserId()` returns null and `isDemoSocialActive()`
 * reflects the blob alone). Server paths (RPCs) are covered by the
 * migration being run in Supabase and Fred's two-account test — see
 * the wave report.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSampleSocial } from "../sample-social";
import { getDemoSocial, loadDemoSocial } from "./demo-social";
import {
  UNSEND_WINDOW_MS,
  canUnsend,
  demoDeleteMessageForMe,
  demoEditMessage,
  demoForwardMessage,
  demoGetMessageById,
  demoListPinnedMessages,
  demoSetMessagePin,
  editMessage,
  filterDeletedForMe,
  forwardMessage,
  getReplies,
  getReplyParent,
  getThreadMessagesForParent,
  isDeletedForMe,
  isEdited,
  isPinned,
  pinnedMessages,
  quoteExcerpt,
  replyCount,
  setMessagePin,
} from "./chat-actions";
import {
  ChatForwardPicker,
  ChatMessageActionsMenu,
} from "@/components/social/chat-message-actions";
import { ChatPinnedStrip } from "@/components/social/chat-thread-pane";
import type { ChatMessage } from "./types";

const noop = () => {};

function msg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "msg-1",
    thread_id: "thread-1",
    sender_id: "user-a",
    body: "Hello there",
    created_at: "2026-12-07T12:00:00Z",
    ...overrides,
  };
}

describe("canUnsend (60-minute window)", () => {
  it("allows unsend inside the window", () => {
    expect(canUnsend("2026-12-07T12:00:00Z", new Date("2026-12-07T12:59:00Z"))).toBe(true);
  });
  it("refuses unsend after the window", () => {
    expect(canUnsend("2026-12-07T12:00:00Z", new Date("2026-12-07T13:00:01Z"))).toBe(false);
  });
  it("exposes the window as exactly 60 minutes", () => {
    expect(UNSEND_WINDOW_MS).toBe(60 * 60 * 1000);
  });
});

describe("isDeletedForMe / filterDeletedForMe", () => {
  it("detects a message hidden for me", () => {
    expect(isDeletedForMe(msg({ deleted_for: ["user-a"] }), "user-a")).toBe(true);
    expect(isDeletedForMe(msg({ deleted_for: ["user-a"] }), "user-b")).toBe(false);
    expect(isDeletedForMe(msg(), "user-a")).toBe(false);
  });
  it("drops only my hidden messages, keeping everyone else's", () => {
    const messages = [
      msg({ id: "m1", deleted_for: ["user-a"] }),
      msg({ id: "m2", sender_id: "user-b" }),
      msg({ id: "m3", deleted_for: ["user-b"] }),
    ];
    expect(filterDeletedForMe(messages, "user-a").map((m) => m.id)).toEqual(["m2", "m3"]);
  });
});

describe("reply chains (quoted replies + threads)", () => {
  const parent = msg({ id: "p1", body: "What is the homework?" });
  const reply1 = msg({
    id: "r1",
    sender_id: "user-b",
    body: "Page 42",
    reply_to_message_id: "p1",
    created_at: "2026-12-07T12:01:00Z",
  });
  const reply2 = msg({
    id: "r2",
    sender_id: "user-c",
    body: "Plus the worksheet",
    reply_to_message_id: "p1",
    created_at: "2026-12-07T12:02:00Z",
  });
  const other = msg({
    id: "o1",
    sender_id: "user-b",
    body: "Unrelated",
    created_at: "2026-12-07T12:03:00Z",
  });
  const messages = [parent, reply1, reply2, other];

  it("resolves the quoted parent from the loaded list", () => {
    expect(getReplyParent(messages, reply1)).toEqual(parent);
    expect(getReplyParent(messages, other)).toBeNull();
  });
  it("returns direct replies oldest first", () => {
    expect(getReplies(messages, "p1").map((m) => m.id)).toEqual(["r1", "r2"]);
    expect(getReplies(messages, "r1")).toEqual([]);
  });
  it("counts replies", () => {
    expect(replyCount(messages, "p1")).toBe(2);
    expect(replyCount(messages, "o1")).toBe(0);
  });
  it("builds the thread view (parent + replies)", () => {
    expect(getThreadMessagesForParent(messages, "p1")).toEqual({
      parent,
      replies: [reply1, reply2],
    });
    expect(getThreadMessagesForParent(messages, "missing")).toBeNull();
  });
});

describe("pinnedMessages", () => {
  it("returns pinned only, newest pin first", () => {
    const messages = [
      msg({ id: "a", pinned_at: "2026-12-07T12:01:00Z" }),
      msg({ id: "b" }),
      msg({ id: "c", pinned_at: "2026-12-07T12:03:00Z" }),
    ];
    expect(pinnedMessages(messages).map((m) => m.id)).toEqual(["c", "a"]);
  });
  it("isEdited / isPinned read the flags", () => {
    expect(isEdited(msg({ edited_at: "2026-12-07T12:05:00Z" }))).toBe(true);
    expect(isEdited(msg())).toBe(false);
    expect(isPinned(msg({ pinned_at: "2026-12-07T12:05:00Z" }))).toBe(true);
    expect(isPinned(msg())).toBe(false);
  });
});

describe("quoteExcerpt", () => {
  it("keeps short bodies whole and flattens whitespace", () => {
    expect(quoteExcerpt("hello\nworld")).toBe("hello world");
  });
  it("truncates long bodies with an ellipsis", () => {
    const excerpt = quoteExcerpt("x".repeat(200), 10);
    expect(excerpt).toBe("xxxxxxxxxx…");
  });
});

/* ------------------------------------------------------------------ */
/* Demo mirrors (stubbed localStorage seed)                            */
/* ------------------------------------------------------------------ */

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

/** First seeded message sent by the demo user, and a second thread id. */
function seededOwnMessage(): ChatMessage {
  const data = getDemoSocial();
  const mine = data?.messages.find((m) => m.sender_id === data.me.id);
  if (!mine) throw new Error("seed has no message from the demo user");
  return mine;
}

function seededOtherMessage(): ChatMessage {
  const data = getDemoSocial();
  const other = data?.messages.find((m) => m.sender_id !== data.me.id);
  if (!other) throw new Error("seed has no message from someone else");
  return other;
}

describe("demo mirrors", () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("window", { localStorage: storage });
    loadDemoSocial(buildSampleSocial(Date.parse("2026-12-07T12:00:00Z")));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("editMessage edits my own message and stamps edited_at", async () => {
    const mine = seededOwnMessage();
    const result = await editMessage(mine.id, "  edited body  ");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.body).toBe("edited body");
    expect(result.data.edited_at).toBeTruthy();
    expect(getDemoSocial()?.messages.find((m) => m.id === mine.id)?.body).toBe("edited body");
  });

  it("editMessage refuses someone else's message", async () => {
    const other = seededOtherMessage();
    const result = await editMessage(other.id, "nope");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
  });

  it("editMessage rejects empty / over-long bodies", async () => {
    const mine = seededOwnMessage();
    expect((await editMessage(mine.id, "   ")).ok).toBe(false);
    expect((await editMessage(mine.id, "x".repeat(2001))).ok).toBe(false);
  });

  it("demoEditMessage is the same path when called directly", () => {
    const mine = seededOwnMessage();
    const result = demoEditMessage(mine.id, "direct edit");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.body).toBe("direct edit");
  });

  it("deleteMessageForMe hides the message for me only", async () => {
    const other = seededOtherMessage();
    const myId = getDemoSocial()?.me.id ?? "";
    expect(isDeletedForMe(other, myId)).toBe(false);
    const result = await demoDeleteMessageForMe(other.id);
    expect(result.ok).toBe(true);
    const stored = getDemoSocial()?.messages.find((m) => m.id === other.id);
    expect(stored && isDeletedForMe(stored, myId)).toBe(true);
    // Idempotent: a second delete-for-me does not duplicate my id.
    await demoDeleteMessageForMe(other.id);
    expect(getDemoSocial()?.messages.find((m) => m.id === other.id)?.deleted_for).toEqual([myId]);
    // And the message is still there for everyone else.
    expect(stored?.body).toBe(other.body);
  });

  it("forwardMessage copies the message into another thread with forwardedFrom", async () => {
    const data = getDemoSocial();
    const source = seededOtherMessage();
    const destThreadId = data?.threads.find((t) => t.id !== source.thread_id)?.id;
    if (!destThreadId) throw new Error("seed has only one thread");
    const result = await forwardMessage(source, destThreadId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.thread_id).toBe(destThreadId);
    expect(result.data.body).toBe(source.body);
    expect(result.data.forwarded_from).toEqual({
      sender_id: source.sender_id,
      thread_id: source.thread_id,
      message_id: source.id,
    });
  });

  it("demoForwardMessage mirrors the same copy", () => {
    const data = getDemoSocial();
    const source = seededOtherMessage();
    const destThreadId = data?.threads.find((t) => t.id !== source.thread_id)?.id;
    if (!destThreadId) throw new Error("seed has only one thread");
    const result = demoForwardMessage(source, destThreadId);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.forwarded_from?.message_id).toBe(source.id);
  });

  it("setMessagePin pins and unpins, and listPinnedMessages finds it", async () => {
    const source = seededOtherMessage();
    const pinned = await setMessagePin(source.id, true);
    expect(pinned.ok).toBe(true);
    if (pinned.ok) {
      expect(pinned.data.pinned_at).toBeTruthy();
      expect(pinned.data.pinned_by).toBe(getDemoSocial()?.me.id);
    }
    const listed = demoListPinnedMessages(source.thread_id);
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.data.map((m) => m.id)).toContain(source.id);
    const unpinned = await setMessagePin(source.id, false);
    expect(unpinned.ok).toBe(true);
    if (unpinned.ok) {
      expect(unpinned.data.pinned_at).toBeNull();
      expect(unpinned.data.pinned_by).toBeNull();
    }
    const relisted = demoListPinnedMessages(source.thread_id);
    if (relisted.ok) expect(relisted.data.map((m) => m.id)).not.toContain(source.id);
  });

  it("demoGetMessageById resolves a seeded message and 404s on a miss", () => {
    const source = seededOtherMessage();
    expect(demoGetMessageById(source.id)).toEqual({ ok: true, data: source });
    const miss = demoGetMessageById("no-such-message");
    expect(miss.ok).toBe(false);
    if (!miss.ok) expect(miss.error).toBe("not-found");
  });
});

/* ------------------------------------------------------------------ */
/* Components (renderToStaticMarkup, closed menu / empty strip)        */
/* ------------------------------------------------------------------ */

describe("ChatMessageActionsMenu", () => {
  it("shows Reply / Forward / Pin / Edit / Delete-for-me when open, and no Unsend for an old message", () => {
    const html = renderToStaticMarkup(
      <ChatMessageActionsMenu
        message={msg()}
        mine
        onReply={noop}
        onForward={noop}
        onPinToggle={noop}
        onEdit={noop}
        onDeleteForMe={noop}
        onUnsend={noop}
        defaultOpen
      />,
    );
    expect(html).toContain("Message actions");
    expect(html).toContain("Reply");
    expect(html).toContain("Forward");
    expect(html).toContain("Pin message");
    expect(html).toContain("Edit message");
    expect(html).toContain("Delete for me");
    // Own + fresh (12:00 sent, "now" is test time — a 2026-12-07 message
    // is long past the window, so Unsend must NOT appear here).
    expect(html).not.toContain("Unsend for everyone");
  });

  it("shows Unsend only for a fresh own message", () => {
    const fresh = msg({ created_at: new Date().toISOString() });
    const html = renderToStaticMarkup(
      <ChatMessageActionsMenu
        message={fresh}
        mine
        onReply={noop}
        onForward={noop}
        onPinToggle={noop}
        onEdit={noop}
        onDeleteForMe={noop}
        onUnsend={noop}
        defaultOpen
      />,
    );
    expect(html).toContain("Unsend for everyone");
  });

  it("hides Edit and Unsend for someone else's message", () => {
    const html = renderToStaticMarkup(
      <ChatMessageActionsMenu
        message={msg({ created_at: new Date().toISOString() })}
        mine={false}
        onReply={noop}
        onForward={noop}
        onPinToggle={noop}
        onEdit={noop}
        onDeleteForMe={noop}
        onUnsend={noop}
        defaultOpen
      />,
    );
    expect(html).toContain("Reply");
    expect(html).toContain("Delete for me");
    expect(html).not.toContain("Edit message");
    expect(html).not.toContain("Unsend for everyone");
  });

  it("says Unpin when the message is already pinned", () => {
    const html = renderToStaticMarkup(
      <ChatMessageActionsMenu
        message={msg({ pinned_at: "2026-12-07T12:05:00Z" })}
        mine
        onReply={noop}
        onForward={noop}
        onPinToggle={noop}
        onEdit={noop}
        onDeleteForMe={noop}
        onUnsend={noop}
        defaultOpen
      />,
    );
    expect(html).toContain("Unpin message");
  });
});

describe("ChatForwardPicker", () => {
  it("lists target conversations and shows the message excerpt", () => {
    const html = renderToStaticMarkup(
      <ChatForwardPicker
        message={msg({ body: "Exam is on Friday, bring a pen" })}
        targets={[
          { id: "thread-2", title: "Jade", kind: "dm" },
          { id: "thread-3", title: "Study group", kind: "group" },
        ]}
        onPick={noop}
        onCancel={noop}
      />,
    );
    expect(html).toContain("Forward to…");
    expect(html).toContain("Exam is on Friday");
    expect(html).toContain("Jade");
    expect(html).toContain("Study group");
    expect(html).toContain("Group");
  });
});

describe("ChatPinnedStrip", () => {
  it("renders nothing with no pins, and the pinned excerpt otherwise", () => {
    expect(
      renderToStaticMarkup(
        <ChatPinnedStrip pinned={[]} profiles={new Map()} myId="user-a" onJumpToMessage={noop} />,
      ),
    ).toBe("");
    const html = renderToStaticMarkup(
      <ChatPinnedStrip
        pinned={[msg({ id: "p1", body: "Exam is on Friday" })]}
        profiles={new Map([["user-a", { display_name: "Me" }]])}
        myId="user-b"
        onJumpToMessage={noop}
      />,
    );
    expect(html).toContain("Pinned");
    expect(html).toContain("Exam is on Friday");
  });
});
