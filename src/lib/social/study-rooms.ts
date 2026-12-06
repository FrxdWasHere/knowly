/**
 * Live study-room data access (Knowly 5.2, co-study presence + shared
 * focus timer).
 *
 * A room is a place to sit and study together — not a quiz, a *room*.
 * Anyone signed in can browse open rooms and join by code or from the
 * list; the RPC `join_study_room_by_code` is the join path (idempotent
 * re-join) and carries the null guard the 5.1 live-room RPC lacks
 * (`auth.uid() IS NULL OR p_user_id <> auth.uid()` raises).
 *
 * Host migration (Item 75): when the host leaves cleanly, hosting
 * passes to the earliest-joined remaining member instead of closing the
 * room (mirroring live rooms); the room only closes when the last member
 * leaves or the host closes it. When the host's tab crashes, the host's
 * heartbeat goes stale and the longest-present member can claim hosting
 * via `claimStudyRoomHost`. The shared focus timer is a single
 * `focus_started_at` timestamp the host sets; every member computes the
 * same remaining time from it, so no broadcast is needed. (Feature 140:
 * focus blocks now run in Pomodoro-style cycles, and the leaving rule is
 * the handover above — see `leaveStudyRoom`.)
 * Realtime follows the live-room pattern in `rooms.ts`: one channel per
 * room (`study-room:<id>`) carrying postgres_changes for the room +
 * members rows, plus presence for who has the room page open; the caller
 * owns subscribe/unsubscribe. Heartbeat: `last_seen` every 60s while the
 * room page is open; members older than 3 minutes render as away.
 * Realtime follows the live-room pattern in `rooms.ts`: one channel per
 * room (`study-room:<id>`) carrying postgres_changes for the room +
 * members rows, plus presence for who has the room page open; the caller
 * owns subscribe/unsubscribe. Heartbeat: `last_seen` every 60s while the
 * room page is open; members older than 3 minutes render as away.
 *
 * Every function returns `SocialResult<T>` and never throws (see
 * `social-client.ts`). Pure validation / timer math lives in
 * `study-room-logic.ts`.
 *
 * NOTE: function names are prefixed `Study` because `rooms.ts` already
 * exports `createRoom` / `joinRoomByCode` / `leaveRoom` for live quiz
 * rooms and the barrel `index.ts` re-exports both modules.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { generateInviteCode } from "./invite-codes";
import {
import {
  buildRoomRecap,
  buildRoomRecapEvent,
  isMemberAway,
  pickNextHost,
  pickNextStudyRoomHost,
  sortOpenRooms,
  validateFocusMinutes,
  validateStudyRoomTitle,
  validateStudyingText,
} from "./study-room-logic";
  sortOpenRooms,
  validateFocusMinutes,
  validateStudyRoomTitle,
  validateStudyingText,
} from "./study-room-logic";
import { logActivityEvent } from "./activity";
import {
  demoCloseStudyRoom,
  demoGetStudyRoom,
  demoLeaveStudyRoom,
  demoListMyStudyRooms,
  demoListOpenRooms,
  demoListStudyRoomMembers,
  demoStartFocus,
  isDemoSocialActive,
} from "./demo-social";
import type { StudyRoom, StudyRoomMember } from "./types";

/** Open rooms, newest first (RLS: any signed-in user can browse). */
export async function listOpenRooms(): Promise<SocialResult<StudyRoom[]>> {
  // Feature 139: the signed-out demo serves its seeded rooms.
  if (await isDemoSocialActive()) return demoListOpenRooms();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("study_rooms")
    .select("*")
    .eq("status", "open")
    .order("created_at", { ascending: false });
  if (result.error) return wrapQuery(result) as SocialResult<StudyRoom[]>;
  return { ok: true, data: sortOpenRooms((result.data ?? []) as StudyRoom[]) };
}

/** One room by id (RLS: any signed-in user can read an open room). */
export async function getStudyRoom(roomId: string): Promise<SocialResult<StudyRoom>> {
  // Feature 139: the signed-out demo serves its seeded rooms.
  if (await isDemoSocialActive()) return demoGetStudyRoom(roomId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("study_rooms").select("*").eq("id", roomId).single();
  return wrapQuery(result, "Room not found.") as SocialResult<StudyRoom>;
}

/** Members of a room, in join order (RLS: members + host). */
export async function listStudyRoomMembers(
  roomId: string,
): Promise<SocialResult<StudyRoomMember[]>> {
  // Feature 139: the signed-out demo serves its seeded rooms.
  if (await isDemoSocialActive()) return demoListStudyRoomMembers(roomId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("study_room_members")
    .select("*")
    .eq("room_id", roomId)
    .order("joined_at", { ascending: true });
  return wrapQuery(result) as SocialResult<StudyRoomMember[]>;
}

/**
 * Open study rooms I am currently a member of, with my member row
 * attached — the profile card's live-activity source (5.2.1). RLS lets a
 * user SELECT their own member rows (`user_id = auth.uid()`), so this
 * needs no new policy. Only rooms still open are returned, newest first;
 * the caller decides "here now" from `last_seen` (older than
 * STUDY_AWAY_AFTER_MS = 3 min renders as away — see study-room-logic).
 * Returns [] when I am in no open room. Never fakes presence: no row,
 * no activity.
 */
export async function listMyStudyRooms(): Promise<
  SocialResult<{ room: StudyRoom; member: StudyRoomMember }[]>
> {
  // Feature 139: the signed-out demo serves its seeded rooms.
  if (await isDemoSocialActive()) return demoListMyStudyRooms();
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const mine = await client
    .from("study_room_members")
    .select("*")
    .eq("user_id", auth.userId)
    .order("joined_at", { ascending: false });
  if (mine.error)
    return wrapQuery(mine) as SocialResult<{ room: StudyRoom; member: StudyRoomMember }[]>;
  const members = (mine.data ?? []) as StudyRoomMember[];
  if (members.length === 0) return { ok: true, data: [] };
  const rooms = await client
    .from("study_rooms")
    .select("*")
    .in(
      "id",
      members.map((m) => m.room_id),
    )
    .eq("status", "open");
  if (rooms.error)
    return wrapQuery(rooms) as SocialResult<{ room: StudyRoom; member: StudyRoomMember }[]>;
  const byId = new Map(((rooms.data ?? []) as StudyRoom[]).map((r) => [r.id, r]));
  const joined = members
    .map((member) => {
      const room = byId.get(member.room_id);
      return room ? { room, member } : null;
    })
    .filter((x): x is { room: StudyRoom; member: StudyRoomMember } => x !== null);
  // Newest room first (same ordering as listOpenRooms).
  joined.sort((a, b) => b.room.created_at.localeCompare(a.room.created_at));
  return { ok: true, data: joined };
}

/**
 * Create a room as host. Retries the 6-char code on collision (unique
 * index). The host is inserted as the first member row. The room has no
 * focus block running until the host starts one.
 */
export async function createStudyRoom(input: {
  title: string;
  focusMinutes: number;
  displayName: string;
}): Promise<SocialResult<StudyRoom>> {
  const title = validateStudyRoomTitle(input.title);
  if (!title.ok) return socialError("unknown", title.error);
  const focus = validateFocusMinutes(String(input.focusMinutes));
  if (!focus.ok) return socialError("unknown", focus.error);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    const created = await client
      .from("study_rooms")
      .insert({
        code,
        host_id: auth.userId,
        title: title.value,
        focus_minutes: focus.value,
      })
      .select("*")
      .single();
    if (created.error) {
      if (created.error.code === "23505") continue; // code collision — retry
      return wrapQuery(created, "Could not create the room.") as SocialResult<StudyRoom>;
    }
    const room = created.data as StudyRoom;
    const member = await client.from("study_room_members").insert({
      room_id: room.id,
      user_id: auth.userId,
      display_name: input.displayName,
    });
    if (member.error) {
      return socialError("unknown", "Room created but the host could not join it.");
    }
    return { ok: true, data: room };
  }
  return socialError("unknown", "Could not find a free room code — try again.");
}

/** Join a room by its 6-char code (RPC; safe to call repeatedly). */
export async function joinStudyRoomByCode(
  code: string,
  displayName: string,
): Promise<SocialResult<StudyRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("join_study_room_by_code", {
    p_code: code,
    p_user_id: auth.userId,
    p_display_name: displayName,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/room not found/i.test(message)) {
      return socialError("not-found", "No study room uses that code.");
    }
    if (/full|30/i.test(message)) {
      return socialError("conflict", "That room is full (30 people).");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not join the room.",
    );
  }
  const row = (result.data as StudyRoom[] | null)?.[0];
  if (!row) return socialError("not-found", "No study room uses that code.");
  return { ok: true, data: row };
}

/**
/**
 * Leave a room. Deletes my member row. If I am the host, hosting passes
 * to the earliest-joined remaining member (Item 75 — host migration,
 * mirroring live rooms) instead of closing the room; the room only closes
 * when I was the last member left. Returns the updated room.
 *
 * Feature 140: the room no longer closes when the host leaves — it
 * hands over to the longest-present member still here (see
 * `pickNextHost`). The room only closes when the last member leaves,
 * and closing posts a recap (who focused, total minutes) to the
 * activity feed. Returns the updated room (or the room as it was when
 */
export async function leaveStudyRoom(roomId: string): Promise<SocialResult<StudyRoom>> {
  // Feature 139: the demo room hands over (or closes) in the local blob.
  if (await isDemoSocialActive()) return demoLeaveStudyRoom(roomId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getStudyRoom(roomId);
  if (!room.ok) return room;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const members = await listStudyRoomMembers(roomId);
  const removed = await client
    .from("study_room_members")
    .delete()
    .eq("room_id", roomId)
    .eq("user_id", auth.userId);
  if (removed.error) {
    return socialError(
      toSocialErrorCode(removed.error),
      removed.error.message || "Could not leave the room.",
    );
  }
  );
  if (room.data.host_id === auth.userId) {
    const nextHost = pickNextHost(remaining, auth.userId);
    if (!nextHost) {
      // Last member out: close the room and post its recap.
      return closeStudyRoomAsLeaver(room.data, remaining, client);
    }
    const handed = await client
      .from("study_rooms")
      .update({ host_id: nextHost.user_id })
      .eq("id", roomId)
      .eq("host_id", auth.userId)
      .select("*")
      .single();
    return wrapQuery(handed, "Could not hand the room over.") as SocialResult<StudyRoom>;
  }
  return { ok: true, data: room.data };
      .eq("id", roomId)
      .eq("host_id", auth.userId)
      .select("*")
      .single();
    return wrapQuery(handed, "Could not hand the room over.") as SocialResult<StudyRoom>;
  }
  return { ok: true, data: room.data };
}

/** Close a room whose last member just left, and post its recap. */
async function closeStudyRoomAsLeaver(
  room: StudyRoom,
  remainingMembers: StudyRoomMember[],
  client: NonNullable<ReturnType<typeof getSocialClient>>,
): Promise<SocialResult<StudyRoom>> {
  const closed = await client
    .from("study_rooms")
    .update({ status: "closed" })
    .eq("id", room.id)
    .select("*")
    .single();
  const wrapped = wrapQuery(closed, "Could not close the room.") as SocialResult<StudyRoom>;
  if (wrapped.ok) {
    // Best-effort: the recap must never fail the close.
    await logActivityEvent(
      buildRoomRecapEvent(buildRoomRecap(room, remainingMembers)),
    ).catch(() => {});
  }
  return wrapped;
}

/**
 * Take over hosting when the host is gone without a clean leave (Item 75:
 * a crashed tab never calls `leaveStudyRoom`, so the room would sit
 * hostless forever). Only the longest-present member still here can
 * claim it, and only while the host's heartbeat is stale past the
 * 3-minute away threshold — or the host has no member row at all. The
 * update is guarded on the old host id, so two members claiming at once
 * cannot both win: the loser re-reads the room and gets the new host.
 */
export async function claimStudyRoomHost(roomId: string): Promise<SocialResult<StudyRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getStudyRoom(roomId);
  if (!room.ok) return room;
  if (room.data.status !== "open") {
    return socialError("conflict", "That room is closed.");
  }
  if (room.data.host_id === auth.userId) return { ok: true, data: room.data };
  const members = await listStudyRoomMembers(roomId);
  if (!members.ok) return socialError(members.error, members.message);
  const hostRow = members.data.find((m) => m.user_id === room.data.host_id);
  if (hostRow && !isMemberAway(hostRow.last_seen)) {
    return socialError(
      "conflict",
      "The host is still here — only an away host's room can be claimed.",
    );
  }
  const nextHostId = pickNextStudyRoomHost(members.data, room.data.host_id);
  if (nextHostId !== auth.userId) {
    return socialError(
      "forbidden",
      nextHostId === null
        ? "Nobody here can take over hosting."
        : "Hosting passes to the longest-present member.",
    );
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const updated = await client
    .from("study_rooms")
    .update({ host_id: auth.userId })
    .eq("id", roomId)
    .eq("host_id", room.data.host_id)
    .select("*")
    .single();
  if (updated.error) {
    // No row matched the old host id: someone else claimed it first.
    // Re-read and hand back the room as it stands now.
    if (toSocialErrorCode(updated.error) === "not-found") return getStudyRoom(roomId);
    return wrapQuery(updated, "Could not take over hosting.") as SocialResult<StudyRoom>;
  }
  const row = updated.data as StudyRoom | null;
  if (!row) return getStudyRoom(roomId);
  return { ok: true, data: row };
}

/**
 * Set what I am studying (presence text, ≤ 200 chars). Also refreshes
 * my heartbeat so the update does not leave me looking away.
 */
export async function updateMyStudying(
  roomId: string,
  rawStudying: string,
): Promise<SocialResult<StudyRoomMember>> {
  const studying = validateStudyingText(rawStudying);
  if (!studying.ok) return socialError("unknown", studying.error);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("study_room_members")
    .update({ studying: studying.value, last_seen: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", auth.userId)
    .select("*")
    .single();
  return wrapQuery(
    result,
    "Could not update what you're studying.",
  ) as SocialResult<StudyRoomMember>;
}

/** Heartbeat so presence / last_seen stays fresh while I am in the room. */
export async function heartbeatStudyRoom(roomId: string): Promise<SocialResult<null>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("study_room_members")
    .update({ last_seen: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", auth.userId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}

/**
 * Host starts (or restarts) the shared focus block. Sets
 * `focus_started_at` to now; every member's countdown runs from it.
 * Only the host, only while the room is open.
 */
export async function startFocus(roomId: string): Promise<SocialResult<StudyRoom>> {
  // Feature 139: the demo host starts the focus block in the local blob.
  if (await isDemoSocialActive()) return demoStartFocus(roomId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getStudyRoom(roomId);
  if (!room.ok) return room;
  if (room.data.host_id !== auth.userId) {
    return socialError("forbidden", "Only the host can start the focus timer.");
  }
  if (room.data.status !== "open") {
    return socialError("conflict", "That room is closed.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("study_rooms")
    .update({ focus_started_at: new Date().toISOString() })
    .eq("id", roomId)
    .select("*")
    .single();
  return wrapQuery(result, "Could not start the focus timer.") as SocialResult<StudyRoom>;
}

/** Host closes the room (members see it as closed on next refetch). Posts a recap to the feed. */
export async function closeStudyRoom(roomId: string): Promise<SocialResult<StudyRoom>> {
  // Feature 139: the demo host closes the room in the local blob (with recap).
  if (await isDemoSocialActive()) return demoCloseStudyRoom(roomId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getStudyRoom(roomId);
  if (!room.ok) return room;
  if (room.data.host_id !== auth.userId) {
    return socialError("forbidden", "Only the host can close the room.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const members = await listStudyRoomMembers(roomId);
  const result = await client
    .from("study_rooms")
    .update({ status: "closed" })
    .eq("id", roomId)
    .select("*")
    .single();
  const wrapped = wrapQuery(result, "Could not close the room.") as SocialResult<StudyRoom>;
  if (wrapped.ok) {
    // Feature 140: the recap — who focused, total minutes — goes to the
    // activity feed. Best-effort: it must never fail the close.
    await logActivityEvent(
      buildRoomRecapEvent(buildRoomRecap(room.data, members.ok ? members.data : [])),
    ).catch(() => {});
  }
  return wrapped;
}

/* ------------------------------------------------------------------ */
/* Realtime (same channel pattern as rooms.ts `subscribeToRoom`).       */
/* ------------------------------------------------------------------ */

export interface StudyRoomSubscriptionCallbacks {
  /** Room row changed (focus started / room closed). */
  onRoomChange?: (room: StudyRoom) => void;
  /** Any member row changed (join / leave / studying text / heartbeat). */
  onMembersChange?: (members: StudyRoomMember[]) => void;
  /** Presence sync: user ids currently tracked in the channel. */
  onPresenceSync?: (userIds: string[]) => void;
}

/**
 * Subscribe to a study room's Realtime channel. Returns an unsubscribe
 * function. The caller must fetch the fresh room/members rows inside the
 * callbacks (postgres_changes payloads carry the changed row; this helper
 * refetches the full lists so the UI never works from a partial row).
 */
export function subscribeToStudyRoom(
  roomId: string,
  userId: string,
  displayName: string,
  callbacks: StudyRoomSubscriptionCallbacks,
): () => void {
  const client = getSocialClient();
  if (!client) return () => {};
  const channel: RealtimeChannel = client.channel(`study-room:${roomId}`);

  const refetchRoom = async () => {
    const room = await getStudyRoom(roomId);
    if (room.ok) callbacks.onRoomChange?.(room.data);
  };
  const refetchMembers = async () => {
    const members = await listStudyRoomMembers(roomId);
    if (members.ok) callbacks.onMembersChange?.(members.data);
  };

  channel
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "study_rooms", filter: `id=eq.${roomId}` },
      () => {
        void refetchRoom();
      },
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "study_room_members", filter: `room_id=eq.${roomId}` },
      () => {
        void refetchMembers();
      },
    )
    .on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, { user_id?: string }[]>;
      const userIds = Object.values(state).flatMap((entries) =>
        entries.map((e) => e.user_id).filter((id): id is string => typeof id === "string"),
      );
      callbacks.onPresenceSync?.(userIds);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void channel.track({ user_id: userId, display_name: displayName });
        // Join-gap fix (Item 76, same as chat's 5.2.3 fix): a member
        // joining or the focus timer starting between the initial fetch
        // and the subscription going live produced no event. Refetch
        // once the subscription is live so the gap is closed for good.
        void refetchRoom();
        void refetchMembers();
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}
