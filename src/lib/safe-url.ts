/**
 * Render-time URL allowlist for database-row URLs (SEC-36).
 * Attachment/preview URLs come from rows other users wrote; only
 * https URLs may reach href/src. (React already neutralizes
 * javascript:, this stops data:text/html, http tracking pixels on
 * mixed content, and scheme confusion generally.)
 */
export function isSafeHttpsUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Voice notes may also be demo data URLs (audio only). */
export function isSafeVoiceUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  if (value.startsWith("data:audio/")) return true;
  return isSafeHttpsUrl(value);
}

const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
const CSS_VAR_COLOR = /^var\(--[a-zA-Z0-9-]+\)$/;

/**
 * Colour allowlist for imported/shared content. A free-form colour
 * string reaching style={{background}} or an interpolated stylesheet
 * is CSS injection (url(...) trackers, rule breakout); only hex and
 * internal CSS variables may pass.
 */
export function isSafeColor(value: string | null | undefined): value is string {
  return typeof value === "string" && (HEX_COLOR.test(value) || CSS_VAR_COLOR.test(value));
}

export function safeColor(value: string | null | undefined, fallback: string): string {
  return isSafeColor(value) ? value : fallback;
}

/** Wallpaper/avatar data URLs: raster images only, never svg/html. */
export function isSafeImageDataUrl(value: string | null | undefined): value is string {
  return (
    typeof value === "string" &&
    /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}
