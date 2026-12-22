import { describe, expect, it } from "vitest";
import {
  buildSyncConflict,
  conflictSideCardCount,
  describeSyncConflictSide,
  mergeConflictSnapshots,
  resolveSyncConflict,
} from "./sync-conflict";
import type { CloudSnapshot } from "./cloud-app-state";
import { examPaperFingerprint } from "./exams";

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

  it("copies a divergent same-id paper across with its unseen attempts (round 5)", () => {
    const exam = (answer: string, title = "Bio") => ({
      id: "e1",
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [exam("A")] as never,
      examAttempts: [{ id: "a1", examId: "e1", percentage: 50 }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      // Same id, different answer key: their unseen attempt was marked
      // against their paper and must not count toward mine.
      exams: [exam("B")] as never,
      examAttempts: [
        { id: "a1", examId: "e1", percentage: 50 },
        { id: "a2", examId: "e1", percentage: 100 },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams).toHaveLength(2);
    const copy = merged.exams?.find((e) => e.id !== "e1");
    expect(copy?.title).toBe("Bio (from other device)");
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a1", "e1"],
      ["a2", copy?.id],
    ]);

    // Same paper, merely retitled: no duplicate exam, attempts merge.
    const retitled = {
      ...theirs,
      exams: [exam("A", "Biology final")] as never,
    };
    const mergedSame = mergeConflictSnapshots(mine, retitled);
    expect(mergedSame.exams?.map((e) => e.id)).toEqual(["e1"]);
    expect(mergedSame.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a1", "e1"],
      ["a2", "e1"],
    ]);

    // Divergent paper but no unseen attempts: nothing to protect, no copy.
    const noUnseen = { ...theirs, examAttempts: [{ id: "a1", examId: "e1" }] as never };
    expect(mergeConflictSnapshots(mine, noUnseen).exams?.map((e) => e.id)).toEqual(["e1"]);
  });

  it("keeps an unseen attempt on the local paper its stamp matches (PR #95)", () => {
    const exam = (answer: string) => ({
      id: "e1",
      title: "Bio",
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const localPaper = exam("A");
    const remotePaper = exam("B");
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [localPaper] as never,
      examAttempts: [] as never,
    };
    // Their device sat revision A, then edited the paper to B. The
    // attempt still belongs to A — this device's paper — so no copy of
    // B is needed and the attempt must not be moved onto one.
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [remotePaper] as never,
      examAttempts: [
        { id: "a1", examId: "e1", paperFingerprint: examPaperFingerprint(localPaper) },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams?.map((e) => e.id)).toEqual(["e1"]);
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([["a1", "e1"]]);

    // Mixed unseen attempts: the A-stamped one stays, the B-stamped
    // one moves to B's copy, and a legacy unstamped one follows the
    // remote revision as before.
    const mixed = {
      ...theirs,
      examAttempts: [
        { id: "a1", examId: "e1", paperFingerprint: examPaperFingerprint(localPaper) },
        { id: "a2", examId: "e1", paperFingerprint: examPaperFingerprint(remotePaper) },
        { id: "a3", examId: "e1" },
      ] as never,
    };
    const mergedMixed = mergeConflictSnapshots(mine, mixed);
    const copy = mergedMixed.exams?.find((e) => e.id !== "e1");
    expect(copy).toBeDefined();
    expect(mergedMixed.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a1", "e1"],
      ["a2", copy?.id],
      ["a3", copy?.id],
    ]);
  });

  it("does not undo a previous Keep both attempt transfer (PR #95)", () => {
    const exam = (id: string, answer: string, title = "Bio") => ({
      id,
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("e1", "A");
    const paperB = exam("e1", "B");
    const copyB = exam("conflict-exam-e1", "B", "Bio (from other device)");
    const stampB = examPaperFingerprint(paperB);
    // This device still holds the pre-merge attempt under e1 (paper
    // A); the cloud holds the earlier Keep both result: B copied
    // across and the same attempt reassigned to the copy. Discarding
    // the cloud attempt as "already seen" would strand the score on
    // A, whose fingerprint it does not match.
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA] as never,
      examAttempts: [{ id: "a1", examId: "e1", paperFingerprint: stampB, percentage: 80 }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [
        { id: "a1", examId: "conflict-exam-e1", paperFingerprint: stampB, percentage: 80 },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([["a1", "conflict-exam-e1"]]);
  });

  it("does not undo a transfer when the local paper also matches, or the attempt is unstamped (PR #95 architecture residue)", () => {
    const exam = (id: string, answer: string, title = "Bio") => ({
      id,
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("e1", "A");
    const paperB = exam("e1", "B");
    const copyB = exam("conflict-m0abc123-exam-0-e1", "B", "Bio (from other device)");
    const stampB = examPaperFingerprint(paperB);
    // This device still holds the exact paper the attempt was sat on
    // under the original id, so its fingerprint matches the stamp
    // too. The cloud assignment is still the earlier Keep both
    // transfer: keeping the local assignment would move the score
    // off the copy that transfer created.
    const mineStamped = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [{ id: "a1", examId: "e1", paperFingerprint: stampB }] as never,
    };
    const theirsStamped = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [
        { id: "a1", examId: "conflict-m0abc123-exam-0-e1", paperFingerprint: stampB },
      ] as never,
    };
    expect(
      mergeConflictSnapshots(mineStamped, theirsStamped).examAttempts?.map((a) => [a.id, a.examId]),
    ).toEqual([["a1", "conflict-m0abc123-exam-0-e1"]]);

    // A legacy unstamped attempt was transferred to the copy by the
    // first Keep both (unseen legacy attempts follow the remote
    // revision). A repeat merge from a device still holding it under
    // the original id must not move it back.
    const mineLegacy = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA] as never,
      examAttempts: [{ id: "a1", examId: "e1" }] as never,
    };
    const theirsLegacy = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [{ id: "a1", examId: "conflict-m0abc123-exam-0-e1" }] as never,
    };
    expect(
      mergeConflictSnapshots(mineLegacy, theirsLegacy).examAttempts?.map((a) => [a.id, a.examId]),
    ).toEqual([["a1", "conflict-m0abc123-exam-0-e1"]]);

    // Guard: an unstamped shared attempt whose cloud assignment is
    // an ordinary exam (no Keep both transfer evidence) keeps this
    // device's assignment.
    const theirsOrdinary = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, exam("e2", "B", "Other")] as never,
      examAttempts: [{ id: "a1", examId: "e2" }] as never,
    };
    expect(
      mergeConflictSnapshots(mineLegacy, theirsOrdinary).examAttempts?.map((a) => [a.id, a.examId]),
    ).toEqual([["a1", "e1"]]);

    // Guard: a minted-shape copy whose paper was edited after the
    // transfer no longer matches the stamp, so it does not pull a
    // stamped attempt off the local paper that does.
    const editedCopy = exam("conflict-m0abc123-exam-0-e1", "C", "Bio (from other device)");
    const theirsEditedCopy = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, editedCopy] as never,
      examAttempts: [
        { id: "a1", examId: "conflict-m0abc123-exam-0-e1", paperFingerprint: stampB },
      ] as never,
    };
    expect(
      mergeConflictSnapshots(mineStamped, theirsEditedCopy).examAttempts?.map((a) => [
        a.id,
        a.examId,
      ]),
    ).toEqual([["a1", "e1"]]);

    // Guard: a minted destination the merged library does not hold
    // (the copy was deleted) does not orphan an unstamped attempt.
    const theirsDeletedCopy = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA] as never,
      examAttempts: [{ id: "a1", examId: "conflict-m0abc123-exam-0-e1" }] as never,
    };
    expect(
      mergeConflictSnapshots(mineLegacy, theirsDeletedCopy).examAttempts?.map((a) => [
        a.id,
        a.examId,
      ]),
    ).toEqual([["a1", "e1"]]);
  });

  it("leaves an attempt stamped for a third revision on its original exam id (PR #95 round 2)", () => {
    const exam = (answer: string) => ({
      id: "e1",
      title: "Bio",
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("A");
    const paperB = exam("B");
    const stampB = examPaperFingerprint(paperB);
    const stampC = examPaperFingerprint(exam("C"));
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA] as never,
      examAttempts: [] as never,
    };
    // Neither candidate paper is revision C. Moving the C attempt onto
    // B's copy would strand it there: a later device still holding C
    // under e1 could never reclaim it by id or by stamp.
    const onlyC = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [{ id: "a-c", examId: "e1", paperFingerprint: stampC }] as never,
    };
    const mergedOnlyC = mergeConflictSnapshots(mine, onlyC);
    expect(mergedOnlyC.exams?.map((e) => e.id)).toEqual(["e1"]);
    expect(mergedOnlyC.examAttempts?.map((a) => [a.id, a.examId])).toEqual([["a-c", "e1"]]);

    // With a B attempt alongside, B is copied and only the B attempt
    // moves; the C attempt keeps the original id for a later sync.
    const mixed = {
      ...onlyC,
      examAttempts: [
        { id: "a-c", examId: "e1", paperFingerprint: stampC },
        { id: "a-b", examId: "e1", paperFingerprint: stampB },
      ] as never,
    };
    const mergedMixed = mergeConflictSnapshots(mine, mixed);
    const copy = mergedMixed.exams?.find((e) => e.id !== "e1");
    expect(copy).toBeDefined();
    expect(mergedMixed.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a-c", "e1"],
      ["a-b", copy?.id],
    ]);
  });

  it("moves a shared attempt to the divergent copy its recovered stamp matches (PR #95 round 2)", () => {
    const exam = (answer: string) => ({
      id: "e1",
      title: "Bio",
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("A");
    const paperB = exam("B");
    const stampB = examPaperFingerprint(paperB);
    // An older client stripped the stamp from this device's copy of
    // shared attempt a; the cloud copy still carries B's stamp. Both
    // copies say e1, but e1 here is paper A — a belongs to B's copy,
    // keeping this device's newer self-mark edit (percentage 90).
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA] as never,
      examAttempts: [{ id: "a", examId: "e1", percentage: 90 }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [
        { id: "a", examId: "e1", paperFingerprint: stampB, percentage: 80 },
        { id: "b", examId: "e1", paperFingerprint: stampB, percentage: 70 },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    const copy = merged.exams?.find((e) => e.id !== "e1");
    expect(copy).toBeDefined();
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", copy?.id],
      ["b", copy?.id],
    ]);
    const shared = merged.examAttempts?.find((a) => a.id === "a") as
      { paperFingerprint?: string; percentage?: number } | undefined;
    expect(shared?.paperFingerprint).toBe(stampB);
    expect(shared?.percentage).toBe(90);

    // The shared attempt alone is reason enough to copy B across:
    // without the copy its recovered stamp matches no paper here.
    const sharedOnly = {
      ...theirs,
      examAttempts: [{ id: "a", examId: "e1", paperFingerprint: stampB, percentage: 80 }] as never,
    };
    const mergedSharedOnly = mergeConflictSnapshots(mine, sharedOnly);
    const sharedCopy = mergedSharedOnly.exams?.find((e) => e.id !== "e1");
    expect(sharedCopy).toBeDefined();
    expect(mergedSharedOnly.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", sharedCopy?.id],
    ]);
  });

  it("does not mint a second copy when a shared attempt is already placed (PR #95 round 2)", () => {
    const exam = (id: string, answer: string, title = "Bio") => ({
      id,
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("e1", "A");
    const paperB = exam("e1", "B");
    const copyB = exam("conflict-exam-e1", "B", "Bio (from other device)");
    const stampB = examPaperFingerprint(paperB);
    // An earlier Keep both already copied B across and placed the
    // shared attempt on it. The other device never took that result
    // and still holds B under e1; merging again must not orphan a
    // second B copy that no attempt will ever move onto.
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [{ id: "a", examId: "conflict-exam-e1", paperFingerprint: stampB }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [{ id: "a", examId: "e1", paperFingerprint: stampB }] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams?.map((e) => e.id)).toEqual(["e1", "conflict-exam-e1"]);
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([["a", "conflict-exam-e1"]]);

    // Same guard when the matching copy is one only the cloud holds
    // and it joins the merged library under its own id.
    const mineNoCopy = {
      ...mine,
      exams: [paperA] as never,
    };
    const theirsWithCopy = {
      ...theirs,
      exams: [paperB, copyB] as never,
    };
    const mergedRemoteCopy = mergeConflictSnapshots(mineNoCopy, theirsWithCopy);
    expect(mergedRemoteCopy.exams?.map((e) => e.id)).toEqual(["e1", "conflict-exam-e1"]);
    expect(mergedRemoteCopy.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", "conflict-exam-e1"],
    ]);
  });

  it("reuses the existing divergent copy for new remote attempts (PR #95 round 3)", () => {
    const exam = (id: string, answer: string, title = "Bio") => ({
      id,
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    const paperA = exam("e1", "A");
    const paperB = exam("e1", "B");
    const copyB = exam("conflict-m0abc123-exam-0-e1", "B", "Bio (from other device)");
    const stampB = examPaperFingerprint(paperB);
    // An earlier Keep both copied B across and placed attempt a on the
    // copy. The other device never took that result, sat B again
    // (unseen attempt b, plus a legacy unstamped attempt c), and still
    // holds B under e1. Minting a second B copy for b/c would split
    // one paper's best-score history across two exams.
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [
        { id: "a", examId: "conflict-m0abc123-exam-0-e1", paperFingerprint: stampB },
      ] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [
        { id: "a", examId: "e1", paperFingerprint: stampB },
        { id: "b", examId: "e1", paperFingerprint: stampB },
        { id: "c", examId: "e1" },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams?.map((e) => e.id)).toEqual(["e1", "conflict-m0abc123-exam-0-e1"]);
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", "conflict-m0abc123-exam-0-e1"],
      ["b", "conflict-m0abc123-exam-0-e1"],
      ["c", "conflict-m0abc123-exam-0-e1"],
    ]);

    // Same reuse when the matching copy is one only the cloud holds
    // and it joins the merged library under its own id.
    const mineNoCopy = {
      ...mine,
      exams: [paperA] as never,
      examAttempts: [{ id: "a", examId: "e1", paperFingerprint: stampB }] as never,
    };
    const theirsWithCopy = {
      ...theirs,
      exams: [paperB, copyB] as never,
    };
    const mergedRemoteCopy = mergeConflictSnapshots(mineNoCopy, theirsWithCopy);
    expect(mergedRemoteCopy.exams?.map((e) => e.id)).toEqual(["e1", "conflict-m0abc123-exam-0-e1"]);
    expect(mergedRemoteCopy.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", "conflict-m0abc123-exam-0-e1"],
      ["b", "conflict-m0abc123-exam-0-e1"],
      ["c", "conflict-m0abc123-exam-0-e1"],
    ]);
  });

  it("recognizes its own conflict copy for an exam id longer than 4096 characters (PR #105)", () => {
    const exam = (id: string, answer: string, title = "Bio") => ({
      id,
      title,
      passingScore: 60,
      sections: [
        {
          id: "s1",
          title: "A",
          questions: [{ id: "q1", type: "multiple-choice", question: "Q?", answer, points: 1 }],
        },
      ],
    });
    // Snapshot normalization preserves a nonempty id this long, and
    // copy creation embeds it unchanged, so recognition must accept
    // the same id minting can produce — otherwise a later merge
    // mints a second copy and splits the score history.
    const longId = `e${"x".repeat(5000)}`;
    const copyId = `conflict-m0abc123-exam-0-${longId}`;
    const paperA = exam(longId, "A");
    const paperB = exam(longId, "B");
    const copyB = exam(copyId, "B", "Bio (from other device)");
    const stampB = examPaperFingerprint(paperB);
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperA, copyB] as never,
      examAttempts: [{ id: "a", examId: copyId, paperFingerprint: stampB }] as never,
    };
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB] as never,
      examAttempts: [
        { id: "a", examId: longId, paperFingerprint: stampB },
        { id: "b", examId: longId, paperFingerprint: stampB },
      ] as never,
    };
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.exams?.map((e) => e.id)).toEqual([longId, copyId]);
    expect(merged.examAttempts?.map((a) => [a.id, a.examId])).toEqual([
      ["a", copyId],
      ["b", copyId],
    ]);

    // Same recognition on the transfer-adoption path: this device
    // still points the shared attempt at the long original id (whose
    // paper also matches the stamp), and only recognizing the cloud
    // assignment as the minted copy keeps the completed transfer
    // from being undone.
    const mineBeforeTransfer = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB, copyB] as never,
      examAttempts: [{ id: "a", examId: longId, paperFingerprint: stampB }] as never,
    };
    const theirsAfterTransfer = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [paperB, copyB] as never,
      examAttempts: [{ id: "a", examId: copyId, paperFingerprint: stampB }] as never,
    };
    expect(
      mergeConflictSnapshots(mineBeforeTransfer, theirsAfterTransfer).examAttempts?.map((a) => [
        a.id,
        a.examId,
      ]),
    ).toEqual([["a", copyId]]);
  });

  it("carries preserved attempt fingerprints across Keep both (PR #95)", () => {
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [{ id: "e1", title: "Mine" }] as never,
      examAttempts: [{ id: "a1", examId: "e1" }] as never,
      __knowlyPreservedAttemptPaperFingerprints: [
        { attemptId: "a1", paperFingerprint: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      ],
    } as unknown as CloudSnapshot;
    const theirs = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      exams: [{ id: "e2", title: "Theirs" }] as never,
      examAttempts: [{ id: "a2", examId: "e2" }] as never,
      __knowlyPreservedAttemptPaperFingerprints: [
        { attemptId: "a2", paperFingerprint: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
        { attemptId: "a-gone", paperFingerprint: "cccccccccccccccccccccccccccccccc" },
      ],
    } as unknown as CloudSnapshot;
    const merged = mergeConflictSnapshots(mine, theirs) as unknown as Record<string, unknown>;
    expect(merged.__knowlyPreservedAttemptPaperFingerprints).toEqual([
      { attemptId: "a1", paperFingerprint: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      { attemptId: "a2", paperFingerprint: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
    ]);
  });

  it("restores and remaps preserved exam questions for copied decks", () => {
    const mine = {
      ...snapshot([{ id: "d1", title: "Biology" }]),
      __knowlyPreservedExamQuestions: [
        { container: "deck", containerId: "d1", question: { id: "q-mine", type: "essay" } },
      ],
    } as unknown as CloudSnapshot;
    const theirs = {
      decks: [
        { id: "d1", title: "Biology", questions: [{ id: "q-legacy" }] },
        // An old client pruned this remote-only deck's exam-grade
        // questions; they survive only in the preserved field.
        { id: "d2", title: "Chemistry", questions: [] },
      ],
      courses: [],
      history: [],
      __knowlyPreservedExamQuestions: [
        { container: "deck", containerId: "d2", question: { id: "q-essay", type: "essay" } },
        { container: "deck", containerId: "d1", question: { id: "q-shared", type: "essay" } },
        // Deleted container / unmerged collection: stays dropped.
        { container: "deck", containerId: "d-deleted", question: { id: "q-gone", type: "essay" } },
        { container: "module", containerId: "m1", question: { id: "q-mod", type: "essay" } },
      ],
    } as unknown as CloudSnapshot;
    const merged = mergeConflictSnapshots(mine, theirs);
    const copied = merged.decks?.find((deck) => deck.title.startsWith("Chemistry"));
    expect(copied?.questions.map((q) => q.id)).toEqual(["q-essay"]);
    // The shared deck gains the preserved question it was missing.
    expect(merged.decks?.[0].questions.map((q) => q.id)).toContain("q-shared");
    const preserved = (
      merged as unknown as {
        __knowlyPreservedExamQuestions: { containerId: string; question: { id: string } }[];
      }
    ).__knowlyPreservedExamQuestions;
    // Copied deck's entry is remapped to the new id so a later old-client
    // prune can still be restored; mine's and the shared deck's entries
    // are kept; deleted/unmerged containers are not resurrected.
    expect(preserved).toContainEqual({
      container: "deck",
      containerId: copied?.id,
      question: { id: "q-essay", type: "essay" },
    });
    expect(preserved.map((entry) => entry.question.id).sort()).toEqual([
      "q-essay",
      "q-mine",
      "q-shared",
    ]);
  });

  it("does not restore a preserved question still present in their shared deck (round 3)", () => {
    // Every version-10 serialisation writes a preserved entry for each
    // exam-grade question in the live library. Their shared deck still
    // contains q-essay, so its entry is that routine copy — not legacy
    // pruning — and keep-both must keep this device's copy of the deck
    // (which intentionally omits q-essay, e.g. restored to an older
    // library) instead of appending the question back.
    const mine = {
      decks: [{ id: "d1", title: "Biology", questions: [{ id: "q-legacy" }] }],
      courses: [],
      history: [],
    } as unknown as CloudSnapshot;
    const theirs = {
      decks: [
        {
          id: "d1",
          title: "Biology",
          questions: [{ id: "q-legacy" }, { id: "q-essay", type: "essay" }],
        },
        // Remote-only deck an old client pruned: recovery still applies.
        { id: "d2", title: "Chemistry", questions: [] },
      ],
      courses: [],
      history: [],
      __knowlyPreservedExamQuestions: [
        { container: "deck", containerId: "d1", question: { id: "q-essay", type: "essay" } },
        { container: "deck", containerId: "d2", question: { id: "q-pruned", type: "essay" } },
      ],
    } as unknown as CloudSnapshot;
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.decks?.[0].questions.map((q) => q.id)).toEqual(["q-legacy"]);
    const copied = merged.decks?.find((deck) => deck.title.startsWith("Chemistry"));
    expect(copied?.questions.map((q) => q.id)).toEqual(["q-pruned"]);
    // The shared deck's routine entry is not carried either: carrying
    // it would let the import's restore append q-essay anyway.
    const preserved = (
      merged as unknown as {
        __knowlyPreservedExamQuestions: { containerId: string; question: { id: string } }[];
      }
    ).__knowlyPreservedExamQuestions;
    expect(preserved.map((entry) => entry.question.id)).toEqual(["q-pruned"]);
    expect(preserved[0].containerId).toBe(copied?.id);
  });

  it("does not restore from a preservation entry whose deck is gone remotely (round 4)", () => {
    // A v9 device deleted the whole deck; its save still carries the
    // opaque preservation entry. Their snapshot has no d1 at all, so
    // the entry is not pruning evidence and keep-both must leave this
    // device's retained d1 exactly as it is — neither restored into
    // nor carried (carrying would let the import's restore append it).
    const mine = {
      decks: [{ id: "d1", title: "Biology", questions: [{ id: "q-legacy" }] }],
      courses: [],
      history: [],
    } as unknown as CloudSnapshot;
    const theirs = {
      decks: [{ id: "d2", title: "Chemistry", questions: [] }],
      courses: [],
      history: [],
      __knowlyPreservedExamQuestions: [
        { container: "deck", containerId: "d1", question: { id: "q-essay", type: "essay" } },
        { container: "deck", containerId: "d2", question: { id: "q-pruned", type: "essay" } },
      ],
    } as unknown as CloudSnapshot;
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.decks?.[0].questions.map((q) => q.id)).toEqual(["q-legacy"]);
    const copied = merged.decks?.find((deck) => deck.title.startsWith("Chemistry"));
    expect(copied?.questions.map((q) => q.id)).toEqual(["q-pruned"]);
    const preserved = (
      merged as unknown as {
        __knowlyPreservedExamQuestions: { containerId: string; question: { id: string } }[];
      }
    ).__knowlyPreservedExamQuestions;
    expect(preserved.map((entry) => entry.question.id)).toEqual(["q-pruned"]);
  });

  it("refuses to merge a remote snapshot from a newer state version", () => {
    const mine = { ...snapshot([{ id: "d1", title: "Biology" }]), version: 10 };
    const theirs = { ...snapshot([{ id: "d2", title: "Chemistry" }]), version: 11 };
    expect(() => mergeConflictSnapshots(mine, theirs)).toThrow(/newer version of Knowly/);
  });

  it("filters malformed remote containers instead of throwing (decks: [null, valid])", () => {
    const mine = snapshot([{ id: "d1", title: "Biology" }]);
    const theirs = {
      decks: [
        null,
        { id: "d2", title: "Chemistry", questions: [{}, {}, {}] },
        { id: "d3", title: "Broken", questions: "not-an-array" },
        "junk",
      ],
      exams: [null, { id: "e9", title: "Remote exam" }],
      examAttempts: [null, { id: "a9", examId: "e9" }],
    } as never as CloudSnapshot;
    const merged = mergeConflictSnapshots(mine, theirs);
    expect(merged.decks?.map((deck) => deck.title)).toEqual([
      "Biology",
      "Chemistry (from other device)",
      "Broken (from other device)",
    ]);
    expect(merged.exams?.map((exam) => exam.id)).toEqual(["e9"]);
    expect(merged.examAttempts?.map((attempt) => attempt.id)).toEqual(["a9"]);
    // Card counting over the same malformed shape: only the valid
    // deck's array questions count.
    const side = describeSyncConflictSide("Other device", theirs, null);
    expect(conflictSideCardCount(side, theirs)).toBe(3);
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
