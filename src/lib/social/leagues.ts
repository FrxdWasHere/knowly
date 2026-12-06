/**
 * Weekly XP leagues data access (Knowly 5.1).
 *
 * Friends-only, week-based (Monday start, local calendar). XP is computed
 * client-side from the local results history the app already has
 * (`SessionSummary[]`) and upserted as one `league_entries` row per
 * user/week — the server never sees raw history, only the weekly total.
 * RLS: entries are readable by self + friends only.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { getFriendIds } from "./friendships";
import { getProfilesByIds } from "./profiles";
import { aggregateWeeklyXp, rankLeague, weekStartKey, type SessionLike } from "./league-logic";
import type { LeagueEntry, LeagueStanding } from "./types";
import {
  demoGetLeagueStandings,
  demoGetMyWeeklyEntry,
  isDemoSocialActive,
} from "./demo-social";

/** This week's Monday key (local calendar). Defaults to the current week. */
export function currentWeekStart(now: Date = new Date()): string {
  return weekStartKey(now);
}

/**
 * Compute my XP for a week from local history and upsert my league row.
 * Call after a session ends (or on league view) — upsert makes it idempotent.
 */
export async function syncWeeklyXp(
  history: SessionLike[],
  weekStart: string = currentWeekStart(),
): Promise<SocialResult<LeagueEntry>> {
  // Feature 139: the demo league is seed data — syncing just re-reads
  // my seeded row for the week (there is no account to sync to).
  if (await isDemoSocialActive()) {
    const entry = await demoGetMyWeeklyEntry(weekStart);
    if (!entry.ok) return entry;
    if (!entry.data) {
      return socialError("unavailable", "No demo league entry for that week.");
    }
    return { ok: true, data: entry.data };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const xp = aggregateWeeklyXp(history, weekStart);
  const result = await client
    .from("league_entries")
    .upsert({ user_id: auth.userId, week_start: weekStart, xp }, { onConflict: "user_id,week_start" })
    .select("*")
    .single();
  return wrapQuery(result, "Could not sync weekly XP.") as SocialResult<LeagueEntry>;
}

/** My league row for a week, or null when I have not synced one yet. */
export async function getMyWeeklyEntry(
  weekStart: string = currentWeekStart(),
): Promise<SocialResult<LeagueEntry | null>> {
  // Feature 139: the signed-out demo serves its seeded league rows.
  if (await isDemoSocialActive()) return demoGetMyWeeklyEntry(weekStart);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("league_entries")
    .select("*")
    .eq("user_id", auth.userId)
    .eq("week_start", weekStart)
    .maybeSingle();
  if (result.error) return wrapQuery(result);
  return { ok: true, data: (result.data ?? null) as LeagueEntry | null };
}

export interface LeagueStandingWithProfile extends LeagueStanding {
  display_name: string;
  avatar_emoji: string;
  avatar_image: string | null;
  /** True when Fred has verified this account in the Supabase dashboard. */
  is_verified: boolean;
  /** True for the signed-in user's own row. */
  is_me: boolean;
}

/**
 * Friends-only standings for a week: me + my friends, ranked. Friends who
 * have not synced a row yet simply do not appear (no fake zero rows).
 */
export async function getLeagueStandings(
  weekStart: string = currentWeekStart(),
): Promise<SocialResult<LeagueStandingWithProfile[]>> {
  // Feature 139: the signed-out demo serves its seeded league rows.
  if (await isDemoSocialActive()) return demoGetLeagueStandings(weekStart);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const friendIds = await getFriendIds();
  if (!friendIds.ok) return friendIds;
  const userIds = [auth.userId, ...friendIds.data];
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const entries = await client
    .from("league_entries")
    .select("user_id, xp")
    .eq("week_start", weekStart)
    .in("user_id", userIds);
  const wrapped = wrapQuery(entries);
  if (!wrapped.ok) return wrapped;
  const rows = wrapped.data as { user_id: string; xp: number }[];
  const profiles = await getProfilesByIds(rows.map((r) => r.user_id));
  if (!profiles.ok) return profiles;
  const byId = new Map(profiles.data.map((p) => [p.id, p]));
  const ranked = rankLeague(
    rows.map((r) => ({
      user_id: r.user_id,
      xp: r.xp,
      display_name: byId.get(r.user_id)?.display_name ?? r.user_id,
    })),
  );
  return {
    ok: true,
    data: ranked.map((s) => ({
      ...s,
      display_name: byId.get(s.user_id)?.display_name ?? "Unknown",
      avatar_emoji: byId.get(s.user_id)?.avatar_emoji ?? "🙂",
      avatar_image: byId.get(s.user_id)?.avatar_image ?? null,
      is_verified: byId.get(s.user_id)?.is_verified ?? false,
      is_me: s.user_id === auth.userId,
    })),
  };
}
