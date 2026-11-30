/**
 * Shared data loading for the 5.1 worker-4 routes (duels / leagues / feed /
 * races). Each loader returns a plain `{ ok, … }` result so routes can
 * render "sign in" / "social unavailable" states instead of throwing.
 */
import { getCurrentUserId } from "@/lib/social/social-client";
import { getFriendIds } from "@/lib/social/friendships";
import { getProfilesByIds } from "@/lib/social/profiles";
import type { SocialProfile } from "@/lib/social/types";

export type FriendOption = { id: string; displayName: string };

export async function loadMyId(): Promise<
  { ok: true; myId: string } | { ok: false; error: string; code: string }
> {
  const myId = await getCurrentUserId();
  if (!myId) {
    return {
      ok: false,
      code: "signed-out",
      error: "Sign in to use social features.",
    };
  }
  return { ok: true, myId };
}

/** My friends as picker options (accepted friendships, with display names). */
export async function loadFriendOptions(): Promise<
  | { ok: true; myId: string; friends: FriendOption[] }
  | { ok: false; error: string; code: string }
> {
  const me = await loadMyId();
  if (!me.ok) return me;
  const ids = await getFriendIds();
  if (!ids.ok) return { ok: false, code: ids.error, error: ids.message };
  if (ids.data.length === 0) return { ok: true, myId: me.myId, friends: [] };
  const profiles = await getProfilesByIds(ids.data);
  if (!profiles.ok) return { ok: false, code: profiles.error, error: profiles.message };
  const byId = new Map(profiles.data.map((p) => [p.id, p]));
  return {
    ok: true,
    myId: me.myId,
    friends: ids.data.map((id) => ({
      id,
      displayName: byId.get(id)?.display_name ?? id,
    })),
  };
}

/** Load showcase rows for a set of user ids; empty map on failure. */
export async function loadProfilesMap(
  userIds: string[],
): Promise<Map<string, SocialProfile>> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return new Map();
  const result = await getProfilesByIds(ids);
  if (!result.ok) return new Map();
  return new Map(result.data.map((p) => [p.id, p]));
}

/** All user ids mentioned by a list of duels (both sides). */
export function duelUserIds(duels: { challenger_id: string; challenged_id: string }[]): string[] {
  return [...new Set(duels.flatMap((d) => [d.challenger_id, d.challenged_id]))];
}
