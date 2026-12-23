import { beforeEach, describe, expect, it, vi } from "vitest";

// Controllable Supabase stub for the cleanup/discard rules below: the
// codec tests never touch it.
const supabaseState = vi.hoisted(() => ({
  rpcError: null as { message: string; code?: string } | null,
  probeError: null as { message: string; code?: string } | null,
  manifestResult: { data: null, error: null } as {
    data: { updated_at: string } | null;
    error: { message: string; code?: string } | null;
  },
  rpcCalls: [] as [string, Record<string, unknown>][],
  chunkDeletes: [] as [string, string][],
  chunkUpsertError: null as { message: string; code?: string } | null,
  formatProbeError: null as { message: string; code?: string } | null,
  manifestUpdates: 0,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      supabaseState.rpcCalls.push([fn, args]);
      return { error: supabaseState.rpcError };
    },
    from: (table: string) => {
      if (table === "user_app_state_chunks") {
        return {
          upsert: async () => ({ error: supabaseState.chunkUpsertError }),
          select: () => ({
            eq: () => ({
              limit: async () => ({ data: [], error: supabaseState.probeError }),
              eq: () => ({
                order: () => ({
                  range: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: (_column: string, userId: string) => ({
              eq: (_column2: string, generation: string) => {
                supabaseState.chunkDeletes.push([userId, generation]);
                return Promise.resolve({ error: null });
              },
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: supabaseState.formatProbeError }),
          }),
        }),
        update: () => {
          supabaseState.manifestUpdates += 1;
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => supabaseState.manifestResult,
                }),
              }),
            }),
          };
        },
      };
    },
  },
}));
import {
  assertRawBytesWithinCeiling,
  checkSnapshotSize,
  decodeSnapshot,
  describeSnapshotSize,
  encodeSnapshot,
  reclaimObsoleteChunks,
  replaceCloudAppState,
  MAX_CLOUD_RAW_BYTES,
  MAX_CLOUD_SNAPSHOT_BYTES,
  snapshotByteSize,
  SYNC_CHUNK_RAW_BYTES,
  unwrapSyncManifest,
  wrapSyncManifest,
  type CloudSnapshot,
} from "./cloud-app-state";

// Unlimited sync: a library past the old 10 MB single-row ceiling must
// compress, chunk, reassemble and integrity-check losslessly.

function snapshotWithDecks(count: number, padBytes = 0): CloudSnapshot {
  return {
    decks: Array.from({ length: count }, (_, i) => ({
      id: `deck-${i}`,
      title: "x".repeat(padBytes),
      questions: [],
    })),
    courses: [],
    modules: [],
    restorePoints: [],
    notes: { notebooks: [], pages: [] },
  } as unknown as CloudSnapshot;
}

/** Deterministic pseudo-random text: gzip cannot shrink it much. */
function incompressible(chars: number): string {
  // Random bytes as base64: ~6 bits of entropy per character, so gzip
  // can only shave the encoding overhead, never collapse it.
  const bytes = new Uint8Array(Math.ceil((chars * 3) / 4));
  for (let i = 0; i < bytes.length; i += 65536) {
    crypto.getRandomValues(bytes.subarray(i, i + 65536));
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).slice(0, chars);
}

describe("snapshotByteSize / describeSnapshotSize", () => {
  it("measures the serialised payload", () => {
    const snapshot = snapshotWithDecks(2);
    expect(snapshotByteSize(snapshot)).toBe(
      new TextEncoder().encode(JSON.stringify(snapshot)).length,
    );
  });

  it("describes the breakdown as counts, never content", () => {
    const description = describeSnapshotSize(snapshotWithDecks(2));
    expect(description).toContain("2 decks");
    expect(description).not.toContain("deck-0");
  });

  it("no longer refuses a library over the old ceiling", () => {
    const snapshot = snapshotWithDecks(1, MAX_CLOUD_SNAPSHOT_BYTES + 1024);
    expect(() => checkSnapshotSize(snapshot)).not.toThrow();
  });
});

describe("encodeSnapshot / decodeSnapshot (unlimited sync)", () => {
  it("round-trips a small library", async () => {
    const snapshot = snapshotWithDecks(3, 100);
    const encoded = await encodeSnapshot(snapshot);
    expect(await decodeSnapshot(encoded.manifest, encoded.chunks)).toEqual(snapshot);
  });

  it("round-trips a >10 MB library like Fred's (23 decks, compressible)", async () => {
    // ~12.5 MB of realistic repeated study text across 23 decks.
    const sentence = "Photosynthesis converts light energy into chemical energy. ";
    const snapshot = {
      decks: Array.from({ length: 23 }, (_, i) => ({
        id: `deck-${i}`,
        title: `Deck ${i}`,
        questions: Array.from({ length: 500 }, (_, q) => ({
          id: `q-${q}`,
          question: sentence.repeat(12),
          answer: sentence.repeat(6),
        })),
      })),
      courses: Array.from({ length: 9 }, (_, i) => ({ id: `course-${i}` })),
      modules: Array.from({ length: 13 }, (_, i) => ({ id: `module-${i}` })),
      restorePoints: [],
      notes: { notebooks: [], pages: [] },
    } as unknown as CloudSnapshot;
    expect(snapshotByteSize(snapshot)).toBeGreaterThan(MAX_CLOUD_SNAPSHOT_BYTES);
    const encoded = await encodeSnapshot(snapshot);
    // Compression alone brings this shape far under the legacy row cap.
    expect(encoded.manifest.compressedBytes).toBeLessThan(MAX_CLOUD_SNAPSHOT_BYTES / 4);
    expect(await decodeSnapshot(encoded.manifest, encoded.chunks)).toEqual(snapshot);
  });

  // Explicit timeout: this round-trips >12 MB through gzip + base64 and
  // takes ~3 s unloaded, so the 5 s default flakes under CI load
  // (observed in the Phase 9 full-suite run).
  it("chunks an incompressible >10 MB library and round-trips it", async () => {
    const snapshot = snapshotWithDecks(1, 0);
    (snapshot.decks as unknown as { title: string }[])[0].title = incompressible(
      MAX_CLOUD_SNAPSHOT_BYTES + 2 * 1024 * 1024,
    );
    const encoded = await encodeSnapshot(snapshot);
    expect(encoded.chunks.length).toBeGreaterThan(10);
    for (const chunk of encoded.chunks) {
      // Every chunk row stays under the migration's per-row check.
      expect(chunk.length).toBeLessThanOrEqual(1024 * 1024);
      expect(chunk.length).toBeLessThanOrEqual(Math.ceil(SYNC_CHUNK_RAW_BYTES / 3) * 4);
    }
    expect(await decodeSnapshot(encoded.manifest, encoded.chunks)).toEqual(snapshot);
  }, 20_000);

  it("refuses a backup with a missing chunk", async () => {
    const encoded = await encodeSnapshot(snapshotWithDecks(1, 600_000));
    await expect(decodeSnapshot(encoded.manifest, encoded.chunks.slice(1))).rejects.toThrow(
      /incomplete/,
    );
  });

  it("refuses a tampered chunk", async () => {
    const encoded = await encodeSnapshot(snapshotWithDecks(2, 1000));
    const tampered = [...encoded.chunks];
    tampered[0] = (tampered[0][0] === "A" ? "B" : "A") + tampered[0].slice(1);
    await expect(decodeSnapshot(encoded.manifest, tampered)).rejects.toThrow();
  });
});

describe("raw-size ceiling (writer and reader agree)", () => {
  it("refuses a snapshot past the reader's 256 MiB ceiling before upload", () => {
    expect(() => assertRawBytesWithinCeiling(MAX_CLOUD_RAW_BYTES)).not.toThrow();
    expect(() => assertRawBytesWithinCeiling(MAX_CLOUD_RAW_BYTES + 1)).toThrow(/too large to sync/);
  });

  it("refuses to open a manifest declaring more than the ceiling", async () => {
    const encoded = await encodeSnapshot(snapshotWithDecks(1, 100));
    const oversized = { ...encoded.manifest, rawBytes: MAX_CLOUD_RAW_BYTES + 1 };
    await expect(decodeSnapshot(oversized, encoded.chunks)).rejects.toThrow();
  });
});

describe("sync manifest envelope", () => {
  it("array-wraps manifests so a legacy client refuses instead of seeing an empty library", async () => {
    const encoded = await encodeSnapshot(snapshotWithDecks(1, 100));
    const wrapped = wrapSyncManifest(encoded.manifest);
    // The legacy snapshot check rejects arrays outright.
    expect(Array.isArray(wrapped)).toBe(true);
    expect(unwrapSyncManifest(wrapped)).toEqual(encoded.manifest);
  });

  it("still reads the bare-object manifest the first build wrote", async () => {
    const encoded = await encodeSnapshot(snapshotWithDecks(1, 100));
    expect(unwrapSyncManifest(encoded.manifest)).toEqual(encoded.manifest);
    expect(unwrapSyncManifest({ decks: [] })).toBeNull();
    expect(unwrapSyncManifest(["__knowly_sync", { decks: [] }])).toBeNull();
  });
});

describe("reclaimObsoleteChunks (locked sweep only, no client fallback)", () => {
  beforeEach(() => {
    supabaseState.rpcError = null;
    supabaseState.probeError = null;
    supabaseState.rpcCalls = [];
    supabaseState.chunkDeletes = [];
    supabaseState.chunkUpsertError = null;
    supabaseState.formatProbeError = null;
    supabaseState.manifestUpdates = 0;
  });

  it("binds the sweep to the account that started it", async () => {
    await reclaimObsoleteChunks("user-a", { force: true });
    expect(supabaseState.rpcCalls).toEqual([
      ["prune_user_app_state_chunks", { p_grace_seconds: 0, p_expected_user: "user-a" }],
    ]);
  });

  it("binds erase cleanup to the exact empty revision committed", async () => {
    await reclaimObsoleteChunks("user-a", {
      force: true,
      expectedUpdatedAt: "2026-12-17T06:00:00.000Z",
    });
    expect(supabaseState.rpcCalls).toEqual([
      [
        "prune_user_app_state_chunks",
        {
          p_grace_seconds: 0,
          p_expected_user: "user-a",
          p_expected_updated_at: "2026-12-17T06:00:00.000Z",
        },
      ],
    ]);
  });

  it("reports a superseded erase instead of confirming it (CodeRabbit, PR #93)", async () => {
    supabaseState.rpcError = {
      message: "sync erase superseded by a newer cloud copy",
      code: "P0001",
    };
    await expect(
      reclaimObsoleteChunks("user-a", {
        force: true,
        expectedUpdatedAt: "2026-12-17T06:00:00.000Z",
      }),
    ).rejects.toThrow(/not confirmed/);
    expect(supabaseState.chunkDeletes).toEqual([]);
  });

  it("defers routine cleanup when the RPC is unavailable instead of deleting unlocked", async () => {
    supabaseState.rpcError = { message: "function does not exist", code: "PGRST202" };
    await expect(reclaimObsoleteChunks("user-a")).resolves.toBeUndefined();
    expect(supabaseState.chunkDeletes).toEqual([]);
  });

  it("refuses to confirm erase when the sweep cannot run but chunks may exist", async () => {
    supabaseState.rpcError = { message: "function does not exist", code: "PGRST202" };
    await expect(reclaimObsoleteChunks("user-a", { force: true })).rejects.toThrow(
      /could not be deleted yet/,
    );
    expect(supabaseState.chunkDeletes).toEqual([]);
  });

  it("confirms erase when the chunk table does not exist (nothing to delete)", async () => {
    supabaseState.rpcError = { message: "function does not exist", code: "PGRST202" };
    supabaseState.probeError = {
      message: 'relation "user_app_state_chunks" does not exist',
      code: "42P01",
    };
    await expect(reclaimObsoleteChunks("user-a", { force: true })).resolves.toBeUndefined();
  });

  it("never confirms erase on a PostgREST schema-cache miss (PGRST205 is not proof)", async () => {
    supabaseState.rpcError = { message: "function does not exist", code: "PGRST202" };
    supabaseState.probeError = {
      message: "Could not find the table 'public.user_app_state_chunks' in the schema cache",
      code: "PGRST205",
    };
    await expect(reclaimObsoleteChunks("user-a", { force: true })).rejects.toThrow(
      /could not be deleted yet/,
    );
  });
});

describe("pre-migration inline sync (CodeRabbit, PR #93)", () => {
  // >10 MB plain but highly compressible, chunk table unreachable:
  // the inline envelope is the only candidate payload.
  const bigSnapshot = () => snapshotWithDecks(1, MAX_CLOUD_SNAPSHOT_BYTES + 1024);

  beforeEach(() => {
    supabaseState.rpcError = null;
    supabaseState.probeError = null;
    supabaseState.rpcCalls = [];
    supabaseState.chunkDeletes = [];
    supabaseState.chunkUpsertError = {
      message: "Could not find the table 'public.user_app_state_chunks' in the schema cache",
      code: "PGRST205",
    };
    supabaseState.formatProbeError = null;
    supabaseState.manifestUpdates = 0;
    supabaseState.manifestResult = {
      data: { updated_at: "2026-12-17T06:00:00.000Z" },
      error: null,
    };
  });

  it("stops before writing and names the migration when it has not run", async () => {
    supabaseState.formatProbeError = {
      message: "Could not find the 'format_version' column of 'user_app_state' in the schema cache",
      code: "PGRST204",
    };
    await expect(
      replaceCloudAppState("user-a", bigSnapshot(), "2026-12-17T05:00:00.000Z"),
    ).rejects.toThrow(/20261217110000_unlimited_sync_chunks/);
    expect(supabaseState.manifestUpdates).toBe(0);
  });

  it("still writes the inline envelope on a migrated database with a stale schema cache", async () => {
    const result = await replaceCloudAppState("user-a", bigSnapshot(), "2026-12-17T05:00:00.000Z");
    expect(result).toBe("2026-12-17T06:00:00.000Z");
    expect(supabaseState.manifestUpdates).toBe(1);
  });

  it("translates a payload CHECK rejection into the re-run-the-migration error", async () => {
    supabaseState.chunkUpsertError = null; // chunk table reachable; manifest write is rejected
    supabaseState.manifestResult = {
      data: null,
      error: {
        message:
          'new row for relation "user_app_state" violates check constraint "user_app_state_payload_check"',
        code: "23514",
      },
    };
    await expect(
      replaceCloudAppState("user-a", bigSnapshot(), "2026-12-17T05:00:00.000Z"),
    ).rejects.toThrow(/Re-run migration 20261217110000/);
    expect(supabaseState.chunkDeletes).toEqual([]);
  });
});

describe("staged generation discard (only when known uncommitted)", () => {
  // >10 MB plain but highly compressible: travels as chunk rows, so a
  // staged generation exists at manifest-write time.
  const bigSnapshot = () => snapshotWithDecks(1, MAX_CLOUD_SNAPSHOT_BYTES + 1024);

  beforeEach(() => {
    supabaseState.rpcError = null;
    supabaseState.probeError = null;
    supabaseState.rpcCalls = [];
    supabaseState.chunkDeletes = [];
    supabaseState.chunkUpsertError = null;
    supabaseState.formatProbeError = null;
    supabaseState.manifestUpdates = 0;
  });

  it("discards the staged generation when the compare-and-swap matches zero rows", async () => {
    supabaseState.manifestResult = { data: null, error: null };
    const result = await replaceCloudAppState("user-a", bigSnapshot(), "2026-12-17T05:00:00.000Z");
    expect(result).toBeNull();
    expect(supabaseState.chunkDeletes).toHaveLength(1);
    expect(supabaseState.chunkDeletes[0][0]).toBe("user-a");
  });

  it("never discards after a manifest-write error (the write may have committed)", async () => {
    supabaseState.manifestResult = {
      data: null,
      error: { message: "TypeError: Failed to fetch" },
    };
    await expect(
      replaceCloudAppState("user-a", bigSnapshot(), "2026-12-17T05:00:00.000Z"),
    ).rejects.toBeTruthy();
    expect(supabaseState.chunkDeletes).toEqual([]);
  });
});

describe("remote state version guard (CodeRabbit round 2)", () => {
  it("refuses to decode a snapshot from a newer state version", async () => {
    const encoded = await encodeSnapshot({
      version: 11,
      decks: [],
    } as unknown as CloudSnapshot);
    await expect(decodeSnapshot(encoded.manifest, encoded.chunks)).rejects.toThrow(
      /newer version of Knowly/,
    );
  });

  it("still decodes a current-version snapshot", async () => {
    const encoded = await encodeSnapshot({
      version: 10,
      decks: [],
    } as unknown as CloudSnapshot);
    await expect(decodeSnapshot(encoded.manifest, encoded.chunks)).resolves.toMatchObject({
      version: 10,
    });
  });
});
