/**
 * Social helpers for Knowly 5.1 worker 4 (duels / leagues / feed / races).
 *
 * Pure functions only — no Supabase, no React — so they are unit-tested
 * here and safe to import from any route or component. The async Supabase
 * work lives in the `src/lib/social/` data-access layer (untouched) and in
 * `duel-snapshot.ts` (snapshot → local deck resolution).
 *
 * Deck-snapshot encoding (the answer to the snapshot question):
 * -------------------------------------------------------------
 * `deck_snapshot_id` is free text. We encode it as one of:
 *   - `share:<token>` — a share-link token (or custom slug) for the deck.
 *     The challenger publishes the deck with the existing share machinery
 *     (`saveShareLink` + `buildDeckShareSnapshot`) at challenge time, so
 *     the snapshot is a frozen copy of the deck's questions. The challenged
 *     player resolves it with `readSharedResource` + `createViewerDeckCopy`
 *     — the exact path the share viewer already uses — so both sides face
 *     the same questions even if the challenged player never had the deck.
 *     This is the primary encoding, and the same one live rooms use.
 *   - `local:<deckId>` — fallback when publishing a share link fails
 *     (e.g. the share write throws): both sides must already hold a local
 *     deck with that id (same imported reviewer, or a `shared-<token>`
 *     copy). If the challenged player does not have it, the duel play
 *     screen says so instead of failing silently.
 * A bare id with no prefix is treated as a local deck id first, then as a
 * share token, for forward compatibility with rows written before this
 * encoding existed.
 */
import { seededShuffle } from "./question-display";
import { isSelfMarkedQuestionType } from "./defaults";
import { decideDuelWinner, isDuelExpired } from "./social/duel-scoring";
import { evaluateStreakRace, raceDayKeys } from "./social/streak-race-logic";
import { localDayKey } from "./social/league-logic";
import type { Deck, Question } from "./types";
import type { ActivityEvent, Duel, DuelResult, StreakRace, StreakRaceDay } from "./social/types";

/** A duel row is the same shape in both type modules; accept either. */
export type AnyDuel = Duel;

export type SnapshotRef = { kind: "share"; token: string } | { kind: "local"; deckId: string };

export function encodeShareSnapshotId(token: string): string {
  return `share:${token.trim()}`;
}

export function encodeLocalSnapshotId(deckId: string): string {
  return `local:${deckId}`;
}

/** Parse a `deck_snapshot_id` into its kind. Returns null for empty ids. */
export function parseDuelSnapshotId(snapshotId: string): SnapshotRef | null {
  const trimmed = snapshotId.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("share:")) {
    const token = trimmed.slice("share:".length).trim();
    return token ? { kind: "share", token } : null;
  }
  if (trimmed.startsWith("local:")) {
    const deckId = trimmed.slice("local:".length).trim();
    return deckId ? { kind: "local", deckId } : null;
  }
  // Bare id: a local deck id (the W1 types.ts doc allows this).
  return { kind: "local", deckId: trimmed };
}

/** The local deck id a resolved share snapshot is copied into (`shared-<token>`). */
export function viewerDeckIdForSnapshot(token: string): string {
  return `shared-${token}`;
}

/** Random seed for a new duel. Both sides shuffle the same deck with it. */
export function createDuelSeed(): string {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return `duel-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  }
  return `duel-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/**
 * The questions both sides play: the deck's questions in a seeded order,
 * capped at the duel's question count. Deterministic — the same deck +
 * seed always yields the same list, so the two sides face identical sets
 * in identical order (choice order still shuffles per player at display).
 */
export function selectDuelQuestions(deck: Deck, seed: string, questionCount: number): Question[] {
  if (questionCount <= 0 || deck.questions.length === 0) return [];
  // Self-marked rubric types never enter a duel: duel scoring is
  // binary, and an essay routed through checkAnswer is a guaranteed
  // miss for both sides. Both sides filter identically, so the sets
  // stay identical.
  const playable = deck.questions.filter((q) => !isSelfMarkedQuestionType(q.type));
  return seededShuffle(playable, seed).slice(0, questionCount);
}

/** Which side of a duel a user is on, or null when they are not a player. */
export function duelSide(duel: AnyDuel, userId: string): "challenger" | "challenged" | null {
  if (duel.challenger_id === userId) return "challenger";
  if (duel.challenged_id === userId) return "challenged";
  return null;
}

/** The other player's user id. */
export function duelOpponentId(duel: AnyDuel, userId: string): string | null {
  const side = duelSide(duel, userId);
  if (!side) return null;
  return side === "challenger" ? duel.challenged_id : duel.challenger_id;
}

function sideResult(duel: AnyDuel, side: "challenger" | "challenged"): DuelResult | null {
  const score = side === "challenger" ? duel.challenger_score : duel.challenged_score;
  const timeMs = side === "challenger" ? duel.challenger_time_ms : duel.challenged_time_ms;
  const hints = side === "challenger" ? duel.challenger_hints_used : duel.challenged_hints_used;
  if (score === null || timeMs === null) return null;
  return { score, total: duel.question_count, time_ms: timeMs, hints_used: hints };
}

/** My posted result, or null when I have not played yet. */
export function myDuelResult(duel: AnyDuel, userId: string): DuelResult | null {
  const side = duelSide(duel, userId);
  return side ? sideResult(duel, side) : null;
}

/** My opponent's posted result, or null when they have not played yet. */
export function opponentDuelResult(duel: AnyDuel, userId: string): DuelResult | null {
  const side = duelSide(duel, userId);
  if (!side) return null;
  return sideResult(duel, side === "challenger" ? "challenged" : "challenger");
}

/** Both sides' results (either may be null = not played yet). */
export function duelResultPair(duel: AnyDuel): {
  challenger: DuelResult | null;
  challenged: DuelResult | null;
} {
  return {
    challenger: sideResult(duel, "challenger"),
    challenged: sideResult(duel, "challenged"),
  };
}

/** The duel outcome from the stored results (recomputes the lib rule). */
export function duelOutcome(duel: AnyDuel): "challenger" | "challenged" | "draw" | "incomplete" {
  const { challenger, challenged } = duelResultPair(duel);
  return decideDuelWinner(challenger, challenged);
}

/** True when I have already posted a result for this duel. */
export function hasPlayedDuel(duel: AnyDuel, userId: string): boolean {
  return myDuelResult(duel, userId) !== null;
}

/**
 * True when it is my turn to play (duel open and I have not played).
 * An expired duel is never anyone's turn (Item 63) — the play page
 * and every "your turn" list share this one gate, so an expired duel
 * stops looking playable everywhere at once.
 */
export function isMyTurnToPlay(duel: AnyDuel, userId: string): boolean {
  return (
    (duel.status === "pending" || duel.status === "active") &&
    !hasPlayedDuel(duel, userId) &&
    !isDuelExpired(duel.expires_at)
  );
}

/** "1:23" / "83s" style duration for a duel result. */
export function formatDuelTime(timeMs: number): string {
  const totalSeconds = Math.max(0, Math.round(timeMs / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export interface HeadToHeadStats {
  wins: number;
  losses: number;
  draws: number;
  /** Completed duels against this friend. */
  total: number;
  /** My best score as a percentage across completed duels (null = none yet). */
  bestPercentage: number | null;
  /** My best raw score (and its total) across completed duels. */
  bestScore: { score: number; total: number } | null;
  /** Consecutive wins against this friend, newest first (a draw or loss breaks it). */
  currentWinStreak: number;
  /** Rivalry marker: 10+ completed duels against each other. */
  isRivalry: boolean;
}

/**
 * Head-to-head record against one friend, derived from my completed duels.
 * `duels` should be newest-first (as `listMyDuels` returns them); the win
 * streak walks newest → oldest and stops at the first non-win.
 */
export function headToHeadStats(duels: AnyDuel[], myId: string, friendId: string): HeadToHeadStats {
  const stats: HeadToHeadStats = {
    wins: 0,
    losses: 0,
    draws: 0,
    total: 0,
    bestPercentage: null,
    bestScore: null,
    currentWinStreak: 0,
    isRivalry: false,
  };
  let streakOpen = true;
  for (const duel of duels) {
    if (duel.status !== "completed") continue;
    if (duelOpponentId(duel, myId) !== friendId) continue;
    stats.total += 1;
    if (duel.winner_id === null) {
      stats.draws += 1;
      streakOpen = false;
    } else if (duel.winner_id === myId) {
      stats.wins += 1;
      if (streakOpen) stats.currentWinStreak += 1;
    } else {
      stats.losses += 1;
      streakOpen = false;
    }
    const mine = myDuelResult(duel, myId);
    if (mine && mine.total > 0) {
      const pct = Math.round((mine.score / mine.total) * 100);
      if (stats.bestPercentage === null || pct > stats.bestPercentage) {
        stats.bestPercentage = pct;
        stats.bestScore = { score: mine.score, total: mine.total };
      }
    }
  }
  stats.isRivalry = stats.total >= 10;
  return stats;
}

/** Group my duels into per-opponent head-to-head records (rivalries first). */
export function headToHeadByOpponent(
  duels: AnyDuel[],
  myId: string,
): { friendId: string; stats: HeadToHeadStats }[] {
  const friendIds = new Set<string>();
  for (const duel of duels) {
    const opponent = duelOpponentId(duel, myId);
    if (opponent) friendIds.add(opponent);
  }
  return [...friendIds]
    .map((friendId) => ({ friendId, stats: headToHeadStats(duels, myId, friendId) }))
    .filter(({ stats }) => stats.total > 0)
    .sort(
      (a, b) =>
        Number(b.stats.isRivalry) - Number(a.stats.isRivalry) || b.stats.total - a.stats.total,
    );
}

/** "Week of Mon 30 Nov" label for a Monday week_start key. */
export function weekLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split("-").map(Number);
  const date = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `Week of ${weekdays[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`;
}

/** Short relative time ("just now", "5m ago", "2h ago", "3d ago"). */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - Date.parse(iso);
  if (Number.isNaN(diffMs) || diffMs < 0) return "just now";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const ACTION_VERBS: Record<ActivityEvent["action_type"], string> = {
  quiz_completed: "finished a quiz",
  deck_finished: "finished a deck",
  streak_milestone: "hit a streak milestone",
  duel_completed: "finished a duel",
  duel_won: "won a duel",
  level_up: "levelled up",
  deck_published: "published a deck",
  live_room: "finished a live room",
  rivalry_season_ended: "ended a rivalry season",
  study_room_recap: "wrapped up a study room",
};

/** "YYYY-MM" season key for a date (feature 138: rivalry seasons are monthly). */
export function rivalrySeasonKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** "December 2026" label for a "YYYY-MM" season key. */
export function rivalrySeasonLabel(seasonKey: string): string {
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const [year, month] = seasonKey.split("-").map(Number);
  const name = months[(month ?? 1) - 1] ?? "";
  return name && year ? `${name} ${year}` : seasonKey;
}

/** The season key of the month before the given date. */
export function previousRivalrySeasonKey(date: Date = new Date()): string {
  return rivalrySeasonKey(new Date(date.getFullYear(), date.getMonth() - 1, 1));
}

/** One-line human sentence for a feed item (name is supplied by the caller). */
export function feedText(event: ActivityEvent): string {
  const verb = ACTION_VERBS[event.action_type] ?? "studied";
  const deck = event.deck_title ? ` — ${event.deck_title}` : "";
  if (event.action_type === "duel_completed" || event.action_type === "duel_won") {
    const score = event.score !== null && event.score !== undefined ? ` ${event.score}` : "";
    return `${verb}${deck}${score ? ` (${score} pts)` : ""}`;
  }
  // Feature 138: "ended the December 2026 rivalry season · 14 duels, 64% wins".
  if (event.action_type === "rivalry_season_ended") {
    const season = event.result_ref ? rivalrySeasonLabel(event.result_ref) : "the season";
    const duels = event.score ?? 0;
    const wins = event.percentage ?? 0;
    return `ended the ${season} rivalry season · ${duels} ${duels === 1 ? "duel" : "duels"}, ${wins}% wins`;
  }
  // Feature 140: "wrapped up a study room — Stats cram · 85 min focused".
  if (event.action_type === "study_room_recap") {
    const minutes = event.score ?? 0;
    return `wrapped up a study room${deck} · ${minutes} min focused`;
  }
  if (event.percentage !== null && event.percentage !== undefined) {
    return `${verb}${deck} · ${event.percentage}%`;
  }
  if (event.score !== null && event.score !== undefined) {
    return `${verb}${deck} · ${event.score} correct`;
  }
  return `${verb}${deck}`;
}

export interface RaceDaySummary {
  /** All day keys the race covers, in order. */
  dayKeys: string[];
  /** Days each side has logged as studied. */
  aStudied: ReadonlySet<string>;
  bStudied: ReadonlySet<string>;
  aCount: number;
  bCount: number;
  /** Days up to today that both sides completed (the race is that far in). */
  daysPlayed: number;
  /** YYYY-MM-DD of today, for "studied today?" checks. */
  todayKey: string;
  studiedTodayA: boolean;
  studiedTodayB: boolean;
  /** Live outcome preview from the shared rule (future days never judged). */
  outcome: ReturnType<typeof evaluateStreakRace>;
}

/** Summarise a race's day rows into progress-bar data. */
export function summarizeRaceDays(
  race: StreakRace,
  days: StreakRaceDay[],
  today: Date = new Date(),
): RaceDaySummary | null {
  if (!race.started_at) return null;
  const startKey = localDayKey(new Date(race.started_at));
  const dayKeys = raceDayKeys(race.duration_days, startKey);
  const aStudied = new Set(
    days.filter((d) => d.user_id === race.player_a_id && d.completed).map((d) => d.day),
  );
  const bStudied = new Set(
    days.filter((d) => d.user_id === race.player_b_id && d.completed).map((d) => d.day),
  );
  const todayKey = localDayKey(today);
  const daysPlayed = dayKeys.filter((key) => key <= todayKey).length;
  return {
    dayKeys,
    aStudied,
    bStudied,
    aCount: [...aStudied].filter((key) => dayKeys.includes(key)).length,
    bCount: [...bStudied].filter((key) => dayKeys.includes(key)).length,
    daysPlayed,
    todayKey,
    studiedTodayA: aStudied.has(todayKey),
    studiedTodayB: bStudied.has(todayKey),
    outcome: evaluateStreakRace(
      race.duration_days,
      startKey,
      { studiedDays: aStudied },
      { studiedDays: bStudied },
      today,
    ),
  };
}
