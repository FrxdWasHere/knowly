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
