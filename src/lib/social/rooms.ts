/**
 * Live rooms data access (Knowly 5.1, Gizmo Live-style quiz rooms).
 *
 * Room lifecycle (see room-logic.ts for the pure state machine this mirrors):
 * lobby → active → finished. The host drives transitions; players join by
 * 6-char code through the `join_live_room_by_code` RPC (a plain SELECT
 * cannot be the join path — RLS hides rooms you are not in).
 *
 * Realtime (supabase-js 2.x channel API): one channel per room
 * (`room:<id>`) carrying postgres_changes for the room + players rows,
 * presence for who is in the room, and broadcast for host-driven question
 * advances. `subscribeToRoom` returns an unsubscribe function; the UI
 * worker owns the channel lifecycle.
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
import type { Json, TablesUpdate } from "@/integrations/supabase/types";
import { generateInviteCode } from "./invite-codes";
import { reduceRoomState, type RoomPlayerState, type RoomState } from "./room-logic";
import type { LiveRoom, LiveRoomAnswer, LiveRoomPlayer } from "./types";

function toRoomState(room: LiveRoom, players: LiveRoomPlayer[]): RoomState {
  const playerState: RoomPlayerState[] = players.map((p) => ({
    user_id: p.user_id,
    display_name: p.display_name,
    score: p.score,
    correct_count: p.correct_count,
    joined_at: p.joined_at,
    left_at: p.left_at,
  }));
  return {
    status: room.status,
    host_id: room.host_id,
    current_question_index: room.current_question_index,
    question_count: room.question_count,
    players: playerState,
  };
}

/**
 * Create a room as host. Retries the 6-char code on collision (unique
 * index). The host is inserted as the first player row.
 */
export async function createRoom(input: {
  deck_snapshot_id: string;
  deck_title: string;
  question_count: number;
  seed: string;
  display_name: string;
}): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (input.question_count <= 0) {
    return socialError("unknown", "A room needs at least one question.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    const created = await client
      .from("live_rooms")
      .insert({
        code,
        host_id: auth.userId,
        deck_snapshot_id: input.deck_snapshot_id,
        deck_title: input.deck_title,
        question_count: input.question_count,
        seed: input.seed,
      })
      .select("*")
      .single();
    if (created.error) {
      if (created.error.code === "23505") continue; // code collision — retry
      return wrapQuery(created, "Could not create the room.") as SocialResult<LiveRoom>;
    }
    const room = created.data as LiveRoom;
    const player = await client.from("live_room_players").insert({
      room_id: room.id,
      user_id: auth.userId,
      display_name: input.display_name,
    });
    if (player.error) {
      return socialError("unknown", "Room created but the host could not join it.");
    }
    return { ok: true, data: room };
  }
  return socialError("unknown", "Could not find a free room code — try again.");
}

/** Join a room by its 6-char code (RPC; safe to call repeatedly). */
export async function joinRoomByCode(
  code: string,
  displayName: string,
): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.rpc("join_live_room_by_code", {
    p_code: code,
    p_user_id: auth.userId,
    p_display_name: displayName,
  });
  if (result.error) {
    const message = result.error.message || "";
    if (/room not found/i.test(message)) {
      return socialError("not-found", "No room uses that code.");
    }
    if (/already started/i.test(message)) {
      return socialError("conflict", "That room already started — late join is not allowed.");
    }
    return socialError(
      toSocialErrorCode(result.error),
      result.error.message || "Could not join the room.",
    );
  }
  const row = (result.data as LiveRoom[] | null)?.[0];
  if (!row) return socialError("not-found", "No room uses that code.");
  return { ok: true, data: row };
}

/** One room by id (RLS: host + players only). */
export async function getRoom(roomId: string): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("live_rooms").select("*").eq("id", roomId).single();
  return wrapQuery(result, "Room not found.") as SocialResult<LiveRoom>;
}

/** Players in a room, in join order. */
export async function listRoomPlayers(roomId: string): Promise<SocialResult<LiveRoomPlayer[]>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("live_room_players")
    .select("*")
    .eq("room_id", roomId)
    .order("joined_at", { ascending: true });
  return wrapQuery(result) as SocialResult<LiveRoomPlayer[]>;
}

/** Host starts the room (lobby → active). Enforces the state machine. */
export async function startRoom(roomId: string): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getRoom(roomId);
  if (!room.ok) return room;
  const players = await listRoomPlayers(roomId);
  if (!players.ok) return players;
  const next = reduceRoomState(toRoomState(room.data, players.data), {
    type: "start",
    actor_id: auth.userId,
  });
  if (!next.ok) return socialError("conflict", next.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("live_rooms")
    .update({ status: "active", current_question_index: 0 })
    .eq("id", roomId)
    .select("*")
    .single();
  return wrapQuery(result, "Could not start the room.") as SocialResult<LiveRoom>;
}

/** Host advances to the next question (finishes the room past the last one). */
export async function advanceRoomQuestion(roomId: string): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getRoom(roomId);
  if (!room.ok) return room;
  const players = await listRoomPlayers(roomId);
  if (!players.ok) return players;
  const next = reduceRoomState(toRoomState(room.data, players.data), {
    type: "advance",
    actor_id: auth.userId,
  });
  if (!next.ok) return socialError("conflict", next.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const patch =
    next.state.status === "finished"
      ? { status: "finished" as const, finished_at: new Date().toISOString() }
      : { current_question_index: next.state.current_question_index };
  const result = await client
    .from("live_rooms")
    .update(patch)
    .eq("id", roomId)
    .select("*")
    .single();
  return wrapQuery(result, "Could not advance the room.") as SocialResult<LiveRoom>;
}

/** Host finishes the room early. */
export async function finishRoom(roomId: string): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getRoom(roomId);
  if (!room.ok) return room;
  const players = await listRoomPlayers(roomId);
  if (!players.ok) return players;
  const next = reduceRoomState(toRoomState(room.data, players.data), {
    type: "finish",
    actor_id: auth.userId,
  });
  if (!next.ok) return socialError("conflict", next.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("live_rooms")
    .update({ status: "finished", finished_at: new Date().toISOString() })
    .eq("id", roomId)
    .select("*")
    .single();
  return wrapQuery(result, "Could not finish the room.") as SocialResult<LiveRoom>;
}

/**
 * Post one answer for the current question. Appends to the player's answers
 * array and updates their live score / correct count. Score rule (same as
 * the solo quiz): 10 points per correct answer + a speed bonus of up to 5
 * (faster = more). The UI worker passes the answer; scoring lives here so
 * every client agrees.
 */
export function scoreLiveAnswer(
  correct: boolean,
  timeMs: number,
  questionTimeLimitMs: number,
): number {
  if (!correct) return 0;
  const speedBonus = Math.max(0, Math.round(5 * (1 - timeMs / Math.max(1, questionTimeLimitMs))));
  return 10 + speedBonus;
}

export async function submitRoomAnswer(input: {
  roomId: string;
  answer: LiveRoomAnswer;
  questionTimeLimitMs: number;
}): Promise<SocialResult<LiveRoomPlayer>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const current = await client
    .from("live_room_players")
    .select("*")
    .eq("room_id", input.roomId)
    .eq("user_id", auth.userId)
    .single();
  if (current.error)
    return wrapQuery(current, "You are not in this room.") as SocialResult<LiveRoomPlayer>;
  // DB row carries answers as Json; normalise to the typed array here.
  const row = current.data as unknown as LiveRoomPlayer;
  // Item 13: the answers array is the record — refuse a second answer
  // for a question already answered, so a refresh mid-question cannot
  // score the same question twice. (Two truly simultaneous submits can
  // still both pass this read-then-write check; the UI also guards with
  // its submitting flag, and a refresh — the reported hole — is sequential.)
  if (
    Array.isArray(row.answers) &&
    row.answers.some((a) => a.questionIndex === input.answer.questionIndex)
  ) {
    return socialError("conflict", "You already answered this question.");
  }
  const answers = Array.isArray(row.answers) ? [...row.answers, input.answer] : [input.answer];
  const points = scoreLiveAnswer(
    input.answer.correct,
    input.answer.timeMs,
    input.questionTimeLimitMs,
  );
  const updated = await client
    .from("live_room_players")
    .update({
      answers: answers as unknown as Json,
      score: row.score + points,
      correct_count: row.correct_count + (input.answer.correct ? 1 : 0),
      last_seen_at: new Date().toISOString(),
    })
    .eq("id", row.id)
    .select("*")
    .single();
  return wrapQuery(updated, "Could not save the answer.") as SocialResult<LiveRoomPlayer>;
}

/**
 * Leave a room. Applies the state machine: host migration to the
 * earliest-joined remaining player, or the room finishes when the last
 * player leaves mid-game. Returns the updated room.
 */
export async function leaveRoom(roomId: string): Promise<SocialResult<LiveRoom>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const room = await getRoom(roomId);
  if (!room.ok) return room;
  const players = await listRoomPlayers(roomId);
  if (!players.ok) return players;
  const next = reduceRoomState(toRoomState(room.data, players.data), {
    type: "leave",
    user_id: auth.userId,
  });
  if (!next.ok) return socialError("conflict", next.error);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const marked = await client
    .from("live_room_players")
    .update({ left_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", auth.userId);
  if (marked.error) {
    return socialError(
      toSocialErrorCode(marked.error),
      marked.error.message || "Could not leave the room.",
    );
  }
  const patch: TablesUpdate<"live_rooms"> = {};
  if (next.state.host_id !== room.data.host_id) patch["host_id"] = next.state.host_id;
  if (next.state.status !== room.data.status) {
    patch["status"] = next.state.status;
    if (next.state.status === "finished") patch["finished_at"] = new Date().toISOString();
  }
  if (Object.keys(patch).length === 0) return { ok: true, data: room.data };
  const updated = await client
    .from("live_rooms")
    .update(patch)
    .eq("id", roomId)
    .select("*")
    .single();
  return wrapQuery(updated, "Could not leave the room.") as SocialResult<LiveRoom>;
}

/** Heartbeat so presence / last_seen stays fresh while a player is in the room. */
export async function heartbeatRoom(roomId: string): Promise<SocialResult<null>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("live_room_players")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", auth.userId);
  if (result.error) return wrapQuery(result);
  return { ok: true, data: null };
}

export interface RoomSubscriptionCallbacks {
  /** Room row changed (status / question index / host). */
  onRoomChange?: (room: LiveRoom) => void;
  /** Any player row changed (answers / score / join / leave). */
  onPlayersChange?: (players: LiveRoomPlayer[]) => void;
  /** Presence sync: user ids currently tracked in the channel. */
  onPresenceSync?: (userIds: string[]) => void;
  /** Host broadcast, e.g. { event: "question", payload: { index: number } }. */
  onBroadcast?: (event: string, payload: Record<string, unknown>) => void;
}

/**
 * Subscribe to a room's Realtime channel. Returns an unsubscribe function.
 * The caller must fetch the fresh room/players rows inside the callbacks
 * (postgres_changes payloads carry the changed row; this helper refetches
 * the full lists so the UI never works from a partial row).
 */
export function subscribeToRoom(
  roomId: string,
  userId: string,
  displayName: string,
  callbacks: RoomSubscriptionCallbacks,
): () => void {
  const client = getSocialClient();
  if (!client) return () => {};
  const channel: RealtimeChannel = client.channel(`room:${roomId}`);

  const refetchRoom = async () => {
    const room = await getRoom(roomId);
    if (room.ok) callbacks.onRoomChange?.(room.data);
  };
  const refetchPlayers = async () => {
    const players = await listRoomPlayers(roomId);
    if (players.ok) callbacks.onPlayersChange?.(players.data);
  };

  channel
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "live_rooms", filter: `id=eq.${roomId}` },
      () => {
        void refetchRoom();
      },
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "live_room_players", filter: `room_id=eq.${roomId}` },
      () => {
        void refetchPlayers();
      },
    )
    .on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, { user_id?: string }[]>;
      const userIds = Object.values(state).flatMap((entries) =>
        entries.map((e) => e.user_id).filter((id): id is string => typeof id === "string"),
      );
      callbacks.onPresenceSync?.(userIds);
    })
    .on("broadcast", { event: "question" }, ({ payload }) => {
      callbacks.onBroadcast?.("question", (payload ?? {}) as Record<string, unknown>);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void channel.track({ user_id: userId, display_name: displayName });
        // Join-gap fix (Item 76, same as chat's 5.2.3 fix): a player
        // joining or a score changing between the initial fetch and the
        // subscription going live produced no event. Refetch once the
        // subscription is live so the gap is closed for good.
        void refetchRoom();
        void refetchPlayers();
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}

/** Host pushes a question advance over broadcast (instant; DB update is the source of truth). */
export async function broadcastQuestion(roomId: string, index: number): Promise<void> {
  const client = getSocialClient();
  if (!client) return;
  // channel(topic) returns the EXISTING channel for a live topic, so
  // subscribing + removing here would tear down the host's room
  // subscription after every question advance. Send on it instead.
  const existing = client.getChannels().find((c) => c.topic === `realtime:room:${roomId}`);
  if (existing) {
    await existing.send({ type: "broadcast", event: "question", payload: { index } });
    return;
  }
  const channel = client.channel(`room:${roomId}`);
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      void channel.send({ type: "broadcast", event: "question", payload: { index } });
      void client.removeChannel(channel);
    }
  });
}
