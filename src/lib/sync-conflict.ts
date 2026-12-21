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
import { STATE_VERSION } from "@/lib/defaults";
import { examPaperFingerprint, isExamPaperFingerprint } from "@/lib/exams";

/**
 * Refuses a remote snapshot written by a newer Knowly (state version
 * past what this build understands). `normalizeState` already refuses
 * such a blob, but the conflict path works on the raw remote snapshot:
 * without this check "Keep both" merges it into this device's older
 * format and uploads the downgrade, and "Keep mine" replaces it
 * outright — the version guard never sees the newer state. The
 * timestamp compare-and-swap only stops concurrent replacement; it
 * says nothing about format. Mirrors `migrate` in store/knowly.tsx,
 * including its treatment of a missing/non-numeric version as a
 * pre-versioning save.
 */
export function assertRemoteSnapshotCompatible(snapshot: CloudSnapshot): void {
  const version = snapshot.version;
  if (typeof version === "number" && version > STATE_VERSION) {
    throw new Error(
      `This cloud copy was saved by a newer version of Knowly (state version ${version}; ` +
        `this build understands up to ${STATE_VERSION}). Update Knowly to open it — ` +
        `nothing was changed.`,
    );
  }
}

/**
 * Preserved exam-grade questions (see PRESERVED_QUESTIONS_KEY in
 * store/knowly.tsx — the literal must match). An old client that
 * pruned a deck's exam-grade questions leaves them only under this
 * key, keyed by the original container id.
 */
const PRESERVED_QUESTIONS_KEY = "__knowlyPreservedExamQuestions";

interface PreservedQuestionEntry {
  container: string;
  containerId: string;
  question: { id: string } & Record<string, unknown>;
}

function preservedEntries(snapshot: CloudSnapshot): PreservedQuestionEntry[] {
  const raw = (snapshot as Record<string, unknown>)[PRESERVED_QUESTIONS_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is PreservedQuestionEntry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const { container, containerId, question } = entry as Partial<PreservedQuestionEntry>;
    return (
      typeof container === "string" &&
      typeof containerId === "string" &&
      !!question &&
      typeof question === "object" &&
      !Array.isArray(question) &&
      typeof question.id === "string"
    );
  });
}

/**
 * Preserved attempt paper stamps (see
 * PRESERVED_ATTEMPT_FINGERPRINTS_KEY in store/knowly.tsx — the
 * literal must match). A pre-stamp client drops `paperFingerprint`
 * when it normalises attempts but carries this unknown top-level
 * field through its save, so the stamp survives the round trip.
 */
const PRESERVED_ATTEMPT_FINGERPRINTS_KEY = "__knowlyPreservedAttemptPaperFingerprints";

interface PreservedAttemptFingerprintEntry {
  attemptId: string;
  paperFingerprint: string;
}

function preservedAttemptFingerprints(snapshot: CloudSnapshot): PreservedAttemptFingerprintEntry[] {
  const raw = (snapshot as Record<string, unknown>)[PRESERVED_ATTEMPT_FINGERPRINTS_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is PreservedAttemptFingerprintEntry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const { attemptId, paperFingerprint } = entry as Partial<PreservedAttemptFingerprintEntry>;
    return typeof attemptId === "string" && !!attemptId && isExamPaperFingerprint(paperFingerprint);
  });
}

/**
 * The exact derived-id shape the divergent-paper copy below mints
 * (`conflict-<base36>-exam-<n>-<examId>`), so a copy of a
 * suffix-related exam id does not match and a user-made exam is
 * practically never mistaken for a Keep both copy.
 */
function isMintedExamCopyId(copyId: string, originalExamId: string): boolean {
  // Parse the minted shape structurally instead of building a regex
  // from the original id: snapshot normalization preserves nonempty
  // ids of any length and copy creation embeds them unchanged, so
  // recognition must accept every id minting can produce — a length
  // cutoff here would let a later merge mint a second copy and split
  // the score history (PR #105). Only the middle segment this
  // mechanism mints (base36 stamp plus copy index) is bounded, which
  // also keeps a malformed snapshot from making the merge scan an
  // absurd candidate instead of degrading to "not a copy".
  if (typeof copyId !== "string" || typeof originalExamId !== "string") return false;
  if (!copyId.startsWith("conflict-")) return false;
  const middleLength = copyId.length - "conflict-".length - originalExamId.length - 1;
  if (middleLength <= 0 || middleLength > 64) return false;
  if (!copyId.endsWith(`-${originalExamId}`)) return false;
  const middle = copyId.slice("conflict-".length, "conflict-".length + middleLength);
  const separator = middle.indexOf("-exam-");
  if (separator <= 0) return false;
  const stamp = middle.slice(0, separator);
  const index = middle.slice(separator + "-exam-".length);
  return /^[0-9a-z]+$/.test(stamp) && /^\d+$/.test(index);
}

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

/**
 * The remote snapshot is raw cloud data: collections can be non-arrays
 * and entries null/non-objects (e.g. `decks: [null, validDeck]`, the
 * shape countSnapshotQuestions in store/cloud-sync.tsx already guards
 * against). Filter to record entries with a string id before anything
 * dereferences them, so a malformed remote copy degrades to "those
 * entries are dropped" instead of throwing mid-resolution.
 */
function validEntries<T extends { id: string }>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is T =>
      !!entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      typeof (entry as { id?: unknown }).id === "string",
  );
}

function countCards(snapshot: CloudSnapshot): number {
  if (!Array.isArray(snapshot.decks)) return 0;
  return snapshot.decks.reduce(
    (total, deck) =>
      total +
      (deck && typeof deck === "object" && Array.isArray(deck.questions)
        ? deck.questions.length
        : 0),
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
 * device's copy, matching the deck rule — unless the two copies are
 * different papers (grading-relevant fingerprint differs, round 5)
 * and their copy carries unseen attempts that do not belong to this
 * device's revision: each unseen attempt is placed by its own paper
 * stamp (PR #95), so one sat on this device's revision before their
 * paper was edited stays here, while attempts stamped for their
 * revision (or unstamped legacy attempts) move to a fresh-id copy
 * of their exam instead of counting toward this device's paper.
 * An attempt both sides hold under different exam ids — the residue
 * of an earlier Keep both transfer this device never saw — is
 * reconciled to the assignment whose paper matches its stamp, so a
 * later Keep both cannot undo the transfer.
 *
 * Their courses, history and settings are still NOT merged — decks
 * and exams are the units that can be safely copied; merging progress
 * from two devices would silently double-count it. The dialog says
 * so plainly.
 */
export function mergeConflictSnapshots(mine: CloudSnapshot, theirs: CloudSnapshot): CloudSnapshot {
  // Never merge (and thereby downgrade) a newer-format remote copy.
  assertRemoteSnapshotCompatible(theirs);
  const myDecks = validEntries<NonNullable<CloudSnapshot["decks"]>[number]>(mine.decks);
  const theirDecks = validEntries<NonNullable<CloudSnapshot["decks"]>[number]>(theirs.decks);
  const myDeckIds = new Set(myDecks.map((deck) => deck.id));
  const copiedDecks = theirDecks
    .filter((deck) => !myDeckIds.has(deck.id))
    .map((deck, index) => ({
      ...deck,
      id: `conflict-${Date.now().toString(36)}-${index}-${deck.id}`,
      title: `${typeof deck.title === "string" ? deck.title : "Untitled deck"} (from other device)`,
    }));
  // Preserved exam-grade questions: a remote deck an old client pruned
  // carries its exam-grade questions only in theirs' preserved field,
  // keyed by the original deck id. Copying the (empty) deck under a
  // new id while retaining only mine's field would lose them before
  // upload, and restoration needs the container id to match — so
  // restore them into the copied deck here AND carry their entries
  // across remapped to the new id (a later old-client prune of the
  // merged copy must still be restorable). A deck both sides hold
  // keeps this device's copy, but a preserved question missing from
  // it is restored the same way — only when the question is also
  // missing from THEIR copy of that deck, which is the signature of
  // legacy pruning. Every version-10 serialisation writes a preserved
  // entry for each exam-grade question in the live library, so an
  // entry whose question still sits in their deck is that routine
  // copy, not recovery evidence: restoring (or even carrying) it
  // would append a question this device intentionally does not have
  // — e.g. a library restored to an older copy — to the deck the
  // merge promised to keep as this device's. Entries for containers
  // that do not survive the merge (deleted decks, their unmerged
  // modules/papers) stay dropped, matching restorePreservedQuestions.
  // The shared-deck restore additionally requires THEIR copy of the
  // deck to survive in the remote snapshot (CodeRabbit round 4): a
  // v9 device that deleted the whole deck can still carry its opaque
  // preservation entry, and without a surviving remote container
  // that entry is not evidence of pruning — restoring it would mutate
  // this device's retained deck with a question from a deck the
  // remote library no longer holds.
  const copiedIdByOriginalId = new Map(
    theirDecks
      .filter((deck) => !myDeckIds.has(deck.id))
      .map((deck, index) => [deck.id, copiedDecks[index].id] as const),
  );
  const theirQuestionIdsByDeckId = new Map(
    theirDecks.map((deck) => [
      deck.id,
      new Set(
        (Array.isArray(deck.questions) ? deck.questions : [])
          .map((question) => question?.id)
          .filter((id): id is string => typeof id === "string"),
      ),
    ]),
  );
  const restoredByDeckId = new Map<string, PreservedQuestionEntry["question"][]>();
  const remappedTheirsEntries: PreservedQuestionEntry[] = [];
  for (const entry of preservedEntries(theirs)) {
    if (entry.container !== "deck") continue;
    const copiedId = copiedIdByOriginalId.get(entry.containerId);
    // Shared deck: only a deck that still exists in THEIR snapshot can
    // evidence legacy pruning. If their library no longer holds the
    // deck at all (deleted on the old client, preservation entry
    // carried through), the entry must not mutate my retained copy.
    const sharedId =
      myDeckIds.has(entry.containerId) && theirQuestionIdsByDeckId.has(entry.containerId)
        ? entry.containerId
        : null;
    const targetId = copiedId ?? sharedId;
    if (!targetId) continue;
    // Shared deck, question still present in their copy: routine
    // serialisation duplicate, not legacy pruning (see above). Skip
    // both the restore and the carried entry — carrying it alone
    // would let the import's restore append it anyway.
    if (!copiedId && theirQuestionIdsByDeckId.get(entry.containerId)?.has(entry.question.id)) {
      continue;
    }
    remappedTheirsEntries.push({ ...entry, containerId: targetId });
    const restored = restoredByDeckId.get(targetId) ?? [];
    if (!restored.some((question) => question.id === entry.question.id)) {
      restored.push(entry.question);
    }
    restoredByDeckId.set(targetId, restored);
  }
  const mergedDecks = [...myDecks, ...copiedDecks].map((deck) => {
    const existingQuestions = Array.isArray(deck.questions) ? deck.questions : [];
    const restored = (restoredByDeckId.get(deck.id) ?? []).filter(
      (question) => !existingQuestions.some((existing) => existing?.id === question.id),
    );
    return restored.length > 0
      ? {
          ...deck,
          // Raw preserved questions; the import that applies the merged
          // snapshot re-validates each through normalizeQuestion.
          questions: [
            ...existingQuestions,
            ...(restored as unknown as NonNullable<typeof deck.questions>),
          ],
        }
      : deck;
  });
  // Mine's preserved entries survive only for containers still in the
  // merged library; theirs join remapped, deduplicated by question.
  const mergedContainerIds = {
    deck: new Set(mergedDecks.map((deck) => deck.id)),
    module: new Set(validEntries<{ id: string }>(mine.modules).map((module) => module.id)),
    paper: new Set(validEntries<{ id: string }>(mine.papers).map((paper) => paper.id)),
  } as const;
  const mergedPreserved: PreservedQuestionEntry[] = [];
  const seenPreserved = new Set<string>();
  for (const entry of [...preservedEntries(mine), ...remappedTheirsEntries]) {
    const containers = mergedContainerIds[entry.container as keyof typeof mergedContainerIds];
    if (!containers?.has(entry.containerId)) continue;
    const key = `${entry.container}:${entry.containerId}:${entry.question.id}`;
    if (seenPreserved.has(key)) continue;
    seenPreserved.add(key);
    mergedPreserved.push(entry);
  }
  const myExams = validEntries<NonNullable<CloudSnapshot["exams"]>[number]>(mine.exams);
  const myExamById = new Map(myExams.map((exam) => [exam.id, exam] as const));
  const theirExams = validEntries<NonNullable<CloudSnapshot["exams"]>[number]>(theirs.exams);
  const myAttempts = validEntries<NonNullable<CloudSnapshot["examAttempts"]>[number]>(
    mine.examAttempts,
  );
  const myAttemptIds = new Set(myAttempts.map((attempt) => attempt.id));
  const myAttemptById = new Map<string, (typeof myAttempts)[number]>();
  for (const attempt of myAttempts) {
    if (!myAttemptById.has(attempt.id)) myAttemptById.set(attempt.id, attempt);
  }
  const theirAttempts = validEntries<NonNullable<CloudSnapshot["examAttempts"]>[number]>(
    theirs.examAttempts,
  );
  const theirAttemptById = new Map<string, (typeof theirAttempts)[number]>();
  for (const attempt of theirAttempts) {
    if (!theirAttemptById.has(attempt.id)) theirAttemptById.set(attempt.id, attempt);
  }
  const theirUnseenAttempts = theirAttempts.filter((attempt) => !myAttemptIds.has(attempt.id));
  // A stamp an older client stripped from the attempt itself may
  // still ride in the preserved field; placement decisions use the
  // effective stamp either way.
  const preservedStampByAttemptId = new Map<string, string>();
  // Their entries first: for an unseen attempt the remote snapshot is
  // the authority on its stamp; a stale local entry for an attempt
  // this device no longer holds must not outrank it.
  for (const entry of [
    ...preservedAttemptFingerprints(theirs),
    ...preservedAttemptFingerprints(mine),
  ]) {
    if (!preservedStampByAttemptId.has(entry.attemptId)) {
      preservedStampByAttemptId.set(entry.attemptId, entry.paperFingerprint);
    }
  }
  const effectiveStamp = (
    attempt: NonNullable<CloudSnapshot["examAttempts"]>[number],
  ): string | undefined =>
    isExamPaperFingerprint(attempt.paperFingerprint)
      ? attempt.paperFingerprint
      : preservedStampByAttemptId.get(attempt.id);
  const withEffectiveStamp = (
    attempt: NonNullable<CloudSnapshot["examAttempts"]>[number],
  ): NonNullable<CloudSnapshot["examAttempts"]>[number] => {
    const stamp = effectiveStamp(attempt);
    return stamp && attempt.paperFingerprint !== stamp
      ? { ...attempt, paperFingerprint: stamp }
      : attempt;
  };
  // Same id, different paper (round 5, refined PR #95): copy their
  // revision across under a fresh id only when an attempt actually
  // belongs on their paper — stamped for it (unseen or shared; a
  // shared attempt whose stamp only the cloud copy still holds
  // counts too), or an unseen unstamped legacy attempt, which
  // follows the remote revision as before. An attempt stamped for
  // THIS device's revision (sat before their paper was edited)
  // stays on the retained exam and needs no copy; one stamped for
  // a third revision neither candidate holds also stays on the
  // original exam id, so a later sync with a device still holding
  // that revision can reclaim it — parking it on the copy would
  // strand it by both id and stamp. A merely retitled/rethemed
  // paper never duplicates either.
  const divergentCopyIdByExamId = new Map<string, string>();
  const divergentRemoteFingerprintByExamId = new Map<string, string>();
  const divergentCopies: typeof theirExams = [];
  // Exams that will join the merged library under their own id
  // (remote-only), for checking where a shared attempt already sits.
  const remoteOnlyExamById = new Map<string, (typeof theirExams)[number]>();
  for (const exam of theirExams) {
    if (!myExamById.has(exam.id) && !remoteOnlyExamById.has(exam.id)) {
      remoteOnlyExamById.set(exam.id, exam);
    }
  }
  // Exams that survive the merge under their own id, first occurrence
  // per id (matching mergedExamById below — a later duplicate-id entry
  // is not the paper that id resolves to), for finding an earlier
  // Keep both copy to reuse. Invariant across the divergent loop:
  // copies minted during it are not reuse candidates.
  const survivingExamById = new Map<string, (typeof myExams)[number]>();
  for (const candidate of [...myExams, ...remoteOnlyExamById.values()]) {
    if (!survivingExamById.has(candidate.id)) survivingExamById.set(candidate.id, candidate);
  }
  const theirAttemptsByExamId = new Map<string, typeof theirAttempts>();
  for (const attempt of theirAttempts) {
    const group = theirAttemptsByExamId.get(attempt.examId);
    if (group) group.push(attempt);
    else theirAttemptsByExamId.set(attempt.examId, [attempt]);
  }
  // The stamp a shared attempt will carry after reconciliation: an
  // on-attempt stamp from this device outranks the cloud copy's,
  // and either outranks a preserved entry.
  const sharedStamp = (
    mineAttempt: (typeof myAttempts)[number] | undefined,
    theirsAttempt: (typeof theirAttempts)[number],
  ): string | undefined =>
    (mineAttempt && isExamPaperFingerprint(mineAttempt.paperFingerprint)
      ? mineAttempt.paperFingerprint
      : undefined) ??
    (isExamPaperFingerprint(theirsAttempt.paperFingerprint)
      ? theirsAttempt.paperFingerprint
      : undefined) ??
    preservedStampByAttemptId.get(theirsAttempt.id);
  for (const exam of theirExams) {
    const local = myExamById.get(exam.id);
    if (!local || divergentCopyIdByExamId.has(exam.id)) continue;
    // Cheap existence check before fingerprinting either paper:
    // a shared exam with no cloud attempts needs no copy decision.
    const candidates = theirAttemptsByExamId.get(exam.id);
    if (!candidates) continue;
    const localFingerprint = examPaperFingerprint(local);
    const remoteFingerprint = examPaperFingerprint(exam);
    if (localFingerprint === remoteFingerprint) continue;
    const needsCopy = candidates.some((attempt) => {
      // Duplicate ids in a malformed snapshot: reconciliation reads
      // the first entry only, so only that entry may demand a copy.
      if (theirAttemptById.get(attempt.id) !== attempt) return false;
      const mineAttempt = myAttemptById.get(attempt.id);
      const stamp = sharedStamp(mineAttempt, attempt);
      if (!mineAttempt) return stamp === remoteFingerprint || stamp === undefined;
      if (stamp !== remoteFingerprint) return false;
      // A shared attempt already sitting on a paper matching its
      // stamp (an earlier Keep both placed it on the copy) needs
      // no fresh copy: minting one would orphan a duplicate exam
      // on every repeat merge against an un-updated device, since
      // reconciliation rightly refuses to move the attempt again.
      if (mineAttempt.examId === exam.id) return true;
      const myTarget =
        myExamById.get(mineAttempt.examId) ?? remoteOnlyExamById.get(mineAttempt.examId);
      return !myTarget || examPaperFingerprint(myTarget) !== stamp;
    });
    if (!needsCopy) continue;
    // An earlier Keep both may already have copied their paper across
    // (held here, or only in the cloud under its own id, in which case
    // it joins the merged library as-is). Reuse that copy as the
    // destination for stamped/legacy attempts instead of minting a
    // second one: a fresh copy would split one paper's best-score
    // history across two exams, with earlier attempts on the first
    // copy and new remote attempts on the second (PR #95 round 3).
    // Only copies this mechanism minted count (the exact derived-id
    // shape minted below, so a copy of a suffix-related exam id does
    // not match): a separate exam the user made with an identical
    // paper is not a Keep both copy, and restricting candidates this
    // way also keeps fingerprinting bounded instead of scanning the
    // whole library on every divergent merge.
    const existingCopy = [...survivingExamById.values()].find(
      (candidate) =>
        isMintedExamCopyId(candidate.id, exam.id) &&
        examPaperFingerprint(candidate) === remoteFingerprint,
    );
    if (existingCopy) {
      divergentCopyIdByExamId.set(exam.id, existingCopy.id);
      divergentRemoteFingerprintByExamId.set(exam.id, remoteFingerprint);
      continue;
    }
    const copyId = `conflict-${Date.now().toString(36)}-exam-${divergentCopies.length}-${exam.id}`;
    divergentCopyIdByExamId.set(exam.id, copyId);
    divergentRemoteFingerprintByExamId.set(exam.id, remoteFingerprint);
    divergentCopies.push({
      ...exam,
      id: copyId,
      title: `${typeof exam.title === "string" ? exam.title : "Untitled exam"} (from other device)`,
    });
  }
  // Where an attempt pointing at a divergent exam id belongs in the
  // merged library, by its own stamp: the retained local paper, the
  // copy of their paper, or — for a third revision neither side
  // holds — the original id, untouched, until a matching paper
  // turns up. Only an unseen legacy attempt (no stamp at all)
  // follows the remote revision onto the copy; a shared unstamped
  // attempt has no such evidence and keeps its assignment.
  const resolveAttemptDestination = (
    examId: string,
    stamp: string | undefined,
    legacyFollowsCopy: boolean,
  ): string => {
    const copyId = divergentCopyIdByExamId.get(examId);
    if (!copyId) return examId;
    if (stamp === divergentRemoteFingerprintByExamId.get(examId)) return copyId;
    if (stamp === undefined && legacyFollowsCopy) return copyId;
    return examId;
  };
  const copiedExams = theirExams.filter((exam) => !myExamById.has(exam.id));
  const mergedExams = [...myExams, ...copiedExams, ...divergentCopies];
  const mergedExamIds = new Set(mergedExams.map((exam) => exam.id));
  const mergedExamById = new Map<string, (typeof mergedExams)[number]>();
  for (const exam of mergedExams) {
    if (!mergedExamById.has(exam.id)) mergedExamById.set(exam.id, exam);
  }
  const copiedAttempts = theirUnseenAttempts
    .map((attempt) => {
      const stamped = withEffectiveStamp(attempt);
      const destination = resolveAttemptDestination(attempt.examId, effectiveStamp(attempt), true);
      return destination === attempt.examId ? stamped : { ...stamped, examId: destination };
    })
    .filter((attempt) => mergedExamIds.has(attempt.examId));
  // Attempts both sides hold: a matching id is not proof the local
  // assignment already reflects an earlier Keep both transfer. If
  // the cloud copy points at a paper matching the attempt's stamp
  // and this device's copy points at one that does not (or at an
  // exam the merged library no longer holds), adopt the cloud
  // assignment — keeping this device's attempt content, which may
  // carry newer self-mark edits. A stamp only the cloud copy still
  // holds is restored the same way. The cloud assignment is also
  // adopted when it is the minted Keep both copy of the exam this
  // device still points at, even if the local paper matches the
  // stamp too (this device holds the exact paper sat, under the
  // original id) or the attempt is legacy-unstamped (transferred
  // as an unseen legacy attempt by the first merge): in both cases
  // keeping the local assignment would undo a transfer that
  // already succeeded and move the score off the copy. An ordinary
  // exam as the cloud assignment carries no such transfer
  // evidence, so an unstamped attempt keeps its local assignment
  // there.
  const reconciledMyAttempts = myAttempts.map((attempt) => {
    const counterpart = theirAttemptById.get(attempt.id);
    const stamp = counterpart
      ? sharedStamp(attempt, counterpart)
      : isExamPaperFingerprint(attempt.paperFingerprint)
        ? attempt.paperFingerprint
        : preservedStampByAttemptId.get(attempt.id);
    let next =
      stamp && attempt.paperFingerprint !== stamp
        ? { ...attempt, paperFingerprint: stamp }
        : attempt;
    if (counterpart) {
      // Resolve the cloud assignment through the divergent-copy
      // placement before comparing ids: both copies may say e1
      // while e1 here is a different paper from the one the
      // attempt's (possibly just-recovered) stamp matches, in
      // which case the attempt belongs on the copy, not retained.
      const destination = resolveAttemptDestination(counterpart.examId, stamp, false);
      if (destination !== attempt.examId) {
        const myTarget = mergedExamById.get(attempt.examId);
        const theirTarget = mergedExamById.get(destination);
        const destinationIsTransferCopy = isMintedExamCopyId(destination, attempt.examId);
        const adoptCloudAssignment =
          !!theirTarget &&
          (stamp
            ? examPaperFingerprint(theirTarget) === stamp &&
              (!myTarget || examPaperFingerprint(myTarget) !== stamp || destinationIsTransferCopy)
            : !myTarget || destinationIsTransferCopy);
        if (adoptCloudAssignment) next = { ...next, examId: destination };
      }
    }
    return next;
  });
  const mergedAttempts = [...reconciledMyAttempts, ...copiedAttempts];
  // Carry the preserved stamps for every attempt that survives the
  // merge (synthesising any the raw snapshots lacked), so a later
  // pre-stamp client cannot strip what this merge just placed.
  const mergedPreservedStamps: PreservedAttemptFingerprintEntry[] = [];
  const seenPreservedStamps = new Set<string>();
  for (const attempt of mergedAttempts) {
    const stamp = effectiveStamp(attempt);
    if (!stamp || seenPreservedStamps.has(attempt.id)) continue;
    seenPreservedStamps.add(attempt.id);
    mergedPreservedStamps.push({ attemptId: attempt.id, paperFingerprint: stamp });
  }
  const merged: CloudSnapshot = {
    ...mine,
    decks: mergedDecks,
    exams: mergedExams,
    examAttempts: mergedAttempts,
  };
  if (mergedPreservedStamps.length > 0) {
    (merged as Record<string, unknown>)[PRESERVED_ATTEMPT_FINGERPRINTS_KEY] = mergedPreservedStamps;
  } else {
    delete (merged as Record<string, unknown>)[PRESERVED_ATTEMPT_FINGERPRINTS_KEY];
  }
  if (mergedPreserved.length > 0) {
    (merged as Record<string, unknown>)[PRESERVED_QUESTIONS_KEY] = mergedPreserved;
  } else {
    delete (merged as Record<string, unknown>)[PRESERVED_QUESTIONS_KEY];
  }
  return merged;
}

/** The snapshot a choice resolves to: mine, theirs, or the merged copy. */
export function resolveSyncConflict(
  choice: SyncConflictChoice,
  conflict: SyncConflict,
): CloudSnapshot {
  // Defense in depth (the caller already asserts): every choice touches
  // the remote copy — "mine" replaces it, "theirs" adopts it, "both"
  // merges it — so none may proceed against a newer-format snapshot.
  assertRemoteSnapshotCompatible(conflict.theirsSnapshot);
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
