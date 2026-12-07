/**
 * Feature 138 — rivalry seasons: monthly board, rematch source,
 * season-end feed event.
 */
import { describe, expect, it } from "vitest";
import {
  buildRivalrySeasonEndEvent,
  currentRivalrySeasonBoard,
  rivalrySeasonBoard,
} from "./rivalry-seasons";
import { previousRivalrySeasonKey, rivalrySeasonKey, rivalrySeasonLabel } from "../social-helpers";
import type { Duel } from "./types";

const ME = "me";
const MAYA = "maya";
const JORDAN = "jordan";

function duel(
  id: string,
  opponent: string,
  createdAt: string,
  winner: string | null,
  challengerIsMe = true,
): Duel {
  return {
    id,
    challenger_id: challengerIsMe ? ME : opponent,
    challenged_id: challengerIsMe ? opponent : ME,
    deck_snapshot_id: "deck",
    deck_title: "Cells",
    question_count: 10,
    seed: "seed",
    status: "completed",
    challenger_score: 8,
    challenger_time_ms: 60_000,
    challenger_hints_used: 0,
    challenger_completed_at: createdAt,
    challenged_score: 6,
    challenged_time_ms: 70_000,
    challenged_hints_used: 1,
    challenged_completed_at: createdAt,
    winner_id: winner,
    expires_at: createdAt,
    created_at: createdAt,
    updated_at: createdAt,
  };
}

describe("rivalrySeasonKey / rivalrySeasonLabel", () => {
  it("keys a date as YYYY-MM and labels it", () => {
    expect(rivalrySeasonKey(new Date(2026, 11, 7))).toBe("2026-12");
    expect(rivalrySeasonLabel("2026-12")).toBe("December 2026");
    expect(rivalrySeasonLabel("2026-01")).toBe("January 2026");
    expect(previousRivalrySeasonKey(new Date(2026, 0, 15))).toBe("2025-12");
  });
});

describe("rivalrySeasonBoard", () => {
  const duels = [
    duel("d1", MAYA, "2026-12-02T10:00:00Z", ME),
    duel("d2", MAYA, "2026-12-05T10:00:00Z", ME),
    duel("d3", MAYA, "2026-12-09T10:00:00Z", MAYA),
    duel("d4", JORDAN, "2026-12-03T10:00:00Z", ME),
    // Last month — not this season's board.
    duel("d5", MAYA, "2026-11-20T10:00:00Z", ME),
    // Still open — not a rivalry yet.
    { ...duel("d6", JORDAN, "2026-12-10T10:00:00Z", null), status: "pending" as const },
  ];

  it("ranks by duels played in the month, then win streak", () => {
    const board = rivalrySeasonBoard(duels, ME, "2026-12");
    expect(board.map((entry) => entry.friendId)).toEqual([MAYA, JORDAN]);
    expect(board[0].stats.total).toBe(3);
    expect(board[0].stats.wins).toBe(2);
    expect(board[1].stats.total).toBe(1);
  });

  it("carries the latest finished duel as the rematch source", () => {
    const board = rivalrySeasonBoard(duels, ME, "2026-12");
    expect(board[0].lastDuelId).toBe("d3");
    expect(board[1].lastDuelId).toBe("d4");
  });

  it("is empty for a month with no completed duels", () => {
    expect(rivalrySeasonBoard(duels, ME, "2026-10")).toEqual([]);
    expect(rivalrySeasonBoard(duels, ME, "2026-11")).toHaveLength(1);
  });

  it("currentRivalrySeasonBoard keys the current month", () => {
    const { seasonKey, board } = currentRivalrySeasonBoard(duels, ME, new Date(2026, 11, 7));
    expect(seasonKey).toBe("2026-12");
    expect(board).toHaveLength(2);
  });
});

describe("buildRivalrySeasonEndEvent", () => {
  it("summarises the season as duels + win percentage", () => {
    const duels = [
      duel("d1", MAYA, "2026-11-02T10:00:00Z", ME),
      duel("d2", MAYA, "2026-11-05T10:00:00Z", MAYA),
      duel("d3", JORDAN, "2026-11-09T10:00:00Z", ME),
    ];
    const board = rivalrySeasonBoard(duels, ME, "2026-11");
    const event = buildRivalrySeasonEndEvent(board, "2026-11");
    expect(event).toEqual({
      action_type: "rivalry_season_ended",
      result_ref: "2026-11",
      score: 3,
      percentage: 67,
    });
  });

  it("returns null for an empty season — no event for a month nobody played", () => {
    expect(buildRivalrySeasonEndEvent([], "2026-11")).toBeNull();
  });
});
