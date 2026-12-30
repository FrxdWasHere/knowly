import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/store/auth-context";
import { useKnowly, withPreservedExamQuestions, withoutDeviceLocalSettings } from "@/store/knowly";
import { DEFAULT_STATE } from "@/lib/defaults";
import {
  decideInitialCloudLoad,
  countLibraryItems,
  isEffectivelyEmptyLibrary,
} from "@/lib/cloud-account-switch";
import {
  createCloudAppState,
  describeSnapshotSize,
  loadCloudAppState,
  MAX_CLOUD_SNAPSHOT_BYTES,
  overwriteCloudAppState,
  replaceCloudAppState,
  snapshotByteSize,
  type CloudAppState,
  type CloudSnapshot,
} from "@/lib/cloud-app-state";
import { exportAllNotes, replaceAllNotes, subscribeNotesChanges } from "@/lib/notes/db";
import {
  exportCloudLocalContent,
  isValidCloudLocalContent,
  replaceCloudLocalContent,
  stripRestorePointDeviceSettings,
  subscribeCloudLocalContent,
} from "@/lib/cloud-local-content";
import { saveAvatar } from "@/lib/avatar-store";
import { downloadOrShare } from "@/lib/download-or-share";
import * as storage from "@/lib/storage";
import type { AppState } from "@/lib/types";
import {
  assertRemoteSnapshotCompatible,
  buildSyncConflict,
  resolveSyncConflict,
  type SyncConflict,
  type SyncConflictChoice,
} from "@/lib/sync-conflict";
import { SyncConflictDialog } from "@/components/sync-conflict-dialog";
import {
  CloudSyncContext,
  type CloudSyncContextValue,
  type CloudSyncStatus,
} from "./cloud-sync-context";

const ACTIVE_USER_KEY = "knowly.cloud-sync.active-user.v1";
const LAST_SEEN_PREFIX = "knowly.cloud-sync.last-seen.v1";
const BACKUP_PREFIX = "knowly.cloud-sync.pre-download.v1";
const LOCAL_SNAPSHOT_PREFIX = "knowly.cloud-sync.local-snapshot.v1";
const DIRTY_PREFIX = "knowly.cloud-sync.dirty.v1";

/**
 * Capped exponential backoff for failed cloud pushes: 5s, 10s, 20s, …
 * capped at 5 minutes. `jitterMs` is injectable so tests are exact;
 * the provider passes a small random jitter so many devices coming
 * back online together do not retry in lockstep.
 */
export function syncRetryDelayMs(attempt: number, jitterMs = 0): number {
  const base = Math.min(5_000 * 2 ** Math.max(0, attempt), 300_000);
  return base + Math.max(0, jitterMs);
}

/**
 * Single-flight mutex for every cloud operation (auto-push, manual
 * upload/restore/erase/recovery-restore): operations run one at a
 * time in arrival order, so an edit during a long upload can no
 * longer CAS-race its own tab and open a conflict dialog against
 * itself, and manual ops cannot race the auto-push. A rejected
 * operation never wedges the queue.
 */
export function createSyncMutex(): <T>(fn: () => Promise<T>) => Promise<T> {
  let chain: Promise<void> = Promise.resolve();
  return <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => {},
      () => {},
    );
    return run;
  };
}

/**
 * What a firing auto-push timer may do, given the two distinct
 * stand-down signals (CodeRabbit, PR #127):
 *
 * - `"defer-for-erase"`: an `eraseCloudCopy` attempt is in flight.
 *   The timer stands down WITHOUT consuming the wipe pause and
 *   WITHOUT touching the dirty marker — the erase has not succeeded
 *   yet, so a pending push is still owed if it fails. The deferred
 *   push is recorded and re-armed by the erase's failure path; only
 *   a successful erase clears the dirty marker.
 * - `"consume-wipe-pause"`: no erase is running and the one-shot
 *   wipe pause is set (an "erase this device only" wipe, or the
 *   device wipe Settings performs after a successful erase). The
 *   wipe supersedes any earlier pending push, so consuming the
 *   pause also clears the dirty marker.
 * - `"push"`: neither signal is set; push as normal.
 *
 * Erase-in-progress wins over the wipe pause: a pause set before or
 * during an erase must survive until the erase's outcome is known,
 * or a failed erase would find its pending push already discarded.
 */
export type AutoPushTimerAction = "push" | "consume-wipe-pause" | "defer-for-erase";

export function decideAutoPushTimerAction(signals: {
  eraseInProgress: boolean;
  wipePause: boolean;
}): AutoPushTimerAction {
  if (signals.eraseInProgress) return "defer-for-erase";
  if (signals.wipePause) return "consume-wipe-pause";
  return "push";
}

/**
 * Whether a failed erase still owes the cloud a push: work was
 * already dirty (in memory or as the persisted marker), or a push
 * timer / queued push stood down for the erase while it ran. When
 * true the failure path retains the dirty marker and re-arms the
 * retry instead of leaving the pending work stranded until the
 * next edit.
 */
export function shouldRearmPushAfterEraseFailure(pending: {
  dirty: boolean;
  persistedDirty: boolean;
  pushDeferredForErase: boolean;
}): boolean {
  return pending.dirty || pending.persistedDirty || pending.pushDeferredForErase;
}

function serializeSnapshot(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === "object") {
      return Object.fromEntries(
        Object.entries(item)
          .filter(([, entry]) => entry !== undefined)
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([key, entry]) => [key, normalize(entry)]),
      );
    }
    return item;
  };
  return JSON.stringify(normalize(value));
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Parses a serialized snapshot back, or null when there is none / it is
 * damaged. Null means "unknown baseline", never "empty": callers that
 * guard on the last upload must allow the push when this returns null.
 */
function parseSnapshot(serialized: string): CloudSnapshot | null {
  if (!serialized) return null;
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as CloudSnapshot;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage can be unavailable in private browsing */
  }
}

function readActiveUser() {
  return readStorage(ACTIVE_USER_KEY);
}

/**
 * Item 100: the last-seen cloud timestamp, validated. A corrupted value
 * ("garbage", "") reads as "unknown" (null) instead of a date — the
 * caller treats unknown as "cloud changed elsewhere" and downloads,
 * never uploads a stale library over a newer cloud copy.
 */
function readLastSeen(userId: string): string | null {
  const raw = readStorage(`${LAST_SEEN_PREFIX}.${userId}`);
  if (raw === null) return null;
  return Number.isFinite(Date.parse(raw)) ? raw : null;
}

function removeStorage(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage can be unavailable in private browsing */
  }
}

/**
 * Removes one account's sync identity from this device: the active-user
 * claim, that account's last-seen cloud timestamp, and its stashed local
 * snapshot. After this, the next sign-in for the account cannot mistake
 * this device's library for the account's own newer edits. Best-effort
 * throughout — a key that cannot be removed is left behind, and the
 * empty-library guard in `decideInitialCloudLoad` still stops an empty
 * library from uploading over the cloud copy.
 */
export async function clearCloudSyncIdentity(userId: string): Promise<void> {
  // The active-user key is a single global claim: only drop it when it
  // names this account, so clearing one account never releases another
  // account's claim on the device library.
  if (readActiveUser() === userId) removeStorage(ACTIVE_USER_KEY);
  removeStorage(`${LAST_SEEN_PREFIX}.${userId}`);
  await deleteLocalSnapshot(userId);
}

/**
 * Item #2: releases one account's sync identity, but only when this
 * device's library is effectively empty — the state "erase all data"
 * leaves behind. Clearing unconditionally would break two things the
 * identity keys exist for: a non-empty library signed out and back in
 * must keep uploading its newer edits (lastSeen), and a library that
 * belongs to another account must stay recognisable as theirs so the
 * next sign-in stashes it instead of adopting it as its own cloud copy.
 * An empty library has nothing to upload, restore or protect, so its
 * identity keys are safe to drop. Returns true when the identity was
 * cleared.
 */
export async function clearSyncIdentityIfLibraryEmpty(
  userId: string,
  snapshot: CloudSnapshot,
): Promise<boolean> {
  if (!isEffectivelyEmptyLibrary(snapshot)) return false;
  await clearCloudSyncIdentity(userId);
  return true;
}

/** A fresh, empty library for an account that has no cloud copy and no local data of its own. */
export function freshDefaultSnapshot(): CloudSnapshot {
  return {
    ...DEFAULT_STATE,
    restorePoints: [],
    modulePrintPages: {},
    notes: { notebooks: [], pages: [] },
  };
}

/**
 * The stored local profile for one account: the last snapshot this device
 * held for them. Switching accounts stashes the outgoing library here so
 * switching back restores it even when the account's cloud copy is gone.
 */
function localSnapshotKey(userId: string) {
  return `${LOCAL_SNAPSHOT_PREFIX}.${userId}`;
}

/**
 * Potato Mode is device-local: strip it (top-level and inside restore
 * points) from any snapshot that is stashed, backed up or downloaded,
 * including one that arrived from an older client that still carried
 * it. Capture already strips; this guards the other boundaries.
 */
export function stripSnapshotDeviceSettings(snapshot: CloudSnapshot): CloudSnapshot {
  const { notes, restorePoints, modulePrintPages, ...appState } = snapshot;
  return {
    ...(appState.settings
      ? withoutDeviceLocalSettings(appState as AppState)
      : (appState as AppState)),
    // The shared sanitizer, not an inline `"potatoMode" in settings`
    // check: a damaged point can carry non-object settings (e.g. a
    // string), where `in` throws and takes the whole snapshot —
    // recovery backup, cloud-backup download, stashed copy — down
    // with it. Non-object points pass through untouched, as in
    // backup-v2; shape validation belongs to the restore path.
    restorePoints: (restorePoints ?? []).map((point) =>
      point && typeof point === "object" ? stripRestorePointDeviceSettings(point) : point,
    ),
    modulePrintPages: modulePrintPages ?? {},
    notes: notes ?? { notebooks: [], pages: [] },
  } as CloudSnapshot;
}

async function saveLocalSnapshot(userId: string, snapshot: CloudSnapshot) {
  try {
    await storage.setItem(
      localSnapshotKey(userId),
      JSON.stringify(stripSnapshotDeviceSettings(snapshot)),
    );
  } catch (snapshotError) {
    console.warn("[Cloud sync] Could not save a local snapshot for this account:", snapshotError);
  }
}

async function readLocalSnapshot(userId: string): Promise<CloudSnapshot | null> {
  try {
    const raw = await storage.getItem(localSnapshotKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as CloudSnapshot;
  } catch {
    return null;
  }
}

async function hasLocalSnapshot(userId: string) {
  try {
    return (await storage.getItem(localSnapshotKey(userId))) !== null;
  } catch {
    return false;
  }
}

/**
 * Item 104: deletes one account's stashed local snapshot, if any.
 * Best-effort — a snapshot that cannot be removed is left behind, and
 * the account's cloud copy is unaffected (deleting the stash only means
 * the next sign-in re-downloads instead of restoring locally).
 */
export async function deleteLocalSnapshot(userId: string): Promise<void> {
  try {
    await storage.removeItem(localSnapshotKey(userId));
  } catch {
    /* best-effort; a snapshot that cannot be removed is left behind */
  }
}

export interface LocalSnapshotMeta {
  /** The account the stashed copy belongs to (a user id). */
  userId: string;
  /** Serialised size in bytes; null when the stored copy is damaged. */
  byteSize: number | null;
  deckCount: number | null;
  courseCount: number | null;
}

/**
 * Item 104: every account that ever signed in on this device leaves a
 * stashed copy behind. Lists them all so the Account page can show — and
 * delete — each one; a damaged copy still lists (so it can be pruned),
 * its size just unknown.
 */
export async function listLocalSnapshots(): Promise<LocalSnapshotMeta[]> {
  const prefix = `${LOCAL_SNAPSHOT_PREFIX}.`;
  const keys = (await storage.keys()).filter((key) => key.startsWith(prefix));
  const metas = await Promise.all(
    keys.map(async (key) => {
      const userId = key.slice(prefix.length);
      let byteSize: number | null = null;
      let deckCount: number | null = null;
      let courseCount: number | null = null;
      try {
        const raw = await storage.getItem(key);
        if (raw) {
          const snapshot = JSON.parse(raw) as Partial<CloudSnapshot>;
          byteSize = new TextEncoder().encode(raw).length;
          deckCount = Array.isArray(snapshot.decks) ? snapshot.decks.length : null;
          courseCount = Array.isArray(snapshot.courses) ? snapshot.courses.length : null;
        }
      } catch {
        // A damaged copy still lists (so it can be pruned); its size is
        // just unknown.
      }
      return { userId, byteSize, deckCount, courseCount };
    }),
  );
  return metas.sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

/**
 * Strict key enumeration for erase paths. `storage.keys()` is
 * fail-open for display: when IndexedDB is unavailable it returns
 * only the localStorage fallback keys, so an empty result does not
 * prove an IndexedDB-only copy is absent — repeating it cannot verify
 * deletion during an outage, and the copy resurfaces on recovery.
 * This reads the shared store (`knowly-db`/`data`, see lib/storage)
 * directly and REJECTS when it cannot be inspected, so erasure is
 * never confirmed blind. Tombstoned keys still enumerate: physical
 * presence is what an erase must rule out.
 */
async function strictStorageKeys(): Promise<string[]> {
  if (typeof window === "undefined") return storage.keys();
  const keys = new Set<string>();
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (key) keys.add(key);
  }
  if (typeof window.indexedDB === "undefined") {
    // No IndexedDB on this device: localStorage is the only store,
    // and the fallback enumeration above already covered it.
    for (const key of await storage.keys()) keys.add(key);
    return [...keys];
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open("knowly-db", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("data")) {
        request.result.createObjectStore("data");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Local storage could not be inspected for erasure."));
    request.onblocked = () =>
      reject(new Error("Local storage could not be inspected for erasure."));
  });
  try {
    const idbKeys = await new Promise<string[]>((resolve, reject) => {
      const request = db.transaction("data", "readonly").objectStore("data").getAllKeys();
      request.onsuccess = () => resolve(request.result as string[]);
      request.onerror = () =>
        reject(request.error ?? new Error("Local storage could not be inspected for erasure."));
    });
    for (const key of idbKeys) keys.add(key);
  } finally {
    db.close();
  }
  return [...keys];
}

/**
 * Item 104: deletes every account's stashed local snapshot on this device.
 * Used by "Erase all data" — a device wipe must not leave other people's
 * libraries behind.
 */
export async function clearAllLocalSnapshots(): Promise<void> {
  const prefix = `${LOCAL_SNAPSHOT_PREFIX}.`;
  const keys = (await strictStorageKeys()).filter((key) => key.startsWith(prefix));
  await Promise.all(keys.map((key) => storage.removeItem(key)));
  // Verify with the same strict enumeration: an erase must not report
  // success while a stashed library remains on the device, nor while
  // the store cannot be inspected at all.
  const remaining = (await strictStorageKeys()).filter((key) => key.startsWith(prefix));
  if (remaining.length > 0) {
    throw new Error("Some saved copies on this device could not be erased.");
  }
}

/**
 * Erase-everywhere: deletes every account's recovery backups on this
 * device and verifies none remain. Recovery backups are full library
 * copies; leaving them behind made "erase everywhere" restorable
 * from Account, contradicting the erase. Throws when any remain — or
 * when the store cannot be inspected to prove none do.
 */
export async function clearAllRecoveryBackups(): Promise<void> {
  const keys = (await strictStorageKeys()).filter((key) => key.startsWith(`${BACKUP_PREFIX}.`));
  await Promise.all(keys.map((key) => storage.removeItem(key)));
  const remaining = (await strictStorageKeys()).filter((key) =>
    key.startsWith(`${BACKUP_PREFIX}.`),
  );
  if (remaining.length > 0) {
    throw new Error("Recovery backups on this device could not be erased.");
  }
}

/**
 * The device's whole library: app state plus every notebook page.
 *
 * Fail closed on an incomplete capture: exportAllNotes throws when
 * the notebooks database is unavailable, and malformed saved content
 * (skippedEntries) aborts here too. Pushing a known-incomplete
 * snapshot would CAS-overwrite the cloud copy's notebooks/restore
 * points with emptiness — a transient local failure must pause sync
 * with a visible error, never shrink the account copy.
 */
export async function captureSnapshot(state: AppState): Promise<CloudSnapshot> {
  const [notes, localContent] = await Promise.all([exportAllNotes(), exportCloudLocalContent()]);
  const { skippedEntries, ...content } = localContent;
  if (skippedEntries) {
    throw new Error(
      `Sync paused: ${skippedEntries} saved ${skippedEntries === 1 ? "entry is" : "entries are"} damaged on this device, so the cloud copy was left untouched instead of uploading an incomplete library.`,
    );
  }
  // Potato Mode is device-local: strip it from the top-level state AND
  // from every existing restore point's data before this snapshot is
  // uploaded or stashed, preserving all other restore-point data.
  const snapshot = {
    // Preserved copy of exam-grade questions, so an older client that
    // adopts this snapshot and pushes it back cannot prune them
    // (see PRESERVED_QUESTIONS_KEY in store/knowly.tsx).
    ...withPreservedExamQuestions(withoutDeviceLocalSettings(state)),
    ...content,
    // Same shared sanitizer as stripSnapshotDeviceSettings (export
    // already strips; this guards the capture boundary without an
    // inline `in` check that throws on malformed settings).
    restorePoints: content.restorePoints.map(stripRestorePointDeviceSettings),
    notes,
  };
  // Oversized snapshots are compressed and chunked by cloud-app-state;
  // there is no library-size ceiling any more. Log the shape once so a
  // genuinely huge library is still visible in diagnostics.
  const bytes = snapshotByteSize(snapshot);
  if (bytes > MAX_CLOUD_SNAPSHOT_BYTES) {
    console.info(
      `[Cloud sync] Large library (${describeSnapshotSize(snapshot)}); ` +
        `it will sync compressed/chunked.`,
    );
  }
  return snapshot;
}

function describeError(syncError: unknown) {
  return syncError instanceof Error ? syncError.message : "The cloud operation failed.";
}

/**
 * The debounced push of local changes to the cloud copy, extracted from the
 * auto-upload effect so the identity re-checks are unit-testable.
 *
 * `isStillCurrent` must stay true only while the user this push started for
 * is still signed in. It is re-checked after every await: without that, a
 * push that started for one account could finish after sign-out (or an
 * account switch) and overwrite the wrong account's cloud copy — or apply
 * that account's cloud copy onto this device.
 */
export interface CloudPushDeps {
  userId: string;
  isStillCurrent: () => boolean;
  captureSnapshot: () => Promise<CloudSnapshot>;
  getLastUploadedSerialized: () => string;
  getRemoteUpdatedAt: () => string | null;
  replaceCloudAppState: (
    userId: string,
    snapshot: CloudSnapshot,
    expectedUpdatedAt: string,
  ) => Promise<string | null>;
  loadCloudAppState: (userId: string) => Promise<CloudAppState | null>;
  /** Must reject when the backup could not be saved — callers replace local work only after it resolves. */
  saveRecoveryBackup: (userId: string, snapshot: CloudSnapshot) => Promise<void>;
  /**
   * Applies a snapshot onto this device. The second argument is the
   * local snapshot being displaced, so a mid-apply failure can roll
   * every store back to it instead of leaving a split library.
   */
  applySnapshot: (snapshot: CloudSnapshot, previousSnapshot?: CloudSnapshot) => Promise<void>;
  /**
   * A token that changes whenever the live local library is edited
   * (core state, notebooks or saved content). Compared with `Object.is`
   * across the awaits of a replacing operation, so an edit made while
   * a backup or dialog was pending is detected before the replacement
   * can clobber it. Optional: snapshot comparison still guards
   * headless callers that cannot supply one.
   */
  getLocalRevision?: () => unknown;
  markSynced: (userId: string, updatedAt: string, snapshot: CloudSnapshot) => void;
  setStatus: (status: CloudSyncStatus) => void;
  setNotice: (notice: string | null) => void;
  setError: (error: string | null) => void;
  /**
   * Item 142: when another device won the race, the push asks the user
   * instead of silently downloading their copy. The callback receives
   * both sides and resolves with the user's choice. When omitted, the
   * old behaviour is kept (download theirs) so headless callers and
   * existing tests keep working.
   */
  onConflict?: (conflict: SyncConflict) => Promise<SyncConflictChoice>;
}

/**
 * Identity guard for manual sync actions (report item #86): the automatic
 * push re-checks the account after every await, but the manual buttons
 * didn't — a sync started before a sign-out or account switch could finish
 * against the wrong account. Call after each await, before any cloud write
 * or `markSynced`; returns true when the account is unchanged. Kept pure
 * so the rule is unit-testable; the provider branches themselves are
 * verified by typecheck (no DOM test env exists in this repo).
 */
export function isSyncIdentityUnchanged(
  currentUserId: string | null | undefined,
  startedUserId: string,
): boolean {
  return currentUserId === startedUserId;
}

/**
 * True only for the exact snapshot an erase commits: the fresh default
 * library, field for field. This is deliberately far stricter than
 * `isEffectivelyEmptyLibrary`: a newer revision holding only cheat
 * sheets, only changed settings/preferences, or any other content the
 * emptiness heuristic ignores is another device's work, not our own
 * half-finished erase, and must keep the conflict protection. A
 * revision identical to the fresh default holds nothing at all, so
 * resuming against it can lose nothing whoever wrote it.
 */
export function isCommittedEraseRevision(state: CloudSnapshot): boolean {
  return serializeSnapshot(state) === serializeSnapshot(freshDefaultSnapshot());
}

/**
 * Which revision an erase compare-and-swaps against. Normally the
 * revision this device last synced, so a cloud copy another device
 * changed since is refused instead of erased unseen. The exception is
 * resuming our own partially completed erase: the empty manifest
 * committed but chunk cleanup failed, so the cloud revision moved past
 * the cached one and the cached value would lose the CAS forever,
 * reporting a false conflict until reload. Only the exact committed
 * erase revision (`isCommittedEraseRevision`) resumes; anything else at
 * an unexpected revision still goes through the cached value and is
 * refused.
 */
export function eraseExpectedUpdatedAt(
  lastSyncedUpdatedAt: string | null,
  latest: CloudAppState,
): string {
  if (!lastSyncedUpdatedAt || lastSyncedUpdatedAt === latest.updatedAt) {
    return latest.updatedAt;
  }
  if (isCommittedEraseRevision(latest.state)) return latest.updatedAt;
  return lastSyncedUpdatedAt;
}

/**
 * True when the erase compare-and-swap is certain to refuse: the cloud
 * copy moved past the cached revision and is not our committed empty
 * revision. Checked BEFORE saving a recovery backup — backing up a
 * successor the erase will never touch spends one of the few recovery
 * slots, and repeated retries could prune the backup of the original
 * library (the one the partial erase actually needs) before cleanup
 * ever succeeds.
 */
export function eraseWillConflict(
  lastSyncedUpdatedAt: string | null,
  latest: CloudAppState,
): boolean {
  return eraseExpectedUpdatedAt(lastSyncedUpdatedAt, latest) !== latest.updatedAt;
}

/**
 * True only while the cloud copy is still the exact empty revision
 * this erase committed. Re-read after cleanup: another device can
 * publish a replacement between the empty write and the sweep, and
 * that superseded erase must not be reported (or acted on locally) as
 * a confirmed erasure of whatever is in the cloud now.
 */
export function isEraseStillCurrent(latest: CloudAppState | null, eraseUpdatedAt: string): boolean {
  return (
    latest !== null && latest.updatedAt === eraseUpdatedAt && isCommittedEraseRevision(latest.state)
  );
}

/**
 * Replaces the live local library with `snapshot`, but only when doing
 * so cannot lose work (CodeRabbit, PR #78 — the conflict fallback
 * replaced the library on three unguarded assumptions):
 *
 * - the account that started the operation is still current after
 *   every await, including the recovery-backup write — an account
 *   switch during the backup must not import the old account's copy;
 * - the recovery backup of the outgoing library actually saved —
 *   `saveRecoveryBackup` rejects on failure and the replacement stops
 *   before `applySnapshot`, leaving the local library intact;
 * - the live library has not been edited since `baselineSnapshot` was
 *   captured (or since this call started, when no baseline is given) —
 *   the check spans the backup wait via the revision token and a
 *   second capture, so an edit made during the upload, reload, dialog
 *   or backup is preserved live and the caller can retry, instead of
 *   vanishing from both the adopted library and its backup.
 *
 * `"local-changed"` and `"cancelled"` leave the live library exactly
 * as it was; only `"applied"` replaced it. A backup failure or an
 * apply failure throws, also with the local library intact (the apply
 * itself rolls back — see `applyCloudSnapshot`).
 */
export type SafeSnapshotApplyResult = "applied" | "cancelled" | "local-changed";

export interface SafeSnapshotApplyDeps {
  userId: string;
  /** The snapshot to put onto this device. */
  snapshot: CloudSnapshot;
  isStillCurrent: () => boolean;
  captureSnapshot: () => Promise<CloudSnapshot>;
  saveRecoveryBackup: (userId: string, snapshot: CloudSnapshot) => Promise<void>;
  applySnapshot: (snapshot: CloudSnapshot, previousSnapshot?: CloudSnapshot) => Promise<void>;
  getLocalRevision?: () => unknown;
  /**
   * The local snapshot captured when the operation began. When the
   * live library no longer matches it, the replacement aborts.
   */
  baselineSnapshot?: CloudSnapshot;
  /** Revision token from when `baselineSnapshot` was captured. */
  baselineRevision?: unknown;
  /**
   * A recovery backup of `baselineSnapshot` was already saved earlier
   * in this operation (the conflict dialog path), so a live library
   * that still matches the baseline needs no second backup. Any drift
   * from the baseline still aborts before applying.
   */
  baselineBackupSaved?: boolean;
}

export async function applySnapshotWithRecoveryBackup(
  deps: SafeSnapshotApplyDeps,
): Promise<SafeSnapshotApplyResult> {
  const startRevision =
    deps.baselineRevision !== undefined ? deps.baselineRevision : deps.getLocalRevision?.();
  const revisionChanged = () =>
    deps.getLocalRevision !== undefined && !Object.is(deps.getLocalRevision(), startRevision);

  const fresh = await deps.captureSnapshot();
  if (!deps.isStillCurrent()) return "cancelled";
  if (revisionChanged()) return "local-changed";
  if (
    deps.baselineSnapshot &&
    serializeSnapshot(fresh) !== serializeSnapshot(deps.baselineSnapshot)
  ) {
    return "local-changed";
  }

  if (!deps.baselineBackupSaved) {
    // Throws when the backup cannot be saved: no backup, no replacement.
    await deps.saveRecoveryBackup(deps.userId, fresh);
    if (!deps.isStillCurrent()) return "cancelled";
    if (revisionChanged()) return "local-changed";
    // An edit that landed during the backup wait is in neither the
    // backup nor the snapshot about to be adopted — detect it by
    // re-capturing and comparing, for callers without a revision token
    // and for stores the token might miss.
    const afterBackup = await deps.captureSnapshot();
    if (!deps.isStillCurrent()) return "cancelled";
    if (revisionChanged()) return "local-changed";
    if (serializeSnapshot(afterBackup) !== serializeSnapshot(fresh)) return "local-changed";
  }

  await deps.applySnapshot(deps.snapshot, fresh);
  return "applied";
}

/** Nested questions across decks/modules/papers in a snapshot. */
export function countSnapshotQuestions(snapshot: CloudSnapshot): number {
  // The baseline snapshot is the raw cloud copy retained by markSynced,
  // so it can carry malformed containers the import already repaired
  // away locally (e.g. `decks: [null, validDeck]`). Count only valid
  // containers in array collections — dereferencing a null container
  // here would throw before the repaired library can be pushed.
  const countIn = (containers: unknown): number =>
    Array.isArray(containers)
      ? containers.reduce<number>(
          (total, container) =>
            total +
            (container &&
            typeof container === "object" &&
            !Array.isArray(container) &&
            Array.isArray((container as { questions?: unknown }).questions)
              ? ((container as { questions: unknown[] }).questions.length as number)
              : 0),
          0,
        )
      : 0;
  return countIn(snapshot.decks) + countIn(snapshot.modules) + countIn(snapshot.papers);
}

export async function runCloudPush(deps: CloudPushDeps): Promise<void> {
  const { userId } = deps;
  try {
    const snapshot = await deps.captureSnapshot();
    if (!deps.isStillCurrent()) return;
    // Baseline for the conflict fallback below: an edit made after
    // this capture must not be silently replaced by the cloud copy.
    const startRevision = deps.getLocalRevision?.();
    const serialized = serializeSnapshot(snapshot);
    if (serialized === deps.getLastUploadedSerialized()) return;

    // Fix #1: an effectively-empty library must never silently overwrite a
    // non-empty cloud copy. After "Erase all data" the provider still
    // thinks this device owns the cloud copy, so without this guard the
    // auto-push would treat the empty library as newer edits and destroy
    // the only other copy. Refuse the push and say the cloud copy was
    // kept; do NOT mark synced — that would make the next empty push
    // look allowed. An unknown or unparseable last upload ("", the
    // first-push baseline) stays "allow", so a genuinely new account can
    // still push its first (empty) snapshot.
    const lastUploadedSnapshot = parseSnapshot(deps.getLastUploadedSerialized());
    if (
      isEffectivelyEmptyLibrary(snapshot) &&
      lastUploadedSnapshot &&
      !isEffectivelyEmptyLibrary(lastUploadedSnapshot)
    ) {
      deps.setNotice(
        "Your cloud copy was kept — this device's library is empty. To clear the cloud copy too, use Settings → Erase all data → “Erase everywhere”.",
      );
      return;
    }

    deps.setStatus("syncing");
    const remoteUpdatedAt = deps.getRemoteUpdatedAt();
    if (!remoteUpdatedAt) return;
    // A push that would shrink the cloud copy to under half its size
    // backs the copy about to be overwritten up first — a mistaken bulk
    // delete on this device stays recoverable. The backup is the
    // last-uploaded snapshot, not the new local one.
    if (lastUploadedSnapshot && !isEffectivelyEmptyLibrary(lastUploadedSnapshot)) {
      const beforeCount = countLibraryItems(lastUploadedSnapshot);
      // Questions count too, not just top-level items: a writer that
      // pruned nested questions (e.g. types it could not read) leaves
      // deck counts untouched while gutting the library, and that
      // push must back the cloud copy up first just the same.
      const beforeQuestions = countSnapshotQuestions(lastUploadedSnapshot);
      const shrinksItems = beforeCount > 0 && countLibraryItems(snapshot) < beforeCount / 2;
      const shrinksQuestions =
        beforeQuestions > 0 && countSnapshotQuestions(snapshot) < beforeQuestions / 2;
      if (shrinksItems || shrinksQuestions) {
        await deps.saveRecoveryBackup(userId, lastUploadedSnapshot);
        if (!deps.isStillCurrent()) return;
      }
    }
    const updatedAt = await deps.replaceCloudAppState(userId, snapshot, remoteUpdatedAt);
    if (!deps.isStillCurrent()) return;
    if (!updatedAt) {
      // Another device saved first. The account stays the source of truth.
      const latest = await deps.loadCloudAppState(userId);
      if (!deps.isStillCurrent()) return;
      if (!latest) {
        deps.setStatus("synced");
        return;
      }
      // A remote copy from a newer Knowly must not be merged into,
      // replaced by, or downloaded over this device's older format:
      // reject before the conflict dialog (or the no-handler download)
      // can resolve it. The compare-and-swap timestamp check on the
      // resolution upload stays as the concurrency guard.
      assertRemoteSnapshotCompatible(latest.state);
      // Item 142: the user's own newer work is no longer discarded
      // silently. When a conflict handler is wired in, the user picks:
      // keep mine, take theirs, or keep both (their decks imported as
      // "(from other device)" copies). The recovery backup is saved
      // first in every case, so no choice is destructive.
      if (deps.onConflict) {
        const mineSnapshot = await deps.captureSnapshot();
        if (!deps.isStillCurrent()) return;
        const mineRevision = deps.getLocalRevision?.();
        // Rejects when the backup cannot be saved: the dialog never
        // opens and no choice can replace un-backed-up local work.
        await deps.saveRecoveryBackup(userId, mineSnapshot);
        if (!deps.isStillCurrent()) return;
        const conflict = buildSyncConflict(
          mineSnapshot,
          remoteUpdatedAt,
          latest.state,
          latest.updatedAt,
        );
        const choice = await deps.onConflict(conflict);
        if (!deps.isStillCurrent()) return;
        const resolved = resolveSyncConflict(choice, conflict);
        // The library stays editable while the dialog is open. An edit
        // made after mineSnapshot was captured is in neither the
        // backup nor the resolution, so applying/uploading the
        // resolution would clobber it: stand down and let the
        // auto-push re-race and ask again with the edit included.
        const changedWhileResolving = async (): Promise<boolean> => {
          if (
            deps.getLocalRevision !== undefined &&
            !Object.is(deps.getLocalRevision(), mineRevision)
          ) {
            return true;
          }
          const fresh = await deps.captureSnapshot();
          return serializeSnapshot(fresh) !== serializeSnapshot(mineSnapshot);
        };
        const standDownForNewerEdits = () => {
          deps.setNotice(
            "Your library changed while the sync conflict was open, so nothing was replaced — sync will ask again with your newest edits included.",
          );
          deps.setError(null);
          deps.setStatus("synced");
        };
        if (choice === "theirs") {
          const result = await applySnapshotWithRecoveryBackup({
            userId,
            snapshot: resolved,
            isStillCurrent: deps.isStillCurrent,
            captureSnapshot: deps.captureSnapshot,
            saveRecoveryBackup: deps.saveRecoveryBackup,
            applySnapshot: deps.applySnapshot,
            getLocalRevision: deps.getLocalRevision,
            baselineSnapshot: mineSnapshot,
            baselineRevision: mineRevision,
            baselineBackupSaved: true,
          });
          if (result === "cancelled" || !deps.isStillCurrent()) return;
          if (result === "local-changed") {
            standDownForNewerEdits();
            return;
          }
          deps.markSynced(userId, latest.updatedAt, resolved);
          deps.setNotice("Cloud copy changed on another device — this device now matches it.");
        } else {
          if (await changedWhileResolving()) {
            if (!deps.isStillCurrent()) return;
            standDownForNewerEdits();
            return;
          }
          if (!deps.isStillCurrent()) return;
          // "mine" uploads my copy over theirs; "both" uploads the
          // merged copy. Either way the guarded replace re-checks the
          // timestamp, so a third device writing meanwhile is caught.
          const resolvedAt = await deps.replaceCloudAppState(userId, resolved, latest.updatedAt);
          if (!deps.isStillCurrent()) return;
          if (!resolvedAt) {
            deps.setError("The cloud copy changed again on another device — try syncing again.");
            deps.setStatus("error");
            return;
          }
          if (await changedWhileResolving()) {
            if (!deps.isStillCurrent()) return;
            if (choice === "mine") {
              // The cloud now holds mineSnapshot and the live library
              // is that plus the newer edit: marking synced lets the
              // auto-push upload the edit. Applying the resolution
              // would clobber it.
              deps.markSynced(userId, resolvedAt, resolved);
              deps.setNotice("Sync conflict resolved — this device's library was kept.");
              deps.setError(null);
              deps.setStatus("synced");
              return;
            }
            // "both": the merged copy is in the cloud but the live
            // library has a newer edit the merge does not contain.
            // Applying would clobber the edit; auto-pushing the live
            // library would overwrite the merge. Stop with a
            // retryable error — retrying downloads the merged copy
            // after backing the live library (edit included) up.
            deps.setError(
              "Your library changed while the sync conflict was resolving. The merged copy is saved in the cloud — retry sync to load it; this device's newest edits will be backed up first.",
            );
            deps.setStatus("error");
            return;
          }
          if (!deps.isStillCurrent()) return;
          await deps.applySnapshot(resolved, mineSnapshot);
          if (!deps.isStillCurrent()) return;
          deps.markSynced(userId, resolvedAt, resolved);
          deps.setNotice(
            choice === "both"
              ? "Sync conflict resolved — both libraries were kept."
              : "Sync conflict resolved — this device's library was kept.",
          );
        }
        deps.setError(null);
        deps.setStatus("synced");
        return;
      }
      const result = await applySnapshotWithRecoveryBackup({
        userId,
        snapshot: latest.state,
        isStillCurrent: deps.isStillCurrent,
        captureSnapshot: deps.captureSnapshot,
        saveRecoveryBackup: deps.saveRecoveryBackup,
        applySnapshot: deps.applySnapshot,
        getLocalRevision: deps.getLocalRevision,
        baselineSnapshot: snapshot,
        baselineRevision: startRevision,
      });
      if (result === "cancelled" || !deps.isStillCurrent()) return;
      if (result === "local-changed") {
        deps.setNotice(
          "Your library changed while syncing, so nothing was replaced — sync will try again with your newest edits included.",
        );
        deps.setError(null);
        deps.setStatus("synced");
        return;
      }
      deps.markSynced(userId, latest.updatedAt, latest.state);
      deps.setNotice("Cloud copy changed on another device — this device now matches it.");
      deps.setError(null);
      deps.setStatus("synced");
      return;
    }
    deps.markSynced(userId, updatedAt, snapshot);
    deps.setError(null);
    deps.setStatus("synced");
  } catch (syncError: unknown) {
    if (!deps.isStillCurrent()) return;
    console.error("[Cloud sync] Could not save local changes:", syncError);
    deps.setError(describeError(syncError));
    deps.setStatus("error");
  }
}

/**
 * Puts a cloud snapshot onto this device: core state, stored media,
 * saved content and notebooks — as one replacement, not four
 * independent ones (CodeRabbit, PR #78: importing the core first and
 * then failing on saved-content quota left the device library split
 * across versions with no way back).
 *
 * Every store is preflighted before any of them is touched, so a
 * malformed snapshot fails with the local library intact. If a later
 * store still fails (quota, IndexedDB), the stores already replaced
 * are rolled back to `previousSnapshot` — the outgoing library the
 * caller captured and backed up — before the error propagates. A
 * rollback that itself fails is reported in the error, since the
 * recovery backup is then the way back.
 *
 * The core import stays first and synchronous: an edit made while the
 * saved-content/notebook writes are pending lands on the adopted
 * library (and auto-syncs) instead of being clobbered by a late core
 * import.
 */
export async function applyCloudSnapshot(
  snapshot: CloudSnapshot,
  importState: (json: string) => boolean,
  previousSnapshot?: CloudSnapshot,
): Promise<void> {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("The cloud copy could not be imported because its data is invalid.");
  }
  const { notes, restorePoints, modulePrintPages, ...appState } = snapshot;
  const content = {
    restorePoints: restorePoints ?? [],
    modulePrintPages: modulePrintPages ?? {},
  };
  // Preflight every store before mutating any of them.
  if (!isValidCloudLocalContent(content)) {
    throw new Error("The cloud copy contains invalid saved content.");
  }
  const hasNotes = notes !== undefined && notes !== null;
  if (
    hasNotes &&
    (!Array.isArray(notes.notebooks) ||
      !Array.isArray(notes.pages) ||
      ![...notes.notebooks, ...notes.pages].every(
        (entry) =>
          entry !== null &&
          typeof entry === "object" &&
          typeof (entry as { id?: unknown }).id === "string",
      ))
  ) {
    throw new Error("The cloud copy contains invalid notebooks.");
  }
  const appStateJson = JSON.stringify(appState);

  const previous = previousSnapshot
    ? (() => {
        const {
          notes: previousNotes,
          restorePoints: previousRestorePoints,
          modulePrintPages: previousModulePrintPages,
          ...previousAppState
        } = previousSnapshot;
        return {
          appStateJson: JSON.stringify(previousAppState),
          avatarImage: previousAppState.settings?.avatarImage ?? null,
          content: {
            restorePoints: previousRestorePoints ?? [],
            modulePrintPages: previousModulePrintPages ?? {},
          },
          notes:
            previousNotes &&
            Array.isArray(previousNotes.notebooks) &&
            Array.isArray(previousNotes.pages)
              ? { notebooks: previousNotes.notebooks, pages: previousNotes.pages }
              : null,
        };
      })()
    : null;

  let coreReplaced = false;
  // Attempted, not just completed: replaceCloudLocalContent writes
  // restore points before module print pages, so a failure between
  // them has already changed that store.
  let contentAttempted = false;
  let notesAttempted = false;
  try {
    if (!importState(appStateJson)) {
      throw new Error("The cloud copy could not be imported because its data is invalid.");
    }
    coreReplaced = true;
    await saveAvatar(appState.settings?.avatarImage ?? null);
    contentAttempted = true;
    await replaceCloudLocalContent(content);
    if (hasNotes) {
      notesAttempted = true;
      await replaceAllNotes({ notebooks: notes.notebooks, pages: notes.pages });
    }
  } catch (applyError) {
    if (previous && (coreReplaced || contentAttempted || notesAttempted)) {
      const rollbackFailures: string[] = [];
      // Roll back only what actually changed, newest store first. The
      // outgoing values fit on this device before, so this normally
      // succeeds even when the incoming copy did not.
      if (notesAttempted && previous.notes) {
        try {
          await replaceAllNotes(previous.notes);
        } catch {
          rollbackFailures.push("notebooks");
        }
      }
      if (contentAttempted) {
        try {
          await replaceCloudLocalContent(previous.content);
        } catch {
          rollbackFailures.push("saved content");
        }
      }
      if (coreReplaced) {
        try {
          if (!importState(previous.appStateJson)) rollbackFailures.push("library");
          else await saveAvatar(previous.avatarImage);
        } catch {
          rollbackFailures.push("library");
        }
      }
      if (rollbackFailures.length > 0) {
        throw new Error(
          `${describeError(applyError)} Rolling this device back also failed for: ${rollbackFailures.join(", ")}. Restore the recovery backup from Account → Recovery backups to return to the previous library.`,
          { cause: applyError },
        );
      }
    }
    throw applyError;
  }
}

export function CloudSyncProvider({ children }: { children: ReactNode }) {
  const { configured, loading: authLoading, user } = useAuth();
  const userId = user?.id;
  const { state, hydrated, importState } = useKnowly();
  const [status, setStatus] = useState<CloudSyncStatus>(configured ? "signed-out" : "unavailable");
  const [remote, setRemote] = useState<CloudAppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notesRevision, setNotesRevision] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  // Item 142: a sync conflict waiting for the user's choice. While set,
  // the auto-push effect must not fire another push (see below).
  const [pendingConflict, setPendingConflict] = useState<SyncConflict | null>(null);
  const conflictResolverRef = useRef<((choice: SyncConflictChoice) => void) | null>(null);

  const remoteAt = useRef<string | null>(null);
  const lastUploaded = useRef("");
  const activeUser = useRef<string | null>(null);
  const initializedFor = useRef<string | null>(null);
  // Fix #1: one-shot WIPE pause for the auto-push effect, set by
  // pauseAutoPush before an "erase this device only" wipe and by
  // eraseCloudCopy only AFTER the erase has succeeded (Settings then
  // wipes this device). The next timer firing consumes it and clears
  // the dirty marker, because the wipe supersedes any pending push.
  // It is deliberately NOT sticky, or later edits would never
  // auto-sync again. markSynced clears it as a safety — eraseCloudCopy
  // re-sets it after its markSynced call.
  const wipePauseRef = useRef(false);
  // Erases currently queued or running (a count: a second erase can
  // queue behind the first). This is a separate signal from the wipe
  // pause: while an erase is merely in progress, a firing push timer
  // defers without consuming the pause or clearing the dirty marker,
  // so a FAILED erase still owes that push. Only a successful erase
  // (via markSynced) clears the marker. See decideAutoPushTimerAction.
  const eraseInProgressRef = useRef(0);
  // A push timer fired, or a queued push stood down, while an erase
  // was in progress. The erase's outcome decides its fate: success
  // discards it with the dirty marker; failure re-arms it as a retry.
  const pushDeferredForEraseRef = useRef(false);
  // The most recent erase attempt failed and no wipe/success has
  // superseded that failure since. A push that queued behind the
  // erase only stands down after the erase's failure path has run,
  // so it consults this to re-arm itself instead of being stranded.
  const lastEraseFailedRef = useRef(false);
  // Bumped synchronously when an erase starts. A push timer that fired
  // before the erase (and queued behind it on the mutex) captured the
  // old generation; inside the mutex it sees the change and stands
  // down instead of re-uploading the pre-wipe library over the erase.
  const eraseGenerationRef = useRef(0);
  // Single-flight + retry state: every cloud operation runs through
  // one mutex; a failed push stays dirty and retries with capped
  // exponential backoff and on `online`, instead of wedging auto-sync
  // in status "error" until a manual retry.
  const runExclusiveRef = useRef(createSyncMutex());
  const pushInFlightRef = useRef(false);
  const pushQueuedRef = useRef(false);
  const pushDirtyRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const statusRef = useRef<CloudSyncStatus>(status);
  statusRef.current = status;
  const stateRef = useRef(state);
  stateRef.current = state;
  // Local-library revision: bumped synchronously on every render where
  // the core state identity or the notes/saved-content revision moved,
  // so a replacing sync operation can tell whether the live library
  // was edited across its awaits (see applySnapshotWithRecoveryBackup).
  // Render-time ref updates match stateRef above; an effect would lag
  // a microtask behind the edit it is meant to catch.
  const localRevisionRef = useRef(0);
  const lastRevisionStateRef = useRef(state);
  const lastNotesRevisionRef = useRef(notesRevision);
  if (lastRevisionStateRef.current !== state || lastNotesRevisionRef.current !== notesRevision) {
    lastRevisionStateRef.current = state;
    lastNotesRevisionRef.current = notesRevision;
    localRevisionRef.current += 1;
  }
  const getLocalRevision = useCallback(() => localRevisionRef.current, []);
  // The signed-in user, for identity re-checks after awaits in sync work.
  const userRef = useRef(user);
  userRef.current = user;
  // Stable handles: importing a snapshot re-renders the provider, and the
  // initial-load effect must not be cancelled half-way through that.
  const importStateRef = useRef(importState);
  importStateRef.current = importState;
  useEffect(() => subscribeNotesChanges(() => setNotesRevision((count) => count + 1)), []);
  useEffect(() => subscribeCloudLocalContent(() => setNotesRevision((count) => count + 1)), []);

  /** Records the fact that this device and the account now hold the same snapshot. */
  const markSynced = useCallback((id: string, updatedAt: string, snapshot: CloudSnapshot) => {
    activeUser.current = id;
    remoteAt.current = updatedAt;
    lastUploaded.current = serializeSnapshot(snapshot);
    // A completed sync means the pause (if any) has served its purpose;
    // never let a stale one-shot flag linger and swallow a later push.
    // This is also the only place a successful erase clears the dirty
    // marker: eraseCloudCopy calls markSynced after the erase is
    // confirmed, then re-sets the wipe pause for the device wipe.
    wipePauseRef.current = false;
    pushDirtyRef.current = false;
    pushDeferredForEraseRef.current = false;
    lastEraseFailedRef.current = false;
    retryAttemptRef.current = 0;
    removeStorage(`${DIRTY_PREFIX}.${id}`);
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    writeStorage(ACTIVE_USER_KEY, id);
    writeStorage(`${LAST_SEEN_PREFIX}.${id}`, updatedAt);
    // Keep this account's stored local profile current, so switching to
    // another account and back restores it without re-downloading.
    void saveLocalSnapshot(id, snapshot);
    setRemote({ state: snapshot, updatedAt });
  }, []);

  useEffect(() => {
    if (!configured) {
      initializedFor.current = null;
      setStatus("unavailable");
      setRemote(null);
      remoteAt.current = null;
      activeUser.current = null;
      return;
    }
    if (authLoading || !hydrated) return;
    if (!userId) {
      // Item #2: this device just signed out. When its library is
      // effectively empty — the state "erase all data" leaves behind —
      // the outgoing account's sync identity keys go with it, so signing
      // back in cannot mistake the empty library for newer edits and
      // upload it over the good cloud copy. The check is async and
      // fire-and-forget; if the library cannot be read, the keys stay
      // and the empty-library guard in decideInitialCloudLoad still
      // stops an empty upload at the next sign-in.
      const outgoingUserId = activeUser.current;
      if (outgoingUserId) {
        void (async () => {
          try {
            const snapshot = await captureSnapshot(stateRef.current);
            const identityCleared = await clearSyncIdentityIfLibraryEmpty(outgoingUserId, snapshot);
            // Item 104: a fully synced library needs no stashed copy — the
            // cloud already holds it, so the next sign-in re-downloads
            // instead of restoring locally. Drop the stash so shared
            // devices stop accumulating other people's libraries. An
            // unsynced library keeps its stash: deleting it would lose
            // edits that never reached the cloud.
            if (
              !identityCleared &&
              lastUploaded.current &&
              serializeSnapshot(snapshot) === lastUploaded.current
            ) {
              await deleteLocalSnapshot(outgoingUserId);
            }
          } catch {
            /* best-effort; identity keys stay and the guard still applies */
          }
        })();
      }
      initializedFor.current = null;
      setStatus("signed-out");
      setRemote(null);
      remoteAt.current = null;
      activeUser.current = null;
      setError(null);
      setNotice(null);
      // Item 142: a conflict dialog for the signed-out account must
      // never resolve a later push. Resolve it with a sentinel choice
      // instead of dropping the resolver: the in-flight push then
      // wakes, sees the identity is gone, and stands down — dropping
      // it left the push promise (and the sync mutex) hanging forever.
      setPendingConflict(null);
      conflictResolverRef.current?.("theirs");
      conflictResolverRef.current = null;
      pushDirtyRef.current = false;
      // The persisted dirty marker stays for the next sign-in; only
      // the in-memory erase signals reset, so they cannot re-arm a
      // push for the wrong account. An erase still running keeps its
      // in-progress count until its finally decrements it.
      pushDeferredForEraseRef.current = false;
      lastEraseFailedRef.current = false;
      retryAttemptRef.current = 0;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      return;
    }
    if (initializedFor.current === userId) return;
    initializedFor.current = userId;

    let active = true;
    setStatus("checking");
    setError(null);
    setNotice(null);

    void (async () => {
      try {
        const loaded = await loadCloudAppState(userId);
        if (!active) return;

        const activeUserId = readActiveUser();
        const localRevision = getLocalRevision();
        const localSnapshot = await captureSnapshot(stateRef.current);
        const plan = decideInitialCloudLoad({
          userId,
          activeUserId,
          cloudUpdatedAt: loaded ? loaded.updatedAt : null,
          lastSeen: readLastSeen(userId),
          localMatchesCloud: loaded
            ? serializeSnapshot(localSnapshot) === serializeSnapshot(loaded.state)
            : false,
          hasLocalSnapshot: await hasLocalSnapshot(userId),
          localIsEmpty: isEffectivelyEmptyLibrary(localSnapshot),
        });
        if (!active) return;

        // The library on this device belongs to another account. Stash it
        // under that account before replacing it, so switching back to them
        // restores their library instead of losing it.
        const stashOutgoingLibrary = async () => {
          if (activeUserId && activeUserId !== userId) {
            await saveLocalSnapshot(activeUserId, localSnapshot);
          }
        };

        // Replacing the live library (download-cloud, or the
        // upload-local conflict fallback) goes through the guarded
        // helper: cancellation re-checked after the backup, backup
        // failure stops the replacement, and an edit made after
        // localSnapshot was captured aborts it with the live library
        // intact instead of being clobbered (CodeRabbit, PR #78).
        const replaceLocalLibrary = async (snapshot: CloudSnapshot) => {
          const result = await applySnapshotWithRecoveryBackup({
            userId,
            snapshot,
            isStillCurrent: () => active,
            captureSnapshot: () => captureSnapshot(stateRef.current),
            saveRecoveryBackup,
            applySnapshot: (next, previous) =>
              applyCloudSnapshot(next, importStateRef.current, previous),
            getLocalRevision,
            baselineSnapshot: localSnapshot,
            baselineRevision: localRevision,
          });
          if (result === "local-changed") {
            throw new Error(
              "Your library changed while syncing, so nothing was replaced. Retry sync to continue with your newest edits included.",
            );
          }
          return result;
        };
        const throwIfLocalChanged = () => {
          if (getLocalRevision() !== localRevision) {
            throw new Error(
              "Your library changed while syncing, so nothing was replaced. Retry sync to continue with your newest edits included.",
            );
          }
        };

        switch (plan.kind) {
          case "defer-empty-local": {
            // Bug-bash-2 #2: this device's library is effectively empty and the
            // account has no cloud copy yet. Creating one from nothing would let a
            // later sign-in on the device with the real library download this empty
            // copy over it, so create nothing. The copy is created on the next
            // sign-in, once this device has content. Status must settle (else the
            // auth callback waits forever) but no remote is recorded, so the
            // auto-push effect cannot fire.
            setNotice("No cloud copy created yet — this device's library is empty.");
            setStatus("synced");
            return;
          }
          case "create-from-local": {
            // First sync for this account: the library on this device is
            // this account's own (or belongs to nobody), so it becomes the
            // account copy and nothing the learner already has is thrown away.
            const updatedAt = await createCloudAppState(userId, localSnapshot);
            if (!active) return;
            markSynced(userId, updatedAt, localSnapshot);
            setNotice("Cloud copy created from this device.");
            setStatus("synced");
            return;
          }
          case "create-from-default": {
            // The device library belongs to another account, so it must not
            // become this account's cloud copy. Start a fresh library.
            await stashOutgoingLibrary();
            if (!active) return;
            throwIfLocalChanged();
            const fresh = freshDefaultSnapshot();
            const updatedAt = await createCloudAppState(userId, fresh);
            if (!active) return;
            throwIfLocalChanged();
            await applyCloudSnapshot(fresh, importStateRef.current, localSnapshot);
            if (!active) return;
            markSynced(userId, updatedAt, fresh);
            setNotice("Started a fresh library for this account.");
            setStatus("synced");
            return;
          }
          case "restore-local-snapshot": {
            // This account used this device before but has no cloud copy
            // anymore. Its own stashed library comes back — not the other
            // account's library on this device, and not a blank one.
            await stashOutgoingLibrary();
            if (!active) return;
            throwIfLocalChanged();
            const stashed = await readLocalSnapshot(userId);
            // The plan only picks this when a snapshot exists; fall back to
            // a fresh library if it vanished between the check and the read.
            const snapshot = stashed ?? freshDefaultSnapshot();
            const updatedAt = await createCloudAppState(userId, snapshot);
            if (!active) return;
            throwIfLocalChanged();
            await applyCloudSnapshot(snapshot, importStateRef.current, localSnapshot);
            if (!active) return;
            markSynced(userId, updatedAt, snapshot);
            setNotice("Your saved library was restored onto this device.");
            setStatus("synced");
            return;
          }
          case "already-in-sync": {
            if (!loaded) return;
            markSynced(userId, loaded.updatedAt, localSnapshot);
            setStatus("synced");
            return;
          }
          case "upload-local": {
            if (!loaded) return;
            // This device owns the cloud copy and holds newer edits.
            // The replace is version-conditioned on the copy we read:
            // an unconditional upsert here could silently replace a
            // newer snapshot another device saved between our read and
            // this write, with no backup of the intervening version
            // (CodeRabbit, PR #78). If the condition fails, the cloud
            // moved — back this device's copy up and adopt the newer
            // cloud copy, exactly like download-cloud.
            const updatedAt = await replaceCloudAppState(userId, localSnapshot, loaded.updatedAt);
            if (!active) return;
            if (updatedAt) {
              markSynced(userId, updatedAt, localSnapshot);
              setStatus("synced");
              return;
            }
            const raced = await loadCloudAppState(userId);
            if (!active) return;
            if (!raced) {
              throw new Error("The cloud copy changed while syncing. Please try again.");
            }
            if ((await replaceLocalLibrary(raced.state)) === "cancelled" || !active) return;
            markSynced(userId, raced.updatedAt, raced.state);
            setNotice("Cloud copy loaded onto this device.");
            setStatus("synced");
            return;
          }
          case "download-cloud": {
            if (!loaded) return;
            // A device that is new to this account starts blank and adopts
            // the account copy. A device that already owns the copy keeps
            // its newer edits — unless another device wrote to the account
            // since.
            await stashOutgoingLibrary();
            if (!active) return;
            if ((await replaceLocalLibrary(loaded.state)) === "cancelled" || !active) return;
            markSynced(userId, loaded.updatedAt, loaded.state);
            setNotice("Cloud copy loaded onto this device.");
            setStatus("synced");
            return;
          }
        }
      } catch (loadError: unknown) {
        if (!active) return;
        console.error("[Cloud sync] Could not open the account copy:", loadError);
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load cloud data. Check your connection and try again.",
        );
        setStatus("error");
      }
    })();

    return () => {
      active = false;
    };
  }, [configured, authLoading, hydrated, userId, markSynced, retryKey, getLocalRevision]);

  /**
   * One auto-push attempt, through the sync mutex. A failure keeps the
   * library dirty (persisted marker, so a reload knows) and schedules
   * a capped-backoff retry; success clears both. Edits landing while
   * a push is in flight coalesce into one follow-up push instead of
   * CAS-racing it.
   */
  const requestAutoPush = useCallback(
    (delayMs: number, options: { keepExistingTimer?: boolean } = {}) => {
      if (retryTimerRef.current !== null) {
        if (options.keepExistingTimer) return;
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        const currentUserId = userRef.current?.id;
        if (!currentUserId || activeUser.current !== currentUserId || !remoteAt.current) return;
        if (pushInFlightRef.current) {
          pushQueuedRef.current = true;
          return;
        }
        // Checked at timer fire, not at effect entry, so re-renders
        // cannot swallow either signal. Erase-in-progress and the
        // wipe pause are separate (decideAutoPushTimerAction): a
        // timer firing while an erase is merely running defers and
        // leaves the dirty marker untouched, because the erase may
        // still fail and owe this push; only the post-wipe pause —
        // set after a successful erase, or before a device-only
        // wipe — is consumed here and clears the marker, since that
        // wipe supersedes the pending push.
        const timerAction = decideAutoPushTimerAction({
          eraseInProgress: eraseInProgressRef.current > 0,
          wipePause: wipePauseRef.current,
        });
        if (timerAction === "defer-for-erase") {
          pushDeferredForEraseRef.current = true;
          return;
        }
        if (timerAction === "consume-wipe-pause") {
          wipePauseRef.current = false;
          // The wipe supersedes any earlier failed push or failed
          // erase: its dirty marker must not re-fire a push of the
          // emptied library.
          pushDirtyRef.current = false;
          pushDeferredForEraseRef.current = false;
          lastEraseFailedRef.current = false;
          retryAttemptRef.current = 0;
          removeStorage(`${DIRTY_PREFIX}.${currentUserId}`);
          return;
        }
        pushInFlightRef.current = true;
        let failed = false;
        let skippedForErase = false;
        const generationAtFire = eraseGenerationRef.current;
        void runExclusiveRef
          .current(() => {
            // Re-check inside the mutex, before capturing: this push
            // may have queued behind an erase that started after the
            // timer fired (generation not yet bumped at fire time).
            // Running now would capture the pre-wipe library from
            // stateRef and CAS it back over the erased copy. Standing
            // down here does not discard the push — the finally below
            // records it as deferred, and the erase's outcome decides
            // whether it is re-armed (failure) or discarded with the
            // dirty marker (success).
            if (
              wipePauseRef.current ||
              eraseInProgressRef.current > 0 ||
              eraseGenerationRef.current !== generationAtFire
            ) {
              skippedForErase = true;
              return Promise.resolve();
            }
            return runCloudPush({
              userId: currentUserId,
              isStillCurrent: () => userRef.current?.id === currentUserId,
              captureSnapshot: () => captureSnapshot(stateRef.current),
              getLastUploadedSerialized: () => lastUploaded.current,
              getRemoteUpdatedAt: () => remoteAt.current,
              replaceCloudAppState,
              loadCloudAppState,
              saveRecoveryBackup,
              applySnapshot: (snapshot, previous) =>
                applyCloudSnapshot(snapshot, importState, previous),
              getLocalRevision,
              markSynced,
              setStatus: (next) => {
                if (next === "error") failed = true;
                setStatus(next);
              },
              setNotice,
              setError,
              // Item 142: the push asks the user when another device won.
              onConflict: (conflict) =>
                new Promise<SyncConflictChoice>((resolve) => {
                  conflictResolverRef.current = resolve;
                  setPendingConflict(conflict);
                }),
            });
          })
          .catch(() => {
            failed = true;
          })
          .finally(() => {
            pushInFlightRef.current = false;
            if (userRef.current?.id !== currentUserId) return;
            if (skippedForErase) {
              // Stood down for an erase/wipe: neither a success (never
              // clear the dirty marker as if synced) nor a failure to
              // retry against a still-running erase.
              pushQueuedRef.current = false;
              if (eraseInProgressRef.current > 0) {
                // The erase has not decided yet; its failure path
                // re-arms this push, its success discards it.
                pushDeferredForEraseRef.current = true;
              } else if (lastEraseFailedRef.current && !wipePauseRef.current) {
                // This push queued behind the erase, so it stood down
                // only after the erase's failure path had already run
                // — re-arm here, retaining the dirty marker, or the
                // pending work would wait for the next edit.
                pushDirtyRef.current = true;
                writeStorage(`${DIRTY_PREFIX}.${currentUserId}`, new Date().toISOString());
                const delay = syncRetryDelayMs(
                  retryAttemptRef.current,
                  Math.floor(Math.random() * 1000),
                );
                retryAttemptRef.current += 1;
                requestAutoPush(delay);
              }
              // Otherwise a successful erase (dirty marker already
              // cleared by its markSynced) or a pending device wipe
              // superseded this push; nothing is owed.
              return;
            }
            if (failed) {
              // Stay dirty and retry with backoff — one offline edit
              // must not wedge auto-sync until a manual retry.
              pushDirtyRef.current = true;
              writeStorage(`${DIRTY_PREFIX}.${currentUserId}`, new Date().toISOString());
              const delay = syncRetryDelayMs(
                retryAttemptRef.current,
                Math.floor(Math.random() * 1000),
              );
              retryAttemptRef.current += 1;
              requestAutoPush(delay);
            } else {
              pushDirtyRef.current = false;
              retryAttemptRef.current = 0;
              removeStorage(`${DIRTY_PREFIX}.${currentUserId}`);
            }
            if (pushQueuedRef.current) {
              pushQueuedRef.current = false;
              if (!failed) requestAutoPush(0);
            }
          });
      }, delayMs);
    },
    [getLocalRevision, importState, markSynced],
  );

  /** Pushes local changes shortly after they happen. */
  useEffect(() => {
    if (!user || !remoteAt.current || activeUser.current !== user.id) return;
    // Item 142: a conflict awaiting the user's choice pauses the
    // auto-push — firing another push now would re-race the same
    // conflict and silently pick a side.
    if (pendingConflict) return;
    if (status === "synced") {
      // A persisted dirty marker (failed push, then reload) retries
      // promptly instead of waiting for the next edit.
      const dirty = pushDirtyRef.current || readStorage(`${DIRTY_PREFIX}.${user.id}`) !== null;
      requestAutoPush(dirty ? 0 : 1200);
    } else if (status === "error" && pushDirtyRef.current) {
      // Edits while a retry is pending must not reset its timer
      // forever; the pending retry captures the newest library.
      requestAutoPush(syncRetryDelayMs(retryAttemptRef.current), { keepExistingTimer: true });
    }
  }, [state, notesRevision, status, user, pendingConflict, requestAutoPush]);

  // Reconnect (or returning to the tab) retries immediately instead
  // of waiting out the backoff: a dirty push re-pushes, and a failed
  // initial load re-runs the account check.
  useEffect(() => {
    const onOnline = () => {
      const currentUserId = userRef.current?.id;
      if (!currentUserId) return;
      if (pushDirtyRef.current && remoteAt.current) {
        retryAttemptRef.current = 0;
        requestAutoPush(0);
      } else if (statusRef.current === "error") {
        initializedFor.current = null;
        setRetryKey((count) => count + 1);
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [requestAutoPush]);

  const uploadThisDevice = useCallback(
    () =>
      runExclusiveRef.current(async () => {
        if (!user) throw new Error("Sign in before syncing your library.");
        setStatus("syncing");
        setError(null);
        setNotice(null);
        try {
          const snapshot = await captureSnapshot(stateRef.current);
          // Item #86: identity re-check after the await — signing out (or
          // switching accounts) mid-upload must not write this library into
          // another account's cloud copy.
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            setError("Your account changed while syncing, so the cloud copy was not updated.");
            setStatus("error");
            return;
          }
          // Fix #1: the same empty-over-non-empty guard as the auto-push —
          // a manual "Sync this device up" after an erase must not destroy
          // the cloud copy either. The explicit wipe path is eraseCloudCopy.
          const lastUploadedSnapshot = parseSnapshot(lastUploaded.current);
          if (
            isEffectivelyEmptyLibrary(snapshot) &&
            lastUploadedSnapshot &&
            !isEffectivelyEmptyLibrary(lastUploadedSnapshot)
          ) {
            const message =
              "This device's library is empty, so the cloud copy was kept. To clear the cloud copy too, use Settings → Erase all data → “Erase everywhere”.";
            setError(message);
            setStatus("error");
            throw new Error(message);
          }
          const updatedAt = await overwriteCloudAppState(user.id, snapshot);
          // Item #86: re-check again before marking synced — the write above
          // went to the account this sync started with, and the new account
          // must never be marked as owning that copy.
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            setError("Your account changed while syncing, so the cloud copy was not updated.");
            setStatus("error");
            return;
          }
          markSynced(user.id, updatedAt, snapshot);
          setNotice("Cloud copy replaced with this device's library.");
          setStatus("synced");
        } catch (syncError: unknown) {
          console.error("[Cloud sync] Could not upload this device:", syncError);
          setError(describeError(syncError));
          setStatus("error");
          throw syncError;
        }
      }),
    [user, markSynced],
  );

  /**
   * Fix #1: the explicit wipe path. Backs the cloud copy up as a recovery
   * backup first (so a crash mid-erase stays recoverable; Settings'
   * erase-everywhere then deletes every recovery backup as its final
   * step), then replaces it with an empty library and marks synced.
   * The guarded replace refuses when another device wrote since this
   * device last saw the copy — a cloud failure leaves the local library
   * intact, so callers must only wipe the device after this resolves.
   */
  const eraseCloudCopy = useCallback(() => {
    if (!user) return Promise.reject(new Error("Sign in before erasing your cloud copy."));
    // Erase-in-progress + generation bump synchronously, before
    // queueing on the mutex: a push timer firing while the erase
    // waits or runs must stand down instead of re-uploading the
    // pre-wipe library over the erased copy. This deliberately does
    // NOT set the wipe pause — that signal means "the wipe already
    // happened, discard the pending push", and setting it here let
    // a timer firing mid-erase clear the dirty marker, so a failed
    // erase silently dropped the pending cloud push. The wipe pause
    // is set only after the erase succeeds, below.
    eraseInProgressRef.current += 1;
    eraseGenerationRef.current += 1;
    const eraseAttempt = runExclusiveRef.current(async () => {
      setStatus("syncing");
      setError(null);
      setNotice(null);
      try {
        const latest = await loadCloudAppState(user.id);
        if (!latest) throw new Error("There is no cloud copy to erase.");
        // Identity re-check after every await (item #86): an account
        // switch mid-erase must never credit the new account with the
        // old account's erasure, or let Settings wipe this device on
        // that basis. The cleanup RPC is likewise bound to the account
        // that started the erase.
        if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
          throw new Error("Your account changed while erasing, so nothing was erased.");
        }
        // A retry resuming against the committed empty revision must not
        // back that empty revision up: recovery backups keep only the
        // newest few, so repeated empty backups would prune the backup
        // of the original library before cleanup ever succeeds. The
        // empty revision holds nothing, so skipping loses nothing.
        // Refuse a certain conflict before touching recovery backups:
        // if another device published a successor after a partially
        // completed erase, backing that successor up on every retry
        // would prune the original library's backup (see
        // eraseWillConflict).
        if (eraseWillConflict(remoteAt.current, latest)) {
          throw new Error(
            "The cloud copy changed on another device, so nothing more was erased. " +
              "Sync this device and review the newer copy before erasing again.",
          );
        }
        const resumingErase = isCommittedEraseRevision(latest.state);
        if (!resumingErase) {
          await saveRecoveryBackup(user.id, latest.state);
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            throw new Error("Your account changed while erasing, so nothing was erased.");
          }
        }
        const empty = freshDefaultSnapshot();
        const expectedUpdatedAt = eraseExpectedUpdatedAt(remoteAt.current, latest);
        // requireChunkCleanup: erasure is only confirmed once the old
        // chunk generations are actually deleted, not just unreferenced.
        // If cleanup fails after the empty manifest commits, a retry
        // resumes against that empty revision (eraseExpectedUpdatedAt)
        // instead of reporting a false conflict.
        const updatedAt = await replaceCloudAppState(user.id, empty, expectedUpdatedAt, {
          requireChunkCleanup: true,
        });
        if (!updatedAt) {
          throw new Error("The cloud copy changed on another device — try erasing it again.");
        }
        if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
          throw new Error(
            "Your account changed while erasing, so this device was left untouched. " +
              "Sign back in and erase again to confirm the cloud copy is gone.",
          );
        }
        // The sweep is bound to this erase revision in the database;
        // re-read once more so a replacement published while cleanup ran
        // is reported as a superseded erase, never as a confirmed one
        // (Settings wipes this device on this resolution).
        const confirmed = await loadCloudAppState(user.id);
        if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
          throw new Error(
            "Your account changed while erasing, so this device was left untouched. " +
              "Sign back in and erase again to confirm the cloud copy is gone.",
          );
        }
        if (!isEraseStillCurrent(confirmed, updatedAt)) {
          throw new Error(
            "Another device published a new cloud copy while the erase was " +
              "finishing, so the erasure was not confirmed and that newer copy " +
              "was left untouched. Your local library was left untouched — sync " +
              "this device, review the cloud copy, then erase again if you " +
              "still want it gone.",
          );
        }
        // The erase succeeded and is confirmed: only now may the
        // dirty marker be cleared (markSynced does it, along with
        // any push deferred for this erase).
        markSynced(user.id, updatedAt, empty);
        // markSynced clears the wipe pause as a safety; the
        // post-success wipe pause must outlive it until Settings
        // wipes the device and the next auto-push timer consumes
        // it, or a queued push could run against the pre-wipe
        // library in between.
        wipePauseRef.current = true;
        setNotice(
          resumingErase
            ? "Cloud copy erased — it was already empty, so cleanup was all that remained."
            : "Cloud copy erased.",
        );
        setStatus("synced");
      } catch (syncError: unknown) {
        // The erase did not succeed, so nothing about the pending
        // push changes: the wipe pause (if a device wipe set one) is
        // left exactly as it was, and the dirty marker is retained.
        // If work was pending — already dirty, or a push deferred
        // while this erase ran — re-arm its retry now instead of
        // stranding it until the next edit. A push still queued
        // behind this erase stands down after this path runs, so
        // lastEraseFailedRef tells it to re-arm itself.
        console.error("[Cloud sync] Could not erase the cloud copy:", syncError);
        setError(describeError(syncError));
        setStatus("error");
        if (isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
          lastEraseFailedRef.current = true;
          if (
            shouldRearmPushAfterEraseFailure({
              dirty: pushDirtyRef.current,
              persistedDirty: readStorage(`${DIRTY_PREFIX}.${user.id}`) !== null,
              pushDeferredForErase: pushDeferredForEraseRef.current,
            })
          ) {
            pushDeferredForEraseRef.current = false;
            pushDirtyRef.current = true;
            writeStorage(`${DIRTY_PREFIX}.${user.id}`, new Date().toISOString());
            const delay = syncRetryDelayMs(
              retryAttemptRef.current,
              Math.floor(Math.random() * 1000),
            );
            retryAttemptRef.current += 1;
            requestAutoPush(delay);
          }
        }
        throw syncError;
      }
    });
    return eraseAttempt.finally(() => {
      eraseInProgressRef.current = Math.max(0, eraseInProgressRef.current - 1);
    });
  }, [user, markSynced, requestAutoPush]);

  /**
   * Fix #1: one-shot wipe pause for the auto-push effect, used before
   * an "erase this device only" wipe. The next timer firing consumes
   * it and clears the dirty marker; markSynced clears it as a safety.
   * Never sticky, and distinct from erase-in-progress: this signal
   * means the device wipe is happening, so pending pushes — including
   * one owed by an earlier failed erase — are superseded.
   */
  const pauseAutoPush = useCallback(() => {
    wipePauseRef.current = true;
    lastEraseFailedRef.current = false;
  }, []);

  const restoreFromCloud = useCallback(
    () =>
      runExclusiveRef.current(async () => {
        if (!user) throw new Error("Sign in before restoring from the cloud.");
        setStatus("syncing");
        setError(null);
        setNotice(null);
        try {
          const latest = await loadCloudAppState(user.id);
          if (!latest) throw new Error("There is no cloud copy to load yet.");
          // Item #86: identity re-check after every await — a sign-out or
          // account switch mid-load must never mark the new account as synced
          // with the old account's copy, or replace this device's library
          // under the wrong account.
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            setError("Your account changed while loading the cloud copy, so nothing was replaced.");
            setStatus("error");
            return;
          }
          // Guarded replacement: the backup must save, the account must
          // still be current after it, and an edit made while loading or
          // backing up aborts instead of being clobbered.
          const result = await applySnapshotWithRecoveryBackup({
            userId: user.id,
            snapshot: latest.state,
            isStillCurrent: () => isSyncIdentityUnchanged(userRef.current?.id, user.id),
            captureSnapshot: () => captureSnapshot(stateRef.current),
            saveRecoveryBackup,
            applySnapshot: (next, previous) => applyCloudSnapshot(next, importState, previous),
            getLocalRevision,
          });
          if (result === "cancelled") {
            setError("Your account changed while loading the cloud copy, so nothing was replaced.");
            setStatus("error");
            return;
          }
          if (result === "local-changed") {
            setError(
              "Your library changed while loading the cloud copy, so nothing was replaced. Try restoring again to include your newest edits in the backup first.",
            );
            setStatus("error");
            return;
          }
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            setError(
              "Your account changed while loading the cloud copy, so it was not marked synced.",
            );
            setStatus("error");
            return;
          }
          markSynced(user.id, latest.updatedAt, latest.state);
          setNotice("Cloud copy loaded onto this device.");
          setStatus("synced");
        } catch (syncError: unknown) {
          console.error("[Cloud sync] Could not load the cloud copy:", syncError);
          setError(describeError(syncError));
          setStatus("error");
          throw syncError;
        }
      }),
    [user, importState, markSynced, getLocalRevision],
  );

  const downloadCloudBackup = useCallback(() => {
    if (!remote) throw new Error("There is no cloud backup to download.");
    downloadJson(stripSnapshotDeviceSettings(remote.state), `knowly-cloud-backup-${stamp()}.json`);
  }, [remote]);

  const listRecoveryBackupsForUser = useCallback(async () => {
    if (!user) return [];
    return listRecoveryBackups(user.id);
  }, [user]);

  const listLocalSnapshotsForDevice = useCallback(async () => {
    return listLocalSnapshots();
  }, []);

  const deleteLocalSnapshotForUser = useCallback(async (userId: string) => {
    await deleteLocalSnapshot(userId);
  }, []);

  const clearAllLocalSnapshotsForDevice = useCallback(async () => {
    await clearAllLocalSnapshots();
  }, []);

  const clearAllRecoveryBackupsForDevice = useCallback(async () => {
    await clearAllRecoveryBackups();
  }, []);

  const restoreRecoveryBackup = useCallback(
    (key: string) =>
      runExclusiveRef.current(async () => {
        if (!user) throw new Error("Sign in before restoring a recovery backup.");
        const raw = await storage.getItem(key);
        if (!raw) throw new Error("That recovery backup is no longer available.");
        let snapshot: CloudSnapshot;
        try {
          snapshot = JSON.parse(raw) as CloudSnapshot;
        } catch {
          throw new Error("That recovery backup is damaged and cannot be restored.");
        }
        setStatus("syncing");
        setError(null);
        setNotice(null);
        try {
          // Capture the outgoing library first so a mid-restore failure
          // rolls back instead of splitting the library, and re-check
          // the account before replacing anything.
          const previous = await captureSnapshot(stateRef.current);
          if (userRef.current?.id !== user.id) {
            setError(
              "Your account changed while the backup was restoring, so nothing was replaced.",
            );
            setStatus("error");
            return;
          }
          await applyCloudSnapshot(snapshot, importState, previous);
          if (userRef.current?.id !== user.id) {
            // Signed out or switched accounts mid-restore: the backup is on
            // this device now, but it must not be uploaded to the new
            // account's cloud copy.
            setError(
              "Your account changed while the backup was restoring, so it was not uploaded.",
            );
            setStatus("error");
            return;
          }
          const restored = await captureSnapshot(stateRef.current);
          const updatedAt = await overwriteCloudAppState(user.id, restored);
          // Item #86: the existing check above guards the apply; this
          // one guards the upload — an account change during it must not
          // mark the new account as synced with the restored copy.
          if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
            setError(
              "Your account changed while the backup was restoring, so it was not uploaded.",
            );
            setStatus("error");
            return;
          }
          markSynced(user.id, updatedAt, restored);
          setNotice("Recovery backup restored — this device and your cloud copy now match it.");
          setStatus("synced");
        } catch (restoreError: unknown) {
          console.error("[Cloud sync] Could not restore the recovery backup:", restoreError);
          setError(describeError(restoreError));
          setStatus("error");
          throw restoreError;
        }
      }),
    [user, importState, markSynced],
  );

  const retry = useCallback(() => {
    // A dirty failed push retries as a push, not a full account
    // re-check; only an initial-load failure re-runs the load plan.
    if (pushDirtyRef.current && remoteAt.current && userRef.current) {
      retryAttemptRef.current = 0;
      requestAutoPush(0);
      return;
    }
    initializedFor.current = null;
    setRetryKey((count) => count + 1);
  }, [requestAutoPush]);

  /**
   * Item 142: resolves the pending conflict from the dialog. The
   * resolver belongs to the in-flight push; clearing the dialog state
   * first means a double-click cannot resolve it twice.
   */
  const resolveConflict = useCallback((choice: SyncConflictChoice) => {
    const resolve = conflictResolverRef.current;
    conflictResolverRef.current = null;
    setPendingConflict(null);
    resolve?.(choice);
  }, []);

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      status,
      hasCloudCopy: Boolean(remote),
      updatedAt: remote?.updatedAt ?? null,
      error,
      notice,
      uploadThisDevice,
      restoreFromCloud,
      eraseCloudCopy,
      pauseAutoPush,
      downloadCloudBackup,
      listRecoveryBackups: listRecoveryBackupsForUser,
      restoreRecoveryBackup,
      listLocalSnapshots: listLocalSnapshotsForDevice,
      deleteLocalSnapshot: deleteLocalSnapshotForUser,
      clearAllLocalSnapshots: clearAllLocalSnapshotsForDevice,
      clearAllRecoveryBackups: clearAllRecoveryBackupsForDevice,
      retry,
      pendingConflict,
      resolveConflict,
    }),
    [
      status,
      remote,
      error,
      notice,
      uploadThisDevice,
      restoreFromCloud,
      eraseCloudCopy,
      pauseAutoPush,
      downloadCloudBackup,
      listRecoveryBackupsForUser,
      restoreRecoveryBackup,
      listLocalSnapshotsForDevice,
      deleteLocalSnapshotForUser,
      clearAllLocalSnapshotsForDevice,
      clearAllRecoveryBackupsForDevice,
      retry,
      pendingConflict,
      resolveConflict,
    ],
  );

  return (
    <CloudSyncContext.Provider value={value}>
      {children}
      <SyncConflictDialog conflict={pendingConflict} onResolve={resolveConflict} />
    </CloudSyncContext.Provider>
  );
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

function downloadJson(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  void downloadOrShare(blob, filename);
}

/** How many recovery backups are kept per account; older ones are pruned. */
export const RECOVERY_BACKUP_KEEP = 2;

export interface RecoveryBackupMeta {
  /** Storage key; passed back to restoreRecoveryBackup. */
  key: string;
  createdAt: number;
  /** Null when the stored snapshot is damaged and its size is unknown. */
  deckCount: number | null;
  courseCount: number | null;
  sessionCount: number | null;
}

function recoveryBackupTimestamp(key: string): number {
  const suffix = key.split(".").pop() ?? "";
  const parsed = Number(suffix);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Newest-first metadata for one account's recovery backups. */
export async function listRecoveryBackups(userId: string): Promise<RecoveryBackupMeta[]> {
  const prefix = `${BACKUP_PREFIX}.${userId}.`;
  const keys = (await storage.keys()).filter((key) => key.startsWith(prefix));
  const backups = await Promise.all(
    keys.map(async (key) => {
      let deckCount: number | null = null;
      let courseCount: number | null = null;
      let sessionCount: number | null = null;
      try {
        const raw = await storage.getItem(key);
        if (raw) {
          const snapshot = JSON.parse(raw) as Partial<CloudSnapshot>;
          deckCount = Array.isArray(snapshot.decks) ? snapshot.decks.length : null;
          courseCount = Array.isArray(snapshot.courses) ? snapshot.courses.length : null;
          sessionCount = Array.isArray(snapshot.history) ? snapshot.history.length : null;
        }
      } catch {
        // A damaged backup still lists (so it can be pruned); its size is
        // just unknown.
      }
      return {
        key,
        createdAt: recoveryBackupTimestamp(key),
        deckCount,
        courseCount,
        sessionCount,
      };
    }),
  );
  return backups.sort((a, b) => b.createdAt - a.createdAt);
}

/** Deletes all but the newest `keep` recovery backups for one account. */
export async function pruneRecoveryBackups(
  userId: string,
  keep: number = RECOVERY_BACKUP_KEEP,
): Promise<void> {
  const backups = await listRecoveryBackups(userId);
  await Promise.all(
    backups.slice(keep).map((backup) =>
      storage.removeItem(backup.key).catch(() => {
        /* Pruning is best-effort; a stale backup is harmless. */
      }),
    ),
  );
}

/**
 * Keeps a local recovery copy before this device's data is replaced.
 *
 * Rejects when the backup could not be saved (CodeRabbit, PR #78):
 * every caller replaces or erases something on the strength of this
 * backup existing, so a logged-and-swallowed failure let unsynced
 * local work be replaced with no recovery copy. Pruning stays
 * best-effort — the new backup is already saved by then.
 *
 * Device-local settings are stripped through
 * `stripSnapshotDeviceSettings` — the same shared sanitizer the
 * cloud-backup download uses — so a restore point with malformed
 * settings can neither leak Potato Mode into the backup nor throw
 * and block it.
 */
export async function saveRecoveryBackup(userId: string, snapshot: CloudSnapshot) {
  try {
    await storage.setItem(
      `${BACKUP_PREFIX}.${userId}.${Date.now()}`,
      JSON.stringify(stripSnapshotDeviceSettings(snapshot)),
    );
  } catch (backupError) {
    console.warn("[Cloud sync] Could not save a local recovery copy:", backupError);
    throw new Error(
      "A recovery backup of this device's library could not be saved, so nothing was replaced. Free up storage space and try again.",
      { cause: backupError },
    );
  }
  try {
    await pruneRecoveryBackups(userId);
  } catch (pruneError) {
    console.warn("[Cloud sync] Could not prune old recovery backups:", pruneError);
  }
}
