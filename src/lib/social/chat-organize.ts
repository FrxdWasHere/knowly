/**
 * Chat organisation & discovery (chat features, theme D).
 *
 * Drafts, unread jump, mute, cross-thread search and the mention-aware
 * notification gate. Pure helpers are unit-tested here; the data-access
 * functions follow the `chat.ts` pattern (demo mirror first, then
 * `requireSocialUser` + Supabase) and return `SocialResult`, never throw.
 *
 * Graceful degradation: mute and search work on an unmigrated database
 * (mute returns a clear "run the migration" error instead of crashing;
 * search falls back to a body-only query when the attachment-name column
 * or the trigram index is absent). Drafts and the unread divider are
 * localStorage-only and never need the server.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import {
  extractMentionedUsernames,
  readLastReadAt,
  shouldNotifyForMessage,
} from "./chat-logic";
import {
  isDemoSocialActive,
  readDemoSocial,
  updateDemoSocialData,
} from "./demo-social";
import type {
  ChatMessage,
  ChatThreadMember,
  PublicProfileSummary,
  SocialProfile,
} from "./types";

/* ------------------------------------------------------------------ */
/* Drafts (item 17) — localStorage per thread, no server table.        */
/* ------------------------------------------------------------------ */

/** localStorage key for one thread's unfinished composer text. */
export const CHAT_DRAFT_KEY_PREFIX = "knowly:chat:draft:";

export function chatDraftKey(threadId: string): string {
  return `${CHAT_DRAFT_KEY_PREFIX}${threadId}`;
}

function draftStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Save the composer's current text for a thread. Whitespace-only text
 * clears the draft instead of storing an empty one, so a sent (or
 * abandoned) message never resurrects as a blank draft. Never throws.
 */
export function saveChatDraft(threadId: string, text: string): void {
  const store = draftStorage();
  if (!store) return;
  try {
    if (text.trim().length === 0) {
      store.removeItem(chatDraftKey(threadId));
    } else {
      store.setItem(chatDraftKey(threadId), text);
    }
  } catch {
    // Private mode / quota: drafts are best-effort, chat still works.
  }
}

/** The saved draft for a thread, or null when there is none. */
export function readChatDraft(threadId: string): string | null {
  const store = draftStorage();
  if (!store) return null;
  try {
    return store.getItem(chatDraftKey(threadId));
  } catch {
    return null;
  }
}

/** Drop a thread's draft (call after a successful send). Never throws. */
export function clearChatDraft(threadId: string): void {
  const store = draftStorage();
  if (!store) return;
  try {
    store.removeItem(chatDraftKey(threadId));
  } catch {
    // Best-effort only.
  }
}

/* ------------------------------------------------------------------ */
/* Unread jump & dividers (item 22)                                    */
/* ------------------------------------------------------------------ */

/**
 * Index of the first unread message in a display-ordered (oldest-first)
 * list: the first message from someone else newer than `lastReadAt`.
 * `lastReadAt` null means "never read" — every message from someone
 * else is unread, so the divider sits before the first of those.
 * Returns -1 when nothing is unread (no divider to show).
 */
export function findFirstUnreadIndex(
  messages: ChatMessage[],
  lastReadAt: string | null,
  myId: string,
): number {
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.sender_id === myId) continue;
    if (!lastReadAt || message.created_at > lastReadAt) return i;
  }
  return -1;
}

/**
 * The last-read marker to compare against: the server value (agent A's
 * `last_read_at`, once the migration ran) wins; otherwise the
 * per-device localStorage marker from `chat-logic.ts`. Both may be
 * null — the caller then treats everything as unread.
 */
export function resolveLastReadAt(
  serverLastReadAt: string | null | undefined,
  threadId: string,
): string | null {
  if (serverLastReadAt) return serverLastReadAt;
  return readLastReadAt(threadId);
}

/* ------------------------------------------------------------------ */
/* Mute & custom notifications (item 23)                               */
/* ------------------------------------------------------------------ */

/** True when my member row for this thread is muted. */
export function isThreadMutedForMe(members: ChatThreadMember[], myId: string): boolean {
  return members.some((m) => m.user_id === myId && m.muted === true);
}

function isMissingFunctionError(error: { code?: string; message?: string }): boolean {
  if (error.code === "PGRST202") return true;
  return /could not find the function/i.test(error.message ?? "");
}

/**
 * Mute or unmute a thread for me. Server: the `set_thread_muted` RPC
 * (migration D) — deliberately an RPC, not a direct UPDATE policy on
 * `chat_thread_members`, because an own-row UPDATE policy would also
 * let a client rewrite their own `role` (promote themselves to admin).
 * Demo: flips the `muted` flag on my member row in the demo blob.
 * On a database without the migration, returns `unavailable` with a
 * plain message instead of failing the page.
 */
export async function setThreadMuted(
  threadId: string,
  muted: boolean,
): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    const row = data.members.find(
      (m) => m.thread_id === threadId && m.user_id === data.me.id,
    );
    if (!row) return socialError("not-found", "Thread not found.");
    updateDemoSocialData((d) => {
      const mine = d.members.find(
        (m) => m.thread_id === threadId && m.user_id === d.me.id,
      );
      if (mine) mine.muted = muted;
    });
    return { ok: true, data: null };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("set_thread_muted", {
    p_thread_id: threadId,
    p_muted: muted,
  });
  if (result.error) {
    if (isMissingFunctionError(result.error)) {
      return socialError(
        "unavailable",
        "Muting needs the chat-features migration — run it in Supabase first.",
      );
    }
    const message = result.error.message || "";
    if (/not a member/i.test(message)) {
      return socialError("forbidden", "You are not a member of this thread.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not change the mute setting.",
    );
  }
  return { ok: true, data: null };
}

/**
 * Ids of the threads I muted. The route keeps this set and hands it to
 * `shouldNotifyForMessageWithMute`, so the notification gate knows
 * about mutes without re-reading member rows per message. On a database
 * without the migration the `muted` column does not exist yet — that is
 * not an error, it just means nothing is muted.
 */
export async function listMyMutedThreadIds(): Promise<SocialResult<string[]>> {
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    return {
      ok: true,
      data: data.members
        .filter((m) => m.user_id === data.me.id && m.muted === true)
        .map((m) => m.thread_id),
    };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_thread_members")
    .select("thread_id")
    .eq("user_id", auth.userId)
    .eq("muted", true);
  if (result.error) {
    // PGRST204: the `muted` column is not there yet (migration not run).
    if (result.error.code === "PGRST204") return { ok: true, data: [] };
    return wrapQuery(result) as SocialResult<string[]>;
  }
  return { ok: true, data: (result.data ?? []).map((row) => row.thread_id) };
}

/**
 * The mute-aware notification gate. Extends `shouldNotifyForMessage`
 * (own sends and the open thread never notify) with the mute rule: a
 * muted thread never notifies EXCEPT when the message directly
 * @mentions me. The route calls this instead of
 * `shouldNotifyForMessage` in the `subscribeToNewMessages` handler;
 * `myMentionTokens` is the lowercase set of my username + display-name
 * token (the same set the route already builds for the mention toast).
 */
export function shouldNotifyForMessageWithMute(
  message: ChatMessage,
  opts: {
    myId: string;
    openThreadId: string | null;
    myThreadIds: ReadonlySet<string>;
    mutedThreadIds: ReadonlySet<string>;
    myMentionTokens: ReadonlySet<string>;
  },
): boolean {
  if (
    !shouldNotifyForMessage(message, {
      myId: opts.myId,
      openThreadId: opts.openThreadId,
      myThreadIds: opts.myThreadIds,
    })
  ) {
    return false;
  }
  if (!opts.mutedThreadIds.has(message.thread_id)) return true;
  // Muted — only a direct @mention of me gets through.
  return extractMentionedUsernames(message.body).some((token) =>
    opts.myMentionTokens.has(token),
  );
}

/* ------------------------------------------------------------------ */
/* Cross-thread search (item 8)                                        */
/* ------------------------------------------------------------------ */

/** Cross-thread search hits are capped — a search is a peek, not a dump. */
export const CHAT_SEARCH_LIMIT = 50;
/** Contacts shown under a search query are capped too. */
export const CHAT_SEARCH_CONTACT_LIMIT = 8;

export interface ChatSearchOptions {
  /** Only messages from these senders (the `@author` form of search). */
  authorIds?: string[];
  /** Max hits. Defaults to CHAT_SEARCH_LIMIT. */
  limit?: number;
}

/** Escape a raw query for a PostgREST `ilike` pattern (`%`, `_`, `\`). */
export function escapeIlikePattern(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/** One window of a hit's body around the match, for the results list. */
export interface ChatSearchSnippet {
  before: string;
  match: string;
  after: string;
}

/**
 * A ~120-char window of `body` around the first case-insensitive
 * occurrence of `query`. When the body does not contain the query (the
 * hit came from an attachment filename instead), the snippet is the
 * head of the body with an empty match.
 */
export function searchSnippet(body: string, query: string): ChatSearchSnippet {
  const lowerBody = body.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const at = lowerQuery ? lowerBody.indexOf(lowerQuery) : -1;
  if (at === -1) {
    return { before: body.slice(0, 120), match: "", after: "" };
  }
  const context = 60;
  const start = Math.max(0, at - context);
  const end = Math.min(body.length, at + query.length + context);
  return {
    before: body.slice(start, at),
    match: body.slice(at, at + query.length),
    after: body.slice(at + query.length, end),
  };
}

/**
 * Pure in-memory search over already-loaded messages (used by the demo
 * mirror and by tests): body match, attachment-filename match, and an
 * optional author filter. Newest first, capped. An empty query with an
 * author filter returns that author's recent messages.
 */
export function searchChatMessagesLocal(
  messages: ChatMessage[],
  rawQuery: string,
  options?: ChatSearchOptions,
): ChatMessage[] {
  const query = rawQuery.trim().toLowerCase();
  const authorIds = options?.authorIds ? new Set(options.authorIds) : null;
  if (!query && !authorIds) return [];
  const limit = options?.limit ?? CHAT_SEARCH_LIMIT;
  return messages
    .filter((m) => {
      if (authorIds && !authorIds.has(m.sender_id)) return false;
      if (!query) return true;
      const bodyHit = m.body.toLowerCase().includes(query);
      const fileHit = (m.attachment_meta?.name ?? "").toLowerCase().includes(query);
      return bodyHit || fileHit;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}

/**
 * Cross-thread message search: every thread I belong to, newest first,
 * capped. Server: `ilike` on the body, plus the attachment filename
 * (`attachment_meta->>name`) in the same query — a shared file is
 * findable by its name, not just by a message that mentions it. When
 * the database predates the migration the filename half errors
 * (missing column) and the query retries body-only, so search never
 * breaks on an unmigrated database. The existing thread-local filter
 * in `ChatHeaderBar` is untouched — this is the cross-thread search.
 *
 * Author search (report item #94): there is no server-side
 * author-name index — a `body ilike` cannot match a sender's name.
 * The supported form is `@name` in the search box: the UI resolves the
 * name to sender ids from the already-loaded profiles map
 * (`resolveAuthorIds`) and passes them as `authorIds`, so the server
 * filters by `sender_id`. A true server-side "messages by Alex" over
 * display names (a search RPC joining `profiles`) is still open — see
 * the integration spec.
 */
export async function searchChatMessages(
  rawQuery: string,
  options?: ChatSearchOptions,
): Promise<SocialResult<ChatMessage[]>> {
  const query = rawQuery.trim();
  const authorIds = options?.authorIds ? [...new Set(options.authorIds)] : null;
  // An empty query with an author filter is "that author's recent
  // messages" (the `@name`-only form); an empty query alone is nothing.
  if (!query && !authorIds?.length) return { ok: true, data: [] };
  const limit = options?.limit ?? CHAT_SEARCH_LIMIT;

  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    const myThreadIds = new Set(
      data.members.filter((m) => m.user_id === data.me.id).map((m) => m.thread_id),
    );
    const mine = data.messages.filter((m) => myThreadIds.has(m.thread_id));
    return { ok: true, data: searchChatMessagesLocal(mine, query, options) };
  }

  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");

  // My threads only — the `chat_messages` RLS policy would already
  // restrict rows to member threads, but scoping the query keeps the
  // `ilike` scan off strangers' rows entirely.
  const memberships = await client
    .from("chat_thread_members")
    .select("thread_id")
    .eq("user_id", auth.userId);
  if (memberships.error) return wrapQuery(memberships) as SocialResult<ChatMessage[]>;
  const threadIds = [...new Set((memberships.data ?? []).map((m) => m.thread_id))];
  if (threadIds.length === 0) return { ok: true, data: [] };

  const pattern = `%${escapeIlikePattern(query)}%`;
  // SEC-21: double-quote the value inside .or() so commas/parens/dots
  // in the query cannot alter PostgREST filter grammar.
  const quotedPattern = `"${pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const applyAuthor = <T extends { in: (col: string, v: string[]) => T }>(q: T): T =>
    authorIds ? q.in("sender_id", authorIds) : q;

  // Body + attachment filename in one query; body-only on retry when
  // the database predates the migration (no attachment columns yet).
  let result = await applyAuthor(
    client
      .from("chat_messages")
      .select("*")
      .in("thread_id", threadIds)
      .or(`body.ilike.${quotedPattern},attachment_meta->>name.ilike.${quotedPattern}`)
      .order("created_at", { ascending: false })
      .limit(limit),
  );
  if (result.error) {
    result = await applyAuthor(
      client
        .from("chat_messages")
        .select("*")
        .in("thread_id", threadIds)
        .ilike("body", pattern)
        .order("created_at", { ascending: false })
        .limit(limit),
    );
  }
  if (result.error) return wrapQuery(result) as SocialResult<ChatMessage[]>;
  return { ok: true, data: (result.data ?? []) as ChatMessage[] };
}

/**
 * Resolve an `@name` search into sender ids, from the profiles the
 * route already loaded (friends + thread members). Matches display
 * name or username, case-insensitive, substring. Returns [] when the
 * name matches nobody — the caller then shows "no results", never a
 * faked author.
 */
export function resolveAuthorIds(
  profiles: Iterable<PublicProfileSummary | SocialProfile>,
  rawQuery: string,
): string[] {
  const query = rawQuery.trim().replace(/^@/, "").toLowerCase();
  if (!query) return [];
  const ids: string[] = [];
  for (const profile of profiles) {
    const nameHit = profile.display_name.toLowerCase().includes(query);
    const usernameHit = (profile.username ?? "").toLowerCase().includes(query);
    if (nameHit || usernameHit) ids.push(profile.id);
  }
  return ids;
}

/**
 * Find contacts (friends / known profiles) matching a search query —
 * the "People" section of the search panel. Cheap: a substring match
 * over the profiles the route already loaded, no extra query.
 */
export function searchContacts(
  profiles: Iterable<PublicProfileSummary | SocialProfile>,
  rawQuery: string,
): (PublicProfileSummary | SocialProfile)[] {
  const query = rawQuery.trim().replace(/^@/, "").toLowerCase();
  if (!query) return [];
  const hits: (PublicProfileSummary | SocialProfile)[] = [];
  for (const profile of profiles) {
    const nameHit = profile.display_name.toLowerCase().includes(query);
    const usernameHit = (profile.username ?? "").toLowerCase().includes(query);
    if (nameHit || usernameHit) hits.push(profile);
    if (hits.length >= CHAT_SEARCH_CONTACT_LIMIT) break;
  }
  return hits;
}
