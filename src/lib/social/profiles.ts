/**
 * Profiles data access (Knowly 5.1).
 *
 * The server-side identity: a `profiles` row per user (id = auth user id).
 * Local Settings (displayName / avatarEmoji / avatarImage) stay the local
 * source of truth; the UI worker syncs them here with `upsertMyProfile` /
 * `syncShowcaseStats` when the user signs in or edits their profile.
 *
 * Privacy: profiles are readable by self + accepted friends only (RLS).
 * Finding a stranger goes ONLY through the exact-match RPCs
 * (`lookupByUsername` / `lookupByInviteCode`) — there is no list or
 * substring search, by design. Every function returns a SocialResult and
 * never throws for an expected failure (see social-client.ts).
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { normalizeUsername, validateUsername } from "./usernames";
import { normalizeInviteCode, validateInviteCode } from "./invite-codes";
import type { PublicProfileSummary, SocialProfile } from "./types";

/** Own full profile row, or null when the user has no row yet. */
export async function getMyProfile(): Promise<SocialResult<SocialProfile | null>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("profiles")
    .select("*")
    .eq("id", auth.userId)
    .maybeSingle();
  if (result.error) return wrapQuery(result);
  return { ok: true, data: (result.data ?? null) as SocialProfile | null };
}

/**
 * Create or update my profile row from local settings. Call on sign-in and
 * when display name / avatar / grade / school change locally. Username and
 * invite code are managed separately (claimUsername / ensureInviteCode) so
 * a settings sync can never clobber them.
 */
export async function upsertMyProfile(fields: {
  display_name: string;
  avatar_emoji: string;
  avatar_image?: string | null;
  grade_level?: string;
  school?: string;
  study_reason?: string;
  focus_subjects?: string[];
  daily_goal?: number;
  onboarding_complete?: boolean;
}): Promise<SocialResult<SocialProfile>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("profiles")
    .upsert({ id: auth.userId, ...fields }, { onConflict: "id" })
    .select("*")
    .single();
  return wrapQuery(result, "Could not save profile.") as SocialResult<SocialProfile>;
}

/**
 * Sync the XP / streak showcase from local Progress (xp, streak,
 * longestStreak). Cheap enough to call after any session that changes XP.
 */
export async function syncShowcaseStats(stats: {
  total_xp: number;
  current_streak: number;
  longest_streak: number;
}): Promise<SocialResult<SocialProfile>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("profiles")
    .update({ ...stats })
    .eq("id", auth.userId)
    .select("*")
    .single();
  return wrapQuery(result, "Could not sync showcase stats.") as SocialResult<SocialProfile>;
}

/**
 * Claim a username for my profile. Validates locally first; a taken name
 * comes back as `{ ok: false, error: "conflict" }` (unique index).
 */
export async function claimUsername(raw: string): Promise<SocialResult<SocialProfile>> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("profiles")
    .update({ username: validated.normalized })
    .eq("id", auth.userId)
    .select("*")
    .single();
  const wrapped = wrapQuery(result, "Could not claim username.");
  if (!wrapped.ok && wrapped.error === "conflict") {
    return socialError("conflict", "That username is already taken.");
  }
  return wrapped as SocialResult<SocialProfile>;
}

/**
 * Ensure my profile has an invite code, generating one if missing.
 * Returns the code. Pass a pre-generated code to reuse one (e.g. after a
 * failed first attempt); otherwise a fresh code is generated.
 */
export async function ensureInviteCode(
  generate: () => string,
): Promise<SocialResult<string>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const existing = await client
    .from("profiles")
    .select("invite_code")
    .eq("id", auth.userId)
    .maybeSingle();
  if (existing.error) {
    return socialError(
      toSocialErrorCode(existing.error),
      existing.error.message || "Could not read profile.",
    );
  }
  if (existing.data?.invite_code) return { ok: true, data: existing.data.invite_code };
  const code = generate();
  const updated = await client
    .from("profiles")
    .update({ invite_code: code })
    .eq("id", auth.userId)
    .select("invite_code")
    .single();
  const wrapped = wrapQuery(updated, "Could not create an invite code.");
  if (!wrapped.ok) return wrapped;
  return { ok: true, data: (wrapped.data as { invite_code: string | null }).invite_code ?? code };
}

/**
 * Exact-match lookup by username (via SECURITY DEFINER RPC — the only way
 * to find a stranger). Returns null when nobody has that username.
 */
export async function lookupByUsername(
  raw: string,
): Promise<SocialResult<PublicProfileSummary | null>> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("lookup_profile_by_username", {
    p_username: validated.normalized,
  });
  if (result.error) return wrapQuery(result);
  const row = (result.data as PublicProfileSummary[] | null)?.[0] ?? null;
  return { ok: true, data: row };
}

/** Exact-match lookup by invite code (via SECURITY DEFINER RPC). */
export async function lookupByInviteCode(
  raw: string,
): Promise<SocialResult<PublicProfileSummary | null>> {
  const validated = validateInviteCode(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("lookup_profile_by_invite_code", {
    p_code: normalizeInviteCode(raw),
  });
  if (result.error) return wrapQuery(result);
  const row = (result.data as PublicProfileSummary[] | null)?.[0] ?? null;
  return { ok: true, data: row };
}

/** Fetch showcase rows for a list of user ids (friends, league, feed). RLS: self + friends only. */
export async function getProfilesByIds(
  userIds: string[],
): Promise<SocialResult<SocialProfile[]>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userIds.length === 0) return { ok: true, data: [] };
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("profiles").select("*").in("id", userIds);
  return wrapQuery(result) as SocialResult<SocialProfile[]>;
}
