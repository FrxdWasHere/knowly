/**
 * Demo social data — OFFLINE ONLY (Knowly 5.2.4, Dec 2026).
 *
 * The demo profile must never touch the network. The dev hatch (and the
 * demo login) loads a fixed set of fake friends, threads and messages
 * (built by `buildSampleSocial()` in src/lib/sample-profile.ts) into
 * localStorage through `loadDemoSocial()`; the social data-access
 * functions in profiles.ts / friendships.ts / chat.ts serve this blob
 * instead of Supabase whenever it is present AND no user is signed in.
 * A signed-in user always takes the real Supabase path — `isDemoSocialActive()`
 * checks for a session, so fake friends can never leak into a real
 * account. Nothing in this module makes a network call.
 *
 * A stored dataset is also the demo *session* (see src/lib/demo-session.ts):
 * while it is present and nobody is signed in, the app presents Alex as
 * the signed-in user — the header, landing page and friends/chat pages
 * treat the demo as a signed-in account, and signing out of the demo
 * clears the dataset. The guards below need no session concept of their
 * own; "blob present + no session" already is the demo session.
 *
 * Writes work: sending a message, accepting a request, creating a DM or
 * group all update the localStorage blob, so the demo is interactive
 * and survives reloads. Loading the demo again overwrites the blob with
 * a fresh seed; `clearDemoSocial()` removes it entirely.
 *
 * Deliberately NOT covered here: public library and group icons — those
 * keep their existing offline behaviour (graceful error/empty states).
 * Feature 139 added the rest: duels, leagues, study rooms, streak races
 * and the activity feed all serve demo seed data the same way.
 */
import { createId } from "../id";
import { brokeredPreviewStorage } from "@/integrations/supabase/previewAuthStorage";
import type { SharedResource } from "../share-content";
import { getCurrentUserId, socialError, type SocialResult } from "./social-client";
import type { FeedItem, NewActivityEvent } from "./activity";
import {
  BULLETIN_HISTORY_LIMIT,
  CHAT_HISTORY_LIMIT,
  sortMessagesForDisplay,
  sortThreadSummaries,
  validateBulletinBody,
  validateGroupMemberIds,
  validateGroupTitle,
  validateMessageBody,
} from "./chat-logic";
import { filterDeletedForMe } from "./chat-actions";
import { normalizeInviteCode, validateInviteCode } from "./invite-codes";
import { validateUsername } from "./usernames";
import { headToHeadStats } from "../social-helpers";
import { rankLeague } from "./league-logic";
import {
  buildRoomRecap,
  buildRoomRecapEvent,
  pickNextHost,
  sortOpenRooms,
} from "./study-room-logic";
import type {
  ActivityEvent,
  BulletinPost,
  ChatMessage,
  ChatMessageAttachmentMeta,
  ChatMessageForwardedFrom,
  ChatMessageKind,
  ChatMessageReaction,
  ChatReport,
  ChatThread,
  ChatThreadMember,
  ChatThreadSummary,
  Duel,
  Friendship,
  LeagueEntry,
  LeagueStanding,
  PublicProfileSummary,
  SocialProfile,
  StreakRace,
  StudyRoom,
  StudyRoomMember,
} from "./types";

/** The whole demo social dataset, as seeded by `buildSampleSocial()`. */
export interface DemoSocialData {
  version: 1;
  /** The demo user (Alex Rivera). */
  me: SocialProfile;
  /** Everyone else: friends, pending requesters, anyone addressable. */
  profiles: SocialProfile[];
  friendships: Friendship[];
  threads: ChatThread[];
  members: ChatThreadMember[];
  messages: ChatMessage[];
  /** Chat features: reactions + reports (optional so pre-feature blobs still parse). */
  reactions?: ChatMessageReaction[];
  reports?: ChatReport[];
  bulletin: BulletinPost[];
  /** userId -> invite code (the demo user's included). */
  inviteCodes: Record<string, string>;
  /** Feature 139: duels, leagues, study rooms, streak races, activity feed. */
  duels: Duel[];
  leagueEntries: LeagueEntry[];
  rooms: StudyRoom[];
  roomMembers: StudyRoomMember[];
  feed: ActivityEvent[];
  streakRaces: StreakRace[];
  /**
   * Send-to-chat shares: SharedResource blobs keyed by id, so a demo
   * chat message can open the shared content after a reload without
   * Supabase. Old blobs have none — the getters treat a missing map
   * as empty, so a stale blob never crashes the demo.
   */
  demoShares?: Record<string, SharedResource>;
}

const DEMO_SOCIAL_KEY = "knowly.demo-social.v1";

function readStorage(): DemoSocialData | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DEMO_SOCIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSocialData;
    if (!parsed || parsed.version !== 1 || !parsed.me || !parsed.me.id) return null;
    // Older blobs predate some collections; a missing array must read
    // as empty, never crash a social page on `.filter` of undefined.
    parsed.profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
    parsed.friendships = Array.isArray(parsed.friendships) ? parsed.friendships : [];
    parsed.threads = Array.isArray(parsed.threads) ? parsed.threads : [];
    parsed.members = Array.isArray(parsed.members) ? parsed.members : [];
    parsed.messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    parsed.bulletin = Array.isArray(parsed.bulletin) ? parsed.bulletin : [];
    parsed.inviteCodes =
      parsed.inviteCodes && typeof parsed.inviteCodes === "object" ? parsed.inviteCodes : {};
    parsed.duels = Array.isArray(parsed.duels) ? parsed.duels : [];
    parsed.leagueEntries = Array.isArray(parsed.leagueEntries) ? parsed.leagueEntries : [];
    parsed.rooms = Array.isArray(parsed.rooms) ? parsed.rooms : [];
    parsed.roomMembers = Array.isArray(parsed.roomMembers) ? parsed.roomMembers : [];
    parsed.feed = Array.isArray(parsed.feed) ? parsed.feed : [];
    parsed.streakRaces = Array.isArray(parsed.streakRaces) ? parsed.streakRaces : [];
    return parsed;
  } catch {
    return null;
  }
}

function writeStorage(data: DemoSocialData): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(DEMO_SOCIAL_KEY, JSON.stringify(data));
  } catch {
    // Demo only — a quota error must never break the page.
  }
}

/** Persist a fresh demo seed (the hatch calls this on demo load). */
export function loadDemoSocial(data: DemoSocialData): void {
  writeStorage(data);
}

/** Remove the demo dataset entirely. */
export function clearDemoSocial(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.removeItem(DEMO_SOCIAL_KEY);
  } catch {
    // Demo only — ignore.
  }
}

/** Sync check: is a demo dataset stored? (No session check — see below.) */
export function hasDemoSocial(): boolean {
  return readStorage() !== null;
}

/** The stored dataset, or null. */
export function getDemoSocial(): DemoSocialData | null {
  return readStorage();
}

/** The demo user's id, for pages that gate on a signed-in user. */
export function getDemoMyId(): string | null {
  return readStorage()?.me.id ?? null;
}

/**
 * Sync check for a stored Supabase session (the `sb-*-auth-token`
 * localStorage key), without touching the network. An expired stored
 * session counts as present: only Supabase can say whether it still
 * refreshes, and that check is exactly the network call the demo
 * gate exists to avoid — so its presence hands control back to the
 * real auth path.
 */
export function hasStoredAuthSession(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
        if (window.localStorage.getItem(key)) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

let brokerSessionProbe: Promise<boolean> | null = null;
/**
 * The broker probe's resolved answer, tracked separately from any
 * token written to localStorage: seeding localStorage can fail
 * (blocked/full third-party storage) while the broker session is
 * perfectly real, and the demo network gate must lift on the
 * resolved session itself, not on the local copy landing.
 */
let resolvedBrokerSession = false;
let brokerProbeGeneration = 0;

/** True once the broker probe has resolved to a live broker session. */
export function hasResolvedBrokerSession(): boolean {
  return resolvedBrokerSession;
}

/**
 * Forget the cached broker probe when the session ends (sign-out,
 * or a broker token that fails to restore). Without this the cached
 * positive outlives the session: demo re-entry would keep answering
 * "a real session exists" from cache, never re-ask the broker (now
 * holding a logout tombstone), and the demo could never become
 * active again. The generation bump stops a probe still in flight
 * at invalidation time from resurrecting the resolved flag.
 */
export function invalidateConfiguredAuthSessionProbe(): void {
  brokerProbeGeneration += 1;
  brokerSessionProbe = null;
  resolvedBrokerSession = false;
}

/**
 * Session presence through the configured auth storage, including a
 * broker-backed session in a framed preview: there the real session
 * can live in the editor broker with no local `sb-*-auth-token` key,
 * so the localStorage scan above misses it and demo data would win
 * over the real account. The configured storage's getItem retrieves
 * (and tries to seed localStorage with) that session; the resolved
 * answer is tracked separately (see above) because that seeding
 * can fail. Outside a framed preview the configured storage IS
 * localStorage, the scan already answered, and this stays
 * synchronous and network-free — ordinary demo browsing never
 * probes. The broker probe is cached until the session ends
 * (`invalidateConfiguredAuthSessionProbe`): re-asking a silent
 * broker would stall every guard.
 */
export async function hasConfiguredAuthSession(): Promise<boolean> {
  if (hasStoredAuthSession()) return true;
  if (typeof window === "undefined" || !window.location) return false;
  let storage: ReturnType<typeof brokeredPreviewStorage>;
  try {
    storage = brokeredPreviewStorage();
  } catch {
    return false;
  }
  if (!storage || storage === window.localStorage) return false;
  if (!brokerSessionProbe) {
    const generation = brokerProbeGeneration;
    brokerSessionProbe = (async () => {
      try {
        const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
        if (!url) return false;
        // Supabase's default storage key: sb-<project-ref>-auth-token.
        const ref = new URL(url).hostname.split(".")[0];
        const found = Boolean(await storage.getItem(`sb-${ref}-auth-token`));
        if (generation === brokerProbeGeneration) resolvedBrokerSession = found;
        return found;
      } catch {
        if (generation === brokerProbeGeneration) resolvedBrokerSession = false;
        return false;
      }
    })();
  }
  return brokerSessionProbe;
}

/**
 * True only when a demo dataset is stored AND nobody is signed in.
 * This is the guard every social function uses: a signed-in user always
 * gets the real Supabase path, even if a stale demo blob is present.
 *
 * With no stored session the answer is synchronous and network-free
 * (the demo must not connect to the internet — an async getSession()
 * here could trigger a token refresh). Only when a stored session
 * exists do we ask Supabase whether it is still live.
 */
export async function isDemoSocialActive(): Promise<boolean> {
  if (!hasDemoSocial()) return false;
  if (!(await hasConfiguredAuthSession())) return true;
  return (await getCurrentUserId()) === null;
}

/** Read-modify-write the stored dataset; null when no dataset is stored. */
function updateDemoSocial(mutator: (data: DemoSocialData) => void): DemoSocialData | null {
  const data = readStorage();
  if (!data) return null;
  mutator(data);
  writeStorage(data);
  return data;
}

/** Read the stored demo dataset (null when none). For chat-feature demo mirrors in other modules. */
export function readDemoSocial(): DemoSocialData | null {
  return readStorage();
}

/** Read-modify-write the stored dataset; null when no dataset is stored. For chat-feature demo mirrors. */
export function updateDemoSocialData(
  mutator: (data: DemoSocialData) => void,
): DemoSocialData | null {
  return updateDemoSocial(mutator);
}

const nowIso = () => new Date().toISOString();

/** Everyone the demo knows about, demo user first. */
function allProfiles(data: DemoSocialData): SocialProfile[] {
  return [data.me, ...data.profiles];
}

function isMyFriendship(data: DemoSocialData, row: Friendship): boolean {
  return row.requester_id === data.me.id || row.addressee_id === data.me.id;
}

function isAcceptedFriend(data: DemoSocialData, userId: string): boolean {
  return data.friendships.some(
    (row) =>
      row.status === "accepted" &&
      ((row.requester_id === data.me.id && row.addressee_id === userId) ||
        (row.addressee_id === data.me.id && row.requester_id === userId)),
  );
}

function isThreadMember(data: DemoSocialData, threadId: string): boolean {
  return data.members.some((m) => m.thread_id === threadId && m.user_id === data.me.id);
}

function threadSummary(data: DemoSocialData, thread: ChatThread): ChatThreadSummary {
  const memberIds = data.members.filter((m) => m.thread_id === thread.id).map((m) => m.user_id);
  const latest =
    data.messages
      .filter((m) => m.thread_id === thread.id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] ?? null;
  return {
    thread,
    member_ids: memberIds,
    latest_message: latest,
    last_message_at: latest?.created_at ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Profiles                                                             */
/* ------------------------------------------------------------------ */

export function demoGetMyProfile(): SocialResult<SocialProfile | null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return { ok: true, data: data.me };
}

export function demoGetProfilesByIds(userIds: string[]): SocialResult<SocialProfile[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const byId = new Map(allProfiles(data).map((p) => [p.id, p]));
  return {
    ok: true,
    data: userIds.flatMap((id) => {
      const found = byId.get(id);
      return found ? [found] : [];
    }),
  };
}

export function demoLookupByUsername(raw: string): SocialResult<PublicProfileSummary | null> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const found = allProfiles(data).find((p) => p.username === validated.normalized) ?? null;
  return { ok: true, data: found };
}

export function demoLookupByInviteCode(raw: string): SocialResult<PublicProfileSummary | null> {
  const validated = validateInviteCode(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const code = normalizeInviteCode(raw);
  const userId = Object.entries(data.inviteCodes).find(([, c]) => c === code)?.[0];
  const found = userId ? (allProfiles(data).find((p) => p.id === userId) ?? null) : null;
  return { ok: true, data: found };
}

export function demoEnsureInviteCode(generate: () => string): SocialResult<string> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const existing = data.inviteCodes[data.me.id];
  if (existing) return { ok: true, data: existing };
  const code = generate();
  updateDemoSocial((d) => {
    d.inviteCodes[d.me.id] = code;
  });
  return { ok: true, data: code };
}

export function demoEnsureMyProfileRow(): SocialResult<SocialProfile | null> {
  return demoGetMyProfile();
}

/** Fields the demo profile page may edit on the demo user's own profile. */
export interface DemoProfilePatch {
  display_name?: string;
  avatar_emoji?: string;
  avatar_image?: string | null;
  grade_level?: string;
  school?: string;
  bio?: string | null;
  banner?: string | null;
  theme_color?: string | null;
  avatar_frame?: string | null;
  nameplate?: string | null;
  profile_effect?: string | null;
}

/**
 * Patch the demo user's own profile in the stored dataset (what the
 * social-profile page saves in a demo session, instead of the Supabase
 * upsert). XP/streaks and verification are seed data and never edited
 * here — only the fields the profile page actually edits.
 */
export function demoUpdateMyProfile(patch: DemoProfilePatch): SocialResult<SocialProfile> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const updated = updateDemoSocial((d) => {
    Object.assign(d.me, patch, { updated_at: nowIso() });
  });
  if (!updated) return socialError("unavailable", "No demo data loaded.");
  return { ok: true, data: updated.me };
}

export function demoClaimUsername(raw: string): SocialResult<SocialProfile> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const taken = allProfiles(data).some(
    (p) => p.id !== data.me.id && p.username === validated.normalized,
  );
  if (taken) return socialError("conflict", "That username is already taken.");
  const updated = updateDemoSocial((d) => {
    d.me.username = validated.normalized;
    d.me.updated_at = nowIso();
  });
  if (!updated) return socialError("unavailable", "No demo data loaded.");
  return { ok: true, data: updated.me };
}

/* ------------------------------------------------------------------ */
/* Friendships                                                          */
/* ------------------------------------------------------------------ */

export function demoListFriends(): SocialResult<Friendship[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: data.friendships
      .filter((row) => row.status === "accepted" && isMyFriendship(data, row))
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)),
  };
}

export function demoGetFriendIds(): SocialResult<string[]> {
  const friends = demoListFriends();
  if (!friends.ok) return friends;
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: friends.data.map((row) =>
      row.requester_id === data.me.id ? row.addressee_id : row.requester_id,
    ),
  };
}

export function demoListIncomingRequests(): SocialResult<Friendship[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: data.friendships
      .filter((row) => row.status === "pending" && row.addressee_id === data.me.id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
  };
}

export function demoListOutgoingRequests(): SocialResult<Friendship[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: data.friendships
      .filter((row) => row.status === "pending" && row.requester_id === data.me.id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
  };
}

export function demoSendFriendRequest(addresseeId: string): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (addresseeId === data.me.id) {
    return socialError("unknown", "You cannot add yourself as a friend.");
  }
  if (!allProfiles(data).some((p) => p.id === addresseeId)) {
    return socialError("not-found", "No one with that id in the demo.");
  }
  const existing = data.friendships.find(
    (row) =>
      (row.requester_id === data.me.id && row.addressee_id === addresseeId) ||
      (row.requester_id === addresseeId && row.addressee_id === data.me.id),
  );
  if (existing) {
    // Item 12: a declined request is not a permanent ban — revive it
    // to pending instead of failing on the pair slot.
    if (existing.status === "declined") {
      updateDemoSocial((d) => {
        const target = d.friendships.find((r) => r.id === existing.id);
        if (target) {
          target.status = "pending";
          target.updated_at = nowIso();
        }
      });
      return { ok: true, data: { ...existing, status: "pending", updated_at: nowIso() } };
    }
    return socialError("conflict", "A friend request between you already exists.");
  }
  const row: Friendship = {
    id: createId("fr"),
    requester_id: data.me.id,
    addressee_id: addresseeId,
    status: "pending",
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  updateDemoSocial((d) => {
    d.friendships.push(row);
  });
  return { ok: true, data: row };
}

export function demoAcceptFriendRequest(friendshipId: string): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row = data.friendships.find(
    (r) => r.id === friendshipId && r.status === "pending" && r.addressee_id === data.me.id,
  );
  if (!row) return socialError("not-found", "Could not accept the friend request.");
  updateDemoSocial((d) => {
    const target = d.friendships.find((r) => r.id === friendshipId);
    if (target) {
      target.status = "accepted";
      target.updated_at = nowIso();
    }
  });
  return { ok: true, data: { ...row, status: "accepted", updated_at: nowIso() } };
}

export function demoDeclineFriendRequest(friendshipId: string): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row = data.friendships.find(
    (r) => r.id === friendshipId && r.status === "pending" && r.addressee_id === data.me.id,
  );
  if (!row) return socialError("not-found", "Could not decline the friend request.");
  updateDemoSocial((d) => {
    const target = d.friendships.find((r) => r.id === friendshipId);
    if (target) {
      target.status = "declined";
      target.updated_at = nowIso();
    }
  });
  return { ok: true, data: { ...row, status: "declined", updated_at: nowIso() } };
}

export function demoRemoveFriendship(friendshipId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  updateDemoSocial((d) => {
    d.friendships = d.friendships.filter((r) => r.id !== friendshipId);
  });
  return { ok: true, data: null };
}

export function demoGetFriendshipWith(otherUserId: string): SocialResult<Friendship | null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row =
    data.friendships.find(
      (r) =>
        (r.requester_id === data.me.id && r.addressee_id === otherUserId) ||
        (r.requester_id === otherUserId && r.addressee_id === data.me.id),
    ) ?? null;
  return { ok: true, data: row };
}

export function demoAreFriends(otherUserId: string): SocialResult<boolean> {
  const row = demoGetFriendshipWith(otherUserId);
  if (!row.ok) return row;
  return { ok: true, data: row.data?.status === "accepted" };
}

export function demoBlockUser(otherUserId: string): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (otherUserId === data.me.id) {
    return socialError("unknown", "You cannot block yourself.");
  }
  const existing = data.friendships.find(
    (r) =>
      (r.requester_id === data.me.id && r.addressee_id === otherUserId) ||
      (r.requester_id === otherUserId && r.addressee_id === data.me.id),
  );
  if (existing) {
    updateDemoSocial((d) => {
      const target = d.friendships.find((r) => r.id === existing.id);
      if (target) {
        target.status = "blocked";
        target.updated_at = nowIso();
      }
    });
    return {
      ok: true,
      data: { ...existing, status: "blocked", updated_at: nowIso() },
    };
  }
  const row: Friendship = {
    id: createId("fr"),
    requester_id: data.me.id,
    addressee_id: otherUserId,
    status: "blocked",
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  updateDemoSocial((d) => {
    d.friendships.push(row);
  });
  return { ok: true, data: row };
}

/** Blocked rows I am part of (Item 61) — the Friends page's Blocked section. */
export function demoListBlocked(): SocialResult<Friendship[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: data.friendships.filter(
      (r) =>
        r.status === "blocked" && (r.requester_id === data.me.id || r.addressee_id === data.me.id),
    ),
  };
}

/**
 * Unblock someone (Item 61): delete the blocked row, exactly like the
 * live `unblockUser` (which reuses the remove-friendship delete). A
 * no-op error when the pair is not blocked — unblocking a friend or a
 * stranger is meaningless.
 */
export function demoUnblockUser(otherUserId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const existing = data.friendships.find(
    (r) =>
      (r.requester_id === data.me.id && r.addressee_id === otherUserId) ||
      (r.requester_id === otherUserId && r.addressee_id === data.me.id),
  );
  if (!existing || existing.status !== "blocked") {
    return socialError("unknown", "That person is not blocked.");
  }
  updateDemoSocial((d) => {
    d.friendships = d.friendships.filter((r) => r.id !== existing.id);
  });
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* Chat threads + messages + bulletin                                   */
/* ------------------------------------------------------------------ */

export function demoListThreads(): SocialResult<ChatThreadSummary[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const myThreadIds = new Set(
    data.members.filter((m) => m.user_id === data.me.id).map((m) => m.thread_id),
  );
  const summaries = data.threads
    .filter((t) => myThreadIds.has(t.id))
    .map((t) => threadSummary(data, t));
  return { ok: true, data: sortThreadSummaries(summaries) };
}

export function demoGetThread(threadId: string): SocialResult<ChatThread> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  return { ok: true, data: thread };
}

export function demoListThreadMembers(threadId: string): SocialResult<ChatThreadMember[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (!isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  return {
    ok: true,
    data: data.members
      .filter((m) => m.thread_id === threadId)
      .sort((a, b) => (a.joined_at < b.joined_at ? -1 : 1)),
  };
}

export function demoGetThreadMessages(
  threadId: string,
  before?: string,
): SocialResult<ChatMessage[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (!isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const latest = data.messages
    .filter((m) => m.thread_id === threadId)
    .filter((m) => !before || m.created_at < before)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, CHAT_HISTORY_LIMIT);
  return { ok: true, data: filterDeletedForMe(sortMessagesForDisplay(latest), data.me.id) };
}

export interface DemoSendMessageOptions {
  replyToMessageId?: string;
  kind?: ChatMessageKind;
  attachmentUrl?: string;
  attachmentMeta?: ChatMessageAttachmentMeta;
  forwardedFrom?: ChatMessageForwardedFrom;
}

export function demoSendMessage(
  threadId: string,
  rawBody: string,
  options?: DemoSendMessageOptions,
): SocialResult<ChatMessage> {
  const validated = validateMessageBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (!isThreadMember(data, threadId)) {
    return socialError("forbidden", "You are not a member of this thread.");
  }
  const message: ChatMessage = {
    id: createId("msg"),
    thread_id: threadId,
    sender_id: data.me.id,
    body: validated.body,
    created_at: nowIso(),
    ...(options?.replyToMessageId ? { reply_to_message_id: options.replyToMessageId } : {}),
    ...(options?.kind && options.kind !== "text" ? { kind: options.kind } : {}),
    ...(options?.attachmentUrl ? { attachment_url: options.attachmentUrl } : {}),
    ...(options?.attachmentMeta ? { attachment_meta: options.attachmentMeta } : {}),
    ...(options?.forwardedFrom ? { forwarded_from: options.forwardedFrom } : {}),
  };
  updateDemoSocial((d) => {
    d.messages.push(message);
    const thread = d.threads.find((t) => t.id === threadId);
    if (thread) thread.updated_at = message.created_at;
  });
  return { ok: true, data: message };
}

/* ------------------------------------------------------------------ */
/* Send-to-chat demo shares                                             */
/* ------------------------------------------------------------------ */

/**
 * Store a shared resource in the demo blob so a demo chat message can
 * open it later — even after a reload — without Supabase. Returns the
 * fresh id the message body references as `knowly-share:demo:<id>`.
 * Returns "" when no demo dataset is stored (nothing to store into);
 * callers only reach here while demo-social is active, so that case
 * means the blob was cleared mid-flow.
 */
export function demoSaveShare(resource: SharedResource): string {
  const data = readStorage();
  if (!data) return "";
  const id = createId("share");
  updateDemoSocial((d) => {
    d.demoShares = { ...(d.demoShares ?? {}), [id]: resource };
  });
  return id;
}

/** Read a stored demo share back by id (null when unknown / no dataset). */
export function demoGetShare(id: string): SharedResource | null {
  const data = readStorage();
  if (!data) return null;
  return data.demoShares?.[id] ?? null;
}

export function demoDeleteMessage(messageId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const message = data.messages.find((m) => m.id === messageId) ?? null;
  if (!message) return socialError("not-found", "Message not found.");
  if (message.sender_id !== data.me.id) {
    return socialError("forbidden", "You can only delete your own messages.");
  }
  updateDemoSocial((d) => {
    d.messages = d.messages.filter((m) => m.id !== messageId);
  });
  return { ok: true, data: null };
}

export function demoCreateDM(friendId: string): SocialResult<ChatThread> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (friendId === data.me.id) {
    return socialError("unknown", "You cannot message yourself.");
  }
  if (!isAcceptedFriend(data, friendId)) {
    return socialError("forbidden", "You can only message friends — send a friend request first.");
  }
  const existing = data.threads.find(
    (t) =>
      t.kind === "dm" &&
      data.members.some((m) => m.thread_id === t.id && m.user_id === data.me.id) &&
      data.members.some((m) => m.thread_id === t.id && m.user_id === friendId),
  );
  if (existing) return { ok: true, data: existing };
  const now = nowIso();
  const thread: ChatThread = {
    id: createId("thread"),
    kind: "dm",
    title: null,
    created_by: data.me.id,
    created_at: now,
    updated_at: now,
  };
  updateDemoSocial((d) => {
    d.threads.push(thread);
    d.members.push(
      { thread_id: thread.id, user_id: d.me.id, role: "member", joined_at: now },
      { thread_id: thread.id, user_id: friendId, role: "member", joined_at: now },
    );
  });
  return { ok: true, data: thread };
}

export function demoCreateGroup(rawTitle: string, selectedIds: string[]): SocialResult<ChatThread> {
  const title = validateGroupTitle(rawTitle);
  if (!title.ok) return socialError("unknown", title.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const members = validateGroupMemberIds(selectedIds, data.me.id);
  if (!members.ok) return socialError("unknown", members.error);
  if (!members.memberIds.every((id) => isAcceptedFriend(data, id))) {
    return socialError("forbidden", "Groups can only include your friends.");
  }
  const now = nowIso();
  const thread: ChatThread = {
    id: createId("thread"),
    kind: "group",
    title: title.body,
    created_by: data.me.id,
    created_at: now,
    updated_at: now,
  };
  updateDemoSocial((d) => {
    d.threads.push(thread);
    d.members.push(
      { thread_id: thread.id, user_id: d.me.id, role: "admin", joined_at: now },
      ...members.memberIds.map((id) => ({
        thread_id: thread.id,
        user_id: id,
        role: "member" as const,
        joined_at: now,
      })),
    );
  });
  return { ok: true, data: thread };
}

/**
 * Demo group-icon change (Item 74): the demo has no Supabase session, so
 * the real RPC would only fail with "Sign in". Store the icon URL in the
 * demo blob instead, admin-only like the RPC, and return the thread.
 */
export function demoSetGroupIcon(
  threadId: string,
  iconImage: string | null,
): SocialResult<ChatThread> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread) return socialError("not-found", "Thread not found.");
  if (thread.kind !== "group") {
    return socialError("unknown", "That is not a group chat.");
  }
  const mine = data.members.find((m) => m.thread_id === threadId && m.user_id === data.me.id);
  if (!mine || mine.role !== "admin") {
    return socialError("forbidden", "Only a group admin can change the group icon.");
  }
  const updated = updateDemoSocial((d) => {
    const row = d.threads.find((t) => t.id === threadId);
    if (row) {
      row.icon_image = iconImage;
      row.updated_at = nowIso();
    }
  });
  if (!updated) return socialError("unavailable", "No demo data loaded.");
  const row = updated.threads.find((t) => t.id === threadId) ?? thread;
  return { ok: true, data: row };
}

export function demoAddGroupMember(threadId: string, userId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (userId === data.me.id) {
    return socialError("unknown", "You are already in this group.");
  }
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  if (!isAcceptedFriend(data, userId)) {
    return socialError("forbidden", "You can only add your friends to a group.");
  }
  const members = data.members.filter((m) => m.thread_id === threadId);
  if (members.some((m) => m.user_id === userId)) return { ok: true, data: null };
  if (members.length >= 20) {
    return socialError("conflict", "This group is full (20 people).");
  }
  updateDemoSocial((d) => {
    d.members.push({
      thread_id: threadId,
      user_id: userId,
      role: "member",
      joined_at: nowIso(),
    });
  });
  return { ok: true, data: null };
}

/** Leave a group (Item 67): last member out deletes the thread. */
export function demoLeaveThread(threadId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const members = data.members.filter((m) => m.thread_id === threadId);
  const myRow = members.find((m) => m.user_id === data.me.id);
  updateDemoSocial((d) => {
    if (members.length <= 1) {
      // Last member out: the thread, its members and its messages go.
      d.threads = d.threads.filter((t) => t.id !== threadId);
      d.members = d.members.filter((m) => m.thread_id !== threadId);
      d.messages = d.messages.filter((m) => m.thread_id !== threadId);
      return;
    }
    d.members = d.members.filter((m) => !(m.thread_id === threadId && m.user_id === d.me.id));
    // An admin leaving hands admin to the earliest-joined member left.
    if (myRow?.role === "admin") {
      const next = d.members
        .filter((m) => m.thread_id === threadId)
        .sort((a, b) => a.joined_at.localeCompare(b.joined_at))[0];
      if (next) next.role = "admin";
    }
  });
  return { ok: true, data: null };
}

/** Remove a member from a group (Item 67): admin-only, never yourself. */
export function demoRemoveGroupMember(threadId: string, userId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (userId === data.me.id) {
    return socialError("unknown", "To leave the group yourself, use Leave group instead.");
  }
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const myRow = data.members.find((m) => m.thread_id === threadId && m.user_id === data.me.id);
  if (myRow?.role !== "admin") {
    return socialError("forbidden", "Only a group admin can remove members.");
  }
  const target = data.members.find((m) => m.thread_id === threadId && m.user_id === userId);
  if (!target) return socialError("unknown", "That person is not in this group.");
  if (target.role === "admin") {
    return socialError("forbidden", "You cannot remove another admin.");
  }
  updateDemoSocial((d) => {
    d.members = d.members.filter((m) => !(m.thread_id === threadId && m.user_id === userId));
  });
  return { ok: true, data: null };
}

/** Rename a group (Item 67): admin-only, 1–100 chars. */
export function demoRenameGroup(threadId: string, rawTitle: string): SocialResult<ChatThread> {
  const title = validateGroupTitle(rawTitle);
  if (!title.ok) return socialError("unknown", title.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const myRow = data.members.find((m) => m.thread_id === threadId && m.user_id === data.me.id);
  if (myRow?.role !== "admin") {
    return socialError("forbidden", "Only a group admin can rename the group.");
  }
  updateDemoSocial((d) => {
    const target = d.threads.find((t) => t.id === threadId);
    if (target) {
      target.title = title.body;
      target.updated_at = nowIso();
    }
  });
  return { ok: true, data: { ...thread, title: title.body, updated_at: nowIso() } };
}

/** Delete a group outright (Item 67): admin-only, members + messages go too. */
export function demoDeleteGroupThread(threadId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const myRow = data.members.find((m) => m.thread_id === threadId && m.user_id === data.me.id);
  if (myRow?.role !== "admin") {
    return socialError("forbidden", "Only a group admin can delete the group.");
  }
  updateDemoSocial((d) => {
    d.threads = d.threads.filter((t) => t.id !== threadId);
    d.members = d.members.filter((m) => m.thread_id !== threadId);
    d.messages = d.messages.filter((m) => m.thread_id !== threadId);
  });
  return { ok: true, data: null };
}

export function demoListBulletin(): SocialResult<BulletinPost[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: [...data.bulletin]
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, BULLETIN_HISTORY_LIMIT),
  };
}

export function demoPostBulletin(rawBody: string): SocialResult<BulletinPost> {
  const validated = validateBulletinBody(rawBody);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const now = nowIso();
  const post: BulletinPost = {
    id: createId("bul"),
    author_id: data.me.id,
    body: validated.body,
    created_at: now,
    updated_at: now,
  };
  updateDemoSocial((d) => {
    d.bulletin.unshift(post);
  });
  return { ok: true, data: post };
}

export function demoDeleteBulletinPost(postId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const post = data.bulletin.find((p) => p.id === postId) ?? null;
  if (!post) return socialError("not-found", "Post not found.");
  if (post.author_id !== data.me.id) {
    return socialError("forbidden", "You can only delete your own posts.");
  }
  updateDemoSocial((d) => {
    d.bulletin = d.bulletin.filter((p) => p.id !== postId);
  });
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* Duels, leagues, study rooms, streak races, activity feed (139)      */
/* ------------------------------------------------------------------ */

/**
 * Feature 139: the signed-out demo shows the whole social surface, not
 * just friends and chat. These read from the same localStorage blob;
 * writes that need an account (challenge, submit, create room) stay
 * unavailable in the demo — the data-access layer says so plainly
 * instead of showing a "Sign in" panel where a demo should be.
 *
 * Old blobs (stored before feature 139) have no new arrays; every
 * getter below treats a missing array as empty, so a stale blob never
 * crashes the demo — reloading the demo overwrites it with a full seed.
 */

function demoDuels(data: DemoSocialData): Duel[] {
  return data.duels ?? [];
}

function demoFeed(data: DemoSocialData): ActivityEvent[] {
  return data.feed ?? [];
}

function demoRooms(data: DemoSocialData): StudyRoom[] {
  return data.rooms ?? [];
}

function demoRoomMembers(data: DemoSocialData): StudyRoomMember[] {
  return data.roomMembers ?? [];
}

function demoLeagueEntries(data: DemoSocialData): LeagueEntry[] {
  return data.leagueEntries ?? [];
}

function demoRaces(data: DemoSocialData): StreakRace[] {
  return data.streakRaces ?? [];
}

function isMyDuel(data: DemoSocialData, duel: Duel): boolean {
  return duel.challenger_id === data.me.id || duel.challenged_id === data.me.id;
}

export function demoListMyDuels(status?: Duel["status"]): SocialResult<Duel[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const duels = demoDuels(data)
    .filter((duel) => isMyDuel(data, duel) && (!status || duel.status === status))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { ok: true, data: duels };
}

export function demoGetDuel(duelId: string): SocialResult<Duel> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const duel = demoDuels(data).find((d) => d.id === duelId && isMyDuel(data, d)) ?? null;
  if (!duel) return socialError("not-found", "Duel not found.");
  return { ok: true, data: duel };
}

export function demoGetHeadToHead(
  friendId: string,
): SocialResult<{ wins: number; losses: number; draws: number; total: number }> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const stats = headToHeadStats(demoDuels(data), data.me.id, friendId);
  return {
    ok: true,
    data: { wins: stats.wins, losses: stats.losses, draws: stats.draws, total: stats.total },
  };
}

export function demoGetMyWeeklyEntry(weekStart: string): SocialResult<LeagueEntry | null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const entry =
    demoLeagueEntries(data).find(
      (row) => row.user_id === data.me.id && row.week_start === weekStart,
    ) ?? null;
  return { ok: true, data: entry };
}

export interface DemoLeagueStanding extends LeagueStanding {
  display_name: string;
  avatar_emoji: string;
  avatar_image: string | null;
  is_verified: boolean;
  is_me: boolean;
}

/** Friends-only standings for a week, from the demo seed. */
export function demoGetLeagueStandings(weekStart: string): SocialResult<DemoLeagueStanding[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const friends = demoListFriends();
  const friendIds = new Set(
    friends.ok
      ? friends.data.map((row) =>
          row.requester_id === data.me.id ? row.addressee_id : row.requester_id,
        )
      : [],
  );
  const userIds = new Set([data.me.id, ...friendIds]);
  const rows = demoLeagueEntries(data).filter(
    (row) => row.week_start === weekStart && userIds.has(row.user_id),
  );
  const byId = new Map(allProfiles(data).map((p) => [p.id, p]));
  const ranked = rankLeague(
    rows.map((row) => ({
      user_id: row.user_id,
      xp: row.xp,
      display_name: byId.get(row.user_id)?.display_name ?? row.user_id,
    })),
  );
  return {
    ok: true,
    data: ranked.map((standing) => ({
      ...standing,
      display_name: byId.get(standing.user_id)?.display_name ?? "Unknown",
      avatar_emoji: byId.get(standing.user_id)?.avatar_emoji ?? "🙂",
      avatar_image: byId.get(standing.user_id)?.avatar_image ?? null,
      is_verified: byId.get(standing.user_id)?.is_verified ?? false,
      is_me: standing.user_id === data.me.id,
    })),
  };
}

export function demoGetFriendsFeed(limit = 50, before?: string): SocialResult<FeedItem[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const friends = demoListFriends();
  const friendIds = new Set(
    friends.ok
      ? friends.data.map((row) =>
          row.requester_id === data.me.id ? row.addressee_id : row.requester_id,
        )
      : [],
  );
  const userIds = new Set([data.me.id, ...friendIds]);
  const events = demoFeed(data)
    .filter((event) => userIds.has(event.user_id) && (!before || event.created_at < before))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
  const byId = new Map(allProfiles(data).map((p) => [p.id, p]));
  return {
    ok: true,
    data: events.map((event) => ({
      event,
      display_name: byId.get(event.user_id)?.display_name ?? "Unknown",
      avatar_emoji: byId.get(event.user_id)?.avatar_emoji ?? "🙂",
      avatar_image: byId.get(event.user_id)?.avatar_image ?? null,
      is_verified: byId.get(event.user_id)?.is_verified ?? false,
      is_me: event.user_id === data.me.id,
    })),
  };
}

/** Append a feed event to the demo blob (room recaps, season ends). */
export function demoLogActivityEvent(event: NewActivityEvent): SocialResult<ActivityEvent> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row: ActivityEvent = {
    id: createId("act"),
    user_id: data.me.id,
    action_type: event.action_type,
    deck_title: event.deck_title ?? null,
    deck_snapshot_id: event.deck_snapshot_id ?? null,
    duel_id: event.duel_id ?? null,
    result_ref: event.result_ref ?? null,
    score: event.score ?? null,
    percentage: event.percentage ?? null,
    xp_earned: event.xp_earned ?? null,
    created_at: nowIso(),
  };
  updateDemoSocial((d) => {
    d.feed = [...(d.feed ?? []), row];
  });
  return { ok: true, data: row };
}

export function demoDeleteActivityEvent(eventId: string): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const event = demoFeed(data).find((e) => e.id === eventId) ?? null;
  if (!event) return socialError("not-found", "Event not found.");
  if (event.user_id !== data.me.id) {
    return socialError("forbidden", "You can only delete your own entries.");
  }
  updateDemoSocial((d) => {
    d.feed = (d.feed ?? []).filter((e) => e.id !== eventId);
  });
  return { ok: true, data: null };
}

export function demoListOpenRooms(): SocialResult<StudyRoom[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: sortOpenRooms(demoRooms(data).filter((room) => room.status === "open")),
  };
}

export function demoGetStudyRoom(roomId: string): SocialResult<StudyRoom> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const room = demoRooms(data).find((r) => r.id === roomId) ?? null;
  if (!room) return socialError("not-found", "Room not found.");
  return { ok: true, data: room };
}

export function demoListStudyRoomMembers(roomId: string): SocialResult<StudyRoomMember[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (!demoRooms(data).some((r) => r.id === roomId)) {
    return socialError("not-found", "Room not found.");
  }
  return {
    ok: true,
    data: demoRoomMembers(data)
      .filter((m) => m.room_id === roomId)
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
  };
}

export function demoListMyStudyRooms(): SocialResult<
  { room: StudyRoom; member: StudyRoomMember }[]
> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const mine = demoRoomMembers(data).filter((m) => m.user_id === data.me.id);
  const byId = new Map(
    demoRooms(data)
      .filter((room) => room.status === "open")
      .map((room) => [room.id, room]),
  );
  const joined = mine
    .map((member) => {
      const room = byId.get(member.room_id);
      return room ? { room, member } : null;
    })
    .filter((x): x is { room: StudyRoom; member: StudyRoomMember } => x !== null);
  joined.sort((a, b) => b.room.created_at.localeCompare(a.room.created_at));
  return { ok: true, data: joined };
}

/** Demo host starts (or restarts) the shared focus block. */
export function demoStartFocus(roomId: string): SocialResult<StudyRoom> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const room = demoRooms(data).find((r) => r.id === roomId) ?? null;
  if (!room) return socialError("not-found", "Room not found.");
  if (room.host_id !== data.me.id) {
    return socialError("forbidden", "Only the host can start the focus timer.");
  }
  if (room.status !== "open") return socialError("conflict", "That room is closed.");
  const updated = updateDemoSocial((d) => {
    const target = (d.rooms ?? []).find((r) => r.id === roomId);
    if (target) target.focus_started_at = nowIso();
  });
  if (!updated) return socialError("unavailable", "No demo data loaded.");
  return {
    ok: true,
    data: { ...room, focus_started_at: nowIso() },
  };
}

/**
 * Demo host closes the room — posts the same recap (feature 140) to
 * the demo feed, so the demo shows the whole loop.
 */
export function demoCloseStudyRoom(roomId: string): SocialResult<StudyRoom> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const room = demoRooms(data).find((r) => r.id === roomId) ?? null;
  if (!room) return socialError("not-found", "Room not found.");
  if (room.host_id !== data.me.id) {
    return socialError("forbidden", "Only the host can close the room.");
  }
  const members = demoRoomMembers(data).filter((m) => m.room_id === roomId);
  const recapEvent = buildRoomRecapEvent(buildRoomRecap(room, members));
  const updated = updateDemoSocial((d) => {
    const target = (d.rooms ?? []).find((r) => r.id === roomId);
    if (target) target.status = "closed";
    d.feed = [
      ...(d.feed ?? []),
      {
        id: createId("act"),
        user_id: d.me.id,
        action_type: recapEvent.action_type,
        deck_title: recapEvent.deck_title ?? null,
        deck_snapshot_id: null,
        duel_id: null,
        result_ref: null,
        score: recapEvent.score ?? null,
        percentage: null,
        xp_earned: null,
        created_at: nowIso(),
      },
    ];
  });
  if (!updated) return socialError("unavailable", "No demo data loaded.");
  return { ok: true, data: { ...room, status: "closed" } };
}

/**
 * Demo leave: drops my member row; a host leaving hands over to the
 * longest-present member (feature 140), and the last member out closes
 * the room with a recap.
 */
export function demoLeaveStudyRoom(roomId: string): SocialResult<StudyRoom> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const room = demoRooms(data).find((r) => r.id === roomId) ?? null;
  if (!room) return socialError("not-found", "Room not found.");
  if (room.status !== "open") return { ok: true, data: room };
  const remaining = demoRoomMembers(data).filter(
    (m) => m.room_id === roomId && m.user_id !== data.me.id,
  );
  let nextRoom: StudyRoom = room;
  if (room.host_id === data.me.id) {
    const nextHost = pickNextHost(remaining, data.me.id);
    if (!nextHost) {
      return demoCloseStudyRoom(roomId);
    }
    nextRoom = { ...room, host_id: nextHost.user_id };
  }
  updateDemoSocial((d) => {
    d.roomMembers = (d.roomMembers ?? []).filter(
      (m) => !(m.room_id === roomId && m.user_id === d.me.id),
    );
    const target = (d.rooms ?? []).find((r) => r.id === roomId);
    if (target) target.host_id = nextRoom.host_id;
  });
  return { ok: true, data: nextRoom };
}

export function demoListMyStreakRaces(status?: StreakRace["status"]): SocialResult<StreakRace[]> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const races = demoRaces(data)
    .filter(
      (race) =>
        (race.player_a_id === data.me.id || race.player_b_id === data.me.id) &&
        (!status || race.status === status),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { ok: true, data: races };
}

export function demoGetStreakRace(raceId: string): SocialResult<StreakRace> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const race =
    demoRaces(data).find(
      (r) => r.id === raceId && (r.player_a_id === data.me.id || r.player_b_id === data.me.id),
    ) ?? null;
  if (!race) return socialError("not-found", "Streak race not found.");
  return { ok: true, data: race };
}
