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

import type { BulletinPost, ChatMessage, ChatThreadSummary } from "./types";

export const MESSAGE_MAX_LENGTH = 2000;
export const BULLETIN_MAX_LENGTH = 1000;
export const GROUP_TITLE_MAX_LENGTH = 100;
/** Max members in a group thread, including the creator. */
export const GROUP_MEMBER_CAP = 20;
/** Messages loaded per thread view (latest N, oldest first for display). */
export const CHAT_HISTORY_LIMIT = 100;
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
