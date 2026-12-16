/**
 * chat-push — Supabase Edge Function (Deno).
 *
 * Sends a Web Push notification for a new chat message. Triggered by a
 * Supabase Database Webhook on INSERT into `public.chat_messages`
 * (see README.md for the exact Fred-side setup: VAPID keys, secrets,
 * deploy, webhook). The function itself never trusts the caller: it
 * reads the message row from the webhook payload, then does every
 * lookup with the service-role key from the environment.
 *
 * Delivery rules:
 * - Recipients = thread members minus the sender.
 * - A muted thread never pushes, EXCEPT when the message @mentions
 *   the recipient (same rule as the in-app mute rule).
 * - A 410/404 from a push service means the subscription is dead —
 *   the row is deleted from `push_subscriptions` so it is not retried.
 * - The payload only carries a title, a short preview and the thread
 *   id — never the full message history. The service worker opens
 *   `/chat` on click (the route has no per-thread URL yet; see the
 *   integration spec).
 *
 * Required secrets (Supabase Dashboard → Edge Functions → Secrets):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
 *   (e.g. VAPID_SUBJECT=mailto:hello@example.com),
 *   CHAT_PUSH_WEBHOOK_SECRET — a long random string that the Database
 *   Webhook must send back in the `x-knowly-webhook-secret` header
 *   (SEC-02). The publishable/anon key is public, so it proves nothing;
 *   without the secret header the function refuses to run. The payload
 *   is never trusted either: only the message id is read from it, and
 *   the row is re-fetched with the service role before anything sends.
 */
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:knowly@example.com";
const WEBHOOK_SECRET = Deno.env.get("CHAT_PUSH_WEBHOOK_SECRET") ?? "";

interface ChatMessageRecord {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  created_at?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Constant-time string compare (lengths leak, contents do not). */
function secretMatches(provided: string, expected: string): boolean {
  if (!expected || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

// Best-effort idempotency + per-thread rate cap within one warm
// instance (SEC-02): webhook retries must not double-push, and a
// burst in one thread must not become a push storm. Durable
// idempotency would need a table; the freshness check below bounds
// replays across instances.
const recentMessageIds = new Map<string, number>();
const recentThreadPushes = new Map<string, number[]>();
const MAX_PUSHES_PER_THREAD_PER_MINUTE = 30;

function alreadyPushed(messageId: string): boolean {
  const now = Date.now();
  for (const [id, at] of recentMessageIds) {
    if (now - at > 10 * 60 * 1000) recentMessageIds.delete(id);
  }
  if (recentMessageIds.has(messageId)) return true;
  recentMessageIds.set(messageId, now);
  return false;
}

function threadRateLimited(threadId: string): boolean {
  const now = Date.now();
  const hits = (recentThreadPushes.get(threadId) ?? []).filter((at) => now - at < 60 * 1000);
  hits.push(now);
  recentThreadPushes.set(threadId, hits);
  return hits.length > MAX_PUSHES_PER_THREAD_PER_MINUTE;
}

interface ThreadMemberRow {
  user_id: string;
  muted?: boolean | null;
}

interface ProfileRow {
  id: string;
  display_name: string | null;
  username: string | null;
}

interface PushSubscriptionRow {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface ThreadRow {
  id: string;
  kind: string;
  title: string | null;
}

/** Minimal Supabase REST client (service role). No SDK dependency. */
async function rest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    await res.text().catch(() => "");
    throw new Error(`Supabase REST request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}

function isMentioned(body: string, profile: ProfileRow): boolean {
  const lower = body.toLowerCase();
  const username = (profile.username ?? "").toLowerCase();
  if (username && lower.includes(`@${username}`)) return true;
  const display = (profile.display_name ?? "").toLowerCase();
  if (display && lower.includes(`@${display}`)) return true;
  return false;
}

function preview(body: string): string {
  return body.length > 80 ? `${body.slice(0, 80)}…` : body;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return new Response(
      JSON.stringify({ ok: false, error: "chat-push is not configured (missing secrets)" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
  // SEC-02: only the Database Webhook may call this. Fail closed when
  // the secret is not configured — a push function anyone can trigger
  // with the public anon key is an impersonation/spam primitive.
  if (!secretMatches(req.headers.get("x-knowly-webhook-secret") ?? "", WEBHOOK_SECRET)) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Database webhook shape: { type: "INSERT", table: "chat_messages",
  // record: {...} }. Only the id is taken from the payload; the row is
  // re-fetched below and every field used comes from the database.
  const claimedId =
    (payload as { record?: { id?: unknown } })?.record?.id ?? (payload as { id?: unknown })?.id;
  if (typeof claimedId !== "string" || !UUID_PATTERN.test(claimedId)) {
    return new Response(JSON.stringify({ ok: false, error: "Payload is not a chat message row" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (alreadyPushed(claimedId)) {
    return Response.json({ ok: true, sent: 0, skipped: 0, duplicate: true });
  }

  let record: ChatMessageRecord;
  try {
    const rows = await rest<ChatMessageRecord[]>(
      `chat_messages?id=eq.${encodeURIComponent(claimedId)}&select=id,thread_id,sender_id,body,created_at`,
    );
    if (!rows[0]) {
      return Response.json({ ok: true, sent: 0, skipped: 0, missing: true });
    }
    record = rows[0];
  } catch (err) {
    console.error("[chat-push] message lookup failed:", err);
    return new Response(JSON.stringify({ ok: false, error: "chat-push failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (
    !UUID_PATTERN.test(record.thread_id) ||
    !UUID_PATTERN.test(record.sender_id) ||
    typeof record.body !== "string"
  ) {
    return Response.json({ ok: true, sent: 0, skipped: 0, missing: true });
  }
  // Replay bound: a webhook delivery for an old message is a retry or
  // a forgery attempt, not a new-message push.
  const createdMs = record.created_at ? Date.parse(record.created_at) : NaN;
  if (Number.isFinite(createdMs) && Date.now() - createdMs > 10 * 60 * 1000) {
    return Response.json({ ok: true, sent: 0, skipped: 0, stale: true });
  }
  if (threadRateLimited(record.thread_id)) {
    return Response.json({ ok: true, sent: 0, skipped: 0, rateLimited: true });
  }

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  try {
    // Thread members (muted column may predate the migration — retry
    // without it and treat everyone as unmuted).
    let members: ThreadMemberRow[];
    try {
      members = await rest<ThreadMemberRow[]>(
        `chat_thread_members?thread_id=eq.${encodeURIComponent(record.thread_id)}&select=user_id,muted`,
      );
    } catch {
      members = await rest<ThreadMemberRow[]>(
        `chat_thread_members?thread_id=eq.${encodeURIComponent(record.thread_id)}&select=user_id`,
      );
    }
    const recipientIds = members
      .filter((m) => m.user_id !== record.sender_id && UUID_PATTERN.test(m.user_id))
      .map((m) => m.user_id);
    if (recipientIds.length === 0) {
      return Response.json({ ok: true, sent: 0, skipped: 0 });
    }
    const mutedById = new Map(members.map((m) => [m.user_id, m.muted === true]));

    const [threadRows, senderRows, recipientProfiles] = await Promise.all([
      rest<ThreadRow[]>(
        `chat_threads?id=eq.${encodeURIComponent(record.thread_id)}&select=id,kind,title`,
      ),
      rest<ProfileRow[]>(
        `profiles?id=eq.${encodeURIComponent(record.sender_id)}&select=id,display_name,username`,
      ),
      rest<ProfileRow[]>(
        `profiles?id=in.(${recipientIds.join(",")})&select=id,display_name,username`,
      ),
    ]);
    const thread = threadRows[0];
    const senderName = senderRows[0]?.display_name ?? "Someone";
    const threadName = thread?.kind === "group" && thread.title ? thread.title : "Chat";
    const title = thread?.kind === "group" ? `${senderName} · ${threadName}` : senderName;

    // Muted threads only push on a direct @mention of the recipient.
    const profilesById = new Map(recipientProfiles.map((p) => [p.id, p]));
    const unmutedOrMentioned = recipientIds.filter((id) => {
      if (!UUID_PATTERN.test(id)) return false;
      if (!mutedById.get(id)) return true;
      const profile = profilesById.get(id);
      return profile ? isMentioned(record.body, profile) : false;
    });
    const skippedMuted = recipientIds.length - unmutedOrMentioned.length;
    if (unmutedOrMentioned.length === 0) {
      return Response.json({ ok: true, sent: 0, skipped: skippedMuted });
    }

    const subscriptions = await rest<PushSubscriptionRow[]>(
      `push_subscriptions?user_id=in.(${unmutedOrMentioned.join(",")})&select=user_id,endpoint,p256dh,auth`,
    );

    const notification = JSON.stringify({
      title,
      body: preview(record.body),
      threadId: record.thread_id,
      url: "/chat",
    });

    let sent = 0;
    let failed = 0;
    const deadEndpoints: string[] = [];
    // A user can insert their own push_subscriptions row with any
    // endpoint; only ever POST to real push services (SSRF guard).
    const isPushEndpoint = (endpoint: string): boolean => {
      try {
        const host = new URL(endpoint).hostname;
        return (
          host === "fcm.googleapis.com" ||
          host === "updates.push.services.mozilla.com" ||
          host.endsWith(".push.apple.com") ||
          host.endsWith(".notify.windows.com")
        );
      } catch {
        return false;
      }
    };
    await Promise.all(
      subscriptions
        .filter((sub) => isPushEndpoint(sub.endpoint))
        .map(async (sub) => {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              notification,
            );
            sent += 1;
          } catch (err) {
            failed += 1;
            const status = (err as { statusCode?: number })?.statusCode;
            if (status === 404 || status === 410) deadEndpoints.push(sub.endpoint);
            console.error("[chat-push] send failed:", err);
          }
        }),
    );

    // Dead subscriptions never deliver again — delete them.
    await Promise.all(
      deadEndpoints.map((endpoint) =>
        rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`, {
          method: "DELETE",
        }).catch((err) => console.error("[chat-push] stale cleanup failed:", err)),
      ),
    );

    return Response.json({ ok: true, sent, failed, skipped: skippedMuted });
  } catch (err) {
    console.error("[chat-push] failed:", err);
    return new Response(JSON.stringify({ ok: false, error: "chat-push failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
