/**
 * Live-room state machine (Knowly 5.1, Gizmo Live-style quiz rooms).
 *
 * Pure reducer over plain room state — no Supabase, no Realtime — so the
 * UI worker and the Realtime handlers share one source of truth for what
 * transitions are legal. The DB stores the same fields
 * (`live_rooms.status`, `current_question_index`, `live_room_players`).
 *
 * Rules:
 *  - lobby → active only by the host, only with ≥ 2 players.
 *  - active → finished by the host, or automatically when the last
 *    question is answered (advance past the final question finishes).
 *  - Players may join only in the lobby; late joiners in active are
 *    rejected (they can spectate via the finished results, not mid-game).
 *  - A player leaving in the lobby just leaves. In active, they are marked
 *    left but their score stands. If the HOST leaves mid-game, host
 *    migrates to the earliest-joined remaining player; if nobody remains,
 *    the room finishes.
 *  - Finished is terminal: nothing transitions out of it.
 */
import type { LiveRoomStatus } from "./types";

export interface RoomPlayerState {
  user_id: string;
  display_name: string;
  score: number;
  correct_count: number;
  joined_at: string;
  left_at: string | null;
}

export interface RoomState {
  status: LiveRoomStatus;
  host_id: string;
  current_question_index: number;
  question_count: number;
  players: RoomPlayerState[];
}

export type RoomEvent =
  | { type: "start"; actor_id: string }
  | { type: "advance"; actor_id: string }
  | { type: "finish"; actor_id: string }
  | { type: "join"; user_id: string; display_name: string; joined_at: string }
  | { type: "leave"; user_id: string };

export type RoomTransition =
  | { ok: true; state: RoomState }
  | { ok: false; error: string };

export function activePlayers(state: RoomState): RoomPlayerState[] {
  return state.players.filter((p) => p.left_at === null);
}

function isHost(state: RoomState, userId: string): boolean {
  return state.host_id === userId;
}

export function reduceRoomState(state: RoomState, event: RoomEvent): RoomTransition {
  switch (event.type) {
    case "start": {
      if (state.status !== "lobby") {
        return { ok: false, error: "Only a room in the lobby can start." };
      }
      if (!isHost(state, event.actor_id)) {
        return { ok: false, error: "Only the host can start the room." };
      }
      if (activePlayers(state).length < 2) {
        return { ok: false, error: "Need at least 2 players to start." };
      }
      return { ok: true, state: { ...state, status: "active", current_question_index: 0 } };
    }

    case "advance": {
      if (state.status !== "active") {
        return { ok: false, error: "Only an active room can advance." };
      }
      if (!isHost(state, event.actor_id)) {
        return { ok: false, error: "Only the host can advance the question." };
      }
      const next = state.current_question_index + 1;
      if (next >= state.question_count) {
        return {
          ok: true,
          state: { ...state, status: "finished", current_question_index: state.question_count },
        };
      }
      return { ok: true, state: { ...state, current_question_index: next } };
    }

    case "finish": {
      if (state.status !== "active") {
        return { ok: false, error: "Only an active room can finish." };
      }
      if (!isHost(state, event.actor_id)) {
        return { ok: false, error: "Only the host can finish the room." };
      }
      return { ok: true, state: { ...state, status: "finished" } };
    }

    case "join": {
      if (state.status !== "lobby") {
        return { ok: false, error: "This room already started — late join is not allowed." };
      }
      if (state.players.some((p) => p.user_id === event.user_id && p.left_at === null)) {
        return { ok: false, error: "Already in this room." };
      }
      const rejoined = state.players.some((p) => p.user_id === event.user_id);
      const players = rejoined
        ? state.players.map((p) =>
            p.user_id === event.user_id ? { ...p, left_at: null } : p,
          )
        : [
            ...state.players,
            {
              user_id: event.user_id,
              display_name: event.display_name,
              score: 0,
              correct_count: 0,
              joined_at: event.joined_at,
              left_at: null,
            },
          ];
      return { ok: true, state: { ...state, players } };
    }

    case "leave": {
      const player = state.players.find((p) => p.user_id === event.user_id && p.left_at === null);
      if (!player) {
        return { ok: false, error: "Not in this room." };
      }
      const players = state.players.map((p) =>
        p.user_id === event.user_id ? { ...p, left_at: new Date().toISOString() } : p,
      );
      const remaining = players.filter((p) => p.left_at === null);
      // Host leaves mid-game: migrate host to the earliest-joined player
      // still in the room; if nobody remains, the room is over.
      if (isHost(state, event.user_id)) {
        if (state.status === "active") {
          if (remaining.length === 0) {
            return { ok: true, state: { ...state, status: "finished", players } };
          }
          const nextHost = [...remaining].sort((a, b) =>
            a.joined_at.localeCompare(b.joined_at),
          )[0];
          return { ok: true, state: { ...state, host_id: nextHost.user_id, players } };
        }
        // Lobby host leaves: same migration, room stays in lobby.
        if (remaining.length > 0) {
          const nextHost = [...remaining].sort((a, b) =>
            a.joined_at.localeCompare(b.joined_at),
          )[0];
          return { ok: true, state: { ...state, host_id: nextHost.user_id, players } };
        }
      }
      return { ok: true, state: { ...state, players } };
    }
  }
}

/** Rank players for the results screen: score desc, then correct desc, then earliest join. */
export function rankRoomPlayers(players: RoomPlayerState[]): RoomPlayerState[] {
  return [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correct_count !== a.correct_count) return b.correct_count - a.correct_count;
    return a.joined_at.localeCompare(b.joined_at);
  });
}
