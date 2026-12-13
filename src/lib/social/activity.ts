/**
 * Activity feed data access (Knowly 5.1).
 *
 * Append-only `activity_events` rows, generated from study actions that
 * already happen (quiz finished, streak milestone, duel won, ...). Friends
 * only (RLS: self + accepted friends). No update path on purpose — a user
 * can delete their own entries, not edit them.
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
  demoDeleteActivityEvent,
  demoGetFriendsFeed,
  demoLogActivityEvent,
  isDemoSocialActive,
} from "./demo-social";
import type { ActivityActionType, ActivityEvent } from "./types";
import { getPrivacyPreferences } from "./privacy-preferences";

export type NewActivityEvent = {
  action_type: ActivityActionType;
  deck_title?: string | null;
  deck_snapshot_id?: string | null;
  duel_id?: string | null;
  result_ref?: string | null;
  score?: number | null;
  percentage?: number | null;
  xp_earned?: number | null;
};

/** Log one feed event for me. Returns the created row. */
export async function logActivityEvent(
  event: NewActivityEvent,
): Promise<SocialResult<ActivityEvent>> {
  // Feature 139: in the demo the feed is the local blob — appending
  // there is what makes room recaps and season ends visible offline.
  if (await isDemoSocialActive()) return demoLogActivityEvent(event);
  // Privacy opt-out (audit item 6): no feed event leaves the device.
  // Callers treat a failed log as non-fatal, so report it as unavailable.
  if (!getPrivacyPreferences().shareActivity) {
    return socialError("unavailable", "Activity sharing is off in Settings → Privacy.");
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("activity_events")
    .insert({ user_id: auth.userId, ...event })
    .select("*")
    .single();
  return wrapQuery(result, "Could not log the activity event.") as SocialResult<ActivityEvent>;
}

export interface FeedItem {
  event: ActivityEvent;
  display_name: string;
  avatar_emoji: string;
  avatar_image: string | null;
  /** True when Fred has verified this account in the Supabase dashboard. */
  is_verified: boolean;
  /** True for my own events. */
  is_me: boolean;
}

/**
 * Friends-only feed: my events + my friends' events, newest first.
 * `limit` caps the page (default 50); pass an older `before` timestamp to page.
 */
export async function getFriendsFeed(
  limit = 50,
  before?: string,
): Promise<SocialResult<FeedItem[]>> {
  // Feature 139: the signed-out demo serves its seeded feed.
  if (await isDemoSocialActive()) return demoGetFriendsFeed(limit, before);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const friendIds = await getFriendIds();
  if (!friendIds.ok) return friendIds;
  const userIds = [auth.userId, ...friendIds.data];
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let query = client
    .from("activity_events")
    .select("*")
    .in("user_id", userIds)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (before) query = query.lt("created_at", before);
  const result = await query;
  const wrapped = wrapQuery(result);
  if (!wrapped.ok) return wrapped;
  const events = wrapped.data as ActivityEvent[];
  const profiles = await getProfilesByIds([...new Set(events.map((e) => e.user_id))]);
  if (!profiles.ok) return profiles;
  const byId = new Map(profiles.data.map((p) => [p.id, p]));
  return {
    ok: true,
    data: events.map((event) => ({
      event,
      display_name: byId.get(event.user_id)?.display_name ?? "Someone",
      avatar_emoji: byId.get(event.user_id)?.avatar_emoji ?? "🙂",
      avatar_image: byId.get(event.user_id)?.avatar_image ?? null,
      is_verified: byId.get(event.user_id)?.is_verified ?? false,
      is_me: event.user_id === auth.userId,
    })),
  };
}

/** Delete one of my own feed entries. */
export async function deleteActivityEvent(eventId: string): Promise<SocialResult<null>> {
  // Feature 139: the signed-out demo deletes from its local blob.
  if (await isDemoSocialActive()) return demoDeleteActivityEvent(eventId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("activity_events")
    .delete()
    .eq("id", eventId)
    .eq("user_id", auth.userId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}
