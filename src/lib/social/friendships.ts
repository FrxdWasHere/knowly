/**
 * Friendships data access (Knowly 5.1).
 *
 * One `friendships` row per unordered pair (DB unique index on
 * LEAST/GREATEST), status pending | accepted | declined | blocked.
 * RLS: only the two participants can see or change a row.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import {
  demoAcceptFriendRequest,
  demoAreFriends,
  demoBlockUser,
  demoDeclineFriendRequest,
  demoGetFriendIds,
  demoGetFriendshipWith,
  demoListBlocked,
  demoListFriends,
  demoListIncomingRequests,
  demoListOutgoingRequests,
  demoRemoveFriendship,
  demoSendFriendRequest,
  demoUnblockUser,
  hasDemoSocial,
  isDemoSocialActive,
} from "./demo-social";
import type { Friendship } from "./types";

/** Days a declined request must rest before the requester may re-ask. */
export const DECLINE_COOLDOWN_DAYS = 30;

/**
 * True when re-sending would nag someone who already said no (FOSS
 * audit item 22): the pair's row is declined, I was the requester
 * (they declined me), and the decline is younger than the cooldown.
 * If I declined them and changed my mind, re-asking is allowed.
 */
export function isDeclineCooldownActive(
  row: { status: string; requester_id: string; updated_at: string } | null,
  myId: string,
  now: Date = new Date(),
): boolean {
  if (!row || row.status !== "declined" || row.requester_id !== myId) return false;
  const declinedAt = Date.parse(row.updated_at);
  if (Number.isNaN(declinedAt)) return false;
  return now.getTime() - declinedAt < DECLINE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
}

/** Send a friend request. A duplicate / existing pair comes back as conflict. */
export async function sendFriendRequest(addresseeId: string): Promise<SocialResult<Friendship>> {
  if (await isDemoSocialActive()) return demoSendFriendRequest(addresseeId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (addresseeId === auth.userId) {
    return socialError("unknown", "You cannot add yourself as a friend.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  // A declined request used to brick the pair forever: the unique pair
  // index rejects a second insert, and nothing ever freed the slot
  // (Item 12). Revive a declined row back to pending instead of
  // inserting. Party-pin: the revive explicitly re-states the only two
  // legitimate parties (me → the person I am asking) and the query is
  // constrained to a row between exactly us, so a revive can never
  // reassign the row to a third party. The friendships_guard migration
  // derives the same direction server-side and ignores forged parties;
  // this client pin is defence-in-depth (and correct pre-migration).
  const existing = await getFriendshipWith(addresseeId);
  if (!existing.ok) return existing;
  if (isDeclineCooldownActive(existing.data, auth.userId)) {
    return socialError(
      "conflict",
      "This person declined your request recently. Give it some time before asking again.",
    );
  }
  if (existing.data?.status === "declined") {
    const parties = [existing.data.requester_id, existing.data.addressee_id];
    if (!parties.includes(auth.userId) || !parties.includes(addresseeId)) {
      return socialError("conflict", "That friend request can't be re-sent.");
    }
    const revived = await client
      .from("friendships")
      .update({ status: "pending", requester_id: auth.userId, addressee_id: addresseeId })
      .eq("id", existing.data.id)
      .eq("status", "declined")
      .or(
        `and(requester_id.eq.${auth.userId},addressee_id.eq.${addresseeId}),` +
          `and(requester_id.eq.${addresseeId},addressee_id.eq.${auth.userId})`,
      )
      .select("*")
      .single();
    return wrapQuery(revived, "Could not send the friend request.") as SocialResult<Friendship>;
  }
  if (existing.data?.status === "blocked") {
    return socialError("conflict", "You can't send a friend request to this person.");
  }
  const result = await client
    .from("friendships")
    .insert({ requester_id: auth.userId, addressee_id: addresseeId, status: "pending" })
    .select("*")
    .single();
  const wrapped = wrapQuery(result, "Could not send the friend request.");
  if (!wrapped.ok && wrapped.error === "conflict") {
    return socialError("conflict", "A friend request between you already exists.");
  }
  return wrapped as SocialResult<Friendship>;
}

/** All accepted friendships I am part of (either direction). */
export async function listFriends(): Promise<SocialResult<Friendship[]>> {
  if (await isDemoSocialActive()) return demoListFriends();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .select("*")
    .eq("status", "accepted")
    .or(`requester_id.eq.${auth.userId},addressee_id.eq.${auth.userId}`)
    .order("updated_at", { ascending: false });
  return wrapQuery(result) as SocialResult<Friendship[]>;
}

/** The other side's user id for each accepted friendship. */
export async function getFriendIds(): Promise<SocialResult<string[]>> {
  if (await isDemoSocialActive()) return demoGetFriendIds();
  const friends = await listFriends();
  if (!friends.ok) return friends;
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  return {
    ok: true,
    data: friends.data.map((f) =>
      f.requester_id === auth.userId ? f.addressee_id : f.requester_id,
    ),
  };
}

/** Incoming pending requests (I am the addressee). */
export async function listIncomingRequests(): Promise<SocialResult<Friendship[]>> {
  if (await isDemoSocialActive()) return demoListIncomingRequests();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .select("*")
    .eq("status", "pending")
    .eq("addressee_id", auth.userId)
    .order("created_at", { ascending: false });
  return wrapQuery(result) as SocialResult<Friendship[]>;
}

/** Outgoing pending requests (I am the requester). */
export async function listOutgoingRequests(): Promise<SocialResult<Friendship[]>> {
  if (await isDemoSocialActive()) return demoListOutgoingRequests();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .select("*")
    .eq("status", "pending")
    .eq("requester_id", auth.userId)
    .order("created_at", { ascending: false });
  return wrapQuery(result) as SocialResult<Friendship[]>;
}

/** Accept a pending request (addressee only — enforced by RLS + the eq). */
export async function acceptFriendRequest(friendshipId: string): Promise<SocialResult<Friendship>> {
  if (await isDemoSocialActive()) return demoAcceptFriendRequest(friendshipId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .update({ status: "accepted" })
    .eq("id", friendshipId)
    .eq("addressee_id", auth.userId)
    .eq("status", "pending")
    .select("*")
    .single();
  return wrapQuery(result, "Could not accept the friend request.") as SocialResult<Friendship>;
}

/** Decline a pending request (addressee only). */
export async function declineFriendRequest(
  friendshipId: string,
): Promise<SocialResult<Friendship>> {
  if (await isDemoSocialActive()) return demoDeclineFriendRequest(friendshipId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .update({ status: "declined" })
    .eq("id", friendshipId)
    .eq("addressee_id", auth.userId)
    .eq("status", "pending")
    .select("*")
    .single();
  return wrapQuery(result, "Could not decline the friend request.") as SocialResult<Friendship>;
}

/**
 * Block another user. Creates the pair row as blocked, or flips an existing
 * row to blocked. Either side may block; a blocked row hides the pair from
 * friends lists (status filter) and from future requests (unique index).
 */
export async function blockUser(otherUserId: string): Promise<SocialResult<Friendship>> {
  if (await isDemoSocialActive()) return demoBlockUser(otherUserId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (otherUserId === auth.userId) {
    return socialError("unknown", "You cannot block yourself.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const existing = await getFriendshipWith(otherUserId);
  if (!existing.ok) return existing;
  if (existing.data) {
    const result = await client
      .from("friendships")
      .update({ status: "blocked" })
      .eq("id", existing.data.id)
      .select("*")
      .single();
    return wrapQuery(result, "Could not block this user.") as SocialResult<Friendship>;
  }
  const result = await client
    .from("friendships")
    .insert({ requester_id: auth.userId, addressee_id: otherUserId, status: "blocked" })
    .select("*")
    .single();
  return wrapQuery(result, "Could not block this user.") as SocialResult<Friendship>;
}

/** Remove a friend (deletes the row) or withdraw my pending request. */
export async function removeFriendship(friendshipId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoRemoveFriendship(friendshipId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("friendships").delete().eq("id", friendshipId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}

/**
 * Blocked rows I am part of (Item 61) — the Friends page's Blocked
 * section, so a block can be undone. Note the row carries no
 * blocked-by marker: a row blocked by either side shows here, and
 * unblocking deletes the row either way. Blocking is a mutual cutoff
 * ("stops any future requests between you"), so either side lifting it
 * restores the pair to strangers — a dedicated blocked_by column would
 * be needed to show "blocked by you" vs "blocked you" separately.
 */
export async function listBlocked(): Promise<SocialResult<Friendship[]>> {
  if (await isDemoSocialActive()) return demoListBlocked();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .select("*")
    .eq("status", "blocked")
    .or(`requester_id.eq.${auth.userId},addressee_id.eq.${auth.userId}`)
    .order("updated_at", { ascending: false });
  return wrapQuery(result) as SocialResult<Friendship[]>;
}

/**
 * Unblock someone (Item 61): delete the blocked row, reusing the
 * remove-friendship delete — RLS (`friendships_delete_participant`)
 * already lets either participant delete a row, so no new policy is
 * needed. Refuses when the pair is not blocked, so unblocking a
 * friend or a stranger is a clear error instead of a silent no-op.
 */
export async function unblockUser(otherUserId: string): Promise<SocialResult<null>> {
  if (await isDemoSocialActive()) return demoUnblockUser(otherUserId);
  const row = await getFriendshipWith(otherUserId);
  if (!row.ok) return row;
  if (!row.data || row.data.status !== "blocked") {
    return socialError("unknown", "That person is not blocked.");
  }
  return removeFriendship(row.data.id);
}

/** The friendship row between me and another user, if one exists. */
export async function getFriendshipWith(
  otherUserId: string,
): Promise<SocialResult<Friendship | null>> {
  if (await isDemoSocialActive()) return demoGetFriendshipWith(otherUserId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("friendships")
    .select("*")
    .or(
      `and(requester_id.eq.${auth.userId},addressee_id.eq.${otherUserId}),` +
        `and(requester_id.eq.${otherUserId},addressee_id.eq.${auth.userId})`,
    )
    .maybeSingle();
  if (result.error) return wrapQuery(result);
  return { ok: true, data: (result.data ?? null) as Friendship | null };
}

/** True when the other user is an accepted friend. */
export async function areFriends(otherUserId: string): Promise<SocialResult<boolean>> {
  if (await isDemoSocialActive()) return demoAreFriends(otherUserId);
  const row = await getFriendshipWith(otherUserId);
  if (!row.ok) return row;
  return { ok: true, data: row.data?.status === "accepted" };
}

/**
 * Subscribe to friendship rows where I am the addressee (incoming
 * requests + their accept/decline/cancel). Used by the sidebar's
 * pending-request badge (5.2.3): a new incoming request bumps the badge
 * without a reload. The callback just signals "refetch" — the caller
 * re-reads `listIncomingRequests`, so the count is always the real
 * list length, never a guessed increment. RLS only delivers rows I am
 * part of.
 */
export function subscribeToFriendshipChanges(onChange: () => void): () => void {
  if (hasDemoSocial()) return () => {};
  const client = getSocialClient();
  if (!client) return () => {};
  try {
    const channel = client.channel("friendships:incoming");
    channel
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, () => {
        onChange();
      })
      .subscribe();
    return () => {
      try {
        void client.removeChannel(channel);
      } catch {
        // Cleanup must never throw into an unmount.
      }
    };
  } catch {
    // Live updates are an enhancement; a realtime failure must not
    // crash the Friends page that subscribed.
    return () => {};
  }
}
