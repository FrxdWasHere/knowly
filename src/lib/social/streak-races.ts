/**
 * Streak races data access (Knowly 5.1).
 *
 * Flow: player A challenges player B (pending) → B accepts (active,
 * started_at set, ends_at = start + duration) → each day the app writes
 * one `streak_race_days` row per player from local `Progress.studyDays`
 * (`markRaceDayStudied`) → `evaluateRace` walks the days with the pure
 * rule in streak-race-logic.ts and, when decided, flips the race to
 * completed with winner_id (null on a draw).
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import {
  evaluateStreakRace,
  raceDayKeys,
  raceDaysToBackfill,
  raceEndKey,
} from "./streak-race-logic";
import { localDayKey } from "./league-logic";
import { areFriends } from "./friendships";
import { demoGetStreakRace, demoListMyStreakRaces, isDemoSocialActive } from "./demo-social";
import type { StreakRace, StreakRaceDay } from "./types";

/** Challenge a friend to a streak race (7 | 14 | 30 days). */
export async function createStreakRace(input: {
  friend_id: string;
  duration_days: 7 | 14 | 30;
}): Promise<SocialResult<StreakRace>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (input.friend_id === auth.userId) {
    return socialError("unknown", "You cannot race yourself.");
  }
  // Item 78: same friendship check as `createDuel` — the picker is not
  // the enforcement, and the `streak_races` RLS policies were not
  // verified to enforce friendship either.
  const friends = await areFriends(input.friend_id);
  if (!friends.ok) return friends;
  if (!friends.data) {
    return socialError(
      "forbidden",
      "You can only race your friends — send a friend request first.",
    );
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("streak_races")
    .insert({
      player_a_id: auth.userId,
      player_b_id: input.friend_id,
      duration_days: input.duration_days,
    })
    .select("*")
    .single();
  return wrapQuery(result, "Could not create the streak race.") as SocialResult<StreakRace>;
}

/** One race by id (RLS: players only). */
export async function getStreakRace(raceId: string): Promise<SocialResult<StreakRace>> {
  // Feature 139: the signed-out demo serves its seeded races.
  if (await isDemoSocialActive()) return demoGetStreakRace(raceId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("streak_races").select("*").eq("id", raceId).single();
  return wrapQuery(result, "Streak race not found.") as SocialResult<StreakRace>;
}

/** My races, newest first. Pass a status to filter. */
export async function listMyStreakRaces(
  status?: StreakRace["status"],
): Promise<SocialResult<StreakRace[]>> {
  // Feature 139: the signed-out demo serves its seeded races.
  if (await isDemoSocialActive()) return demoListMyStreakRaces(status);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let query = client
    .from("streak_races")
    .select("*")
    .or(`player_a_id.eq.${auth.userId},player_b_id.eq.${auth.userId}`)
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  const result = await query;
  return wrapQuery(result) as SocialResult<StreakRace[]>;
}

/** Accept a pending race (player B): starts the clock. */
export async function acceptStreakRace(raceId: string): Promise<SocialResult<StreakRace>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const startedAt = new Date();
  const endsAt = new Date(startedAt);
  const race = await getStreakRace(raceId);
  if (!race.ok) return race;
  endsAt.setDate(startedAt.getDate() + race.data.duration_days - 1);
  const result = await client
    .from("streak_races")
    .update({
      status: "active",
      started_at: startedAt.toISOString(),
      ends_at: endsAt.toISOString(),
    })
    .eq("id", raceId)
    .eq("player_b_id", auth.userId)
    .eq("status", "pending")
    .select("*")
    .single();
  return wrapQuery(result, "Could not accept the streak race.") as SocialResult<StreakRace>;
}

/** Decline a pending race (player B) or cancel an active one (either player). */
export async function cancelStreakRace(raceId: string): Promise<SocialResult<StreakRace>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const race = await getStreakRace(raceId);
  if (!race.ok) return race;
  const nextStatus = race.data.status === "pending" ? "cancelled" : "cancelled";
  const result = await client
    .from("streak_races")
    .update({ status: nextStatus })
    .eq("id", raceId)
    .in("status", ["pending", "active"])
    .select("*")
    .single();
  return wrapQuery(result, "Could not cancel the streak race.") as SocialResult<StreakRace>;
}

/** All day rows for a race, in day order. */
export async function getStreakRaceDays(raceId: string): Promise<SocialResult<StreakRaceDay[]>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("streak_race_days")
    .select("*")
    .eq("race_id", raceId)
    .order("day", { ascending: true });
  return wrapQuery(result) as SocialResult<StreakRaceDay[]>;
}

/**
 * Record that I studied on `day` (YYYY-MM-DD, defaults to today) for a race.
 * Idempotent upsert — safe to call after every session.
 */
export async function markRaceDayStudied(
  raceId: string,
  day: string = localDayKey(new Date()),
): Promise<SocialResult<StreakRaceDay>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("streak_race_days")
    .upsert(
      {
        race_id: raceId,
        user_id: auth.userId,
        day,
        completed: true,
        completed_at: new Date().toISOString(),
      },
      { onConflict: "race_id,user_id,day" },
    )
    .select("*")
    .single();
  return wrapQuery(result, "Could not record the race day.") as SocialResult<StreakRaceDay>;
}

/**
 * Backfill an active race's days from local `studyDays` (Item 68):
 * upsert one `streak_race_days` row per race day the player actually
 * studied on, so a day studied while offline — or before this race
 * was ever synced — counts when the race is judged. Idempotent (the
 * upsert conflicts on race/user/day), so calling it on every session
 * and every page view is safe. Returns how many days were written.
 * Days outside the race window or after today are never written.
 */
export async function backfillRaceDays(
  raceId: string,
  studyDays: Readonly<Record<string, number>>,
  today: Date = new Date(),
): Promise<SocialResult<number>> {
  const race = await getStreakRace(raceId);
  if (!race.ok) return race;
  if (race.data.status !== "active" || !race.data.started_at) {
    return { ok: true, data: 0 };
  }
  const startKey = localDayKey(new Date(race.data.started_at));
  const keys = raceDaysToBackfill(race.data.duration_days, startKey, studyDays, today);
  for (const key of keys) {
    const marked = await markRaceDayStudied(raceId, key);
    if (!marked.ok) return marked;
  }
  return { ok: true, data: keys.length };
}

/**
 * Evaluate an active race as of today and, when decided, flip it to
 * completed with winner_id (null on a draw). Returns the race (updated
 * when the outcome changed, unchanged while ongoing).
 */
export async function evaluateRace(raceId: string): Promise<SocialResult<StreakRace>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const race = await getStreakRace(raceId);
  if (!race.ok) return race;
  if (race.data.status !== "active" || !race.data.started_at) return race;
  const days = await getStreakRaceDays(raceId);
  if (!days.ok) return days;
  const startKey = localDayKey(new Date(race.data.started_at));
  const studied = (userId: string): ReadonlySet<string> =>
    new Set(days.data.filter((d) => d.user_id === userId && d.completed).map((d) => d.day));
  const outcome = evaluateStreakRace(
    race.data.duration_days,
    startKey,
    { studiedDays: studied(race.data.player_a_id) },
    { studiedDays: studied(race.data.player_b_id) },
  );
  if (outcome.status === "ongoing") return race;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const winnerId =
    outcome.status === "a-won"
      ? race.data.player_a_id
      : outcome.status === "b-won"
        ? race.data.player_b_id
        : null;
  const result = await client
    .from("streak_races")
    .update({ status: "completed", winner_id: winnerId })
    .eq("id", raceId)
    .eq("status", "active")
    .select("*")
    .single();
  return wrapQuery(result, "Could not finish the streak race.") as SocialResult<StreakRace>;
}

/** Final day key of a race (for the progress bar). */
export function streakRaceEndKey(race: StreakRace): string | null {
  if (!race.started_at) return null;
  return raceEndKey(race.duration_days, localDayKey(new Date(race.started_at)));
}
