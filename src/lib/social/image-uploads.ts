/**
 * Image uploads (Knowly 5.2.3): profile banners + group-chat icons.
 *
 * Files go to the public Supabase Storage bucket `knowly-images`
 * (created by the 5.2.3 migration — the bucket and its policies must
 * be run in Supabase before uploads work; until then every upload
 * fails with "unavailable" and the UI says so instead of faking it).
 * Paths are fixed by the caller, never by user input:
 *   banners/<my-user-id>/<uuid>.<ext>
 *   group-icons/<thread-id>/<uuid>.<ext>
 * The storage policies enforce the same split server-side (your own
 * banner folder, or a group you admin). Only still images, 5 MB max.
 * The caller stores the returned public URL (banner field / thread
 * icon_image) — no new columns for banners, which already accept a
 * custom URL.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  type SocialResult,
} from "./social-client";
import { isDemoSocialActive } from "./demo-social";

export const IMAGE_UPLOAD_BUCKET = "knowly-images";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export type ImageValidation = { ok: true } | { ok: false; error: string };

/** Pure file check (type + size) so the picker can reject before upload. */
export function validateImageFile(file: { type: string; size: number }): ImageValidation {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: "That is not an image — use a JPEG, PNG, WebP or GIF." };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: "That image is too big — 5 MB max." };
  }
  if (file.size === 0) {
    return { ok: false, error: "That file is empty." };
  }
  return { ok: true };
}

function fileExtension(file: { name: string; type: string }): string {
  // SEC-34: extension derives from the validated MIME type only, never
  // the filename — a "photo.html" named JPEG must not land in the
  // public bucket with an .html extension.
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "gif";
}

const MAX_IMAGE_DIMENSION = 4096;

/**
 * Re-encode a still image through canvas (SEC-33): strips EXIF
 * (including GPS) and caps decode-bomb dimensions. GIFs pass through
 * untouched (re-encoding would kill animation); any failure returns
 * the original file. Browser-only.
 */
export async function reencodeImageFile(file: File): Promise<File> {
  if (file.type === "image/gif" || typeof document === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, file.type === "image/png" ? "image/png" : "image/jpeg", 0.92),
    );
    if (!blob) return file;
    const type = blob.type || "image/jpeg";
    return new File([blob], file.name, { type });
  } catch {
    return file;
  }
}

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

async function uploadToBucket(file: File, path: string): Promise<SocialResult<string>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const uploaded = await client.storage
    .from(IMAGE_UPLOAD_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploaded.error) {
    const message = uploaded.error.message || "";
    if (/bucket not found/i.test(message) || /not found/i.test(message)) {
      return socialError(
        "unavailable",
        "Image uploads are not set up yet — run the 5.2.3 migration in Supabase first.",
      );
    }
    if (/row-level security|policy/i.test(message)) {
      return socialError("forbidden", "You cannot upload to that folder.");
    }
    return socialError("unknown", uploaded.error.message || "Could not upload the image.");
  }
  const { data } = client.storage.from(IMAGE_UPLOAD_BUCKET).getPublicUrl(path);
  return { ok: true, data: data.publicUrl };
}

/** Upload my profile banner. Returns the public URL to store as the banner. */
export async function uploadBannerImage(file: File): Promise<SocialResult<string>> {
  const valid = validateImageFile(file);
  if (!valid.ok) return socialError("unknown", valid.error);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const clean = await reencodeImageFile(file);
  const path = `banners/${auth.userId}/${randomId()}.${fileExtension(clean)}`;
  return uploadToBucket(clean, path);
}

/** Upload a group chat's icon. Returns the public URL to store via setGroupIcon. */
export async function uploadGroupIcon(file: File, threadId: string): Promise<SocialResult<string>> {
  const valid = validateImageFile(file);
  if (!valid.ok) return socialError("unknown", valid.error);
  // Demo guard (Item 74): no Supabase session, so the upload would only
  // fail with "Sign in" — and a data-URL workaround would bloat the demo
  // blob past localStorage quota. Say so honestly; the UI hides the
  // pencil in the demo, so this is defence-in-depth.
  if (await isDemoSocialActive()) {
    return socialError("unavailable", "Group icons aren't available in the demo.");
  }
  const clean = await reencodeImageFile(file);
  const path = `group-icons/${threadId}/${randomId()}.${fileExtension(clean)}`;
  return uploadToBucket(clean, path);
}

/**
 * The storage path inside a public `knowly-images` URL, or null when the
 * URL is not one of our bucket objects. Pure, so the parsing is
 * unit-tested: only paths under `group-icons/` are ever deleted.
 */
export function storagePathFromPublicUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${IMAGE_UPLOAD_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at === -1) return null;
  const path = url.slice(at + marker.length).split("?")[0];
  if (!path || !path.startsWith("group-icons/")) return null;
  return path;
}

/**
 * Delete a replaced group icon from storage (Item 74): every icon change
 * used to orphan the old file forever. Best-effort — a missing file, a
 * non-bucket URL, or a storage error never fails the icon change itself.
 */
export async function deleteGroupIconFile(previousUrl: string | null | undefined): Promise<void> {
  if (!previousUrl) return;
  const path = storagePathFromPublicUrl(previousUrl);
  if (!path) return;
  try {
    const client = getSocialClient();
    if (!client) return;
    await client.storage.from(IMAGE_UPLOAD_BUCKET).remove([path]);
  } catch {
    // Orphan cleanup must never break the UI flow.
  }
}

/**
 * The storage path inside a public chat-attachment URL, or null.
 * Only `chat-attachments/` objects are ever returned, so message
 * deletion can never remove banners/group icons (SEC-15).
 */
export function chatAttachmentPathFromPublicUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${IMAGE_UPLOAD_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at === -1) return null;
  const path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  if (!path.startsWith("chat-attachments/")) return null;
  return path;
}

/** Best-effort delete of a chat attachment object (SEC-15). */
export async function deleteChatAttachmentFile(
  url: string | null | undefined,
): Promise<void> {
  if (!url) return;
  const path = chatAttachmentPathFromPublicUrl(url);
  if (!path) return;
  try {
    const client = getSocialClient();
    if (!client) return;
    await client.storage.from(IMAGE_UPLOAD_BUCKET).remove([path]);
  } catch {
    // Orphan cleanup must never break message deletion.
  }
}
