import { describe, expect, it } from "vitest";
import {
  assertRawBytesWithinCeiling,
  checkSnapshotSize,
  decodeSnapshot,
  describeSnapshotSize,
  encodeSnapshot,
  generationsToReclaim,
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
  });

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

describe("generationsToReclaim (cleanup can never delete the live backup)", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const row = (generation: string, minutesAgo: number) => ({
    generation,
    created_at: new Date(now - minutesAgo * 60_000).toISOString(),
  });

  it("keeps the live generation however old, and anything still staging", () => {
    const rows = [
      row("live", 10_000),
      row("staging", 1),
      row("obsolete", 60),
      row("abandoned", 10_000),
      // A generation still uploading has a recent newest chunk.
      row("uploading", 120),
      row("uploading", 0),
    ];
    expect(generationsToReclaim(rows, "live", now - 15 * 60_000).sort()).toEqual([
      "abandoned",
      "obsolete",
    ]);
  });

  it("reclaims everything non-live when there is no live generation (erase)", () => {
    const rows = [row("old", 5), row("older", 500)];
    expect(generationsToReclaim(rows, null, now + 60_000).sort()).toEqual(["old", "older"]);
  });
});
