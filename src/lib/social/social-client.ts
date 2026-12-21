/**
 * Knowly 5.1 social client guard.
 *
 * The Supabase client (`src/integrations/supabase/client.ts`) THROWS at
 * import time if VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are
 * missing — it is a lazy Proxy, so the throw happens on first property
 * access, not on import. Every social data-access function goes through
 * this module and NEVER touches `supabase` before `isSocialConfigured()`
 * has returned true, so offline / unconfigured / signed-out use degrades
 * gracefully: callers get `{ ok: false, error: "unavailable" }` or
 * `{ ok: false, error: "signed-out" }` and the solo offline app keeps
 * working. No social function ever throws for an expected failure.
 */

import { supabase } from "@/integrations/supabase/client";

/** Every social call returns one of these — never a thrown error. */
export type SocialResult<T> =
  { ok: true; data: T } | { ok: false; error: SocialErrorCode; message: string };

export type SocialErrorCode =
  | "unavailable" // Supabase not configured (no env vars) — social is off
  | "signed-out" // no Supabase session — social needs an account
  | "not-found" // the row / room / code does not exist
  | "forbidden" // RLS rejected it (not a participant / not a friend)
  | "conflict" // e.g. username already taken, duplicate request
  | "network" // fetch failed / Supabase unreachable
  | "unknown"; // anything else

/** Build the failure half of a SocialResult. Returns only the failure variant, so it is assignable to SocialResult<T> for any T. */
export function socialError(
  error: SocialErrorCode,
  message: string,
): { ok: false; error: SocialErrorCode; message: string } {
  return { ok: false, error, message };
}

/** True when the Supabase env vars are present. Safe to call anywhere, including tests. */
export function isSocialConfigured(): boolean {
  return Boolean(
    import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  );
}

/**
 * The guarded Supabase client, or null when social is unavailable.
 * Call this — never import `supabase` directly from a social module — so
 * the "unavailable" path never touches the throwing Proxy.
 */
export function getSocialClient() {
  if (!isSocialConfigured()) return null;
  return supabase;
}

/**
 * Current signed-in user id, or null when signed out / unavailable / the
 * session fetch fails. Never throws.
 */
export async function getCurrentUserId(): Promise<string | null> {
  const client = getSocialClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return null;
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Require a configured client AND a signed-in user. The common preamble
 * for every write and every participant-scoped read. Returns the user id
 * on success, or a SocialResult-shaped failure the caller can return as-is.
 */
export async function requireSocialUser(): Promise<
  { ok: true; userId: string } | { ok: false; error: SocialErrorCode; message: string }
> {
  if (!isSocialConfigured()) {
    return socialError("unavailable", "Social features need Supabase configured.");
  }
  const userId = await getCurrentUserId();
  if (!userId) {
    return socialError("signed-out", "Sign in to use social features.");
  }
  return { ok: true, userId };
}

/** Map a Postgrest error to the closest SocialErrorCode. */
export function toSocialErrorCode(error: {
  code?: string;
  status?: number;
  message?: string;
}): SocialErrorCode {
  const code = error.code ?? "";
  const status = error.status ?? 0;
  if (code === "23505" || status === 409) return "conflict";
  if (code === "PGRST116" || status === 404) return "not-found";
  if (status === 401 || status === 403) return "forbidden";
  if (typeof error.message === "string" && /fetch|network|failed/i.test(error.message))
    return "network";
  return "unknown";
}

/** Wrap a Supabase query result into a SocialResult. Pass `notFoundMessage` when empty data means "missing". */
export function wrapQuery<T>(
  result: { data: T | null; error: { code?: string; status?: number; message?: string } | null },
  notFoundMessage?: string,
): SocialResult<T> {
  if (result.error) {
    const code = toSocialErrorCode(result.error);
    return socialError(code, result.error.message || "Supabase request failed.");
  }
  if (result.data === null || result.data === undefined) {
    return socialError("not-found", notFoundMessage ?? "Not found.");
  }
  return { ok: true, data: result.data };
}
