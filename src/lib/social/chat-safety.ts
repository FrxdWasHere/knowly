/**
 * Chat safety (chat features, theme E): blocking wired into chat,
 * spam/abuse reporting, and true closed-tab Web Push.
 *
 * Blocking itself lives in `friendships.ts` (`blockUser` /
 * `unblockUser` / `listBlocked`, status `'blocked'`) — this module only
 * wires it into chat: hide blocked users' messages and DM threads,
 * refuse DMs with blocked users, and expose block/unblock entry points
 * for the chat UI. Reporting is new here (`chat_reports`). Push is new
 * here too: the client half of Web Push (subscription + permission UI
 * state) — the server half is `supabase/functions/chat-push/`, and
 * closed-tab delivery only works once Fred deploys it (see the
 * function README / the migration section file).
 *
 * Every function returns `SocialResult<T>` and never throws. Every
 * function checks `isDemoSocialActive()` first and calls its demo
 * mirror, exactly like the existing functions in `chat.ts`. When the
 * chat-features migration has not run yet, the `chat_reports` /
 * `push_subscriptions` tables do not exist: those calls return a clear
 * `{ ok: false, error: "unavailable" }` instead of crashing the page.
 */
import {
  getCurrentUserId,
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { blockUser, getFriendshipWith, listBlocked, unblockUser } from "./friendships";
import { isDemoSocialActive, readDemoSocial, updateDemoSocialData } from "./demo-social";
import type { ChatMessage, ChatReport, ChatThreadSummary, Friendship } from "./types";

/* ------------------------------------------------------------------ */
/* Reporting                                                           */
/* ------------------------------------------------------------------ */

/** The reason picker for a spam/abuse report. */
export const CHAT_REPORT_REASONS = [
  "Spam",
  "Harassment or bullying",
  "Hate speech",
  "Sexual content",
  "Scam or fraud",
  "Impersonation",
  "Something else",
] as const;

export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];

/** The `chat_reports.reason` column allows 1–500 chars (see migration E). */
export const CHAT_REPORT_REASON_MAX_LENGTH = 500;

/**
 * Pure validation for a report reason: trimmed, non-empty, at most 500
 * chars. The picker passes one of `CHAT_REPORT_REASONS`; free text is
 * allowed too (e.g. "Something else" + details).
 */
export function validateReportReason(
  reason: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const trimmed = reason.trim();
  if (trimmed.length === 0) return { ok: false, error: "Pick a reason for the report." };
  if (trimmed.length > CHAT_REPORT_REASON_MAX_LENGTH) {
    return {
      ok: false,
      error: `Keep the reason under ${CHAT_REPORT_REASON_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, reason: trimmed };
}

/** True when a Supabase error means the table does not exist yet (unmigrated DB). */
function isMissingTableError(error: { code?: string; message?: string }): boolean {
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return /relation .* does not exist/i.test(message) || /could not find the table/i.test(message);
}

function missingReportsTable<T>(): SocialResult<T> {
  return socialError(
    "unavailable",
    "Reporting needs the chat-features migration — the chat_reports table does not exist yet.",
  );
}

function createReportId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to the Math.random fallback.
  }
  return `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function demoReport(input: {
  reportedUserId: string | null;
  messageId: string | null;
  threadId: string | null;
  reason: string;
}): SocialResult<ChatReport> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const report: ChatReport = {
    id: createReportId(),
    reporter_id: data.me.id,
    reported_user_id: input.reportedUserId,
    message_id: input.messageId,
    thread_id: input.threadId,
    reason: input.reason,
    created_at: new Date().toISOString(),
  };
  updateDemoSocialData((d) => {
    d.reports = [...(d.reports ?? []), report];
  });
  return { ok: true, data: report };
}

/**
 * Report one message as spam/abuse. The reported user is the message's
 * sender. Stores the report in `chat_reports`; there is no moderation
 * queue UI — a report is a record for a human moderator, and the
 * caller shows a confirmation. Returns `unavailable` when the
 * migration has not run yet.
 */
export async function reportMessage(
  messageId: string,
  reason: string,
): Promise<SocialResult<ChatReport>> {
  const validated = validateReportReason(reason);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    const message = data.messages.find((m) => m.id === messageId) ?? null;
    if (!message) return socialError("not-found", "Message not found.");
    return demoReport({
      reportedUserId: message.sender_id,
      messageId: message.id,
      threadId: message.thread_id,
      reason: validated.reason,
    });
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  // Look the sender/thread up first: the report names the sender, not
  // just the message row.
  const messageResult = await client
    .from("chat_messages")
    .select("sender_id, thread_id")
    .eq("id", messageId)
    .maybeSingle();
  if (messageResult.error) return wrapQuery(messageResult) as SocialResult<ChatReport>;
  if (!messageResult.data) return socialError("not-found", "Message not found.");
  const message = messageResult.data as { sender_id: string; thread_id: string };
  const result = await client
    .from("chat_reports")
    .insert({
      reporter_id: auth.userId,
      reported_user_id: message.sender_id,
      message_id: messageId,
      thread_id: message.thread_id,
      reason: validated.reason,
    })
    .select("*")
    .single();
  if (result.error) {
    if (isMissingTableError(result.error)) return missingReportsTable();
    return wrapQuery(result, "Could not send the report.") as SocialResult<ChatReport>;
  }
  return { ok: true, data: result.data as ChatReport };
}

/**
 * Report a user (not tied to one message), optionally from a thread.
 * Same storage and same "no moderation queue UI" rule as
 * `reportMessage`.
 */
export async function reportUser(
  userId: string,
  reason: string,
  threadId?: string,
): Promise<SocialResult<ChatReport>> {
  const validated = validateReportReason(reason);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    if (userId === data.me.id) {
      return socialError("unknown", "You cannot report yourself.");
    }
    return demoReport({
      reportedUserId: userId,
      messageId: null,
      threadId: threadId ?? null,
      reason: validated.reason,
    });
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userId === auth.userId) {
    return socialError("unknown", "You cannot report yourself.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_reports")
    .insert({
      reporter_id: auth.userId,
      reported_user_id: userId,
      message_id: null,
      thread_id: threadId ?? null,
      reason: validated.reason,
    })
    .select("*")
    .single();
  if (result.error) {
    if (isMissingTableError(result.error)) return missingReportsTable();
    return wrapQuery(result, "Could not send the report.") as SocialResult<ChatReport>;
  }
  return { ok: true, data: result.data as ChatReport };
}

/** My own reports, newest first (RLS: select own rows only). */
export async function listMyReports(): Promise<SocialResult<ChatReport[]>> {
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    const mine = (data.reports ?? [])
      .filter((r) => r.reporter_id === data.me.id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return { ok: true, data: mine };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_reports")
    .select("*")
    .eq("reporter_id", auth.userId)
    .order("created_at", { ascending: false });
  if (result.error) {
    if (isMissingTableError(result.error)) return missingReportsTable();
    return wrapQuery(result) as SocialResult<ChatReport[]>;
  }
  return { ok: true, data: (result.data ?? []) as ChatReport[] };
}

/* ------------------------------------------------------------------ */
/* Blocking, wired into chat                                           */
/* ------------------------------------------------------------------ */

/**
 * The user ids I have blocked (either side of the pair can hold the
 * blocked row — blocking is a mutual cutoff). The chat list and the
 * message list filter on this set.
 */
export async function getBlockedUserIds(): Promise<SocialResult<string[]>> {
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    const ids = data.friendships
      .filter(
        (r) =>
          r.status === "blocked" &&
          (r.requester_id === data.me.id || r.addressee_id === data.me.id),
      )
      .map((r) => (r.requester_id === data.me.id ? r.addressee_id : r.requester_id));
    return { ok: true, data: [...new Set(ids)] };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const blocked = await listBlocked();
  if (!blocked.ok) return blocked;
  const ids = blocked.data.map((row: Friendship) =>
    row.requester_id === auth.userId ? row.addressee_id : row.requester_id,
  );
  return { ok: true, data: [...new Set(ids)] };
}

/** True when the pair with this user is blocked (either side blocked). */
export async function isUserBlocked(userId: string): Promise<SocialResult<boolean>> {
  const row = await getFriendshipWith(userId);
  if (!row.ok) return row;
  return { ok: true, data: row.data?.status === "blocked" };
}

/**
 * True when I may open/send a DM with this user: never myself, never a
 * blocked user. Groups are unaffected — a blocked member's messages
 * are hidden by `filterBlockedMessages` instead of removing the group.
 */
export async function canMessageUser(userId: string): Promise<SocialResult<boolean>> {
  if (await isDemoSocialActive()) {
    const data = readDemoSocial();
    if (!data) return socialError("unavailable", "No demo data loaded.");
    if (userId === data.me.id) return { ok: true, data: false };
    const blocked = await isUserBlocked(userId);
    if (!blocked.ok) return blocked;
    return { ok: true, data: !blocked.data };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userId === auth.userId) return { ok: true, data: false };
  const blocked = await isUserBlocked(userId);
  if (!blocked.ok) return blocked;
  return { ok: true, data: !blocked.data };
}

/**
 * Block a user from chat (a thread, or a member's profile card).
 * Thin wrapper over the friendship `blockUser` — same row, same
 * semantics, so the Friends page's Blocked section stays the one place
 * a block is undone.
 */
export async function blockUserFromChat(otherUserId: string): Promise<SocialResult<Friendship>> {
  return blockUser(otherUserId);
}

/** Unblock a user from chat. Same row as `blockUserFromChat`; undoes it. */
export async function unblockUserFromChat(otherUserId: string): Promise<SocialResult<null>> {
  return unblockUser(otherUserId);
}

/**
 * Pure filter: drop messages sent by blocked users. Groups keep their
 * other messages; a blocked member's lines simply never render.
 */
export function filterBlockedMessages(
  messages: ChatMessage[],
  blockedUserIds: ReadonlySet<string>,
): ChatMessage[] {
  if (blockedUserIds.size === 0) return messages;
  return messages.filter((m) => !blockedUserIds.has(m.sender_id));
}

/**
 * Pure filter: drop DM threads whose other member is blocked. Group
 * threads stay (their blocked members' messages are filtered by
 * `filterBlockedMessages` instead). A DM is `kind === "dm"` with
 * exactly one other member; a malformed DM summary (no other member)
 * is kept — hiding a thread on a guess would be worse than showing it.
 */
export function filterBlockedThreads(
  summaries: ChatThreadSummary[],
  blockedUserIds: ReadonlySet<string>,
  myId: string,
): ChatThreadSummary[] {
  if (blockedUserIds.size === 0) return summaries;
  return summaries.filter((summary) => {
    if (summary.thread.kind !== "dm") return true;
    const otherId = summary.member_ids.find((id) => id !== myId);
    if (!otherId) return true;
    return !blockedUserIds.has(otherId);
  });
}

/* ------------------------------------------------------------------ */
/* Web Push (closed-tab notifications)                                 */
/* ------------------------------------------------------------------ */

/**
 * The VAPID public key the browser needs to subscribe. Set by Fred in
 * the app build (`VITE_VAPID_PUBLIC_KEY`); absent until he generates
 * keys — see `supabase/functions/chat-push/README.md`. No key, no
 * subscription: `subscribeToChatPush` says so instead of failing
 * cryptically inside `pushManager.subscribe`.
 */
export function getVapidPublicKey(): string | null {
  const key = import.meta.env["VITE_VAPID_PUBLIC_KEY"];
  return typeof key === "string" && key.trim().length > 0 ? key.trim() : null;
}

/** Demo-mode subscription storage (no server exists in demo). */
export const DEMO_PUSH_SUBSCRIPTION_KEY = "knowly.chat-push-demo.v1";

/** True when this browser can do Web Push at all. */
export function isPushSupported(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.navigator !== "undefined" &&
      "serviceWorker" in window.navigator &&
      "PushManager" in window
    );
  } catch {
    return false;
  }
}

export type PushPermission = NotificationPermission | "unsupported";

/** Current Notification permission, or "unsupported" with no Notification API. */
export function getPushPermission(): PushPermission {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return window.Notification.permission;
  } catch {
    return "unsupported";
  }
}

/** Base64url → Uint8Array for `applicationServerKey`. Pure, unit-tested.
 * The `ArrayBuffer` generic matters: `pushManager.subscribe` wants a
 * `BufferSource`, and a plain `Uint8Array` (whose buffer may be a
 * `SharedArrayBuffer`) does not satisfy it. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface ChatPushStatus {
  supported: boolean;
  permission: PushPermission;
  subscribed: boolean;
  endpoint: string | null;
  /** True in demo mode: the subscription is stored on-device only. */
  demo: boolean;
  /** True when the app build carries no VAPID public key yet. */
  needsVapidKey: boolean;
}

export interface ChatPushSubscription {
  endpoint: string;
  /** True in demo mode: stored on-device only, nothing will deliver. */
  demo: boolean;
}

function readDemoPushSubscription(): { endpoint: string } | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DEMO_PUSH_SUBSCRIPTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { endpoint?: unknown };
    return typeof parsed.endpoint === "string" ? { endpoint: parsed.endpoint } : null;
  } catch {
    return null;
  }
}

/** Current push state for the setup UI. Never throws. */
export async function getChatPushStatus(): Promise<ChatPushStatus> {
  const supported = isPushSupported();
  const permission = getPushPermission();
  const demo = await isDemoSocialActive();
  const needsVapidKey = getVapidPublicKey() === null;
  if (!supported) {
    return { supported, permission, subscribed: false, endpoint: null, demo, needsVapidKey };
  }
  if (demo) {
    const stored = readDemoPushSubscription();
    return {
      supported,
      permission,
      subscribed: stored !== null,
      endpoint: stored?.endpoint ?? null,
      demo,
      needsVapidKey,
    };
  }
  try {
    const registration = await window.navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return {
      supported,
      permission,
      subscribed: subscription !== null,
      endpoint: subscription?.endpoint ?? null,
      demo,
      needsVapidKey,
    };
  } catch {
    return { supported, permission, subscribed: false, endpoint: null, demo, needsVapidKey };
  }
}

type PushSubscriptionJson = {
  endpoint: string;
  keys?: { p256dh?: string; auth?: string };
};

/** `PushSubscription.toJSON()` → the row the `push_subscriptions` table stores. */
export function serializePushSubscription(
  subscription: PushSubscription,
): { endpoint: string; p256dh: string; auth: string } | null {
  try {
    const json = subscription.toJSON() as PushSubscriptionJson;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (typeof json.endpoint !== "string" || !p256dh || !auth) return null;
    return { endpoint: json.endpoint, p256dh, auth };
  } catch {
    return null;
  }
}

/**
 * Subscribe this device to chat push. Asks for Notification permission
 * first (a denied permission is a clean error, not a broken toggle),
 * subscribes via the registered service worker, and stores the
 * subscription in `push_subscriptions` (upsert on `(user_id,
 * endpoint)`). In demo mode the subscription is stored on-device only
 * — there is no server to deliver to, and the result says so (`demo:
 * true`). Returns `unavailable` with a plain message when the VAPID
 * key is missing or the table is unmigrated.
 */
export async function subscribeToChatPush(): Promise<SocialResult<ChatPushSubscription>> {
  if (!isPushSupported()) {
    return socialError("unknown", "This browser does not support push notifications.");
  }
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    return socialError(
      "unavailable",
      "Push isn't set up yet — the app needs a VAPID public key. See the chat-push setup steps.",
    );
  }
  const permission = getPushPermission();
  if (permission === "denied") {
    return socialError(
      "unknown",
      "Notifications are blocked for Knowly in this browser — allow them in your browser settings first.",
    );
  }
  if (permission === "default") {
    try {
      const asked = await window.Notification.requestPermission();
      if (asked !== "granted") {
        return socialError("unknown", "Notification permission was not granted.");
      }
    } catch {
      return socialError("unknown", "Could not ask for notification permission.");
    }
  }
  if (await isDemoSocialActive()) {
    try {
      const registration = await window.navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      const serialized = serializePushSubscription(subscription);
      if (!serialized) return socialError("unknown", "The browser returned an unusable subscription.");
      window.localStorage.setItem(
        DEMO_PUSH_SUBSCRIPTION_KEY,
        JSON.stringify({ endpoint: serialized.endpoint }),
      );
      return { ok: true, data: { endpoint: serialized.endpoint, demo: true } };
    } catch (err) {
      return socialError(
        "unknown",
        err instanceof Error ? err.message : "Could not subscribe to push notifications.",
      );
    }
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let serialized: { endpoint: string; p256dh: string; auth: string };
  try {
    const registration = await window.navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      }));
    const parsed = serializePushSubscription(subscription);
    if (!parsed) return socialError("unknown", "The browser returned an unusable subscription.");
    serialized = parsed;
  } catch (err) {
    return socialError(
      "unknown",
      err instanceof Error ? err.message : "Could not subscribe to push notifications.",
    );
  }
  const result = await client.from("push_subscriptions").upsert(
    {
      user_id: auth.userId,
      endpoint: serialized.endpoint,
      p256dh: serialized.p256dh,
      auth: serialized.auth,
    },
    { onConflict: "user_id,endpoint" },
  );
  if (result.error) {
    if (isMissingTableError(result.error)) {
      return socialError(
        "unavailable",
        "Push needs the chat-features migration — the push_subscriptions table does not exist yet.",
      );
    }
    return wrapQuery(result, "Could not save the push subscription.") as SocialResult<ChatPushSubscription>;
  }
  return { ok: true, data: { endpoint: serialized.endpoint, demo: false } };
}

/**
 * Unsubscribe this device from chat push: drop the browser
 * subscription and delete its `push_subscriptions` row (demo: clear
 * the on-device record). Idempotent — already unsubscribed is a
 * success, not an error.
 */
export async function unsubscribeFromChatPush(): Promise<SocialResult<null>> {
  if (!isPushSupported()) return { ok: true, data: null };
  if (await isDemoSocialActive()) {
    try {
      window.localStorage.removeItem(DEMO_PUSH_SUBSCRIPTION_KEY);
    } catch {
      // Demo only — a storage failure must not report an error.
    }
    try {
      const registration = await window.navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
    } catch {
      // Best effort: the local record is already gone.
    }
    return { ok: true, data: null };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let endpoint: string | null = null;
  try {
    const registration = await window.navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      endpoint = subscription.endpoint;
      await subscription.unsubscribe();
    }
  } catch {
    // Best effort — still try to delete the stored row below.
  }
  if (endpoint) {
    const result = await client
      .from("push_subscriptions")
      .delete()
      .eq("user_id", auth.userId)
      .eq("endpoint", endpoint);
    if (result.error && !isMissingTableError(result.error)) {
      return wrapQuery(result) as SocialResult<null>;
    }
  }
  return { ok: true, data: null };
}
