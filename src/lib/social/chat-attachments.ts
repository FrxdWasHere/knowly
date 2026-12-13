/**
 * Private chat attachments (bucket split, 13 Dec 2026 — SEC-12/SEC-15).
 *
 * Chat files live in the PRIVATE Supabase Storage bucket
 * `chat-attachments`, separate from the public `knowly-images`
 * bucket that still serves profile banners and group icons. Paths
 * are fixed by the caller, never by user input:
 *   <thread-id>/<uploader-user-id>/<uuid>.<ext>
 * The storage policies enforce the same split server-side: thread
 * members may read (via short-lived signed URLs) and upload into
 * their own uploader folder; only the uploader may replace/delete.
 *
 * Messages store a marker, not a URL: `chat-attachment://<path>`.
 * The renderer exchanges the marker for a signed URL when the
 * message is viewed (cached until shortly before expiry), so no
 * permanent anyone-with-the-URL copy exists. Forwarding copies the
 * object into the destination thread's folder, so destination
 * members never need access to the source thread.
 *
 * Legacy messages (sent before the split) may carry a public
 * `knowly-images/chat-attachments/...` URL; those still render
 * as-is. The split migration keeps a delete-only policy branch for
 * that prefix so unsend can still remove the legacy object, while
 * uploads/updates there stay closed. Deploy order matters: ship a
 * marker-capable client before (or with) the migration — older
 * clients treat markers as URLs and cannot render them, and their
 * public-bucket uploads stop working once the policy branch closes.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  type SocialResult,
} from "./social-client";
import { isDemoSocialActive } from "./demo-social";
import { IMAGE_UPLOAD_BUCKET } from "./image-uploads";

export const CHAT_ATTACHMENT_BUCKET = "chat-attachments";
export const CHAT_ATTACHMENT_MARKER = "chat-attachment://";
/** Signed URLs live one hour; the cache refreshes five minutes early. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;
const SIGNED_URL_REFRESH_MARGIN_MS = 5 * 60 * 1000;

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The marker stored in `attachment_url` for a private-bucket path. */
export function chatAttachmentMarker(path: string): string {
  return `${CHAT_ATTACHMENT_MARKER}${path}`;
}

/**
 * The private-bucket path inside a marker, or null when the value is
 * not a well-formed marker. Pure, so the parsing is unit-tested:
 * exactly <thread-id>/<uploader-id>/<file>, no traversal.
 */
export function parseChatAttachmentMarker(value: string | null | undefined): string | null {
  if (!value || !value.startsWith(CHAT_ATTACHMENT_MARKER)) return null;
  const path = value.slice(CHAT_ATTACHMENT_MARKER.length).split("?")[0];
  const parts = path.split("/");
  if (parts.length !== 3) return null;
  const [threadId, uploaderId, fileName] = parts;
  if (!UUID_LIKE.test(threadId) || !UUID_LIKE.test(uploaderId)) return null;
  if (!FILE_NAME.test(fileName) || fileName.includes("..")) return null;
  return path;
}

/**
 * The storage path inside a legacy public chat-attachment URL
 * (pre-split messages), or null. Only `chat-attachments/` objects
 * are ever returned, so message deletion can never remove
 * banners/group icons (SEC-15).
 */
export function legacyChatAttachmentPath(url: string): string | null {
  const marker = `/storage/v1/object/public/${IMAGE_UPLOAD_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at === -1) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  } catch {
    // Malformed percent-encoding in a stored URL: not a path we can
    // act on, and cleanup must never reject because of it.
    return null;
  }
  if (!path.startsWith("chat-attachments/")) return null;
  return path;
}

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const signedUrlInFlight = new Map<string, Promise<string | null>>();

/** Test hook: forget cached signed URLs. */
export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
  signedUrlInFlight.clear();
}

/**
 * Exchange a stored attachment value for a viewable URL:
 * - marker → short-lived signed URL (cached, refreshed on view)
 * - legacy public URL / external https / demo data URL → unchanged
 * - anything else → null
 * Demo mode never touches the network: a marker cannot be resolved
 * there (demo uploads are unavailable), so it returns null.
 */
export async function resolveChatAttachmentUrl(
  value: string | null | undefined,
): Promise<string | null> {
  if (!value) return null;
  const path = parseChatAttachmentMarker(value);
  if (!path) return value;
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt - Date.now() > SIGNED_URL_REFRESH_MARGIN_MS) {
    return cached.url;
  }
  const inFlight = signedUrlInFlight.get(path);
  if (inFlight) return inFlight;
  const request = (async (): Promise<string | null> => {
    try {
      if (await isDemoSocialActive()) return null;
      const client = getSocialClient();
      if (!client) return null;
      const { data, error } = await client.storage
        .from(CHAT_ATTACHMENT_BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
      if (error || !data?.signedUrl) return null;
      signedUrlCache.set(path, {
        url: data.signedUrl,
        expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
      });
      return data.signedUrl;
    } catch {
      return null;
    } finally {
      signedUrlInFlight.delete(path);
    }
  })();
  signedUrlInFlight.set(path, request);
  return request;
}

/**
 * Copy a private attachment into the destination thread for a
 * forward, returning the new marker. Legacy/external values pass
 * through unchanged. Failure is reported, never silently dropped.
 */
export async function copyChatAttachmentForForward(
  value: string,
  destThreadId: string,
): Promise<SocialResult<string>> {
  const path = parseChatAttachmentMarker(value);
  if (!path) return { ok: true, data: value };
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const fileName = path.split("/")[2];
  const ext = fileName.includes(".") ? fileName.split(".").pop() : "bin";
  const destPath = `${destThreadId}/${auth.userId}/${randomId()}.${ext}`;
  const copied = await client.storage
    .from(CHAT_ATTACHMENT_BUCKET)
    .copy(path, destPath);
  if (copied.error) {
    return socialError(
      "unknown",
      "Could not copy the attachment into that conversation — the forward was not sent.",
    );
  }
  return { ok: true, data: chatAttachmentMarker(destPath) };
}

/**
 * Delete a chat attachment object on message delete/unsend
 * (SEC-15): private-bucket marker or legacy public URL. Returns
 * true only when the object is verified gone (or there was nothing
 * of ours to delete: external/demo values). Callers delete the file
 * BEFORE the message row and keep the message when this returns
 * false, so a failed cleanup is visible and retryable instead of
 * an orphan nobody can reference. Never throws.
 */
export async function deleteChatAttachmentFile(
  value: string | null | undefined,
): Promise<boolean> {
  if (!value) return true;
  try {
    const privatePath = parseChatAttachmentMarker(value);
    const legacyPath = privatePath ? null : legacyChatAttachmentPath(value);
    if (!privatePath && !legacyPath) return true;
    const client = getSocialClient();
    if (!client) return false;
    const bucket = privatePath ? CHAT_ATTACHMENT_BUCKET : IMAGE_UPLOAD_BUCKET;
    const path = (privatePath ?? legacyPath) as string;
    const removed = await client.storage.from(bucket).remove([path]);
    if (removed.error) return false;
    if (privatePath) signedUrlCache.delete(privatePath);
    if (Array.isArray(removed.data) && removed.data.length > 0) return true;
    // Empty result is ambiguous: already gone, or RLS silently
    // refused (the legacy pre-split trap). Verify absence by
    // listing the parent folder before claiming erasure.
    const slash = path.lastIndexOf("/");
    const folder = slash === -1 ? "" : path.slice(0, slash);
    const fileName = slash === -1 ? path : path.slice(slash + 1);
    const listed = await client.storage
      .from(bucket)
      .list(folder, { search: fileName, limit: 100 });
    if (listed.error || !Array.isArray(listed.data)) return false;
    return !listed.data.some((entry) => entry?.name === fileName);
  } catch {
    return false;
  }
}

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}
