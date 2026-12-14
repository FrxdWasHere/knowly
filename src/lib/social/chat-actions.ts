/**
 * Chat message actions (chat features, theme B) — quoted replies,
 * reply threads, message editing, delete-for-me / unsend, forwarding
 * and pinned messages.
 *
 * Every function returns `SocialResult<T>` and never throws (see
 * `social-client.ts`). Every function checks `isDemoSocialActive()`
 * first and calls its demo mirror, exactly like the functions in
 * `chat.ts`. Server writes go through the SECURITY DEFINER RPCs in
 * `~/workspace/knowly-chat-features-migration-B.sql`
 * (`edit_message`, `delete_message_for_me`, `set_message_pin`) —
 * there is no direct UPDATE policy on `chat_messages`, so on a
 * database that predates the migration the RPC call fails with a
 * "function does not exist" error and the caller gets a plain error
 * result (the page never crashes; the feature just reports that it
 * needs the migration). Forwarding reuses the existing `sendMessage`
 * (which already retries without the new columns on an unmigrated
 * database).
 *
 * Delete-for-me filtering lives in the pure helper
 * `filterDeletedForMe` — the coordinator wires it into
 * `getThreadMessages` / `demoGetThreadMessages` (see the integration
 * spec in the wave report), because those functions are shared files
 * this module may not edit.
 *
 * Threads are reply chains: a message with `reply_to_message_id` is a
 * reply. No new table.
 */
import {
  demoSendMessage,
  isDemoSocialActive,
  readDemoSocial,
  updateDemoSocialData,
} from "./demo-social";
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { sendMessage } from "./chat";
import {
  copyChatAttachmentForForward,
  deleteChatAttachmentFile,
  parseChatAttachmentMarker,
} from "./chat-attachments";
import { validateMessageBody } from "./chat-logic";
import type { ChatMessage } from "./types";

/**
 * Unsend window (contract §B): "Unsend for everyone" (the existing
 * hard delete) is offered only within 60 minutes of sending; after
 * that only "Delete for me".
 */
export const UNSEND_WINDOW_MS = 60 * 60 * 1000;

/** Max length of a quoted excerpt shown above a reply. */
export const REPLY_QUOTE_MAX_LENGTH = 120;

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested, no Supabase)                             */
/* ------------------------------------------------------------------ */

/** True when the message is still young enough to unsend for everyone. */
export function canUnsend(createdAt: string, now: Date = new Date()): boolean {
  const sent = new Date(createdAt).getTime();
  if (Number.isNaN(sent)) return false;
  return now.getTime() - sent <= UNSEND_WINDOW_MS;
}

/** True when this user hid the message for themselves only. */
export function isDeletedForMe(message: ChatMessage, userId: string): boolean {
  return (message.deleted_for ?? []).includes(userId);
}

/**
 * Drop messages the viewer hid for themselves. Callers (the
 * coordinator's `getThreadMessages` / `demoGetThreadMessages` wiring)
 * apply this after fetching, with the viewer's id.
 */
export function filterDeletedForMe(messages: ChatMessage[], userId: string): ChatMessage[] {
  return messages.filter((m) => !isDeletedForMe(m, userId));
}

/** True when the sender edited the message after sending it. */
export function isEdited(message: ChatMessage): boolean {
  return Boolean(message.edited_at);
}

/** True when the message is pinned in its thread. */
export function isPinned(message: ChatMessage): boolean {
  return Boolean(message.pinned_at);
}

/**
 * The message this one quotes, from the already-loaded list — null
 * when it is not a reply or the original is not loaded (older than
 * the loaded page; the caller can resolve it with `getMessageById`).
 */
export function getReplyParent(
  messages: ChatMessage[],
  message: ChatMessage,
): ChatMessage | null {
  if (!message.reply_to_message_id) return null;
  return messages.find((m) => m.id === message.reply_to_message_id) ?? null;
}

/** Direct replies to a message, oldest first. */
export function getReplies(messages: ChatMessage[], parentId: string): ChatMessage[] {
  return messages
    .filter((m) => m.reply_to_message_id === parentId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** How many direct replies a message has. */
export function replyCount(messages: ChatMessage[], parentId: string): number {
  return messages.reduce((n, m) => (m.reply_to_message_id === parentId ? n + 1 : n), 0);
}

/**
 * A thread view: the parent plus its direct replies (oldest first).
 * Returns null when the parent is not in the loaded list.
 */
export function getThreadMessagesForParent(
  messages: ChatMessage[],
  parentId: string,
): { parent: ChatMessage; replies: ChatMessage[] } | null {
  const parent = messages.find((m) => m.id === parentId) ?? null;
  if (!parent) return null;
  return { parent, replies: getReplies(messages, parentId) };
}

/** Pinned messages in a thread, newest pin first. */
export function pinnedMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((m) => m.pinned_at)
    .sort((a, b) => (b.pinned_at ?? "").localeCompare(a.pinned_at ?? ""));
}

/** One-line excerpt of a body for a quote / pinned strip / forward picker. */
export function quoteExcerpt(body: string, maxLength: number = REPLY_QUOTE_MAX_LENGTH): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat.length <= maxLength) return flat;
  return `${flat.slice(0, maxLength).trimEnd()}…`;
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * True when a Supabase error means the database predates the
 * chat-features migration (the RPC does not exist yet). Same spirit
 * as `isMissingColumnError` in chat.ts: the caller degrades to a
 * clear error instead of crashing.
 */
function isMissingRpcError(error: { code?: string; message?: string }): boolean {
  const code = error.code ?? "";
  if (code === "PGRST202" || code === "42883") return true;
  const message = error.message ?? "";
  return /could not find the function|function .* does not exist/i.test(message);
}

function migrationNeededError(feature: string): SocialResult<never> {
  return socialError(
    "unknown",
    `${feature} needs the chat-features migration — run knowly-chat-features-migration.sql in Supabase first.`,
  ) as SocialResult<never>;
}

/* ------------------------------------------------------------------ */
/* Message editing (item 14)                                           */
/* ------------------------------------------------------------------ */

/**
 * Edit one of my own messages. The RPC validates the caller is the
 * sender and sets `body` + `edited_at = now()`. Returns the updated
 * message.
 */
export async function editMessage(
  messageId: string,
  rawBody: string,
): Promise<SocialResult<ChatMessage>> {
  const validated = validateMessageBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) return demoEditMessage(messageId, rawBody);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .rpc("edit_message", { p_message_id: messageId, p_body: validated.body })
    .single();
  if (result.error) {
    if (isMissingRpcError(result.error)) return migrationNeededError("Message editing");
    if (/not yours|not found/i.test(result.error.message ?? "")) {
      return socialError("forbidden", "You can only edit your own messages.");
    }
    return wrapQuery(result, "Could not edit the message.") as SocialResult<ChatMessage>;
  }
  return { ok: true, data: result.data as ChatMessage };
}

/** Demo mirror of `editMessage`: edits the blob row in place. */
export function demoEditMessage(
  messageId: string,
  rawBody: string,
): SocialResult<ChatMessage> {
  const validated = validateMessageBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const message = data.messages.find((m) => m.id === messageId) ?? null;
  if (!message) return socialError("not-found", "Message not found.");
  if (message.sender_id !== data.me.id) {
    return socialError("forbidden", "You can only edit your own messages.");
  }
  const updated: ChatMessage = {
    ...message,
    body: validated.body,
    edited_at: new Date().toISOString(),
  };
  updateDemoSocialData((d) => {
    const index = d.messages.findIndex((m) => m.id === messageId);
    if (index !== -1) d.messages[index] = updated;
  });
  return { ok: true, data: updated };
}

/* ------------------------------------------------------------------ */
/* Delete for me / unsend (item 15)                                    */
/* ------------------------------------------------------------------ */

/**
 * "Delete for me": hides the message for the caller only, by adding
 * their id to `deleted_for`. No time limit. The message stays visible
 * to everyone else. The existing hard delete (`deleteMessage` in
 * chat.ts) is the "Unsend for everyone" path and is untouched.
 */
export async function deleteMessageForMe(messageId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoDeleteMessageForMe(messageId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("delete_message_for_me", { p_message_id: messageId });
  if (result.error) {
    if (isMissingRpcError(result.error)) {
      return migrationNeededError("Delete for me") as SocialResult<null>;
    }
    if (/not found/i.test(result.error.message ?? "")) {
      return socialError("not-found", "Message not found.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not delete the message.",
    );
  }
  return { ok: true, data: null };
}

/** Demo mirror of `deleteMessageForMe`: appends my id to `deleted_for`. */
export function demoDeleteMessageForMe(messageId: string): SocialResult<null> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const message = data.messages.find((m) => m.id === messageId) ?? null;
  if (!message) return socialError("not-found", "Message not found.");
  updateDemoSocialData((d) => {
    const row = d.messages.find((m) => m.id === messageId);
    if (!row) return;
    const deletedFor = row.deleted_for ?? [];
    if (!deletedFor.includes(d.me.id)) row.deleted_for = [...deletedFor, d.me.id];
  });
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* Forwarding (item 16)                                                */
/* ------------------------------------------------------------------ */

/**
 * Forward a message into another conversation: a copy of the body
 * (plus kind / attachment for media) sent with `forwardedFrom`
 * pointing at the original, so the copy renders with a "Forwarded"
 * label. This is forwarding a MESSAGE — distinct from the parallel
 * "send content to DM/group" effort, which forwards decks / modules /
 * courses, not chat messages.
 */
export async function forwardMessage(
  source: ChatMessage,
  destThreadId: string,
): Promise<SocialResult<ChatMessage>> {
  if (!destThreadId) return socialError("unknown", "Pick a conversation to forward to.");
  if (await isDemoSocialActive()) return demoForwardMessage(source, destThreadId);
  // Private attachments are scoped to the source thread: copy the
  // object into the destination thread so its members can view it
  // without access to the source. Legacy/external values pass
  // through unchanged.
  let attachmentUrl = source.attachment_url ?? undefined;
  // Only a marker we just created may be cleaned up on failure —
  // never the source attachment (legacy/external values pass
  // through copyChatAttachmentForForward unchanged).
  let copiedMarker: string | null = null;
  if (attachmentUrl) {
    const copied = await copyChatAttachmentForForward(attachmentUrl, destThreadId);
    if (!copied.ok) return copied;
    attachmentUrl = copied.data;
    if (attachmentUrl !== source.attachment_url && parseChatAttachmentMarker(attachmentUrl)) {
      copiedMarker = attachmentUrl;
    }
  }
  const sent = await sendMessage(destThreadId, source.body, {
    ...(source.kind && source.kind !== "text" ? { kind: source.kind } : {}),
    ...(attachmentUrl ? { attachmentUrl } : {}),
    ...(source.attachment_meta ? { attachmentMeta: source.attachment_meta } : {}),
    forwardedFrom: {
      sender_id: source.sender_id,
      thread_id: source.thread_id,
      message_id: source.id,
    },
  });
  if (!sent.ok && copiedMarker) {
    // The insert was refused after the copy landed: remove the
    // destination copy so it does not sit in the thread's folder
    // readable by members with no message referencing it.
    await deleteChatAttachmentFile(copiedMarker);
  }
  return sent;
}

/** Demo mirror of `forwardMessage` (via `demoSendMessage`). */
export function demoForwardMessage(
  source: ChatMessage,
  destThreadId: string,
): SocialResult<ChatMessage> {
  if (!destThreadId) return socialError("unknown", "Pick a conversation to forward to.");
  return demoSendMessage(destThreadId, source.body, {
    ...(source.kind && source.kind !== "text" ? { kind: source.kind } : {}),
    ...(source.attachment_url ? { attachmentUrl: source.attachment_url } : {}),
    ...(source.attachment_meta ? { attachmentMeta: source.attachment_meta } : {}),
    forwardedFrom: {
      sender_id: source.sender_id,
      thread_id: source.thread_id,
      message_id: source.id,
    },
  });
}

/* ------------------------------------------------------------------ */
/* Pinned messages (item 13)                                           */
/* ------------------------------------------------------------------ */

/**
 * Pin or unpin a message. Any thread member may pin (Messenger-style);
 * the RPC enforces membership. Returns the updated message.
 */
export async function setMessagePin(
  messageId: string,
  pinned: boolean,
): Promise<SocialResult<ChatMessage>> {
  if (await isDemoSocialActive()) return demoSetMessagePin(messageId, pinned);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .rpc("set_message_pin", { p_message_id: messageId, p_pinned: pinned })
    .single();
  if (result.error) {
    if (isMissingRpcError(result.error)) return migrationNeededError("Pinning messages");
    if (/not a member|not found/i.test(result.error.message ?? "")) {
      return socialError("forbidden", "You are not a member of this conversation.");
    }
    return wrapQuery(result, "Could not pin the message.") as SocialResult<ChatMessage>;
  }
  return { ok: true, data: result.data as ChatMessage };
}

/** Demo mirror of `setMessagePin`: sets / clears `pinned_at` + `pinned_by`. */
export function demoSetMessagePin(
  messageId: string,
  pinned: boolean,
): SocialResult<ChatMessage> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const message = data.messages.find((m) => m.id === messageId) ?? null;
  if (!message) return socialError("not-found", "Message not found.");
  const updated: ChatMessage = pinned
    ? { ...message, pinned_at: new Date().toISOString(), pinned_by: data.me.id }
    : { ...message, pinned_at: null, pinned_by: null };
  updateDemoSocialData((d) => {
    const index = d.messages.findIndex((m) => m.id === messageId);
    if (index !== -1) d.messages[index] = updated;
  });
  return { ok: true, data: updated };
}

/**
 * All pinned messages in a thread, newest pin first. On a database
 * that predates the migration the `pinned_at` column does not exist
 * (PGRST204) — return an empty list instead of an error, so the
 * pinned strip simply stays hidden.
 */
export async function listPinnedMessages(threadId: string): Promise<SocialResult<ChatMessage[]>> {
  if (await isDemoSocialActive()) return demoListPinnedMessages(threadId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_messages")
    .select("*")
    .eq("thread_id", threadId)
    .not("pinned_at", "is", null)
    .order("pinned_at", { ascending: false });
  if (result.error) {
    const code = result.error.code ?? "";
    if (code === "PGRST204" || /pinned_at/i.test(result.error.message ?? "")) {
      return { ok: true, data: [] };
    }
    return wrapQuery(result) as SocialResult<ChatMessage[]>;
  }
  return { ok: true, data: (result.data ?? []) as ChatMessage[] };
}

/** Demo mirror of `listPinnedMessages`. */
export function demoListPinnedMessages(threadId: string): SocialResult<ChatMessage[]> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: pinnedMessages(data.messages.filter((m) => m.thread_id === threadId)),
  };
}

/* ------------------------------------------------------------------ */
/* Single-message fetch (quote resolution)                             */
/* ------------------------------------------------------------------ */

/**
 * One message by id (RLS: thread members only). The reply quote in
 * `ChatMessageRow` resolves the original from the loaded list first;
 * when the original is older than the loaded page, the route falls
 * back to this so the quote still shows instead of a dangling
 * "original message" stub.
 */
export async function getMessageById(messageId: string): Promise<SocialResult<ChatMessage>> {
  if (await isDemoSocialActive()) return demoGetMessageById(messageId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_messages")
    .select("*")
    .eq("id", messageId)
    .single();
  return wrapQuery(result, "Message not found.") as SocialResult<ChatMessage>;
}

/** Demo mirror of `getMessageById`. */
export function demoGetMessageById(messageId: string): SocialResult<ChatMessage> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const message = data.messages.find((m) => m.id === messageId) ?? null;
  if (!message) return socialError("not-found", "Message not found.");
  return { ok: true, data: message };
}
