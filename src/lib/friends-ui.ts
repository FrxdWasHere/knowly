/**
 * Friends UI helpers (Knowly 5.1, worker 2).
 *
 * Pure, framework-free logic for the Friends page and the social profile
 * editor, so it can be unit-tested without a browser. Everything that
 * touches Supabase lives in `src/lib/social/`; this module only shapes
 * input and results for display.
 */
import { normalizeInviteCode, validateInviteCode } from "./social/invite-codes";
import { normalizeUsername, validateUsername } from "./social/usernames";
import type { SocialErrorCode } from "./social/social-client";
import type { Friendship, PublicProfileSummary } from "./social/types";

/** The other side of a friendship row, or null when it does not involve me. */
export function otherUserId(friendship: Friendship, myId: string): string | null {
  if (friendship.requester_id === myId) return friendship.addressee_id;
  if (friendship.addressee_id === myId) return friendship.requester_id;
  return null;
}

export type RequestDirection =
  | "incoming" // they sent it to me, I can accept or decline
  | "outgoing" // I sent it, waiting on them
  | "accepted"
  | "declined"
  | "blocked"
  | "none"; // no row between us

/**
 * Which way a friendship row points for the current user. A declined row
 * is still a row (the unique pair index keeps it around), so callers must
 * not treat "declined" as "no relationship".
 */
export function requestDirection(friendship: Friendship | null, myId: string): RequestDirection {
  if (!friendship) return "none";
  if (friendship.status === "accepted") return "accepted";
  if (friendship.status === "declined") return "declined";
  if (friendship.status === "blocked") return "blocked";
  return friendship.addressee_id === myId ? "incoming" : "outgoing";
}

export type UsernameInput = { ok: true; normalized: string } | { ok: false; error: string };

/** Validate what the user typed into the "add by username" box. */
export function parseUsernameInput(raw: string): UsernameInput {
  return validateUsername(raw);
}

/** What the username box should show back: the forgiving normalisation. */
export function suggestUsername(raw: string): string {
  return normalizeUsername(raw);
}

export type InviteCodeInput = { ok: true; normalized: string } | { ok: false; error: string };

/** Validate what the user typed into the "add by invite code" box. */
export function parseInviteCodeInput(raw: string): InviteCodeInput {
  return validateInviteCode(raw);
}

/** What the invite-code box should show back: uppercased, spaces stripped. */
export function suggestInviteCode(raw: string): string {
  return normalizeInviteCode(raw);
}

/**
 * Why a looked-up profile cannot receive a friend request, or null when
 * the request can go ahead. Checked client-side before calling
 * `sendFriendRequest` so the common cases get a plain-language message
 * instead of a server error.
 */
export function addFriendBlockReason(
  profile: PublicProfileSummary,
  myId: string | null,
  friendship: Friendship | null,
): string | null {
  if (!myId) return "Sign in to send friend requests.";
  if (profile.id === myId) return "That's you — you can't add yourself as a friend.";
  switch (requestDirection(friendship, myId)) {
    case "accepted":
      return "You're already friends.";
    case "outgoing":
      return "You already sent this person a friend request.";
    case "incoming":
      return "They already sent you a friend request — accept it from your requests below.";
    case "blocked":
      return "You can't send a friend request to this person.";
    case "declined":
      // Item 12: a declined row no longer blocks a new request —
      // sendFriendRequest revives it to pending — so there is nothing
      // to block here. (The old message, "ask them to send you a new
      // request", was wrong twice over: the new request failed too.)
      return null;
    case "none":
      return null;
  }
}

/**
 * True when a failed social call means "the backend is unreachable" —
 * the device is offline or Supabase cannot be reached — as opposed to a
 * real failure (signed out, forbidden, a missing row). Callers use this
 * to degrade to an offline state instead of a hard load error: the
 * Friends page renders its empty sections with an offline notice, never
 * a "failed to load" panel, when the backend genuinely is not there.
 * `unavailable` (Supabase not configured) counts too: with no backend
 * configured there is nothing to fail against, only nothing to load.
 */
export function isOfflineSocialError(error: SocialErrorCode): boolean {
  return error === "network" || error === "unavailable";
}

/** Plain-language message for a failed social call, for inline UI errors. */
export function describeSocialError(error: SocialErrorCode, fallback: string): string {
  switch (error) {
    case "unavailable":
      return "Social features aren't set up here yet — Supabase isn't configured on this device.";
    case "signed-out":
      return "Sign in to use friends. Your solo study still works offline.";
    case "not-found":
      return "No one matches that — double-check the username or invite code.";
    case "conflict":
      return "That name is already taken. Try another one.";
    case "forbidden":
      return "That isn't shared with you. Only friends can see each other's profiles.";
    case "network":
      return "Couldn't reach the server — check your connection and try again.";
    case "unknown":
    default:
      return fallback;
  }
}

/** "@username" for display, falling back to a short id when none is claimed. */
export function displayHandle(profile: Pick<PublicProfileSummary, "username" | "id">): string {
  if (profile.username) return `@${profile.username}`;
  // A malformed row without an id must not crash the Friends page.
  return profile.id ? `user-${profile.id.slice(0, 8)}` : "user-unknown";
}

/**
 * Stand-in profile for a friendship counterpart whose profile row did not
 * load — they have no profile row yet, or RLS hides it (a pending
 * requester is not an accepted friend yet, so the profiles SELECT policy
 * did not return them before the 5.2.1 migration). The Friends page
 * renders request rows from this instead of dropping them: without a
 * fallback, an incoming pending request rendered nothing at all — no row,
 * no Accept button — even though the request itself had loaded fine.
 */
export function fallbackProfileForId(userId: string): PublicProfileSummary {
  return {
    id: userId,
    username: null,
    display_name: "Someone",
    avatar_emoji: "👤",
    avatar_image: null,
    is_verified: false,
    // Placeholders only — `statsUnknown` tells the Friends page to hide
    // the stats line instead of rendering these zeroes as real (Item 80).
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "",
    school: "",
    statsUnknown: true,
  };
}

/**
 * Split a mixed bag of friendship rows into the three lists the Friends
 * page renders. `myId` decides which pending rows are incoming vs outgoing.
 */
export function splitFriendshipRows(
  rows: Friendship[],
  myId: string,
): { friends: Friendship[]; incoming: Friendship[]; outgoing: Friendship[] } {
  const friends: Friendship[] = [];
  const incoming: Friendship[] = [];
  const outgoing: Friendship[] = [];
  for (const row of rows) {
    if (row.status === "accepted") {
      friends.push(row);
    } else if (row.status === "pending") {
      if (row.addressee_id === myId) incoming.push(row);
      else outgoing.push(row);
    }
    // declined / blocked rows are intentionally left out of every list.
  }
  return { friends, incoming, outgoing };
}
