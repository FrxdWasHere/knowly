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
import {
  excludedWeeklyXp,
  rankLeague,
  resolveWeeklyXp,
  weekStartKey,
  type SessionLike,
} from "./league-logic";
import type { LeagueEntry, LeagueStanding } from "./types";
import { demoGetLeagueStandings, demoGetMyWeeklyEntry, isDemoSocialActive } from "./demo-social";
import { getPrivacyPreferences } from "./privacy-preferences";

/** This week's Monday key (local calendar). Defaults to the current week. */
export function currentWeekStart(now: Date = new Date()): string {
  return weekStartKey(now);
}

/**
 * The total `syncWeeklyXp` may publish, given the stored row, the
 * locally resolved total and the excluded (duel-bonus / live-room)
 * XP visible in local history.
 *
 * Max-wins is the rule: a lower local total never overwrites a
 * higher stored one, so a stale device cannot drag standings
 * backwards. The one exception is a one-time reconciliation, and it
 * needs evidence the stored total actually contains the excluded
 * XP: the stored total must exceed the corrected local total by
 * exactly the excluded XP still visible in history. That exact
 * accounting is what a pre-exclusion publish of this same history
 * leaves behind. A smaller gap is not evidence — local 100,
 * excluded 25, stored 120 is just as consistent with 20 legitimate
 * XP earned on another device (or truncated out of this history)
 * and no excluded XP in the stored total at all — so max-wins
 * preserves the stored total. A larger gap likewise means ordinary
 * XP this device cannot see is in the stored total. After a
 * reconciling write the stored and local totals agree, so the
 * lowering cannot repeat on later syncs.
 */
export function weeklyXpToPublish(
  existingXp: number | null | undefined,
  resolvedXp: number,
  excludedXp: number,
): number {
  const existing = existingXp ?? 0;
  if (resolvedXp >= existing) return resolvedXp;
  if (excludedXp > 0 && existing - resolvedXp === excludedXp) return resolvedXp;
  return existing;
}

/**
 * Compute my XP for a week from local history and upsert my league row.
 * Call after a session ends (or on league view) — upsert makes it idempotent.
 *
 * Item 66: pass `accumulator` (the state's `leagueXpByWeek`) when the
 * caller has it — it counts every session ever recorded for the week,
 * while `history` is capped at 200 and silently drops the earliest
 * sessions of a heavy studier. Without it, the total falls back to
 * aggregating the history still held.
 *
 * Max-wins guard (Item 77): league XP used to be computed from whichever
 * device synced last, so studying on my phone then opening the league on
 * my laptop overwrote the real total with the laptop's smaller one. The
 * stored row is read first and the upsert never lowers it — a lower
 * client-computed total is discarded. The sole exception is the
 * one-time reconciliation in `weeklyXpToPublish`: a stored total
 * inflated by legacy duel-bonus / live-room XP is lowered to the
 * corrected total only when the excess is exactly the excluded XP
 * still visible in history — evidence the stored total contains it,
 * rather than legitimate XP from another device. (The cleaner long-term fix is a
 * server-side increment RPC; until that exists, max-wins keeps standings
 * from going backwards.)
 */
export async function syncWeeklyXp(
  history: SessionLike[],
  weekStart: string = currentWeekStart(),
  accumulator?: Record<string, number>,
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
  // Privacy opt-out (audit item 6): weekly XP stays on the device.
  // Return the existing row (if any) so standings still render.
  if (!getPrivacyPreferences().joinLeagues) {
    const existing = await getMyWeeklyEntry(weekStart);
    if (!existing.ok) return existing;
    if (!existing.data) {
      return socialError("unavailable", "Leagues are off in Settings → Privacy.");
    }
    return { ok: true, data: existing.data };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const xp = resolveWeeklyXp(accumulator, history, weekStart);
  const existing = await getMyWeeklyEntry(weekStart);
  if (!existing.ok) return existing;
  const best = weeklyXpToPublish(existing.data?.xp, xp, excludedWeeklyXp(history, weekStart));
  const result = await client
    .from("league_entries")
    .upsert(
      { user_id: auth.userId, week_start: weekStart, xp: best },
      { onConflict: "user_id,week_start" },
    )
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
      display_name: byId.get(r.user_id)?.display_name ?? "Someone",
    })),
  );
  return {
    ok: true,
    data: ranked.map((s) => ({
      ...s,
      display_name: byId.get(s.user_id)?.display_name ?? "Someone",
      avatar_emoji: byId.get(s.user_id)?.avatar_emoji ?? "🙂",
      avatar_image: byId.get(s.user_id)?.avatar_image ?? null,
      is_verified: byId.get(s.user_id)?.is_verified ?? false,
      is_me: s.user_id === auth.userId,
    })),
  };
}
