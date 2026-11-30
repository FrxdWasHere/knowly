/**
 * Invite codes + live-room codes (Knowly 5.1).
 *
 * One shared scheme for both: 6 characters from an unambiguous alphabet —
 * no 0/O, 1/I/L, so a code read off a whiteboard or spoken aloud cannot be
 * mis-copied. DB rule (migration): `^[A-HJ-NP-Z2-9]{6}$` on both
 * `profiles.invite_code` and `live_rooms.code`.
 */

export const INVITE_CODE_LENGTH = 6;

/** Unambiguous characters only: no 0, O, 1, I, L. */
export const INVITE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

/**
 * Generate a random 6-char code. Uses crypto.getRandomValues when
 * available (browser + Node 19+); falls back to Math.random so code
 * generation never throws in a bare test env.
 */
export function generateInviteCode(random?: () => number): string {
  const alphabet = INVITE_CODE_ALPHABET;
  let code = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(INVITE_CODE_LENGTH);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    return code;
  }
  const rand = random ?? Math.random;
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += alphabet[Math.floor(rand() * alphabet.length)];
  }
  return code;
}

/**
 * Normalise user input: trim, strip spaces/hyphens, uppercase. Look-alike
 * letters (0, 1, I, L) are NOT silently remapped — guessing wrong would
 * send a friend request to the wrong person — so validation rejects them
 * with a message telling the user to re-check the code.
 */
export function normalizeInviteCode(raw: string): string {
  return raw.trim().replace(/[\s-]/g, "").toUpperCase();
}

/** Display form: grouped as XXX-XXX so it reads aloud cleanly. */
export function formatInviteCode(code: string): string {
  const normalized = normalizeInviteCode(code);
  if (normalized.length !== INVITE_CODE_LENGTH) return normalized;
  return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
}

export type InviteCodeValidation =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

export function validateInviteCode(raw: string): InviteCodeValidation {
  const normalized = normalizeInviteCode(raw);
  if (normalized.length === 0) {
    return { ok: false, error: "Enter an invite code." };
  }
  if (normalized.length !== INVITE_CODE_LENGTH) {
    return { ok: false, error: `Invite codes are ${INVITE_CODE_LENGTH} characters.` };
  }
  if (/[01IL]/.test(normalized)) {
    return {
      ok: false,
      error: "Invite codes never use 0, 1, I or L — check for a misread letter.",
    };
  }
  if (!INVITE_CODE_PATTERN.test(normalized)) {
    return { ok: false, error: "Invite codes use letters A–Z and digits 2–9 only." };
  }
  return { ok: true, normalized };
}

/** True when the value is already a valid code (no normalisation needed). */
export function isValidInviteCode(value: string): boolean {
  return INVITE_CODE_PATTERN.test(value);
}
