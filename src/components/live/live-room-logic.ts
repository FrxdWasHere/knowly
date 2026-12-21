/**
 * Live-room UI logic (Knowly 5.1, worker 3).
 *
 * Pure helpers for the live multiplayer rooms UI. Nothing here touches
 * Supabase or the DOM, so it is unit-tested directly
 * (see `live-room-logic.test.ts`).
 *
 * The two rules that matter:
 *  - Every player faces the SAME questions in the SAME order. The room
 *    stores a `seed`; each client derives its question list by
 *    `seededShuffle`-ing the shared snapshot's questions with that seed
 *    and taking the first N. No question list is ever sent over the wire.
 *  - Scoring is the backend's `scoreLiveAnswer` (10 + up-to-5 speed
 *    bonus per correct answer) — this module never invents its own
 *    formula; it only re-derives totals from stored answers for display.
 */
import { seededShuffle } from "@/lib/question-display";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { XP_PER_ANSWER, XP_PER_CORRECT } from "@/lib/gamification";
import type { Question } from "@/lib/types";
import { rankRoomPlayers, type RoomPlayerState } from "@/lib/social/room-logic";
import type { LiveRoomPlayer } from "@/lib/social/types";

/** Per-question time limit for a live room (30 seconds). */
export const LIVE_QUESTION_TIME_LIMIT_MS = 30_000;

/** Heartbeat interval while inside a room (keeps last_seen_at fresh). */
export const LIVE_HEARTBEAT_INTERVAL_MS = 20_000;

/** sessionStorage key holding a room id for a code (survives refresh). */
export function liveRoomSessionKey(code: string): string {
  return `knowly:live-room:${code}`;
}

/** Join URL for a room code, from the app origin (copyable invite link). */
export function liveRoomJoinUrl(origin: string, code: string): string {
  return `${origin.replace(/\/$/, "")}/live/${code}`;
}

/**
 * Derive the room's question list from the shared snapshot's questions.
 *
 * Flashcards are excluded: they are self-graded ("Got it / Missed it"),
 * which cannot be raced fairly, so a room can never ask one. The
 * self-marked rubric types (essay / short-response / practical-task)
 * are excluded for the same reason: live scoring is binary, and an
 * essay routed through checkAnswer scores zero for everyone. The
 * remaining questions are deterministically shuffled with the room seed
 * and the first `count` are taken — every client with the same snapshot
 * and seed derives the identical list.
 */
export function selectRoomQuestions(
  questions: readonly Question[],
  seed: string,
  count: number,
): { questions: Question[]; excludedFlashcardCount: number } {
  const playable = questions.filter(
    (q) => q.type !== "flashcard" && !isSelfMarkedQuestionType(q.type),
  );
  const shuffled = seededShuffle(playable, seed);
  return {
    questions: shuffled.slice(0, Math.max(0, count)),
    excludedFlashcardCount: questions.length - playable.length,
  };
}

/** One ranked results row for the final standings. */
export interface RoomResultRow {
  userId: string;
  displayName: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  /** Sum of timeMs across this player's answers (tie-break display). */
  totalTimeMs: number;
  /** True when the player left before the room finished. */
  left: boolean;
  rank: number;
}

function toPlayerState(player: LiveRoomPlayer): RoomPlayerState {
  return {
    user_id: player.user_id,
    display_name: player.display_name,
    score: player.score,
    correct_count: player.correct_count,
    joined_at: player.joined_at,
    left_at: player.left_at,
  };
}

/**
 * Final standings: players ranked by score desc, then correct desc, then
 * earliest join (the backend's `rankRoomPlayers` — one ranking rule for
 * every client). Totals are re-derived from the stored answers array so
 * the display never disagrees with what the backend scored.
 */
export function computeRoomResults(players: readonly LiveRoomPlayer[]): RoomResultRow[] {
  const ranked = rankRoomPlayers(players.map(toPlayerState));
  const byId = new Map(players.map((p) => [p.user_id, p]));
  return ranked.map((state, index) => {
    const player = byId.get(state.user_id);
    const answers = player?.answers ?? [];
    return {
      userId: state.user_id,
      displayName: state.display_name,
      score: state.score,
      correctCount: state.correct_count,
      answeredCount: answers.length,
      totalTimeMs: answers.reduce((sum, a) => sum + (a.timeMs ?? 0), 0),
      left: state.left_at !== null,
      rank: index + 1,
    };
  });
}

/**
 * XP a room player earns when the room finishes (Item 65): the solo
 * quiz base rate — XP_PER_ANSWER + XP_PER_CORRECT per correct answer
 * — with no combo multiplier and no difficulty bonus (rooms do not
 * track combos, and every question pays the same). Room points are
 * NOT converted 1:1: they carry a speed bonus of up to 5 per answer,
 * so paying them as XP would pay more than the same answers earn
 * solo. The winner gets no extra bonus here — the per-correct rate
 * already rewards the win.
 */
export function liveRoomXp(correctCount: number): number {
  return Math.max(0, correctCount) * (XP_PER_ANSWER + XP_PER_CORRECT);
}

/** localStorage key guarding the once-per-room XP award (per player). */
export function liveRoomXpAwardKey(roomId: string, userId: string): string {
  return `knowly:live-room-xp:${roomId}:${userId}`;
}

export type PlayerPresence = "online" | "away" | "left";

/** One leaderboard row for the live (between-question) view. */
export interface LeaderboardRow {
  userId: string;
  displayName: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  presence: PlayerPresence;
  rank: number;
}

/**
 * Live leaderboard, in rank order. Presence comes from the Realtime
 * presence set: a player with `left_at` set has left; a player still in
 * the room but absent from presence dropped (or refreshed) mid-game —
 * shown as "away", never scored for questions they did not answer.
 */
export function buildLeaderboard(
  players: readonly LiveRoomPlayer[],
  presentUserIds: ReadonlySet<string> | readonly string[],
): LeaderboardRow[] {
  const present = new Set(presentUserIds);
  const ranked = rankRoomPlayers(players.map(toPlayerState));
  const byId = new Map(players.map((p) => [p.user_id, p]));
  return ranked.map((state, index) => {
    const player = byId.get(state.user_id);
    const presence: PlayerPresence =
      state.left_at !== null ? "left" : present.has(state.user_id) ? "online" : "away";
    return {
      userId: state.user_id,
      displayName: state.display_name,
      score: state.score,
      correctCount: state.correct_count,
      answeredCount: player?.answers.length ?? 0,
      presence,
      rank: index + 1,
    };
  });
}

/** True when this player has already answered this question index. */
export function hasAnsweredQuestion(
  player: LiveRoomPlayer | undefined,
  questionIndex: number,
): boolean {
  return (player?.answers ?? []).some((a) => a.questionIndex === questionIndex);
}

/** Format a millisecond duration as m:ss (results screen). */
export function formatLiveDuration(totalTimeMs: number): string {
  const totalSeconds = Math.max(0, Math.round(totalTimeMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
