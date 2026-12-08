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
 * (e.g. VAPID_SUBJECT=mailto:hello@example.com).
 */
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:knowly@example.com";

interface ChatMessageRecord {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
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
    throw new Error(`Supabase REST ${path} failed: ${res.status} ${await res.text()}`);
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
  // record: {...} }. Direct calls may send { record } or the row itself.
  const record = (payload as { record?: ChatMessageRecord })?.record ??
    (payload as ChatMessageRecord);
  if (
    !record ||
    typeof record.thread_id !== "string" ||
    typeof record.sender_id !== "string" ||
    typeof record.body !== "string"
  ) {
    return new Response(
      JSON.stringify({ ok: false, error: "Payload is not a chat message row" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  try {
    // Thread members (muted column may predate the migration — retry
    // without it and treat everyone as unmuted).
    let members: ThreadMemberRow[];
    try {
      members = await rest<ThreadMemberRow[]>(
        `chat_thread_members?thread_id=eq.${record.thread_id}&select=user_id,muted`,
      );
    } catch {
      members = await rest<ThreadMemberRow[]>(
        `chat_thread_members?thread_id=eq.${record.thread_id}&select=user_id`,
      );
    }
    const recipientIds = members
      .filter((m) => m.user_id !== record.sender_id)
      .map((m) => m.user_id);
    if (recipientIds.length === 0) {
      return Response.json({ ok: true, sent: 0, skipped: 0 });
    }
    const mutedById = new Map(members.map((m) => [m.user_id, m.muted === true]));

    const [threadRows, senderRows, recipientProfiles] = await Promise.all([
      rest<ThreadRow[]>(`chat_threads?id=eq.${record.thread_id}&select=id,kind,title`),
      rest<ProfileRow[]>(`profiles?id=eq.${record.sender_id}&select=id,display_name,username`),
      rest<ProfileRow[]>(
        `profiles?id=in.(${recipientIds.join(",")})&select=id,display_name,username`,
      ),
    ]);
    const thread = threadRows[0];
    const senderName = senderRows[0]?.display_name ?? "Someone";
    const threadName =
      thread?.kind === "group" && thread.title ? thread.title : "Chat";
    const title =
      thread?.kind === "group" ? `${senderName} · ${threadName}` : senderName;

    // Muted threads only push on a direct @mention of the recipient.
    const profilesById = new Map(recipientProfiles.map((p) => [p.id, p]));
    const unmutedOrMentioned = recipientIds.filter((id) => {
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
    await Promise.all(
      subscriptions.map(async (sub) => {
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
          console.error(`[chat-push] send failed for ${sub.endpoint}:`, err);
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
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "chat-push failed",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
