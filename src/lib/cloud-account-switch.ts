/**
 * Which initial cloud-sync step runs for the account that just signed in.
 *
 * - "create-from-local": no cloud copy yet and the library on this device is
 *   this account's own (or belongs to nobody) — it becomes the account copy.
 * - "create-from-default": no cloud copy yet and the library on this device
 *   belongs to a different account — start this account from a fresh library
 *   instead of adopting the other account's data as its own.
 * - "restore-local-snapshot": no cloud copy, but a stashed snapshot exists
 *   for this account — restore it and recreate the cloud copy from it.
 * - "already-in-sync": this device owns the cloud copy and nothing changed.
 * - "upload-local": this device owns the cloud copy and holds newer edits.
 * - "download-cloud": the cloud copy is the authority — adopt it. This
 *   also covers an effectively empty local library (see the guard below):
 *   an empty device must never upload over the cloud copy.
 * - "defer-empty-local": no cloud copy yet and the local library is
 *   effectively empty — create nothing. An empty cloud copy would let a
 *   later sign-in on the device with the real library download it over
 *   that library (bug-bash-2 #2), so the copy is created on the next
 *   sign-in instead, once this device has something to upload. The
 *   caller (the initial cloud load in `cloud-sync.tsx`) must handle this
 *   kind: create no cloud copy, settle sync without an error, and leave
 *   the remote unset so the auto-push cannot fire.
 */
export type InitialCloudLoadPlan =
  | { kind: "create-from-local" }
  | { kind: "create-from-default" }
  | { kind: "restore-local-snapshot" }
  | { kind: "already-in-sync" }
  | { kind: "upload-local" }
  | { kind: "download-cloud" }
  | { kind: "defer-empty-local" };

export interface InitialCloudLoadInput {
  userId: string;
  /** Account that owns the library currently on this device, if any. */
  activeUserId: string | null;
  /** The signing-in account's cloud copy timestamp, or null when it has none. */
  cloudUpdatedAt: string | null;
  /** When this device last saw the signing-in account's cloud copy. */
  lastSeen: string | null;
  /** The local library matches the cloud copy (only read when one exists). */
  localMatchesCloud: boolean;
  /** A stashed local snapshot exists for the signing-in account. */
  hasLocalSnapshot: boolean;
  /**
   * The local library holds effectively no content (no decks, courses,
   * modules, notes, journal/history, papers, or restore points).
   * Callers that do not report it leave this unset, which preserves the
   * previous behaviour (assumed non-empty). See `isEffectivelyEmptyLibrary`.
   */
  localIsEmpty?: boolean;
}

/**
 * The local library's content, as the pieces the empty-library guard
 * counts. A `CloudSnapshot` is assignable to this shape. Settings and
 * progress alone never count: a profile with a name and no content is
 * still effectively empty, and deferring its first cloud copy loses
 * nothing — the copy is created on the next sign-in, once there is
 * something to upload.
 */
export interface LocalLibraryContents {
  decks?: unknown;
  courses?: unknown;
  modules?: unknown;
  cheatSheets?: unknown;
  exams?: unknown;
  history?: unknown;
  results?: unknown;
  templates?: unknown;
  journal?: unknown;
  timetable?: unknown;
  labels?: unknown;
  papers?: unknown;
  readingHighlights?: unknown;
  savedQuizSessions?: unknown;
  notes?: { notebooks?: unknown; pages?: unknown } | null;
  restorePoints?: unknown;
  /** Module id -> printed text pages attached to its print layout. */
  modulePrintPages?: unknown;
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/** True when a record-of-arrays (module print pages) holds any entry. */
function hasRecordItems(value: unknown): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).some(hasItems)
  );
}

function countRecordItems(value: unknown): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  return Object.values(value as Record<string, unknown>).reduce<number>(
    (sum, entry) => sum + countItems(entry),
    0,
  );
}

/** True when the local library holds nothing worth preserving as a cloud copy. */
export function isEffectivelyEmptyLibrary(
  contents: LocalLibraryContents | null | undefined,
): boolean {
  if (!contents) return true;
  return (
    !hasItems(contents.decks) &&
    !hasItems(contents.courses) &&
    !hasItems(contents.modules) &&
    !hasItems(contents.cheatSheets) &&
    !hasItems(contents.exams) &&
    !hasItems(contents.history) &&
    !hasItems(contents.results) &&
    !hasItems(contents.templates) &&
    !hasItems(contents.journal) &&
    !hasItems(contents.timetable) &&
    !hasItems(contents.labels) &&
    !hasItems(contents.papers) &&
    !hasItems(contents.readingHighlights) &&
    !hasItems(contents.savedQuizSessions) &&
    !hasItems(contents.notes?.notebooks) &&
    !hasItems(contents.notes?.pages) &&
    !hasItems(contents.restorePoints) &&
    !hasRecordItems(contents.modulePrintPages)
  );
}

function countItems(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * How many content items the library holds, counting the same pieces
 * `isEffectivelyEmptyLibrary` checks. Used by the cloud-push guard: a push
 * that would shrink the cloud copy to under half its size backs the old
 * copy up first, so a mistaken bulk delete stays recoverable.
 */
export function countLibraryItems(contents: LocalLibraryContents | null | undefined): number {
  if (!contents) return 0;
  return (
    countItems(contents.decks) +
    countItems(contents.courses) +
    countItems(contents.modules) +
    countItems(contents.cheatSheets) +
    countItems(contents.exams) +
    countItems(contents.history) +
    countItems(contents.results) +
    countItems(contents.templates) +
    countItems(contents.journal) +
    countItems(contents.timetable) +
    countItems(contents.labels) +
    countItems(contents.papers) +
    countItems(contents.readingHighlights) +
    countItems(contents.savedQuizSessions) +
    countItems(contents.notes?.notebooks) +
    countItems(contents.notes?.pages) +
    countItems(contents.restorePoints) +
    countRecordItems(contents.modulePrintPages)
  );
}

export function decideInitialCloudLoad(input: InitialCloudLoadInput): InitialCloudLoadPlan {
  if (input.cloudUpdatedAt === null) {
    // No cloud copy yet. When the library on this device belongs to a
    // different account, it is not this account's to adopt: restore this
    // account's own stashed snapshot if one exists, otherwise start fresh.
    // Only a library this account owns (or one that belongs to nobody) may
    // become the account's first cloud copy.
    if (input.activeUserId !== null && input.activeUserId !== input.userId) {
      return input.hasLocalSnapshot
        ? { kind: "restore-local-snapshot" }
        : { kind: "create-from-default" };
    }
    // Bug-bash-2 #2: the local library is effectively empty and there is
    // no cloud copy yet. Uploading it as the account's first cloud copy
    // would plant an empty copy that a later sign-in on the device with
    // the real library downloads over that library. Do not create a copy
    // at all — unless this account has its own stashed snapshot, which is
    // its own data coming back and is safe to restore. (Deliberately
    // scoped to this branch only: when the library belongs to another
    // account the branch above still applies, because deferring there
    // would leave the other account's library visible to the signer-in.)
    if (input.localIsEmpty === true) {
      return input.hasLocalSnapshot
        ? { kind: "restore-local-snapshot" }
        : { kind: "defer-empty-local" };
    }
    return { kind: "create-from-local" };
  }
  const ownsCopy = input.activeUserId === input.userId;
  // Item 100: the sync decision must never trust a raw localStorage
  // string as a date. Date.parse of garbage is NaN, and NaN comparisons
  // are false — so a corrupted lastSeen used to read as "cloud hasn't
  // changed", and a stale local library uploaded over a newer cloud copy.
  // An unparseable timestamp means "we don't know what the cloud holds":
  // treat the cloud as changed elsewhere (download-cloud), never in sync.
  const lastSeenMs = input.lastSeen === null ? null : Date.parse(input.lastSeen);
  const cloudUpdatedMs = Date.parse(input.cloudUpdatedAt);
  const cloudChangedElsewhere =
    lastSeenMs === null ||
    !Number.isFinite(lastSeenMs) ||
    !Number.isFinite(cloudUpdatedMs) ||
    cloudUpdatedMs > lastSeenMs;
  // Item #2: an effectively empty local library must never upload over a
  // cloud copy. After "erase all data" the stale identity keys still claim
  // this device owns the copy and lastSeen equals cloudUpdatedAt, which
  // used to plan "upload-local" — wiping the account's good cloud copy
  // with nothing. An empty library has nothing worth preserving, so the
  // cloud copy is the authority and this device adopts it.
  if (input.localIsEmpty === true) {
    return { kind: "download-cloud" };
  }
  if (ownsCopy && !cloudChangedElsewhere) {
    return input.localMatchesCloud ? { kind: "already-in-sync" } : { kind: "upload-local" };
  }
  return { kind: "download-cloud" };
}
