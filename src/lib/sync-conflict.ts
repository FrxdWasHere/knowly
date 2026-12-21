/**
 * Sync conflict resolution (report item 142).
 *
 * When `replaceCloudAppState` returns null another device won the race,
 * and the old code silently downloaded their copy — the user's own newer
 * work was discarded without being shown, with only a hidden recovery
 * backup as a trace. Now the conflict is a choice: keep mine, take
 * theirs, or keep both (their decks imported as "(from other device)"
 * copies alongside mine, with their exams and attempts preserved).
 *
 * Pure functions only: the provider owns the UI state and the Supabase
 * calls, and calls these to describe each side and to build the
 * snapshot a choice resolves to.
 */
import type { CloudSnapshot } from "@/lib/cloud-app-state";

export type SyncConflictChoice = "mine" | "theirs" | "both";

export interface SyncConflictSide {
  /** "This device" or "Other device". */
  label: string;
  updatedAt: string | null;
  deckCount: number;
  courseCount: number;
  examCount: number;
  sessionCount: number;
  /** Approximate byte size of the snapshot JSON. */
  sizeBytes: number;
}

export interface SyncConflict {
  mine: SyncConflictSide;
  theirs: SyncConflictSide;
  mineSnapshot: CloudSnapshot;
  theirsSnapshot: CloudSnapshot;
}

function countCards(snapshot: CloudSnapshot): number {
  const decks = snapshot.decks ?? [];
  return decks.reduce(
    (total, deck) => total + (Array.isArray(deck.questions) ? deck.questions.length : 0),
    0,
  );
}

export function describeSyncConflictSide(
  label: string,
  snapshot: CloudSnapshot,
  updatedAt: string | null,
): SyncConflictSide {
  let sizeBytes = 0;
  try {
    sizeBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  } catch {
    sizeBytes = 0;
  }
  return {
    label,
    updatedAt,
    deckCount: snapshot.decks?.length ?? 0,
    courseCount: snapshot.courses?.length ?? 0,
    examCount: snapshot.exams?.length ?? 0,
    sessionCount: snapshot.history?.length ?? 0,
    sizeBytes,
  };
}

export function buildSyncConflict(
  mineSnapshot: CloudSnapshot,
  mineUpdatedAt: string | null,
  theirsSnapshot: CloudSnapshot,
  theirsUpdatedAt: string | null,
): SyncConflict {
  return {
    mine: describeSyncConflictSide("This device", mineSnapshot, mineUpdatedAt),
    theirs: describeSyncConflictSide("Other device", theirsSnapshot, theirsUpdatedAt),
    mineSnapshot,
    theirsSnapshot,
  };
}

/**
 * "Keep both": my library stays the base; their decks are imported as
 * copies with new ids and " (from other device)" titles, so nothing is
 * lost and nothing silently overwrites. Decks that already exist on
 * this device by id are skipped (they are the same deck).
 *
 * Their Proper Exams are preserved the same way (CodeRabbit PR #94,
 * A2 — previously a remote-only exam and its attempts silently
 * vanished under a dialog that said nothing was lost): an exam whose
 * id this device does not hold is copied across as-is (its id is
 * free, so its attempts keep pointing at it), and every attempt this
 * device does not hold is kept when its exam exists in the merged
 * library. An exam held by both sides under one id keeps this
 * device's copy, matching the deck rule.
 *
 * Their courses, history and settings are still NOT merged — decks
 * and exams are the units that can be safely copied; merging progress
 * from two devices would silently double-count it. The dialog says
 * so plainly.
 */
export function mergeConflictSnapshots(mine: CloudSnapshot, theirs: CloudSnapshot): CloudSnapshot {
  const myDeckIds = new Set((mine.decks ?? []).map((deck) => deck.id));
  const copiedDecks = (theirs.decks ?? [])
    .filter((deck) => !myDeckIds.has(deck.id))
    .map((deck, index) => ({
      ...deck,
      id: `conflict-${Date.now().toString(36)}-${index}-${deck.id}`,
      title: `${deck.title} (from other device)`,
    }));
  const myExamIds = new Set((mine.exams ?? []).map((exam) => exam.id));
  const copiedExams = (theirs.exams ?? []).filter((exam) => !myExamIds.has(exam.id));
  const mergedExams = [...(mine.exams ?? []), ...copiedExams];
  const mergedExamIds = new Set(mergedExams.map((exam) => exam.id));
  const myAttemptIds = new Set((mine.examAttempts ?? []).map((attempt) => attempt.id));
  const copiedAttempts = (theirs.examAttempts ?? []).filter(
    (attempt) => !myAttemptIds.has(attempt.id) && mergedExamIds.has(attempt.examId),
  );
  return {
    ...mine,
    decks: [...(mine.decks ?? []), ...copiedDecks],
    exams: mergedExams,
    examAttempts: [...(mine.examAttempts ?? []), ...copiedAttempts],
  };
}

/** The snapshot a choice resolves to: mine, theirs, or the merged copy. */
export function resolveSyncConflict(
  choice: SyncConflictChoice,
  conflict: SyncConflict,
): CloudSnapshot {
  switch (choice) {
    case "mine":
      return conflict.mineSnapshot;
    case "theirs":
      return conflict.theirsSnapshot;
    case "both":
      return mergeConflictSnapshots(conflict.mineSnapshot, conflict.theirsSnapshot);
  }
}

/** Cards on one side, for the "what would I lose?" line in the dialog. */
export function conflictSideCardCount(side: SyncConflictSide, snapshot: CloudSnapshot): number {
  void side;
  return countCards(snapshot);
}
