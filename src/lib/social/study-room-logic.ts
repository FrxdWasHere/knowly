/**
 * Live study-room pure logic (Knowly 5.2).
 *
 * Framework-free rules for co-study presence + the shared focus timer, so
 * they can be unit-tested without Supabase. Everything that touches
 * Supabase lives in `study-rooms.ts`; this module only shapes input and
 * results for display.
 *
 * Presence (schema contract): a member heartbeats `last_seen` every 60s
 * while the room page is open; a member whose `last_seen` is older than
 * 3 minutes renders as away. Rooms hold at most 30 members.
 *
 * Focus timer: the host starts a block of `focus_minutes` (5–120); the
 * remaining time is computed from `focus_started_at` on the client, so
 * every member sees the same countdown without a broadcast. When the
 * host leaves, hosting passes to the earliest-joined member who is still
 * here (Item 75 — host migration, mirroring live rooms); the room only
 * closes when the last member leaves or the host closes it.
 */

import type { StudyRoom, StudyRoomMember } from "./types";

/** Heartbeat interval while the room page is open. */
export const STUDY_HEARTBEAT_INTERVAL_MS = 60_000;
/** A member is away when their last heartbeat is older than this. */
export const STUDY_AWAY_AFTER_MS = 3 * 60_000;
/** Max members in a study room. */
export const STUDY_ROOM_MEMBER_CAP = 30;
export const STUDY_ROOM_TITLE_MAX_LENGTH = 100;
export const STUDYING_MAX_LENGTH = 200;
export const FOCUS_MINUTES_MIN = 5;
export const FOCUS_MINUTES_MAX = 120;

export type RoomInputValidation = { ok: true; value: string } | { ok: false; error: string };

/** A room title: 1–100 chars after trimming. */
export function validateStudyRoomTitle(raw: string): RoomInputValidation {
  const value = raw.trim();
  if (value.length === 0) return { ok: false, error: "Give the room a title." };
  if (value.length > STUDY_ROOM_TITLE_MAX_LENGTH) {
    return { ok: false, error: `Keep the title under ${STUDY_ROOM_TITLE_MAX_LENGTH} characters.` };
  }
  return { ok: true, value };
}

/** A focus block: a whole number of minutes from 5 to 120. */
export function validateFocusMinutes(
  raw: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < FOCUS_MINUTES_MIN || value > FOCUS_MINUTES_MAX) {
    return {
      ok: false,
      error: `Focus blocks are ${FOCUS_MINUTES_MIN}–${FOCUS_MINUTES_MAX} minutes.`,
    };
  }
  return { ok: true, value };
}

/**
 * "What are you studying" presence text: free-form, at most 200 chars.
 * Empty is allowed (renders as "Just studying").
 */
export function validateStudyingText(raw: string): RoomInputValidation {
  const value = raw.trim();
  if (value.length > STUDYING_MAX_LENGTH) {
    return { ok: false, error: `Keep it under ${STUDYING_MAX_LENGTH} characters.` };
  }
  return { ok: true, value };
}

/** True when the member's last heartbeat is older than 3 minutes. */
export function isMemberAway(lastSeen: string, nowMs: number = Date.now()): boolean {
  const seenMs = Date.parse(lastSeen);
  if (Number.isNaN(seenMs)) return true;
  return nowMs - seenMs > STUDY_AWAY_AFTER_MS;
}

/**
 * Who hosts next when the current host is gone (Item 75): the
 * earliest-joined member who is still here (heartbeat fresh), excluding
 * the host. Mirrors live rooms (`reduceRoomState`'s leave rule). Null
 * when nobody qualifies — then the room has no host to pass to and the
 * caller closes it instead.
 */
export function pickNextStudyRoomHost(
  members: StudyRoomMember[],
  hostId: string,
  nowMs: number = Date.now(),
): string | null {
  const candidates = members
    .filter((m) => m.user_id !== hostId && !isMemberAway(m.last_seen, nowMs))
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at));
  return candidates[0]?.user_id ?? null;
}

export type FocusPhase = "idle" | "focusing" | "done";

/** Which phase the shared focus timer is in, from the room row. */
export function focusPhase(room: StudyRoom, nowMs: number = Date.now()): FocusPhase {
  if (!room.focus_started_at) return "idle";
  const remaining = focusRemainingMs(room, nowMs);
  return remaining !== null && remaining > 0 ? "focusing" : "done";
}

/**
 * Milliseconds left in the shared focus block, clamped at 0. Null when
 * the host has not started a block yet.
 */
export function focusRemainingMs(room: StudyRoom, nowMs: number = Date.now()): number | null {
  if (!room.focus_started_at) return null;
  const startedMs = Date.parse(room.focus_started_at);
  if (Number.isNaN(startedMs)) return null;
  const endsMs = startedMs + room.focus_minutes * 60_000;
  return Math.max(0, endsMs - nowMs);
}

/** "24:59" style rendering of a remaining duration. */
export function formatFocusRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Open rooms, newest first. */
export function sortOpenRooms(rooms: StudyRoom[]): StudyRoom[] {
  return [...rooms].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Members for the room view: people currently here first (not away),
 * then away members, each group in join order.
 */
export function sortRoomMembers(
  members: StudyRoomMember[],
  nowMs: number = Date.now(),
): StudyRoomMember[] {
  return [...members].sort((a, b) => {
    const aAway = isMemberAway(a.last_seen, nowMs);
    const bAway = isMemberAway(b.last_seen, nowMs);
    if (aAway !== bAway) return aAway ? 1 : -1;
    return a.joined_at.localeCompare(b.joined_at);
  });
}

/** What a member row shows for "what are you studying". */
export function studyingLabel(member: StudyRoomMember): string {
  return member.studying.trim() || "Just studying";
}
