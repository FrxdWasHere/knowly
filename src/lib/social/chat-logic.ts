/**
 * Chat pure logic (Knowly 5.2).
 *
 * Framework-free rules for text-only chat, groups and the bulletin board,
 * so they can be unit-tested without Supabase: message/body validation,
 * group caps, thread ordering, unread computation, and display names.
 * Everything that touches Supabase lives in `chat.ts`; this module only
 * shapes input and results for display.
 *
 * Caps (schema contract): groups hold at most 20 members total (caller +
 * picks), messages are 1–2000 chars, bulletin posts 1–1000 chars, the
 * bulletin lists the latest 50 posts, a thread view loads the latest 100
 * messages.
 *
 * Unread: v1 has no server-side read receipts, so "read" is tracked
 * per-device in localStorage — the latest message counts as unread when
 * it is from someone else and newer than the last time this device opened
 * the thread. Opening a thread marks it read on that device only.
 */

import type {
  BulletinPost,
  ChatMessage,
  ChatThread,
  ChatThreadMember,
  ChatThreadSummary,
  SocialProfile,
} from "./types";

export const MESSAGE_MAX_LENGTH = 2000;
export const BULLETIN_MAX_LENGTH = 1000;
export const GROUP_TITLE_MAX_LENGTH = 100;
/** Max members in a group thread, including the creator. */
export const GROUP_MEMBER_CAP = 20;
/** Messages loaded per thread view (latest N, oldest first for display). */
export const CHAT_HISTORY_LIMIT = 100;
/** Threads shown in the chat list (most recently updated first). */
export const CHAT_THREAD_LIST_LIMIT = 100;
/**
 * Hard cap on message rows the legacy thread-list fallback may fetch
 * (Item 70): the RPC path fetches one latest message per thread, but a
 * database without the migration yet falls back to the old query, which
 * must never again grow linearly with thread count.
 */
export const CHAT_THREAD_LIST_MESSAGES_CAP = 500;
/** Bulletin posts listed (latest N). */
export const BULLETIN_HISTORY_LIMIT = 50;

export type TextValidation = { ok: true; body: string } | { ok: false; error: string };

function validateText(raw: string, maxLength: number, emptyError: string): TextValidation {
  const body = raw.trim();
  if (body.length === 0) return { ok: false, error: emptyError };
  if (body.length > maxLength) {
    return { ok: false, error: `Keep it under ${maxLength} characters.` };
  }
  return { ok: true, body };
}

/** A chat message: text only, 1–2000 chars after trimming. */
export function validateMessageBody(raw: string): TextValidation {
  return validateText(raw, MESSAGE_MAX_LENGTH, "Write a message first.");
}

/** A bulletin post: text only, 1–1000 chars after trimming. */
export function validateBulletinBody(raw: string): TextValidation {
  return validateText(raw, BULLETIN_MAX_LENGTH, "Write something first.");
}

/** A group name: 1–100 chars after trimming. */
export function validateGroupTitle(raw: string): TextValidation {
  return validateText(raw, GROUP_TITLE_MAX_LENGTH, "Give the group a name.");
}

export type MemberPickValidation = { ok: true; memberIds: string[] } | { ok: false; error: string };

/**
 * Validate the friend picks for a new group. Dedupes, drops the caller
 * (they are added as admin by the RPC), and enforces the 20-member cap:
 * at most 19 picks plus the caller. Needs at least one pick.
 */
export function validateGroupMemberIds(selectedIds: string[], myId: string): MemberPickValidation {
  const picked = [...new Set(selectedIds.filter((id) => id && id !== myId))];
  if (picked.length === 0) {
    return { ok: false, error: "Pick at least one friend for the group." };
  }
  if (picked.length > GROUP_MEMBER_CAP - 1) {
    return {
      ok: false,
      error: `Groups hold at most ${GROUP_MEMBER_CAP} people — pick ${GROUP_MEMBER_CAP - 1} friends or fewer.`,
    };
  }
  return { ok: true, memberIds: picked };
}

/**
 * Order threads for the chat list: latest message first; threads with no
 * messages yet sort last, then by most recently updated.
 */
export function sortThreadSummaries(summaries: ChatThreadSummary[]): ChatThreadSummary[] {
  return [...summaries].sort((a, b) => {
    const aAt = a.last_message_at ?? "";
    const bAt = b.last_message_at ?? "";
    if (aAt !== bAt) return bAt.localeCompare(aAt);
    return b.thread.updated_at.localeCompare(a.thread.updated_at);
  });
}

/**
 * True when the thread's latest message is from someone else and newer
 * than the last time this device opened the thread (null = never opened).
 */
export function isThreadUnread(
  summary: ChatThreadSummary,
  myId: string,
  lastReadAt: string | null,
): boolean {
  const latest = summary.latest_message;
  if (!latest) return false;
  if (latest.sender_id === myId) return false;
  if (!lastReadAt) return true;
  return latest.created_at > lastReadAt;
}

/** The other member of a DM, or null for groups / solo threads. */
export function dmOtherMemberId(summary: ChatThreadSummary, myId: string): string | null {
  if (summary.thread.kind !== "dm") return null;
  return summary.member_ids.find((id) => id !== myId) ?? null;
}

/**
 * What the thread list shows as the thread's name: the group title for
 * groups, the other person's display name for DMs, "Group chat" /
 * "Direct message" when nothing better is known.
 */
export function threadDisplayName(
  summary: ChatThreadSummary,
  myId: string,
  profilesById: Map<string, { display_name: string }>,
): string {
  if (summary.thread.kind === "group") {
    return summary.thread.title?.trim() || "Group chat";
  }
  const other = dmOtherMemberId(summary, myId);
  if (other) {
    const profile = profilesById.get(other);
    if (profile) return profile.display_name;
  }
  return "Direct message";
}

/** One-line preview of the latest message for the thread list. */
export function threadPreview(summary: ChatThreadSummary): string {
  const latest = summary.latest_message;
  if (!latest) return "No messages yet — say hi.";
  return latest.body;
}

/* ------------------------------------------------------------------ */
/* Per-device "last read" tracking (localStorage, best-effort).        */
/* ------------------------------------------------------------------ */

const LAST_READ_KEY_PREFIX = "knowly:chat:last-read:";

function lastReadKey(threadId: string): string {
  return `${LAST_READ_KEY_PREFIX}${threadId}`;
}

function storage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** ISO timestamp of the last time this device opened the thread, if any. */
export function readLastReadAt(threadId: string): string | null {
  const store = storage();
  if (!store) return null;
  try {
    return store.getItem(lastReadKey(threadId));
  } catch {
    return null;
  }
}

/** Mark a thread read on this device (call when the thread view opens). */
export function markThreadRead(threadId: string, atIso: string = new Date().toISOString()): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(lastReadKey(threadId), atIso);
  } catch {
    // Private mode / storage blocked: unread badges just stay stale.
  }
}

/** Sort bulletin posts newest first (the query already orders this way). */
export function sortBulletinPosts(posts: BulletinPost[]): BulletinPost[] {
  return [...posts].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Sort messages oldest first for display (the query loads newest first). */
export function sortMessagesForDisplay(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Should an incoming message raise a notification? A message only notifies
 * when it is in one of my threads, from someone else, and in a thread I am
 * not currently reading — my own sends and the open thread never notify
 * (I am already looking at those). Pure so the rule is unit-tested; the
 * subscription in `chat.ts` applies it to live Realtime rows.
 */
export function shouldNotifyForMessage(
  message: ChatMessage,
  opts: { myId: string; openThreadId: string | null; myThreadIds: ReadonlySet<string> },
): boolean {
  if (message.sender_id === opts.myId) return false;
  if (opts.openThreadId !== null && message.thread_id === opts.openThreadId) return false;
  return opts.myThreadIds.has(message.thread_id);
}

/**
 * Merge a freshly fetched message list into the messages already on
 * screen, by id (the fetched copy wins on conflict). This is the fix
 * for the first-message race (5.2.3): opening a thread fires the
 * initial fetch and the Realtime subscription in parallel, and the
 * user can send before either lands. The send appends optimistically;
 * a plain `setMessages(fetched)` from the still-in-flight fetch would
 * then overwrite the append with the pre-send list and the message
 * would vanish until a refresh (the channel was not SUBSCRIBED yet,
 * so no event corrected it). Merging keeps the optimistic message,
 * and the channel refetches when it reaches SUBSCRIBED, so nothing
 * sent in the gap is ever lost.
 *
 * Deletion (Item 62): a message deleted by its sender is absent from
 * the fetched list but present on screen, and a blind merge resurrects
 * it on every other person's screen. When `myId` is given, a message
 * on screen but missing from the fetch is kept ONLY when I sent it —
 * an optimistic send is always mine, and only the sender can delete
 * their own message, so anyone else's missing message was deleted.
 * Without `myId` the old keep-everything behaviour applies (callers
 * that never delete, e.g. the initial open-thread fetch).
 */
export function mergeMessagesById(
  current: ChatMessage[],
  fetched: ChatMessage[],
  myId?: string,
): ChatMessage[] {
  const fetchedIds = new Set(fetched.map((m) => m.id));
  const byId = new Map<string, ChatMessage>();
  for (const message of current) {
    // A message I did not send that the server no longer returns was
    // deleted by its sender — drop it instead of resurrecting it.
    if (myId !== undefined && message.sender_id !== myId && !fetchedIds.has(message.id)) {
      continue;
    }
    byId.set(message.id, message);
  }
  for (const message of fetched) byId.set(message.id, message);
  return [...byId.values()];
}

/**
 * Build the chat-list summaries from the thread, member and message
 * rows (Item 70: extracted pure so the one-latest-message-per-thread
 * rule is unit-tested — the newest message per thread wins, threads
 * with no messages get a null latest). Callers fetch at most one
 * message per thread; a caller that hands in several rows for one
 * thread still gets the newest only.
 */
export function buildThreadSummaries(
  threads: ChatThread[],
  members: ChatThreadMember[],
  messages: ChatMessage[],
): ChatThreadSummary[] {
  const memberIdsByThread = new Map<string, string[]>();
  for (const member of members) {
    const list = memberIdsByThread.get(member.thread_id) ?? [];
    list.push(member.user_id);
    memberIdsByThread.set(member.thread_id, list);
  }
  const latestByThread = new Map<string, ChatMessage>();
  for (const message of messages) {
    const seen = latestByThread.get(message.thread_id);
    if (!seen || message.created_at > seen.created_at) {
      latestByThread.set(message.thread_id, message);
    }
  }
  const summaries: ChatThreadSummary[] = threads.map((thread) => {
    const latest = latestByThread.get(thread.id) ?? null;
    return {
      thread,
      member_ids: memberIdsByThread.get(thread.id) ?? [],
      latest_message: latest,
      last_message_at: latest?.created_at ?? null,
    };
  });
  return sortThreadSummaries(summaries);
}

/** Where an @mention query starts in the draft, if the caret is inside one. */
export interface MentionQuery {
  /** Index of the "@" in the draft. */
  start: number;
  /** Caret index (end of the query text). */
  end: number;
  /** Text after the "@" (may be empty while the popup is open). */
  query: string;
}

/**
 * Find the @mention query at the caret: an "@" at the start of the draft
 * or after whitespace, followed by non-space characters up to the caret.
 * Returns null when the caret is not inside such a query (e.g. an email
 * address mid-word, or "@" followed by a space).
 */
export function parseMentionQuery(draft: string, caret: number): MentionQuery | null {
  const before = draft.slice(0, Math.max(0, Math.min(caret, draft.length)));
  const at = before.lastIndexOf("@");
  if (at === -1) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (/[\s@]/.test(query)) return null;
  return { start: at, end: caret, query };
}

/** Replace the @mention query with "@username " and put the caret after it. */
export function insertMention(
  draft: string,
  mention: MentionQuery,
  username: string,
): { text: string; caret: number } {
  const inserted = `@${username} `;
  const text = draft.slice(0, mention.start) + inserted + draft.slice(mention.end);
  return { text, caret: mention.start + inserted.length };
}

/**
 * The @usernames mentioned in a message body, in order, deduplicated.
 * A mention is "@" at the start or after whitespace, followed by a
 * username (letters, digits, underscore, dot, hyphen). Used to decide
 * who gets a mention notification — the body is the source of truth,
 * so a renamed user simply stops matching (never a fake mention).
 */
export function extractMentionedUsernames(body: string): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  for (const match of body.matchAll(/(?:^|[\s])@([A-Za-z0-9_.-]{1,20})/g)) {
    const username = match[1].toLowerCase();
    if (!seen.has(username)) {
      seen.add(username);
      found.push(username);
    }
  }
  return found;
}

/**
 * The token inserted for an @mention (Items 72-73): the claimed username
 * when there is one, otherwise the display name collapsed to a single
 * token ("Mary Jane" -> "MaryJane") so the mention still parses as one
 * `@token` and still matches for notifications and chips. A member who
 * never claimed a username is mentionable by name instead of showing up
 * as "@no-username" and being unpickable.
 */
export function mentionTokenFor(profile: {
  username: string | null;
  display_name: string;
}): string {
  if (profile.username) return profile.username;
  const collapsed = profile.display_name.replace(/\s+/g, "");
  return collapsed || "Someone";
}

/**
 * Stand-in profile for a thread member whose profile row never loaded
 * (Item 73): they still appear in the mention popup as "Someone" instead
 * of being dropped from `mentionable`. The stats here are placeholders
 * for a row that never loaded - the composer never renders them.
 */
export function fallbackMentionProfile(id: string): SocialProfile {
  return {
    id,
    username: null,
    display_name: "Someone",
    avatar_emoji: "\u{1F464}",
    avatar_image: null,
    is_verified: false,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "",
    school: "",
    created_at: "",
    updated_at: "",
  };
}
