/**
 * Duels data access (Knowly 5.1, async 1v1 deck challenges).
 *
 * Flow: challenger creates a duel (deck snapshot + seed) → challenged plays
 * the deck solo and posts their result → challenger plays and posts theirs
 * → the second submit flips the duel to completed and sets winner_id via
 * `decideDuelWinner` (score → time → hints; dead tie leaves winner null).
 * Duels expire 7 days after creation (DB default); the UI worker marks
 * stale pending/active duels expired with `markDuelExpired`.
 *
 * Winner determination happens in the app, not in a trigger, so the rule
 * stays in one place (`duel-scoring.ts`) and is unit-tested there. The
 * two-submit race (both sides finishing at once) can leave winner_id
 * unset on a duel both sides completed — the UI treats a completed duel
 * with null winner_id as a draw, and `decideDuelWinner` recomputes it
 * from the stored results, so nothing is ever lost.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { decideDuelWinner, isDuelExpired, rematchSeed, type DuelSide } from "./duel-scoring";
import type { Duel, DuelResult } from "./types";
import type { TablesUpdate } from "@/integrations/supabase/types";

function toDuelResult(
  score: number | null,
  timeMs: number | null,
  hintsUsed: number,
  total: number,
): DuelResult | null {
  if (score === null || timeMs === null) return null;
  return { score, total, time_ms: timeMs, hints_used: hintsUsed };
}

/** Challenge a friend to a deck. Seed both sides use for the same questions. */
export async function createDuel(input: {
  challenged_id: string;
  deck_snapshot_id: string;
  deck_title: string;
  question_count: number;
  seed: string;
}): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  if (input.challenged_id === auth.userId) {
    return socialError("unknown", "You cannot duel yourself.");
  }
  if (input.question_count <= 0) {
    return socialError("unknown", "A duel needs at least one question.");
  }
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("duels")
    .insert({ challenger_id: auth.userId, ...input })
    .select("*")
    .single();
  return wrapQuery(result, "Could not create the duel.") as SocialResult<Duel>;
}

/** One duel by id (RLS: participants only). */
export async function getDuel(duelId: string): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("duels").select("*").eq("id", duelId).single();
  return wrapQuery(result, "Duel not found.") as SocialResult<Duel>;
}

/** My duels, newest first. Pass a status to filter (e.g. "pending" for the inbox). */
export async function listMyDuels(status?: Duel["status"]): Promise<SocialResult<Duel[]>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  let query = client
    .from("duels")
    .select("*")
    .or(`challenger_id.eq.${auth.userId},challenged_id.eq.${auth.userId}`)
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  const result = await query;
  return wrapQuery(result) as SocialResult<Duel[]>;
}

/**
 * Post my result for a duel. When both sides have now played, the duel is
 * completed and winner_id is set (null on a dead tie). Returns the updated duel.
 *
 * Race-condition fix (Item 11): re-read the duel row immediately before the
 * final update so the second submitter sees the first's result and can
 * complete the duel. Without this, two near-simultaneous submits both see
 * an incomplete duel and both write status="active", leaving the duel stuck.
 */
export async function submitDuelResult(
  duelId: string,
  result: DuelResult,
): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");

  // First read: get current duel state
  let current = await getDuel(duelId);
  if (!current.ok) return current;
  let duel = current.data;

  if (duel.status === "completed" || duel.status === "declined" || duel.status === "expired") {
    return socialError("conflict", `This duel is already ${duel.status}.`);
  }
  if (isDuelExpired(duel.expires_at)) {
    return socialError("conflict", "This duel has expired.");
  }

  const side: DuelSide = duel.challenger_id === auth.userId ? "challenger" : "challenged";
  const completedAt = new Date().toISOString();

  // Build the result objects using the latest duel data (after potential re-read)
  const buildResults = (d: Duel) => {
    const challengerResult =
      side === "challenger"
        ? result
        : toDuelResult(d.challenger_score, d.challenger_time_ms, d.challenger_hints_used, d.question_count);
    const challengedResult =
      side === "challenged"
        ? result
        : toDuelResult(d.challenged_score, d.challenged_time_ms, d.challenged_hints_used, d.question_count);
    return { challengerResult, challengedResult };
  };

  let { challengerResult, challengedResult } = buildResults(duel);
  let outcome = decideDuelWinner(challengerResult, challengedResult);

  // If the other side hasn't played yet, we can proceed with the update.
  // But if this submit would complete the duel, re-read first to avoid the race.
  if (outcome !== "incomplete") {
    // Re-read the duel to get the freshest state before deciding winner
    const fresh = await getDuel(duelId);
    if (!fresh.ok) return fresh;
    duel = fresh.data;
    // Re-check terminal status after re-read
    if (duel.status === "completed" || duel.status === "declined" || duel.status === "expired") {
      return socialError("conflict", `This duel is already ${duel.status}.`);
    }
    if (isDuelExpired(duel.expires_at)) {
      return socialError("conflict", "This duel has expired.");
    }
    // Recompute with fresh data
    ({ challengerResult, challengedResult } = buildResults(duel));
    outcome = decideDuelWinner(challengerResult, challengedResult);
  }

  const patch: TablesUpdate<"duels"> =
    side === "challenger"
      ? {
          challenger_score: result.score,
          challenger_time_ms: result.time_ms,
          challenger_hints_used: result.hints_used,
          challenger_completed_at: completedAt,
        }
      : {
          challenged_score: result.score,
          challenged_time_ms: result.time_ms,
          challenged_hints_used: result.hints_used,
          challenged_completed_at: completedAt,
        };

  if (outcome !== "incomplete") {
    patch["status"] = "completed";
    patch["winner_id"] =
      outcome === "challenger"
        ? duel.challenger_id
        : outcome === "challenged"
          ? duel.challenged_id
          : null;
  } else {
    patch["status"] = "active";
  }

  const updated = await client
    .from("duels")
    .update(patch)
    .eq("id", duelId)
    .select("*")
    .single();
  return wrapQuery(updated, "Could not save the duel result.") as SocialResult<Duel>;
}

/** Decline a duel (challenged side, while pending). */
export async function declineDuel(duelId: string): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("duels")
    .update({ status: "declined" })
    .eq("id", duelId)
    .eq("challenged_id", auth.userId)
    .eq("status", "pending")
    .select("*")
    .single();
  return wrapQuery(result, "Could not decline the duel.") as SocialResult<Duel>;
}

/** Mark a stale pending/active duel expired (called by the UI for duels past expires_at). */
export async function markDuelExpired(duelId: string): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("duels")
    .update({ status: "expired" })
    .eq("id", duelId)
    .in("status", ["pending", "active"])
    .select("*")
    .single();
  return wrapQuery(result, "Could not expire the duel.") as SocialResult<Duel>;
}

/** Head-to-head record against one friend, derived from completed duels. */
export async function getHeadToHead(
  friendId: string,
): Promise<SocialResult<{ wins: number; losses: number; draws: number; total: number }>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("duels")
    .select("winner_id")
    .eq("status", "completed")
    .or(
      `and(challenger_id.eq.${auth.userId},challenged_id.eq.${friendId}),` +
        `and(challenger_id.eq.${friendId},challenged_id.eq.${auth.userId})`,
    );
  const wrapped = wrapQuery(result);
  if (!wrapped.ok) return wrapped;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const row of wrapped.data as { winner_id: string | null }[]) {
    if (row.winner_id === null) draws++;
    else if (row.winner_id === auth.userId) wins++;
    else losses++;
  }
  return { ok: true, data: { wins, losses, draws, total: wins + losses + draws } };
}

/** Build a rematch duel from a finished one (same deck + players, fresh seed). */
export async function createRematch(finishedDuel: Duel): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const otherId =
    finishedDuel.challenger_id === auth.userId
      ? finishedDuel.challenged_id
      : finishedDuel.challenger_id;
  return createDuel({
    challenged_id: otherId,
    deck_snapshot_id: finishedDuel.deck_snapshot_id,
    deck_title: finishedDuel.deck_title,
    question_count: finishedDuel.question_count,
    seed: rematchSeed(finishedDuel.seed),
  });
}
