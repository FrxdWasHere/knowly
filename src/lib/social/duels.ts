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
 * Winner determination is mirrored server-side by the `duels_guard`
 * trigger (score → time → hints), which recomputes `winner_id` and —
 * since the party-pin/score-guard migration — makes terminal duels and
 * each side's submitted result write-once. The client guards in
 * `submitDuelResult` are defence-in-depth, not the enforcement. The
 * two-submit race (both sides finishing at once) is handled two ways:
 * `submitDuelResult` re-reads the row before the final update when the
 * duel would otherwise stay active, and a stuck row — both scores
 * posted, still "active" — is repaired on read (`getDuel`) and on list
 * load (see `loadDuels` in the Duels route), so it can never wedge.
 */
import {
  getSocialClient,
  requireSocialUser,
  socialError,
  wrapQuery,
  type SocialResult,
} from "./social-client";
import { decideDuelWinner, isDuelExpired, rematchSeed, type DuelSide } from "./duel-scoring";
import { areFriends } from "./friendships";
import { demoGetDuel, demoGetHeadToHead, demoListMyDuels, isDemoSocialActive } from "./demo-social";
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

/**
 * Hard cap on duel length (CodeRabbit PR #127 #25): the challenge
 * picker caps at this, and `createDuel` enforces it in the data layer
 * so no caller can publish a snapshot / row for a longer duel.
 */
export const MAX_DUEL_QUESTIONS = 200;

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
  if (!Number.isInteger(input.question_count) || input.question_count <= 0) {
    return socialError("unknown", "A duel needs at least one question.");
  }
  if (input.question_count > MAX_DUEL_QUESTIONS) {
    return socialError("unknown", `A duel can have at most ${MAX_DUEL_QUESTIONS} questions.`);
  }
  // Item 78: the "challenge a friend" picker is not the enforcement —
  // the data layer checks friendship itself, mirroring the RPC-level
  // checks `create_dm_thread` / `create_group_thread` do for chat. The
  // score-guard migration also enforces accepted-friendship in
  // `duels_guard` INSERT; this check stays for a friendly error.
  const friends = await areFriends(input.challenged_id);
  if (!friends.ok) return friends;
  if (!friends.data) {
    return socialError(
      "forbidden",
      "You can only duel your friends — send a friend request first.",
    );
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

/**
 * True when a duel row has both results posted but is still marked
 * "active" — the wedge left by the two-submit race (Item 11). The
 * winner is fully determined by the stored scores, so the row can be
 * completed without any new input.
 */
export function isStuckDuel(duel: Duel): boolean {
  return (
    duel.status === "active" && duel.challenger_score !== null && duel.challenged_score !== null
  );
}

/**
 * Complete a stuck duel (Item 11): recompute the winner from the stored
 * results and write status "completed" + winner_id. Returns the duel as
 * written (the patch merged onto the row, so the caller sees the duel as
 * written even if the echoed row is stale). A row whose stored results
 * do not decide a winner is returned unchanged.
 */
export async function repairStuckDuel(duel: Duel): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const challengerResult = toDuelResult(
    duel.challenger_score,
    duel.challenger_time_ms,
    duel.challenger_hints_used,
    duel.question_count,
  );
  const challengedResult = toDuelResult(
    duel.challenged_score,
    duel.challenged_time_ms,
    duel.challenged_hints_used,
    duel.question_count,
  );
  const outcome = decideDuelWinner(challengerResult, challengedResult);
  // Only a stuck ACTIVE row is repaired; terminal rows are immutable
  // (duels_guard rejects any update to them).
  if (outcome === "incomplete" || duel.status !== "active") return { ok: true, data: duel };
  // `as const` keeps status a literal, so the merged row below still
  // types as a Duel (a TablesUpdate-typed patch would widen it to string).
  const patch = {
    status: "completed" as const,
    winner_id:
      outcome === "challenger"
        ? duel.challenger_id
        : outcome === "challenged"
          ? duel.challenged_id
          : null,
  };
  const updated = await client.from("duels").update(patch).eq("id", duel.id).select("*").single();
  const wrapped = wrapQuery(updated, "Could not complete the duel.") as SocialResult<Duel>;
  if (!wrapped.ok) return wrapped;
  return { ok: true, data: { ...wrapped.data, ...patch } };
}

/** One duel by id (RLS: participants only). */
export async function getDuel(duelId: string): Promise<SocialResult<Duel>> {
  // Feature 139: the signed-out demo serves its seeded duels.
  if (await isDemoSocialActive()) return demoGetDuel(duelId);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client.from("duels").select("*").eq("id", duelId).single();
  const wrapped = wrapQuery(result, "Duel not found.") as SocialResult<Duel>;
  if (!wrapped.ok) return wrapped;
  // Repair sweep (Item 11): a duel both sides finished but still marked
  // active is a wedge from the two-submit race — complete it now, so the
  // detail page never shows it stuck. A failed repair never fails the
  // read; the raw row is returned instead.
  if (isStuckDuel(wrapped.data)) {
    const repaired = await repairStuckDuel(wrapped.data);
    if (repaired.ok) return repaired;
  }
  return wrapped;
}

/** My duels, newest first. Pass a status to filter (e.g. "pending" for the inbox). */
export async function listMyDuels(status?: Duel["status"]): Promise<SocialResult<Duel[]>> {
  // Feature 139: the signed-out demo serves its seeded duels.
  if (await isDemoSocialActive()) return demoListMyDuels(status);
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
 * Race-condition fix (Item 11): when this submit would leave the duel
 * active, the opponent may have submitted between my first read and now —
 * so re-read the duel row immediately before the final update and
 * recompute, letting the second writer complete the duel instead of both
 * writers leaving it "active". The residual window (both re-reads landing
 * before either write) is closed by the repair sweep: `getDuel` and the
 * Duels list complete a row that already has both scores.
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
  const current = await getDuel(duelId);
  if (!current.ok) return current;
  let duel = current.data;

  if (duel.status === "completed" || duel.status === "declined" || duel.status === "expired") {
    return socialError("conflict", `This duel is already ${duel.status}.`);
  }
  if (isDuelExpired(duel.expires_at)) {
    return socialError("conflict", "This duel has expired.");
  }

  // Client guards (defence-in-depth; duels_guard enforces server-side):
  // only a participant may submit, only once, with in-bounds numbers.
  // Previously a non-participant defaulted to the "challenged" side and
  // a participant could rewrite their own score after seeing the
  // opponent's — including after completion.
  if (duel.challenger_id !== auth.userId && duel.challenged_id !== auth.userId) {
    return socialError("forbidden", "You are not a player in this duel.");
  }
  const side: DuelSide = duel.challenger_id === auth.userId ? "challenger" : "challenged";
  const alreadyPlayed =
    side === "challenger"
      ? duel.challenger_completed_at !== null || duel.challenger_score !== null
      : duel.challenged_completed_at !== null || duel.challenged_score !== null;
  if (alreadyPlayed) {
    return socialError("conflict", "You've already played this duel — your result is in.");
  }
  if (
    !Number.isInteger(result.score) ||
    result.score < 0 ||
    result.score > duel.question_count ||
    !Number.isFinite(result.time_ms) ||
    result.time_ms < 0 ||
    !Number.isInteger(result.hints_used) ||
    result.hints_used < 0
  ) {
    return socialError("unknown", "That duel result is out of range and was not saved.");
  }
  const completedAt = new Date().toISOString();

  // Build the result objects using the latest duel data (after potential re-read)
  const buildResults = (d: Duel) => {
    const challengerResult =
      side === "challenger"
        ? result
        : toDuelResult(
            d.challenger_score,
            d.challenger_time_ms,
            d.challenger_hints_used,
            d.question_count,
          );
    const challengedResult =
      side === "challenged"
        ? result
        : toDuelResult(
            d.challenged_score,
            d.challenged_time_ms,
            d.challenged_hints_used,
            d.question_count,
          );
    return { challengerResult, challengedResult };
  };

  let { challengerResult, challengedResult } = buildResults(duel);
  let outcome = decideDuelWinner(challengerResult, challengedResult);

  // If this submit would leave the duel active, the opponent may have
  // submitted between my first read and now — re-read immediately
  // before the update and recompute, so the second writer completes the
  // duel instead of both writers leaving it "active".
  if (outcome === "incomplete") {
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

  const sidePatch: TablesUpdate<"duels"> =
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

  // `as const` keeps status a literal, so the merged row below still
  // types as a Duel (a TablesUpdate-typed patch would widen it to string).
  const patch =
    outcome !== "incomplete"
      ? {
          ...sidePatch,
          status: "completed" as const,
          winner_id:
            outcome === "challenger"
              ? duel.challenger_id
              : outcome === "challenged"
                ? duel.challenged_id
                : null,
        }
      : { ...sidePatch, status: "active" as const };

  // Write-once at the query level too: the row must still be
  // pending/active and my side must still be unplayed, so a concurrent
  // or replayed submit matches zero rows instead of rewriting a score.
  const myCompletedAtColumn =
    side === "challenger" ? "challenger_completed_at" : "challenged_completed_at";
  const updated = await client
    .from("duels")
    .update(patch)
    .eq("id", duelId)
    .in("status", ["pending", "active"])
    .is(myCompletedAtColumn, null)
    .select("*")
    .single();
  const wrapped = wrapQuery(updated, "Could not save the duel result.") as SocialResult<Duel>;
  if (!wrapped.ok) return wrapped;
  // The update just wrote exactly these fields; merge them onto the
  // echoed row so the caller sees the duel as written even if the echoed
  // row is stale (a concurrent submit, or a client echoing the
  // pre-update row).
  return { ok: true, data: { ...wrapped.data, ...patch } };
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

/**
 * Withdraw a challenge I sent (challenger side, while pending). Mirrors
 * `declineDuel`'s eq-guards, on the challenger side. The row lands as
 * "declined": the `duels` status check constraint only allows
 * pending/active/completed/declined/expired, so there is no separate
 * "cancelled" value — the challenge was called off before play, which is
 * what "declined" means here (report item #83).
 */
export async function cancelDuel(duelId: string): Promise<SocialResult<Duel>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("duels")
    .update({ status: "declined" })
    .eq("id", duelId)
    .eq("challenger_id", auth.userId)
    .eq("status", "pending")
    .select("*")
    .single();
  return wrapQuery(result, "Could not withdraw the challenge.") as SocialResult<Duel>;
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
  // Feature 139: the signed-out demo serves its seeded duels.
  if (await isDemoSocialActive()) return demoGetHeadToHead(friendId);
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
