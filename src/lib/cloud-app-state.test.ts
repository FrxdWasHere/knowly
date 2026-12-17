import { describe, expect, it } from "vitest";
import {
  checkSnapshotSize,
  decodeSnapshot,
  describeSnapshotSize,
  encodeSnapshot,
  MAX_CLOUD_SNAPSHOT_BYTES,
  snapshotByteSize,
  SYNC_CHUNK_RAW_BYTES,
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
