import { createContext, useContext } from "react";
import type { LocalSnapshotMeta, RecoveryBackupMeta } from "./cloud-sync";
import type { SyncConflict, SyncConflictChoice } from "@/lib/sync-conflict";

export type CloudSyncStatus =
  "unavailable" | "signed-out" | "checking" | "syncing" | "synced" | "error";

export interface CloudSyncContextValue {
  status: CloudSyncStatus;
  hasCloudCopy: boolean;
  updatedAt: string | null;
  error: string | null;
  /** Short, non-error status line such as "Cloud copy loaded onto this device." */
  notice: string | null;
  /** Explicitly replace the account copy with this device's data. */
  uploadThisDevice: () => Promise<void>;
  /** Explicitly replace this device with the account copy. */
  restoreFromCloud: () => Promise<void>;
  /**
   * Fix #1: the explicit wipe path — back the cloud copy up as a recovery
   * backup, then replace it with an empty library. Rejects when there is
   * no cloud copy or another device wrote since this device last saw it;
   * callers must only wipe the device after this resolves.
   */
  eraseCloudCopy: () => Promise<void>;
  /**
   * Fix #1: one-shot pause for the auto-push effect, set before an
   * "erase this device only" wipe. The effect consumes it on its next
   * firing; it is not sticky, so later edits still auto-sync.
   */
  pauseAutoPush: () => void;
  downloadCloudBackup: () => void;
  /** Newest-first recovery backups saved on this device before a replace. */
  listRecoveryBackups: () => Promise<RecoveryBackupMeta[]>;
  /**
   * Replace this device with a recovery backup, then upload it so the cloud
   * copy matches. Rejects when the backup is missing or damaged.
   */
  restoreRecoveryBackup: (key: string) => Promise<void>;
  /**
   * Item 104: stashed per-account copies on this device, for account
   * switching. Deleting one only means that account re-downloads from
   * the cloud on its next sign-in.
   */
  listLocalSnapshots: () => Promise<LocalSnapshotMeta[]>;
  /** Delete one account's stashed copy from this device. */
  deleteLocalSnapshot: (userId: string) => Promise<void>;
  /** Delete every account's stashed copy from this device (device wipe). */
  clearAllLocalSnapshots: () => Promise<void>;
  /**
   * Delete every recovery backup on this device (erase-everywhere).
   * Rejects when any remain, so erase never reports success while a
   * full library copy is still restorable.
   */
  clearAllRecoveryBackups: () => Promise<void>;
  /** Re-run the account check after a failure. */
  retry: () => void;
  /**
   * Item 142: a sync conflict waiting for the user's choice — null
   * when there is none. While set, the auto-push is paused: the app
   * must not silently download the other device's copy any more.
   */
  pendingConflict: SyncConflict | null;
  /** Resolves the pending conflict with the user's choice. */
  resolveConflict: (choice: SyncConflictChoice) => void;
}

export const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export function useCloudSync() {
  const value = useContext(CloudSyncContext);
  if (!value) throw new Error("useCloudSync must be used within CloudSyncProvider");
  return value;
}
