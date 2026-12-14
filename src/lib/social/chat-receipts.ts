/**
 * Chat read receipts + delivery states (Knowly chat features, theme A).
 *
 * Server receipt: `chat_thread_members.last_read_at`, written through
 * the SECURITY DEFINER RPC `mark_thread_read(p_thread_id)` (see
 * `~/workspace/knowly-chat-features-migration-A.sql`). The route already
 * keeps a per-device localStorage marker (`markThreadRead` /
 * `readLastReadAt` in `chat-logic.ts`); that stays the fallback whenever
 * the migration has not run yet — `markThreadRead` below updates the
 * local marker first, then tries the server, and reports whether the
 * server receipt landed (`data.server`).
 *
 * Delivery states (Discord-style, on MY messages only):
 *   Sent      — optimistic / just sent, not yet server-confirmed.
 *   Delivered — the server has the message (the normal case: every
 *               message the route appends after `sendMessage` resolves).
 *   Read      — every other member's `last_read_at >= message.created_at`.
 * No new column: "read" is computed from the member rows the route
 * already loads (`listThreadMembers` selects `*`, so `last_read_at`
 * arrives automatically once the migration runs; before that it is
 * undefined and every message reads as Delivered, never as Read).
 *
 * Everything here is pure except `markThreadRead`, which follows the
 * `SocialResult<T>` / never-throws contract in `social-client.ts`.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  type SocialResult,
} from "./social-client";
import {
  getDemoMyId,
  isDemoSocialActive,
  updateDemoSocialData,
} from "./demo-social";
import { markThreadRead as markThreadReadLocal } from "./chat-logic";
import { getPrivacyPreferences } from "./privacy-preferences";
import type { ChatMessage, ChatThreadMember } from "./types";

/** Delivery state shown under my own latest message. */
export type DeliveryState = "sent" | "delivered" | "read";

/** True when a Supabase error means the database predates the migration
 * (the `mark_thread_read` RPC — or the column it writes — does not
 * exist yet). The caller falls back to the localStorage marker instead
 * of surfacing an error for a read-marking best-effort call. */
export function isMissingReceiptFunctionError(error: {
  code?: string;
  message?: string;
}): boolean {
  if (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01") return true;
  const message = error.message ?? "";
  return (
    /could not find the function/i.test(message) ||
    /function .* does not exist/i.test(message) ||
    /relation .* does not exist/i.test(message) ||
    /column .* does not exist/i.test(message)
  );
}

/**
 * Mark a thread read as me, right now.
 *
 * - Demo mode: writes my member row's `last_read_at` into the demo
 *   blob (the demo is the source of truth there) — no network.
 * - Server: calls the `mark_thread_read` RPC. When the migration has
 *   not run yet (missing function/column), the local marker is still
 *   updated and the call succeeds with `server: false` — unread badges
 *   keep working per-device and nothing errors.
 * - Any other failure (signed-out, unconfigured, RLS) is returned as
 *   the error, after the local marker is still updated best-effort.
 *
 * The local marker is ALWAYS updated first, so `isThreadUnread` (which
 * reads localStorage) never goes stale even when the server call fails.
 */
export async function markThreadRead(
  threadId: string,
  atIso: string = new Date().toISOString(),
): Promise<SocialResult<{ server: boolean }>> {
  markThreadReadLocal(threadId, atIso);

  if (await isDemoSocialActive()) {
    const myId = getDemoMyId();
    if (!myId) return socialError("signed-out", "Sign in to use social features.");
    const updated = updateDemoSocialData((data) => {
      const row = data.members.find((m) => m.thread_id === threadId && m.user_id === myId);
      if (row) row.last_read_at = atIso;
    });
    if (!updated) return socialError("unavailable", "No demo data loaded.");
    return { ok: true, data: { server: true } };
  }

  // Privacy opt-out (audit item 6): the local marker above still
  // drives my own unread badges; no receipt reaches the server, so
  // friends stop seeing "Seen" from this device.
  if (!getPrivacyPreferences().sendReadReceipts) {
    return { ok: true, data: { server: false } };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("mark_thread_read", { p_thread_id: threadId });
  if (result.error) {
    if (isMissingReceiptFunctionError(result.error)) {
      // Pre-migration database: local marker is the receipt.
      return { ok: true, data: { server: false } };
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not mark the thread read.",
    );
  }
  return { ok: true, data: { server: true } };
}

/**
 * Throttle helper for "mark read while new messages arrive": true when
 * the thread has never been marked read, or the last mark is at least
 * `minIntervalMs` old (default 10s). Pure — the route keeps the last
 * mark timestamp in a ref. The open-thread mark is unthrottled; the
 * while-reading marks use this.
 */
export function shouldMarkRead(
  nowMs: number,
  lastMarkedAtMs: number | null,
  minIntervalMs = 10_000,
): boolean {
  if (lastMarkedAtMs === null) return true;
  return nowMs - lastMarkedAtMs >= minIntervalMs;
}

/* ------------------------------------------------------------------ */
/* Delivery-state computation (pure).                                  */
/* ------------------------------------------------------------------ */

/** Other members of the thread (everyone except me). */
export function otherMembers(members: ChatThreadMember[], myId: string): ChatThreadMember[] {
  return members.filter((m) => m.user_id !== myId);
}

/** My own server read marker from a member list, or null. */
export function myLastReadAt(members: ChatThreadMember[], myId: string): string | null {
  return members.find((m) => m.user_id === myId)?.last_read_at ?? null;
}

/**
 * The read marker that decides unread state: the later of the server
 * marker (when the migration ran) and the per-device local marker.
 * Null when neither exists (thread never opened anywhere).
 */
export function effectiveLastReadAt(
  serverLastReadAt: string | null | undefined,
  localLastReadAt: string | null,
): string | null {
  if (serverLastReadAt && localLastReadAt) {
    return serverLastReadAt > localLastReadAt ? serverLastReadAt : localLastReadAt;
  }
  return serverLastReadAt ?? localLastReadAt ?? null;
}

/**
 * User ids of the other members who have read this message (their
 * `last_read_at >= message.created_at`). A member with no marker
 * (null/undefined — pre-migration, or never opened the thread) has not
 * read it.
 */
export function readersOf(message: ChatMessage, members: ChatThreadMember[], myId: string): string[] {
  return otherMembers(members, myId)
    .filter((m) => m.last_read_at != null && m.last_read_at >= message.created_at)
    .map((m) => m.user_id);
}

/** True when every other member has read the message. A solo thread
 * (no other members) is vacuously read — but the UI shows Delivered
 * for it instead (see `computeDeliveryState`); this helper answers
 * the strict question only. */
export function isMessageReadByAll(
  message: ChatMessage,
  members: ChatThreadMember[],
  myId: string,
): boolean {
  const others = otherMembers(members, myId);
  if (others.length === 0) return false;
  return others.every((m) => m.last_read_at != null && m.last_read_at >= message.created_at);
}

/**
 * Delivery state for one message. Null for anyone else's message
 * (receipts render on my messages only). `optimistic` is true for a
 * message appended before the server confirmed it — the route passes
 * it for temp sends; every server-returned message is Delivered at
 * minimum. A solo thread never shows Read (nobody else can read it).
 */
export function computeDeliveryState(
  message: ChatMessage,
  members: ChatThreadMember[],
  myId: string,
  opts?: { optimistic?: boolean },
): DeliveryState | null {
  if (message.sender_id !== myId) return null;
  if (opts?.optimistic) return "sent";
  const others = otherMembers(members, myId);
  if (others.length === 0) return "delivered";
  return isMessageReadByAll(message, members, myId) ? "read" : "delivered";
}

/** Short label for the state ("Sent" / "Delivered" / "Read"). */
export function deliveryLabel(state: DeliveryState): string {
  if (state === "sent") return "Sent";
  if (state === "delivered") return "Delivered";
  return "Read";
}

/** Title/aria text for the state, naming the readers when known. */
export function deliveryTitle(state: DeliveryState, readerDisplayNames: string[]): string {
  if (state === "sent") return "Sent — waiting for the server";
  if (state === "delivered") return "Delivered";
  if (readerDisplayNames.length === 0) return "Read";
  if (readerDisplayNames.length === 1) return `Read by ${readerDisplayNames[0]}`;
  return `Read by ${readerDisplayNames.join(", ")}`;
}
