import { describe, expect, it } from "vitest";
import {
  buildSyncConflict,
  describeSyncConflictSide,
  mergeConflictSnapshots,
  resolveSyncConflict,
} from "./sync-conflict";
import type { CloudSnapshot } from "./cloud-app-state";

function snapshot(decks: { id: string; title: string }[]): CloudSnapshot {
  return {
    decks: decks.map((d) => ({ ...d, questions: [{}, {}] })) as never,
    courses: [{ id: "c1" }] as never,
    history: [{}, {}, {}] as never,
  };
}

describe("describeSyncConflictSide", () => {
  it("summarises counts and size for the dialog", () => {
    const side = describeSyncConflictSide(
      "This device",
      snapshot([{ id: "d1", title: "Bio" }]),
      "2026-12-07T00:00:00Z",
    );
    expect(side.deckCount).toBe(1);
    expect(side.examCount).toBe(0);
    expect(side.courseCount).toBe(1);
    expect(side.sessionCount).toBe(3);
    expect(side.sizeBytes).toBeGreaterThan(0);
    expect(side.updatedAt).toBe("2026-12-07T00:00:00Z");
  });
});

describe("mergeConflictSnapshots", () => {
  it("keeps mine as the base and copies their decks with new ids", () => {
    const mine = snapshot([{ id: "d1", title: "Biology" }]);
    const theirs = snapshot([
      { id: "d1", title: "Biology" },
      { id: "d2", title: "Chemistry" },
    ]);
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.decks).toHaveLength(2);
    expect(merged.decks?.[0].id).toBe("d1");
    const copied = merged.decks?.[1];
    expect(copied?.title).toBe("Chemistry (from other device)");
    expect(copied?.id).not.toBe("d2");
    // Their courses/history are NOT merged — only decks copy safely.
    expect(merged.courses).toEqual(mine.courses);
  });

  it("preserves remote-only exams and their attempts (PR #94 A2)", () => {
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [{ id: "e1", title: "Mine" }] as never,
      examAttempts: [{ id: "a1", examId: "e1" }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [
        { id: "e1", title: "Theirs (same id)" },
        { id: "e2", title: "Remote only" },
      ] as never,
      examAttempts: [
        { id: "a1", examId: "e1" },
        { id: "a2", examId: "e2" },
        { id: "a3", examId: "e-missing" },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams?.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(merged.exams?.[0].title).toBe("Mine");
    // a2 kept (its exam came across); a3 dropped (no such exam).
    expect(merged.examAttempts?.map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("copies nothing when their decks are all already mine", () => {
    const mine = snapshot([{ id: "d1", title: "Biology" }]);
    const merged = mergeConflictSnapshots(mine, snapshot([{ id: "d1", title: "Biology" }]));
    expect(merged.decks).toHaveLength(1);
  });
});

describe("resolveSyncConflict", () => {
  it("resolves each choice to the right snapshot", () => {
    const mine = snapshot([{ id: "d1", title: "Biology" }]);
    const theirs = snapshot([{ id: "d2", title: "Chemistry" }]);
    const conflict = buildSyncConflict(
      mine,
      "2026-12-07T00:00:00Z",
      theirs,
      "2026-12-07T01:00:00Z",
    );
    expect(resolveSyncConflict("mine", conflict)).toBe(mine);
    expect(resolveSyncConflict("theirs", conflict)).toBe(theirs);
    const both = resolveSyncConflict("both", conflict);
    expect(both.decks).toHaveLength(2);
    expect(both.decks?.[1].title).toBe("Chemistry (from other device)");
  });
});
