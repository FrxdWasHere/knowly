/**
 * Chat data access (Knowly 5.2, text-only DMs + groups + bulletin board).
 *
 * Threads and members are written ONLY through the SECURITY DEFINER RPCs
 * (`create_dm_thread`, `create_group_thread`, `add_group_member`) — there
 * is no direct INSERT policy on `chat_thread_members`. Messages are
 * inserted directly (RLS: sender must be a member, sender_id = auth.uid());
 * there is no update in v1 and only the sender can delete their own.
 *
 * Realtime follows the live-room pattern in `rooms.ts`: one channel per
 * thread (`chat-thread:<id>`) carrying postgres_changes on `chat_messages`
 * filtered by thread, refetching the full message list on change; the
 * caller owns subscribe/unsubscribe. No presence or broadcast for chat in
 * v1 — "who is typing" is not a feature.
 *
 * Every function returns `SocialResult<T>` and never throws (see
 * `social-client.ts`). Pure validation / ordering lives in `chat-logic.ts`.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { deleteChatAttachmentFile } from "./chat-attachments";
import {
  demoAddGroupMember,
  demoCreateDM,
  demoCreateGroup,
  demoDeleteBulletinPost,
  demoDeleteGroupThread,
  demoDeleteMessage,
  demoGetThread,
  demoGetThreadMessages,
  demoLeaveThread,
  demoListBulletin,
  demoListThreadMembers,
  demoListThreads,
  demoPostBulletin,
  demoRemoveGroupMember,
  demoRenameGroup,
  demoSendMessage,
  demoSetGroupIcon,
  hasDemoSocial,
  isDemoSocialActive,
} from "./demo-social";
import {
  BULLETIN_HISTORY_LIMIT,
  CHAT_HISTORY_LIMIT,
  CHAT_THREAD_LIST_LIMIT,
  CHAT_THREAD_LIST_MESSAGES_CAP,
  buildThreadSummaries,
  mergeMessagesById,
  sortMessagesForDisplay,
  validateBulletinBody,
  validateGroupMemberIds,
  validateGroupTitle,
  validateMessageBody,
} from "./chat-logic";
import { filterDeletedForMe } from "./chat-actions";
import type { Json } from "@/integrations/supabase/types";
import type {
  BulletinPost,
  ChatMessage,
  ChatMessageAttachmentMeta,
  ChatMessageForwardedFrom,
  ChatMessageKind,
  ChatThread,
  ChatThreadMember,
  ChatThreadSummary,
} from "./types";

/**
 * My threads, newest message first, with member ids + latest message.
 *
 * Bounded (Item 70): the list fetches ONE latest message per thread
 * through the `latest_chat_messages_for_threads` RPC — the old query
 * pulled the latest 100 messages per thread, so 200 threads cost up
 * to 20,000 rows just to show names and one-line previews. The thread
 * list itself is capped at CHAT_THREAD_LIST_LIMIT (most recently
 * updated first). When the database predates the migration and the
 * RPC is missing, the old query runs with a hard total cap instead
 * (previews may go stale for quiet threads until the migration runs,
 * but the payload stays bounded).
 */
export async function listThreads(): Promise<SocialResult<ChatThreadSummary[]>> {
  if (await isDemoSocialActive()) return demoListThreads();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const memberships = await client
    .from("chat_thread_members")
    .select("thread_id")
    .eq("user_id", auth.userId);
  if (memberships.error) return wrapQuery(memberships) as SocialResult<ChatThreadSummary[]>;
  const allThreadIds = [...new Set((memberships.data ?? []).map((m) => m.thread_id))];
  if (allThreadIds.length === 0) return { ok: true, data: [] };

  // Cap the list itself: the most recently updated threads first.
  const threadsResult = await client
    .from("chat_threads")
    .select("*")
    .in("id", allThreadIds)
    .order("updated_at", { ascending: false })
    .limit(CHAT_THREAD_LIST_LIMIT);
  if (threadsResult.error) return wrapQuery(threadsResult) as SocialResult<ChatThreadSummary[]>;
  const threads = (threadsResult.data ?? []) as ChatThread[];
  const threadIds = threads.map((t) => t.id);
  if (threadIds.length === 0) return { ok: true, data: [] };

  const membersResult = await client
    .from("chat_thread_members")
    .select("*")
    .in("thread_id", threadIds);
  if (membersResult.error) return wrapQuery(membersResult) as SocialResult<ChatThreadSummary[]>;
  const members = (membersResult.data ?? []) as ChatThreadMember[];

  // One latest message per thread via RPC; fall back to the capped
  // legacy query when the database predates the migration.
  const latestResult = await client.rpc("latest_chat_messages_for_threads", {
    p_thread_ids: threadIds,
  });
  let messages: ChatMessage[];
  if (!latestResult.error) {
    messages = ((latestResult.data ?? []) as ChatMessage[]);
  } else {
    const legacy = await client
      .from("chat_messages")
      .select("*")
      .in("thread_id", threadIds)
      .order("created_at", { ascending: false })
      .limit(CHAT_THREAD_LIST_MESSAGES_CAP);
    if (legacy.error) return wrapQuery(legacy) as SocialResult<ChatThreadSummary[]>;
    messages = (legacy.data ?? []) as ChatMessage[];
  }
  return { ok: true, data: buildThreadSummaries(threads, members, messages) };
}

/** One thread by id (RLS: members only). */
export async function getThread(threadId: string): Promise<SocialResult<ChatThread>> {
  if (await isDemoSocialActive()) return demoGetThread(threadId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("chat_threads").select("*").eq("id", threadId).single();
  return wrapQuery(result, "Thread not found.") as SocialResult<ChatThread>;
}

/** Member rows for a thread (for display names). */
export async function listThreadMembers(
  threadId: string,
): Promise<SocialResult<ChatThreadMember[]>> {
  if (await isDemoSocialActive()) return demoListThreadMembers(threadId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_thread_members")
    .select("*")
    .eq("thread_id", threadId)
    .order("joined_at", { ascending: true });
  return wrapQuery(result) as SocialResult<ChatThreadMember[]>;
}

/** Latest messages in a thread, oldest first for display. Pass `before`
 * (an ISO timestamp) to page older: only messages created before it are
 * returned (Item 71 — the thread view loads the latest 100, then pages
 * backwards with "Load older messages"). */
export async function getThreadMessages(
  threadId: string,
  before?: string,
): Promise<SocialResult<ChatMessage[]>> {
  if (await isDemoSocialActive()) return demoGetThreadMessages(threadId, before);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let query = client
    .from("chat_messages")
    .select("*")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(CHAT_HISTORY_LIMIT);
  if (before) query = query.lt("created_at", before);
  const result = await query;
  if (result.error) return wrapQuery(result) as SocialResult<ChatMessage[]>;
  const messages = sortMessagesForDisplay((result.data ?? []) as ChatMessage[]);
  return { ok: true, data: filterDeletedForMe(messages, auth.userId) };
}

/** Options for sending a message (chat features). All optional; absent = plain text. */
export interface SendMessageOptions {
  /** Quoted reply: the message this one answers. */
  replyToMessageId?: string;
  /** Message kind; "text" when omitted. */
  kind?: ChatMessageKind;
  /** Attachment URL for image/video/file/voice/sticker/gif messages. */
  attachmentUrl?: string;
  /** Attachment details (name, size, mime, duration, dimensions). */
  attachmentMeta?: ChatMessageAttachmentMeta;
  /** Set when forwarding from another thread. */
  forwardedFrom?: ChatMessageForwardedFrom;
}

/**
 * True when a Supabase error means the database predates the chat-features
 * migration (a column the insert referenced does not exist yet — PostgREST
 * reports it as PGRST204). The caller retries without the new columns so
 * sending still works on an unmigrated database, minus the new fields.
 */
function isMissingColumnError(error: { code?: string; message?: string }): boolean {
  if (error.code === "PGRST204") return true;
  const message = error.message ?? "";
  return /could not find the .* column/i.test(message) || /column .* does not exist/i.test(message);
}

/** Send a text message (1–2000 chars). Caller must be a thread member (RLS). */
export async function sendMessage(
  threadId: string,
  rawBody: string,
  options?: SendMessageOptions,
): Promise<SocialResult<ChatMessage>> {
  const validated = validateMessageBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) return demoSendMessage(threadId, rawBody, options);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const baseRow = { thread_id: threadId, sender_id: auth.userId, body: validated.body };
  const fullRow = {
    ...baseRow,
    ...(options?.replyToMessageId ? { reply_to_message_id: options.replyToMessageId } : {}),
    ...(options?.kind && options.kind !== "text" ? { kind: options.kind } : {}),
    ...(options?.attachmentUrl ? { attachment_url: options.attachmentUrl } : {}),
    ...(options?.attachmentMeta ? { attachment_meta: options.attachmentMeta as unknown as Json } : {}),
    ...(options?.forwardedFrom ? { forwarded_from: options.forwardedFrom as unknown as Json } : {}),
  };
  const hasNewColumns = Object.keys(fullRow).length > Object.keys(baseRow).length;
  let result = await client.from("chat_messages").insert(fullRow).select("*").single();
  if (result.error && hasNewColumns && isMissingColumnError(result.error)) {
    // Unmigrated database: send the plain v1 message instead.
    result = await client.from("chat_messages").insert(baseRow).select("*").single();
  }
  if (result.error) {
    if (toSocialErrorCode(result.error) === "forbidden") {
      return socialError("forbidden", "You are not a member of this thread.");
    }
    return wrapQuery(result, "Could not send the message.") as SocialResult<ChatMessage>;
  }
  return { ok: true, data: result.data as ChatMessage };
}

/** Delete one of my own messages (RLS: own only). */
export async function deleteMessage(messageId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoDeleteMessage(messageId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  // SEC-15: fetch the attachment reference first and delete the
  // FILE before the message row. If cleanup cannot verify the
  // object is gone, keep the message and report failure — the
  // reference needed to retry survives, and success never claims
  // an erasure that did not happen.
  const existing = await client
    .from("chat_messages")
    .select("attachment_url")
    .eq("id", messageId)
    .eq("sender_id", auth.userId)
    .maybeSingle();
  if (existing.error) return wrapQuery(existing);
  const attachmentUrl = (existing.data as { attachment_url?: string | null } | null)
    ?.attachment_url;
  if (attachmentUrl && !(await deleteChatAttachmentFile(attachmentUrl))) {
    return socialError(
      "unknown",
      "Could not delete the attachment file, so the message was kept. Check your connection and try unsending again.",
    );
  }
  const result = await client
    .from("chat_messages")
    .delete()
    .eq("id", messageId)
    .eq("sender_id", auth.userId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}

/**
 * Open (or find the existing) DM with a friend. The RPC requires an
 * accepted friendship and returns the existing thread id when the pair
 * already has one — DMs are unique per pair.
 */
export async function createDM(friendId: string): Promise<SocialResult<ChatThread>> {
  if (await isDemoSocialActive()) return demoCreateDM(friendId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (friendId === auth.userId) {
    return socialError("unknown", "You cannot message yourself.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("create_dm_thread", { p_friend_id: friendId });
  if (result.error) {
    const message = result.error.message || "";
    if (/not friends/i.test(message)) {
      return socialError(
        "forbidden",
        "You can only message friends — send a friend request first.",
      );
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not open the chat.",
    );
  }
  const threadId = result.data as string | null;
  if (!threadId) return socialError("unknown", "Could not open the chat.");
  return getThread(threadId);
}

/**
 * Create a group thread. Every pick must be a friend of the caller (the
 * RPC enforces it); the caller becomes the admin member. Cap: 20 members
 * total, caller included.
 */
export async function createGroup(
  rawTitle: string,
  selectedIds: string[],
): Promise<SocialResult<ChatThread>> {
  const title = validateGroupTitle(rawTitle);
  if (!title.ok) return socialError("unknown", title.error);
  if (await isDemoSocialActive()) return demoCreateGroup(rawTitle, selectedIds);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const members = validateGroupMemberIds(selectedIds, auth.userId);
  if (!members.ok) return socialError("unknown", members.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("create_group_thread", {
    p_title: title.body,
    p_member_ids: members.memberIds,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/not friends|not a friend/i.test(message)) {
      return socialError("forbidden", "Groups can only include your friends.");
    }
    if (/too many|cap|20/i.test(message)) {
      return socialError("conflict", "Groups hold at most 20 people.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not create the group.",
    );
  }
  const threadId = result.data as string | null;
  if (!threadId) return socialError("unknown", "Could not create the group.");
  return getThread(threadId);
}

/**
 * Add a friend to a group. Caller must be a member; the added user must
 * be a friend of the caller. No-op when they are already a member.
 * Cap: 20 members, enforced by the RPC.
 */
export async function addGroupMember(
  threadId: string,
  userId: string,
): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoAddGroupMember(threadId, userId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userId === auth.userId) {
    return socialError("unknown", "You are already in this group.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("add_group_member", {
    p_thread_id: threadId,
    p_user_id: userId,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/not friends|not a friend/i.test(message)) {
      return socialError("forbidden", "You can only add your friends to a group.");
    }
    if (/too many|cap|full|20/i.test(message)) {
      return socialError("conflict", "This group is full (20 people).");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not add them to the group.",
    );
  }
  return { ok: true, data: null };
}

/**
 * Leave a group thread (Item 67). Any member may leave; the last
 * member out deletes the thread, and an admin leaving hands admin to
 * the earliest-joined remaining member (server-side, in the RPC).
 */
export async function leaveThread(threadId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoLeaveThread(threadId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("leave_group_thread", { p_thread_id: threadId });
  if (result.error) {
    const message = result.error.message || "";
    if (/not a group chat/i.test(message)) {
      return socialError("unknown", "That is not a group chat.");
    }
    if (/not a member/i.test(message)) {
      return socialError("forbidden", "You are not a member of this group.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not leave the group.",
    );
  }
  return { ok: true, data: null };
}

/**
 * Remove a member from a group (Item 67). Admin-only; the admin
 * removes someone else (to leave yourself, use `leaveThread`).
 */
export async function removeGroupMember(
  threadId: string,
  userId: string,
): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoRemoveGroupMember(threadId, userId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userId === auth.userId) {
    return socialError("unknown", "To leave the group yourself, use Leave group instead.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("remove_group_member", {
    p_thread_id: threadId,
    p_user_id: userId,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/not a group chat/i.test(message)) {
      return socialError("unknown", "That is not a group chat.");
    }
    if (/only a group admin/i.test(message)) {
      return socialError("forbidden", "Only a group admin can remove members.");
    }
    if (/not a member/i.test(message)) {
      return socialError("unknown", "That person is not in this group.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not remove them from the group.",
    );
  }
  return { ok: true, data: null };
}

/**
 * Rename a group thread (Item 67). Admin-only; 1–100 chars, same
 * rule as creating a group. Returns the updated thread.
 */
export async function renameGroup(
  threadId: string,
  rawTitle: string,
): Promise<SocialResult<ChatThread>> {
  const title = validateGroupTitle(rawTitle);
  if (!title.ok) return socialError("unknown", title.error);
  if (await isDemoSocialActive()) return demoRenameGroup(threadId, rawTitle);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("rename_group_thread", {
    p_thread_id: threadId,
    p_title: title.body,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/not a group chat/i.test(message)) {
      return socialError("unknown", "That is not a group chat.");
    }
    if (/only a group admin/i.test(message)) {
      return socialError("forbidden", "Only a group admin can rename the group.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not rename the group.",
    );
  }
  return getThread(threadId);
}

/**
 * Delete a group thread outright (Item 67). Admin-only; members and
 * messages go with it (ON DELETE CASCADE), like leaving as the last
 * member. DMs cannot be deleted this way.
 */
export async function deleteGroupThread(threadId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoDeleteGroupThread(threadId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("delete_group_thread", { p_thread_id: threadId });
  if (result.error) {
    const message = result.error.message || "";
    if (/not a group chat/i.test(message)) {
      return socialError("unknown", "That is not a group chat.");
    }
    if (/only a group admin/i.test(message)) {
      return socialError("forbidden", "Only a group admin can delete the group.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not delete the group.",
    );
  }
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* Bulletin board (friends-only posts, latest 50, no replies in v1).   */
/* ------------------------------------------------------------------ */

/** Latest bulletin posts from me and my friends, newest first. */
export async function listBulletin(): Promise<SocialResult<BulletinPost[]>> {
  if (await isDemoSocialActive()) return demoListBulletin();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("bulletin_posts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(BULLETIN_HISTORY_LIMIT);
  return wrapQuery(result) as SocialResult<BulletinPost[]>;
}

/** Post to the bulletin board (1–1000 chars). Visible to friends only. */
export async function postBulletin(rawBody: string): Promise<SocialResult<BulletinPost>> {
  const validated = validateBulletinBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) return demoPostBulletin(rawBody);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("bulletin_posts")
    .insert({ author_id: auth.userId, body: validated.body })
    .select("*")
    .single();
  return wrapQuery(result, "Could not post that.") as SocialResult<BulletinPost>;
}

/** Delete one of my own bulletin posts. */
export async function deleteBulletinPost(postId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoDeleteBulletinPost(postId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("bulletin_posts")
    .delete()
    .eq("id", postId)
    .eq("author_id", auth.userId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* Realtime (same channel pattern as rooms.ts `subscribeToRoom`).       */
/* ------------------------------------------------------------------ */

export interface ThreadSubscriptionCallbacks {
  /** Messages changed (new / deleted) — refetch inside the callback. */
  onMessagesChange?: (messages: ChatMessage[]) => void;
  /** Thread row changed (e.g. group renamed — not writable in v1). */
  onThreadChange?: (thread: ChatThread) => void;
  /**
   * Messages currently on screen, read so a refetch MERGES into them
   * instead of replacing them (5.2.3 first-message race fix: an
   * optimistic send must survive a fetch that started before it).
   */
  getCurrentMessages?: () => ChatMessage[];
  /**
   * My user id, so a refetch can drop messages deleted by their sender
   * (Item 62) while still keeping my own optimistic sends — see
   * `mergeMessagesById`. Omit it only where deletes do not matter.
   */
  myId?: string;
}

/**
 * Subscribe to one thread's Realtime channel. Returns an unsubscribe
 * function. The caller must fetch the fresh messages inside the
 * callbacks (postgres_changes payloads carry the changed row; this helper
 * refetches the full list so the UI never works from a partial row).
 *
 * Two race guards (5.2.3, first-message fix): fetched lists MERGE into
 * the list the UI already holds (see `mergeMessagesById`) instead of
 * replacing it, so an optimistic send is never wiped by a fetch that
 * started before the send; and the channel refetches when it reaches
 * SUBSCRIBED, so a message that landed between the initial fetch and
 * the subscription is picked up instead of missed.
 */
export function subscribeToThread(
  threadId: string,
  callbacks: ThreadSubscriptionCallbacks,
): () => void {
  if (hasDemoSocial()) return () => {};
  const client = getSocialClient();
  if (!client) return () => {};
  const channel: RealtimeChannel = client.channel(`chat-thread:${threadId}`);

  const refetchMessages = async () => {
    const messages = await getThreadMessages(threadId);
    if (messages.ok) {
      callbacks.onMessagesChange?.(
        mergeMessagesById(
          callbacks.getCurrentMessages?.() ?? [],
          messages.data,
          callbacks.myId,
        ),
      );
    }
  };
  const refetchThread = async () => {
    const thread = await getThread(threadId);
    if (thread.ok) callbacks.onThreadChange?.(thread.data);
  };

  channel
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "chat_messages", filter: `thread_id=eq.${threadId}` },
      (payload) => {
        // Item 62: a DELETE event is a removal, not a refetch-merge —
        // merging would resurrect the deleted row on everyone else's
        // screen (the fetch no longer returns it, but the merge keeps
        // any id already on screen). Drop it from the on-screen list
        // directly; every other event still refetches.
        const eventType = (payload as { eventType?: unknown }).eventType;
        if (eventType === "DELETE") {
          const deletedId = (payload as { old?: { id?: unknown } }).old?.id;
          if (typeof deletedId === "string") {
            const current = callbacks.getCurrentMessages?.() ?? [];
            callbacks.onMessagesChange?.(current.filter((m) => m.id !== deletedId));
            return;
          }
        }
        void refetchMessages();
      },
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "chat_threads", filter: `id=eq.${threadId}` },
      () => {
        void refetchThread();
      },
    )
    .subscribe((status) => {
      // The channel was not listening yet when the thread opened: any
      // message inserted in that gap produced no event. Refetch once
      // the subscription is live so the gap is closed for good.
      if (status === "SUBSCRIBED") void refetchMessages();
    });

  return () => {
    void client.removeChannel(channel);
  };
}

/**
 * Subscribe to NEW messages across all of my threads, for notifications.
 * One channel (`chat-notifications`) carrying INSERTs on `chat_messages`
 * with no thread filter — RLS (`chat_messages_select_member`) only
 * delivers rows in threads I belong to, so the server never sends a
 * stranger's message. The payload carries the inserted row, so the
 * caller gets the message itself (no refetch per event). The caller
 * filters with `shouldNotifyForMessage` (own sends and the open thread
 * never notify) and decides what to show.
 *
 * `onSubscribed` (Item 69) fires once the channel is live: a message
 * that arrived between the page's first thread-list load and the
 * subscription going live produced no event, so the caller refetches
 * the thread list there to close the gap — the same pattern
 * `subscribeToThread` already uses for messages.
 */
export function subscribeToNewMessages(
  onMessage: (message: ChatMessage) => void,
  onSubscribed?: () => void,
): () => void {
  if (hasDemoSocial()) return () => {};
  const client = getSocialClient();
  if (!client) return () => {};
  const channel: RealtimeChannel = client.channel("chat-notifications");

  channel
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "chat_messages" },
      (payload) => {
        const row = (payload as { new?: unknown }).new;
        if (row && typeof row === "object") onMessage(row as ChatMessage);
      },
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") onSubscribed?.();
    });

  return () => {
    void client.removeChannel(channel);
  };
}

/**
 * Set (or clear, with null) a group chat's icon. Admin-only, enforced
 * server-side by the `set_group_icon` RPC (5.2.3 migration) — the
 * caller must be an admin of the thread. Returns the updated thread.
 *
 * Demo guard (Item 74): the demo has no Supabase session, so the RPC
 * would only fail with "Sign in" — the demo stores the icon in the demo
 * blob instead, like every other demo chat function.
 */
export async function setGroupIcon(
  threadId: string,
  iconImage: string | null,
): Promise<SocialResult<ChatThread>> {
  if (await isDemoSocialActive()) return demoSetGroupIcon(threadId, iconImage);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("set_group_icon", {
    p_thread_id: threadId,
    p_icon_image: iconImage,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/only a group admin/i.test(message)) {
      return socialError("forbidden", "Only a group admin can change the group icon.");
    }
    if (/not a group chat/i.test(message)) {
      return socialError("unknown", "That is not a group chat.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not change the group icon.",
    );
  }
  return getThread(threadId);
}
