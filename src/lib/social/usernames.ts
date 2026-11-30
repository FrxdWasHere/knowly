/**
 * Username rules (Knowly 5.1).
 *
 * DB rule (migration): `^[a-z][a-z0-9_]{2,19}$` — 3-20 chars, starts with
 * a letter, lowercase letters / digits / underscore only. Uniqueness is
 * case-insensitive (`lower(username)` unique index).
 *
 * Normalisation is forgiving at the door (strip a leading @, lowercase,
 * turn spaces/hyphens into underscores, drop anything else) so "Fred
 * De Guzman" becomes a usable suggestion; validation is strict, so only
 * clean handles ever reach the DB.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;

const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;

/** Forgiving normalisation: trim, strip a leading @, lowercase, spaces/hyphens → _, drop the rest. */
export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

export type UsernameValidation =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

/** Strict check on the (already normalised) handle. */
export function validateUsername(raw: string): UsernameValidation {
  const normalized = normalizeUsername(raw);
  if (normalized.length === 0) {
    return { ok: false, error: "Enter a username." };
  }
  if (normalized.length < USERNAME_MIN_LENGTH) {
    return { ok: false, error: `Usernames are at least ${USERNAME_MIN_LENGTH} characters.` };
  }
  if (normalized.length > USERNAME_MAX_LENGTH) {
    return { ok: false, error: `Usernames are at most ${USERNAME_MAX_LENGTH} characters.` };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return {
      ok: false,
      error: "Usernames start with a letter and use only letters, numbers and underscores.",
    };
  }
  return { ok: true, normalized };
}

/** True when the value is already a valid handle (no normalisation needed). */
export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value);
}
