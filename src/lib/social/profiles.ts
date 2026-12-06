/**
 * Profiles data access (Knowly 5.1).
 *
 * The server-side identity: a `profiles` row per user (id = auth user id).
 * Local Settings (displayName / avatarEmoji / avatarImage) stay the local
 * source of truth; the UI worker syncs them here with `upsertMyProfile` /
 * `syncShowcaseStats` when the user signs in or edits their profile.
 *
 * Privacy: profiles are readable by self + accepted friends + pending
 * request counterparts (either side of a pending request — see the 5.2.1
 * migration, which widened the SELECT policy so the Friends panel can
 * render incoming requests). Finding a stranger goes ONLY through the
 * exact-match RPCs (`lookupByUsername` / `lookupByInviteCode`) — there is
 * no list or substring search, by design. Every function returns a SocialResult and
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
import {
  demoClaimUsername,
  demoEnsureInviteCode,
  demoEnsureMyProfileRow,
  demoGetMyProfile,
  demoGetProfilesByIds,
  demoLookupByInviteCode,
  demoLookupByUsername,
  isDemoSocialActive,
} from "./demo-social";
import { normalizeUsername, validateUsername } from "./usernames";
import { normalizeInviteCode, validateInviteCode } from "./invite-codes";
import { normalizeProfileCustomization } from "./profile-customization";
import type { Settings } from "@/lib/types";
import type { PublicProfileSummary, SocialProfile } from "./types";

/** Own full profile row, or null when the user has no row yet. */
export async function getMyProfile(): Promise<SocialResult<SocialProfile | null>> {
  if (await isDemoSocialActive()) return demoGetMyProfile();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("profiles").select("*").eq("id", auth.userId).maybeSingle();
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
 * Item 97: the local Settings mirrored into a server profile row.
 * Onboarding, the Chat backfill and the Account-page retry all push the
 * same fields — one mapping, so a retry can never drift from what
 * onboarding tried to save. Username / claims are excluded (claimed
 * separately, once the row exists).
 */
export function profileFieldsFromSettings(settings: Settings): {
  display_name: string;
  avatar_emoji: string;
  avatar_image?: string | null;
  grade_level?: string;
  school?: string;
  study_reason?: string;
  focus_subjects?: string[];
  daily_goal?: number;
} {
  return {
    display_name: settings.displayName?.trim() || "Scholar",
    avatar_emoji: settings.avatarEmoji,
    avatar_image: settings.avatarImage,
    grade_level: settings.gradeLevel,
    school: settings.school,
    study_reason: settings.studyReason,
    focus_subjects: settings.focusSubjects,
    daily_goal: settings.dailyGoal,
  };
}

/**
 * Item 97: push local Settings into the server profile row (creating it
 * when onboarding happened offline and no row exists yet). Returns the
 * upsert result so callers can queue a retry — see
 * `settings.profileSyncPending`.
 */
export async function syncProfileFromSettings(
  settings: Settings,
  markComplete = false,
): Promise<SocialResult<SocialProfile>> {
  return upsertMyProfile({
    ...profileFieldsFromSettings(settings),
    ...(markComplete ? { onboarding_complete: true } : {}),
  });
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
 * Save my Discord-style customization (5.2.1): bio, banner, theme colour,
 * avatar frame, nameplate and profile effect. Kept separate from
 * `upsertMyProfile` on purpose — these six columns only exist after the
 * 5.2.1 migration runs, and an unknown column in the main upsert would
 * fail the whole profile save. This call is non-fatal: when PostgREST
 * reports the columns as missing (PGRST204 / "column … does not exist"),
 * the caller keeps the local save and tells the user the online
 * customization will sync once the columns exist. Values are normalized
 * first, so only valid presets / hex colours / short bios are ever sent.
 */
export async function updateMyProfileCustomization(fields: {
  bio?: string;
  banner?: string;
  theme_color?: string;
  avatar_frame?: string;
  nameplate?: string;
  profile_effect?: string;
}): Promise<SocialResult<SocialProfile>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const normalized = normalizeProfileCustomization({
    bio: fields.bio,
    banner: fields.banner,
    theme_color: fields.theme_color,
    avatar_frame: fields.avatar_frame,
    nameplate: fields.nameplate,
    profile_effect: fields.profile_effect,
  });
  const result = await client
    .from("profiles")
    .update({
      bio: normalized.bio,
      banner: normalized.banner,
      theme_color: normalized.themeColor,
      avatar_frame: normalized.avatarFrame,
      nameplate: normalized.nameplate,
      profile_effect: normalized.profileEffect,
    })
    .eq("id", auth.userId)
    .select("*")
    .single();
  if (result.error) {
    const message = result.error.message ?? "";
    const missingColumn =
      result.error.code === "PGRST204" ||
      result.error.code === "42703" ||
      /column .* does not exist/i.test(message) ||
      /Could not find the .* column/i.test(message);
    if (missingColumn) {
      return socialError(
        "unavailable",
        "Profile customization columns are not on the server yet — your look is saved on this device and will sync once the 5.2.1 update lands.",
      );
    }
    return wrapQuery(
      result,
      "Could not save profile customization.",
    ) as SocialResult<SocialProfile>;
  }
  return { ok: true, data: result.data as SocialProfile };
}

/**
 * Claim a username for my profile. Validates locally first; a taken name
 * comes back as `{ ok: false, error: "conflict" }` (unique index).
 */
export async function claimUsername(raw: string): Promise<SocialResult<SocialProfile>> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  if (await isDemoSocialActive()) return demoClaimUsername(raw);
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
export async function ensureInviteCode(generate: () => string): Promise<SocialResult<string>> {
  if (await isDemoSocialActive()) return demoEnsureInviteCode(generate);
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
  if (await isDemoSocialActive()) return demoLookupByUsername(raw);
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
  if (await isDemoSocialActive()) return demoLookupByInviteCode(raw);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("lookup_profile_by_invite_code", {
    p_code: normalizeInviteCode(raw),
  });
  if (result.error) return wrapQuery(result);
  const row = (result.data as PublicProfileSummary[] | null)?.[0] ?? null;
  return { ok: true, data: row };
}

/**
 * Ensure I have a profile row, creating it from local Settings when I
 * do not (5.2.3 hardening). Profile rows are created in onboarding and
 * in the social-profile editor only, so anyone who skipped those has
 * no row and renders blank everywhere — this is the backfill, run
 * lazily the first time a social surface loads. It only CREATES a
 * missing row; an existing row is never overwritten (a settings sync
 * can never clobber a claimed username or invite code). The attempt is
 * remembered per user for the session so a social page does not
 * re-check on every reload. This is hardening only: it is NOT the fix
 * for blank profiles in group chats — those are fixed by the 5.2.3
 * migration's group-chat policy exemption.
 */
const ensuredProfileUserIds = new Set<string>();

export async function ensureMyProfileRow(fields: {
  display_name: string;
  avatar_emoji: string;
  avatar_image?: string | null;
  grade_level?: string;
  school?: string;
  study_reason?: string;
  focus_subjects?: string[];
  daily_goal?: number;
}): Promise<SocialResult<SocialProfile | null>> {
  if (await isDemoSocialActive()) return demoEnsureMyProfileRow();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (ensuredProfileUserIds.has(auth.userId)) {
    return getMyProfile();
  }
  const existing = await getMyProfile();
  if (!existing.ok) return existing;
  if (existing.data) {
    ensuredProfileUserIds.add(auth.userId);
    return existing;
  }
  const created = await upsertMyProfile(fields);
  if (created.ok) ensuredProfileUserIds.add(auth.userId);
  return created;
}

/** Fetch showcase rows for a list of user ids (friends, league, feed). RLS: self + friends + pending-request counterparts + group-chat co-members (5.2.3 migration). */
export async function getProfilesByIds(userIds: string[]): Promise<SocialResult<SocialProfile[]>> {
  if (await isDemoSocialActive()) return demoGetProfilesByIds(userIds);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (userIds.length === 0) return { ok: true, data: [] };
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("profiles").select("*").in("id", userIds);
  return wrapQuery(result) as SocialResult<SocialProfile[]>;
}
