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
  const fromName = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "gif";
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
  const path = `banners/${auth.userId}/${randomId()}.${fileExtension(file)}`;
  return uploadToBucket(file, path);
}

/** Upload a group chat's icon. Returns the public URL to store via setGroupIcon. */
export async function uploadGroupIcon(file: File, threadId: string): Promise<SocialResult<string>> {
  const valid = validateImageFile(file);
  if (!valid.ok) return socialError("unknown", valid.error);
  const path = `group-icons/${threadId}/${randomId()}.${fileExtension(file)}`;
  return uploadToBucket(file, path);
}
