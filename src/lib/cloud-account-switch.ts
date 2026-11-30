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
 * - "download-cloud": the cloud copy is the authority — adopt it.
 */
export type InitialCloudLoadPlan =
  | { kind: "create-from-local" }
  | { kind: "create-from-default" }
  | { kind: "restore-local-snapshot" }
  | { kind: "already-in-sync" }
  | { kind: "upload-local" }
  | { kind: "download-cloud" };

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
    return { kind: "create-from-local" };
  }
  const ownsCopy = input.activeUserId === input.userId;
  const cloudChangedElsewhere =
    !input.lastSeen || Date.parse(input.cloudUpdatedAt) > Date.parse(input.lastSeen);
  if (ownsCopy && !cloudChangedElsewhere) {
    return input.localMatchesCloud ? { kind: "already-in-sync" } : { kind: "upload-local" };
  }
  return { kind: "download-cloud" };
}
