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
 * Deliberately NOT covered here: study rooms, duels, leagues, activity
 * feed, public library and group icons — those keep their existing
 * offline behaviour (graceful error/empty states) and can get the same
 * treatment later by adding more demo functions in this style.
 */
import { createId } from "../id";
import {
  getCurrentUserId,
  socialError,
  type SocialResult,
} from "./social-client";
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
import { normalizeInviteCode, validateInviteCode } from "./invite-codes";
import { validateUsername } from "./usernames";
import type {
  BulletinPost,
  ChatMessage,
  ChatThread,
  ChatThreadMember,
  ChatThreadSummary,
  Friendship,
  PublicProfileSummary,
  SocialProfile,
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
  bulletin: BulletinPost[];
  /** userId -> invite code (the demo user's included). */
  inviteCodes: Record<string, string>;
}

const DEMO_SOCIAL_KEY = "knowly.demo-social.v1";

function readStorage(): DemoSocialData | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DEMO_SOCIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSocialData;
    if (!parsed || parsed.version !== 1 || !parsed.me || !parsed.me.id) return null;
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
 * True only when a demo dataset is stored AND nobody is signed in.
 * This is the guard every social function uses: a signed-in user always
 * gets the real Supabase path, even if a stale demo blob is present.
 */
export async function isDemoSocialActive(): Promise<boolean> {
  if (!hasDemoSocial()) return false;
  return (await getCurrentUserId()) === null;
}

/** Read-modify-write the stored dataset; null when no dataset is stored. */
function updateDemoSocial(
  mutator: (data: DemoSocialData) => void,
): DemoSocialData | null {
  const data = readStorage();
  if (!data) return null;
  mutator(data);
  writeStorage(data);
  return data;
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
  return data.members.some(
    (m) => m.thread_id === threadId && m.user_id === data.me.id,
  );
}

function threadSummary(
  data: DemoSocialData,
  thread: ChatThread,
): ChatThreadSummary {
  const memberIds = data.members
    .filter((m) => m.thread_id === thread.id)
    .map((m) => m.user_id);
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

export function demoGetProfilesByIds(
  userIds: string[],
): SocialResult<SocialProfile[]> {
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

export function demoLookupByUsername(
  raw: string,
): SocialResult<PublicProfileSummary | null> {
  const validated = validateUsername(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const found =
    allProfiles(data).find((p) => p.username === validated.normalized) ?? null;
  return { ok: true, data: found };
}

export function demoLookupByInviteCode(
  raw: string,
): SocialResult<PublicProfileSummary | null> {
  const validated = validateInviteCode(raw);
  if (!validated.ok) return socialError("unknown", validated.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const code = normalizeInviteCode(raw);
  const userId = Object.entries(data.inviteCodes).find(
    ([, c]) => c === code,
  )?.[0];
  const found = userId
    ? (allProfiles(data).find((p) => p.id === userId) ?? null)
    : null;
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
export function demoUpdateMyProfile(
  patch: DemoProfilePatch,
): SocialResult<SocialProfile> {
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

export function demoSendFriendRequest(
  addresseeId: string,
): SocialResult<Friendship> {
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

export function demoAcceptFriendRequest(
  friendshipId: string,
): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row = data.friendships.find(
    (r) =>
      r.id === friendshipId &&
      r.status === "pending" &&
      r.addressee_id === data.me.id,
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

export function demoDeclineFriendRequest(
  friendshipId: string,
): SocialResult<Friendship> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const row = data.friendships.find(
    (r) =>
      r.id === friendshipId &&
      r.status === "pending" &&
      r.addressee_id === data.me.id,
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

export function demoGetFriendshipWith(
  otherUserId: string,
): SocialResult<Friendship | null> {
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
        r.status === "blocked" &&
        (r.requester_id === data.me.id || r.addressee_id === data.me.id),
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

export function demoListThreadMembers(
  threadId: string,
): SocialResult<ChatThreadMember[]> {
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
  return { ok: true, data: sortMessagesForDisplay(latest) };
}

export function demoSendMessage(
  threadId: string,
  rawBody: string,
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
  };
  updateDemoSocial((d) => {
    d.messages.push(message);
    const thread = d.threads.find((t) => t.id === threadId);
    if (thread) thread.updated_at = message.created_at;
  });
  return { ok: true, data: message };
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
    return socialError(
      "forbidden",
      "You can only message friends — send a friend request first.",
    );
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

export function demoCreateGroup(
  rawTitle: string,
  selectedIds: string[],
): SocialResult<ChatThread> {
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
  const mine = data.members.find(
    (m) => m.thread_id === threadId && m.user_id === data.me.id,
  );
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

export function demoAddGroupMember(
  threadId: string,
  userId: string,
): SocialResult<null> {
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
    d.members = d.members.filter(
      (m) => !(m.thread_id === threadId && m.user_id === d.me.id),
    );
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
export function demoRemoveGroupMember(
  threadId: string,
  userId: string,
): SocialResult<null> {
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  if (userId === data.me.id) {
    return socialError("unknown", "To leave the group yourself, use Leave group instead.");
  }
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const myRow = data.members.find(
    (m) => m.thread_id === threadId && m.user_id === data.me.id,
  );
  if (myRow?.role !== "admin") {
    return socialError("forbidden", "Only a group admin can remove members.");
  }
  const target = data.members.find(
    (m) => m.thread_id === threadId && m.user_id === userId,
  );
  if (!target) return socialError("unknown", "That person is not in this group.");
  if (target.role === "admin") {
    return socialError("forbidden", "You cannot remove another admin.");
  }
  updateDemoSocial((d) => {
    d.members = d.members.filter(
      (m) => !(m.thread_id === threadId && m.user_id === userId),
    );
  });
  return { ok: true, data: null };
}

/** Rename a group (Item 67): admin-only, 1–100 chars. */
export function demoRenameGroup(
  threadId: string,
  rawTitle: string,
): SocialResult<ChatThread> {
  const title = validateGroupTitle(rawTitle);
  if (!title.ok) return socialError("unknown", title.error);
  const data = readStorage();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const thread = data.threads.find((t) => t.id === threadId) ?? null;
  if (!thread || thread.kind !== "group" || !isThreadMember(data, threadId)) {
    return socialError("not-found", "Thread not found.");
  }
  const myRow = data.members.find(
    (m) => m.thread_id === threadId && m.user_id === data.me.id,
  );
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
  const myRow = data.members.find(
    (m) => m.thread_id === threadId && m.user_id === data.me.id,
  );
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
