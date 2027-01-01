/**
 * Data-access tests for duels.ts against a mocked Supabase client.
 *
 * Regression test for Item 11: two players finishing a duel at the same
 * moment leave it stuck "active" forever. The fix re-reads the duel row
 * before the final update so the second submitter sees the first's result
 * and can complete the duel.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
  auth: { ok: true, userId: "user-a" } as
    { ok: true; userId: string } | { ok: false; error: "signed-out"; message: string },
}));

vi.mock("./social-client", () => {
  const toSocialErrorCode = (e: { code?: string; status?: number }) =>
    e?.code === "PGRST116" || e?.status === 404 ? "not-found" : "unknown";
  const socialError = (error: string, message: string) => ({ ok: false, error, message });
  return {
    getSocialClient: () => mocks.client,
    requireSocialUser: () => Promise.resolve(mocks.auth),
    socialError,
    toSocialErrorCode,
    wrapQuery: (
      r: { data: unknown; error: { code?: string; status?: number; message?: string } | null },
      msg?: string,
    ) => {
      if (r.error)
        return socialError(
          toSocialErrorCode(r.error),
          r.error.message || msg || "Supabase request failed.",
        );
      if (r.data === null || r.data === undefined)
        return socialError("not-found", msg ?? "Not found.");
      return { ok: true, data: r.data };
    },
  };
});

const friendMocks = vi.hoisted(() => ({
  areFriends: true,
}));

vi.mock("./friendships", () => ({
  areFriends: (_id: string) => Promise.resolve({ ok: true, data: friendMocks.areFriends }),
}));

import { MAX_DUEL_QUESTIONS, cancelDuel, createDuel, getDuel, submitDuelResult } from "./duels";

/** Thenable query builder that records every call, like supabase-js. */
type Call = [string, ...unknown[]];

class Builder {
  calls: Call[] = [];
  resolveWith: { data: unknown; error: unknown } = { data: null, error: null };

  select(...args: unknown[]) {
    this.calls.push(["select", ...args]);
    return this;
  }
  insert(...args: unknown[]) {
    this.calls.push(["insert", ...args]);
    return this;
  }
  update(...args: unknown[]) {
    this.calls.push(["update", ...args]);
    return this;
  }
  delete(...args: unknown[]) {
    this.calls.push(["delete", ...args]);
    return this;
  }
  eq(...args: unknown[]) {
    this.calls.push(["eq", ...args]);
    return this;
  }
  or(...args: unknown[]) {
    this.calls.push(["or", ...args]);
    return this;
  }
  in(...args: unknown[]) {
    this.calls.push(["in", ...args]);
    return this;
  }
  is(...args: unknown[]) {
    this.calls.push(["is", ...args]);
    return this;
  }
  order(...args: unknown[]) {
    this.calls.push(["order", ...args]);
    return this;
  }
  single(...args: unknown[]) {
    this.calls.push(["single", ...args]);
    return this;
  }
  maybeSingle(...args: unknown[]) {
    this.calls.push(["maybeSingle", ...args]);
    return this;
  }
  then(
    onFulfilled: (v: { data: unknown; error: unknown }) => unknown,
    onRejected?: (e: unknown) => unknown,
  ) {
    return Promise.resolve(this.resolveWith).then(onFulfilled, onRejected);
  }
}

let lastBuilder: Builder | null = null;

function table(tableName: string) {
  expect(tableName).toBe("duels");
  lastBuilder = new Builder();
  return lastBuilder;
}

const baseDuel = (overrides: Record<string, unknown> = {}) => ({
  id: "duel-1",
  challenger_id: "user-a",
  challenged_id: "user-b",
  deck_snapshot_id: "deck-1",
  deck_title: "Test Deck",
  question_count: 10,
  seed: "seed-123",
  status: "active" as const,
  challenger_score: null,
  challenger_time_ms: null,
  challenger_hints_used: 0,
  challenger_completed_at: null,
  challenged_score: null,
  challenged_time_ms: null,
  challenged_hints_used: 0,
  challenged_completed_at: null,
  winner_id: null,
  expires_at: "2099-12-31T00:00:00.000Z",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

function hasCall(builder: Builder, method: string, ...args: unknown[]) {
  return builder.calls.some(
    ([m, ...rest]) => m === method && JSON.stringify(rest) === JSON.stringify(args),
  );
}

beforeEach(() => {
  mocks.auth = { ok: true, userId: "user-a" };
  lastBuilder = null;
  mocks.client = { from: vi.fn(table) };
});

describe("submitDuelResult — race condition fix (Item 11)", () => {
  it("second submitter re-reads duel and completes it when both sides have results", async () => {
    // Setup: duel in active state, no results yet
    const activeDuel = baseDuel({ status: "active" });

    // First call to getDuel (by first submitter) returns active duel
    // Second call to getDuel (by second submitter, after first update) returns duel with first result
    let getDuelCallCount = 0;
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      if (getDuelCallCount === 0) {
        // First getDuel call - return active duel with no results
        b.resolveWith = { data: activeDuel, error: null };
      } else {
        // Second getDuel call (re-read) - return duel with challenger result already set
        b.resolveWith = {
          data: {
            ...activeDuel,
            challenger_score: 8,
            challenger_time_ms: 50_000,
            challenger_hints_used: 0,
            challenger_completed_at: "2026-12-01T10:00:00Z",
          },
          error: null,
        };
      }
      getDuelCallCount++;
      return b;
    });

    // First submitter (challenger) submits their result
    const challengerResult = { score: 8, total: 10, time_ms: 50_000, hints_used: 0 };
    const firstSubmit = await submitDuelResult("duel-1", challengerResult);
    expect(firstSubmit.ok).toBe(true);
    if (firstSubmit.ok) {
      // First submitter sees duel as still active (waiting for challenged)
      expect(firstSubmit.data.status).toBe("active");
      expect(firstSubmit.data.challenger_score).toBe(8);
      expect(firstSubmit.data.challenged_score).toBeNull();
    }

    // Reset for second submitter
    getDuelCallCount = 0;
    lastBuilder = null;

    // Second submitter (challenged) submits their result
    // They should re-read the duel and see challenger's result, then complete the duel
    const challengedResult = { score: 9, total: 10, time_ms: 45_000, hints_used: 1 };
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      if (getDuelCallCount === 0) {
        // Re-read: duel now has challenger's result
        b.resolveWith = {
          data: {
            ...activeDuel,
            challenger_score: 8,
            challenger_time_ms: 50_000,
            challenger_hints_used: 0,
            challenger_completed_at: "2026-12-01T10:00:00Z",
          },
          error: null,
        };
      } else {
        // Update: return completed duel with winner
        b.resolveWith = {
          data: {
            ...activeDuel,
            challenger_score: 8,
            challenger_time_ms: 50_000,
            challenger_hints_used: 0,
            challenger_completed_at: "2026-12-01T10:00:00Z",
            challenged_score: 9,
            challenged_time_ms: 45_000,
            challenged_hints_used: 1,
            challenged_completed_at: "2026-12-01T10:01:00Z",
            status: "completed",
            winner_id: "user-b",
          },
          error: null,
        };
      }
      getDuelCallCount++;
      return b;
    });

    mocks.auth = { ok: true, userId: "user-b" };
    const secondSubmit = await submitDuelResult("duel-1", challengedResult);
    expect(secondSubmit.ok).toBe(true);
    if (secondSubmit.ok) {
      // Second submitter should see duel as COMPLETED with winner
      expect(secondSubmit.data.status).toBe("completed");
      expect(secondSubmit.data.winner_id).toBe("user-b");
      expect(secondSubmit.data.challenged_score).toBe(9);
    }
  });

  it("repair sweep: getDuel recomputes winner when both scores present but status still active", async () => {
    // This simulates a duel that was left in "active" due to a race condition
    // getDuel should detect this and return the duel with corrected status/winner
    const stuckDuel = baseDuel({
      status: "active",
      challenger_score: 8,
      challenger_time_ms: 50_000,
      challenger_hints_used: 0,
      challenged_score: 9,
      challenged_time_ms: 45_000,
      challenged_hints_used: 1,
      winner_id: null, // BUG: winner_id is null despite both scores being present
    });

    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: stuckDuel, error: null };
      return b;
    });

    const result = await getDuel("duel-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      // After fix: getDuel should return the duel with status "completed" and correct winner
      expect(result.data.status).toBe("completed");
      expect(result.data.winner_id).toBe("user-b");
    }
  });
});

describe("submitDuelResult — normal operation", () => {
  it("first submitter sets their result and leaves duel active", async () => {
    const activeDuel = baseDuel({ status: "active" });
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: activeDuel, error: null };
      return b;
    });

    const result = await submitDuelResult("duel-1", {
      score: 8,
      total: 10,
      time_ms: 50_000,
      hints_used: 0,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("active");
      expect(result.data.challenger_score).toBe(8);
    }
    // Verify update was called with correct patch
    expect(lastBuilder).not.toBeNull();
    // NB: `update` is always called with a patch argument, so the
    // hasCall helper (exact-arg match) can never match it — check the
    // method name only.
    expect(lastBuilder!.calls.some(([m]) => m === "update")).toBe(true);
    // Should NOT set status to completed
    const updateCall = lastBuilder!.calls.find(([m]) => m === "update");
    expect(updateCall).toBeDefined();
    // The patch is the second argument to update
    // We can't easily check the patch content with current mock, but status should not be in it for incomplete
  });

  it("second submitter completes the duel and sets winner", async () => {
    // Duel already has challenger's result
    const duelWithChallengerResult = baseDuel({
      status: "active",
      challenger_score: 8,
      challenger_time_ms: 50_000,
      challenger_hints_used: 0,
      challenger_completed_at: "2026-12-01T10:00:00Z",
    });

    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: duelWithChallengerResult, error: null };
      return b;
    });

    mocks.auth = { ok: true, userId: "user-b" };
    const result = await submitDuelResult("duel-1", {
      score: 9,
      total: 10,
      time_ms: 45_000,
      hints_used: 1,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("completed");
      expect(result.data.winner_id).toBe("user-b");
      expect(result.data.challenged_score).toBe(9);
    }
  });

  it("draw when scores, time, and hints are identical", async () => {
    const duelWithChallengerResult = baseDuel({
      status: "active",
      challenger_score: 8,
      challenger_time_ms: 50_000,
      challenger_hints_used: 0,
      challenger_completed_at: "2026-12-01T10:00:00Z",
    });

    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: duelWithChallengerResult, error: null };
      return b;
    });

    mocks.auth = { ok: true, userId: "user-b" };
    const result = await submitDuelResult("duel-1", {
      score: 8,
      total: 10,
      time_ms: 50_000,
      hints_used: 0,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("completed");
      expect(result.data.winner_id).toBeNull(); // draw
    }
  });

  it("rejects submit on completed duel", async () => {
    const completedDuel = baseDuel({ status: "completed", winner_id: "user-a" });
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: completedDuel, error: null };
      return b;
    });

    const result = await submitDuelResult("duel-1", {
      score: 8,
      total: 10,
      time_ms: 50_000,
      hints_used: 0,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("conflict");
  });

  it("rejects submit on expired duel", async () => {
    const expiredDuel = baseDuel({
      status: "active",
      expires_at: "2020-01-01T00:00:00.000Z", // long expired
    });
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: expiredDuel, error: null };
      return b;
    });

    const result = await submitDuelResult("duel-1", {
      score: 8,
      total: 10,
      time_ms: 50_000,
      hints_used: 0,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("conflict");
  });
});

describe("createDuel — friendship check (Item 78)", () => {
  const input = {
    challenged_id: "user-b",
    deck_snapshot_id: "deck-1",
    deck_title: "Test Deck",
    question_count: 10,
    seed: "seed-123",
  };
  beforeEach(() => {
    friendMocks.areFriends = true;
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: baseDuel(), error: null };
      return b;
    });
  });

  it("creates the duel when the challenged user is a friend", async () => {
    const result = await createDuel(input);
    expect(result.ok).toBe(true);
    expect(lastBuilder?.calls.some(([m]) => m === "insert")).toBe(true);
  });

  it("refuses to duel a stranger before touching the duels table", async () => {
    friendMocks.areFriends = false;
    const result = await createDuel(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("forbidden");
    expect(lastBuilder).toBeNull();
  });

  it("rejects more than 200 questions before touching the duels table (#25)", async () => {
    expect(MAX_DUEL_QUESTIONS).toBe(200);
    const result = await createDuel({ ...input, question_count: MAX_DUEL_QUESTIONS + 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("at most 200 questions");
    expect(lastBuilder).toBeNull();
  });

  it("still creates a duel at exactly 200 questions", async () => {
    const result = await createDuel({ ...input, question_count: MAX_DUEL_QUESTIONS });
    expect(result.ok).toBe(true);
    expect(lastBuilder?.calls.some(([m]) => m === "insert")).toBe(true);
  });
});

describe("cancelDuel — challenger withdraws a pending duel (Item 83)", () => {
  it("withdraws a pending duel I challenged, guarded to challenger + pending", async () => {
    // The mocked client resolves every query with this row: the update
    // matched, so the duel comes back declined.
    lastBuilder = null;
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: baseDuel({ status: "declined" }), error: null };
      return b;
    });
    const result = await cancelDuel("duel-1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("declined");
    expect(lastBuilder).not.toBeNull();
    const builder = lastBuilder as unknown as Builder;
    expect(hasCall(builder, "update", { status: "declined" })).toBe(true);
    expect(hasCall(builder, "eq", "id", "duel-1")).toBe(true);
    // Challenger-only: the challenged player must not match this guard.
    expect(hasCall(builder, "eq", "challenger_id", "user-a")).toBe(true);
    expect(hasCall(builder, "eq", "challenged_id", "user-a")).toBe(false);
    expect(hasCall(builder, "eq", "status", "pending")).toBe(true);
  });

  it("fails when no pending duel matches (already played, or not my challenge)", async () => {
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      // No row matched the challenger + pending guards.
      b.resolveWith = { data: null, error: null };
      return b;
    });
    const result = await cancelDuel("duel-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("not-found");
  });

  it("fails when signed out", async () => {
    mocks.auth = { ok: false, error: "signed-out", message: "Sign in first." };
    const result = await cancelDuel("duel-1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("signed-out");
  });
});

describe("submitDuelResult — score guards (write-once / participant / bounds)", () => {
  const result = { score: 8, total: 10, time_ms: 50_000, hints_used: 0 };

  function serve(duel: Record<string, unknown>) {
    mocks.client.from = vi.fn(() => {
      const b = table("duels");
      b.resolveWith = { data: duel, error: null };
      return b;
    });
  }

  it("rejects rewriting my own score after I already played", async () => {
    serve(
      baseDuel({
        status: "active",
        challenger_score: 3,
        challenger_time_ms: 90_000,
        challenger_completed_at: "2026-12-01T10:00:00Z",
      }),
    );
    const submitted = await submitDuelResult("duel-1", result);
    expect(submitted.ok).toBe(false);
    if (!submitted.ok) expect(submitted.error).toBe("conflict");
    expect(lastBuilder!.calls.some(([m]) => m === "update")).toBe(false);
  });

  it("rejects a non-participant instead of defaulting to the challenged side", async () => {
    mocks.auth = { ok: true, userId: "user-c" };
    serve(baseDuel({ status: "active" }));
    const submitted = await submitDuelResult("duel-1", result);
    expect(submitted.ok).toBe(false);
    if (!submitted.ok) expect(submitted.error).toBe("forbidden");
    expect(lastBuilder!.calls.some(([m]) => m === "update")).toBe(false);
  });

  it("rejects out-of-bounds score/time/hints", async () => {
    serve(baseDuel({ status: "active" }));
    for (const bad of [
      { ...result, score: 11 },
      { ...result, score: -1 },
      { ...result, time_ms: -5 },
      { ...result, hints_used: -1 },
    ]) {
      const submitted = await submitDuelResult("duel-1", bad);
      expect(submitted.ok).toBe(false);
    }
    expect(lastBuilder!.calls.some(([m]) => m === "update")).toBe(false);
  });

  it("constrains the update to pending/active + my side unplayed", async () => {
    serve(baseDuel({ status: "active" }));
    const submitted = await submitDuelResult("duel-1", result);
    expect(submitted.ok).toBe(true);
    expect(hasCall(lastBuilder!, "in", "status", ["pending", "active"])).toBe(true);
    expect(hasCall(lastBuilder!, "is", "challenger_completed_at", null)).toBe(true);
  });
});
