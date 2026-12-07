import { describe, expect, it } from "vitest";
import {
  checkSnapshotSize,
  describeSnapshotSize,
  MAX_CLOUD_SNAPSHOT_BYTES,
  snapshotByteSize,
  toJson,
  type CloudSnapshot,
} from "./cloud-app-state";

// Item 101: cloud sync uploads the entire library on every change with no
// size check, so a large library fails with a generic Supabase error.
// The upload path must refuse an over-limit snapshot with an actionable
// message (size, limit, breakdown) instead.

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

describe("snapshotByteSize / describeSnapshotSize (item 101)", () => {
  it("measures the serialised payload", () => {
    const snapshot = snapshotWithDecks(2);
    expect(snapshotByteSize(snapshot)).toBeGreaterThan(0);
    expect(snapshotByteSize(snapshot)).toBe(
      new TextEncoder().encode(JSON.stringify(snapshot)).length,
    );
  });

  it("describes the breakdown as counts, never content", () => {
    const snapshot = snapshotWithDecks(2);
    const description = describeSnapshotSize(snapshot);
    expect(description).toContain("2 decks");
    expect(description).toContain("0 restore points");
    expect(description).not.toContain("deck-0");
  });
});

describe("checkSnapshotSize / toJson (item 101)", () => {
  it("allows a small library through", () => {
    const snapshot = snapshotWithDecks(2);
    expect(() => checkSnapshotSize(snapshot)).not.toThrow();
    expect(() => toJson(snapshot)).not.toThrow();
  });

  it("refuses an over-limit snapshot with size, limit and breakdown", () => {
    // One deck title padded past the ceiling: the message must say how
    // big the library is, what the limit is, and what is in it.
    const snapshot = snapshotWithDecks(1, MAX_CLOUD_SNAPSHOT_BYTES);
    expect(() => checkSnapshotSize(snapshot)).toThrow(/too large to sync/);
    expect(() => checkSnapshotSize(snapshot)).toThrow(/10\.0 MB/);
    expect(() => checkSnapshotSize(snapshot)).toThrow(/1 decks/);
    expect(() => checkSnapshotSize(snapshot)).toThrow(/restore points/);
    expect(() => toJson(snapshot)).toThrow(/too large to sync/);
  });

  it("the ceiling is 10 MB", () => {
    expect(MAX_CLOUD_SNAPSHOT_BYTES).toBe(10 * 1024 * 1024);
  });
});
