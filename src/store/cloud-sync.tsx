import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/store/auth-context";
import { useKnowly, withoutDeviceLocalSettings } from "@/store/knowly";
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
  replaceCloudLocalContent,
  subscribeCloudLocalContent,
} from "@/lib/cloud-local-content";
import { saveAvatar } from "@/lib/avatar-store";
import { downloadOrShare } from "@/lib/download-or-share";
import * as storage from "@/lib/storage";
import type { AppState } from "@/lib/types";
import {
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
function freshDefaultSnapshot(): CloudSnapshot {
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

async function saveLocalSnapshot(userId: string, snapshot: CloudSnapshot) {
  try {
    await storage.setItem(localSnapshotKey(userId), JSON.stringify(snapshot));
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
 * Item 104: deletes every account's stashed local snapshot on this device.
 * Used by "Erase all data" — a device wipe must not leave other people's
 * libraries behind.
 */
export async function clearAllLocalSnapshots(): Promise<void> {
  const snapshots = await listLocalSnapshots();
  await Promise.all(snapshots.map((snapshot) => deleteLocalSnapshot(snapshot.userId)));
}

/** The device's whole library: app state plus every notebook page. */
async function captureSnapshot(state: AppState): Promise<CloudSnapshot> {
  const [notes, localContent] = await Promise.all([exportAllNotes(), exportCloudLocalContent()]);
  // The skip count is diagnostic, not library data: keep it out of the
  // cloud copy, but say so in the log when anything was dropped.
  const { skippedEntries, ...content } = localContent;
  if (skippedEntries) {
    console.warn(
      `[Cloud sync] Skipped ${skippedEntries} invalid saved ${skippedEntries === 1 ? "entry" : "entries"} while preparing the cloud copy.`,
    );
  }
  // Potato Mode is device-local: strip it from the top-level state AND
  // from every existing restore point's data before this snapshot is
  // uploaded or stashed, preserving all other restore-point data.
  const snapshot = {
    ...withoutDeviceLocalSettings(state),
    ...content,
    restorePoints: content.restorePoints.map((point) =>
      point.data?.settings && "potatoMode" in point.data.settings
        ? { ...point, data: withoutDeviceLocalSettings(point.data) }
        : point,
    ),
    notes,
  };
  // Item 101: the upload itself refuses an over-limit snapshot (see
  // checkSnapshotSize in cloud-app-state), but capture feeds the local
  // snapshot too, which has no size ceiling — so warn here instead of
  // throwing, or a large library could never save locally either.
  const bytes = snapshotByteSize(snapshot);
  if (bytes > MAX_CLOUD_SNAPSHOT_BYTES) {
    console.warn(
      `[Cloud sync] Library is too large to sync (${describeSnapshotSize(snapshot)}). ` +
        `The next cloud upload will be refused until it shrinks — remove large notebook images or delete old restore points.`,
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
  saveRecoveryBackup: (userId: string, snapshot: CloudSnapshot) => Promise<void>;
  applySnapshot: (snapshot: CloudSnapshot) => Promise<void>;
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

export async function runCloudPush(deps: CloudPushDeps): Promise<void> {
  const { userId } = deps;
  try {
    const snapshot = await deps.captureSnapshot();
    if (!deps.isStillCurrent()) return;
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
      if (beforeCount > 0 && countLibraryItems(snapshot) < beforeCount / 2) {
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
      // Item 142: the user's own newer work is no longer discarded
      // silently. When a conflict handler is wired in, the user picks:
      // keep mine, take theirs, or keep both (their decks imported as
      // "(from other device)" copies). The recovery backup is saved
      // first in every case, so no choice is destructive.
      if (deps.onConflict) {
        const mineSnapshot = await deps.captureSnapshot();
        if (!deps.isStillCurrent()) return;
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
        if (choice === "theirs") {
          await deps.applySnapshot(resolved);
          if (!deps.isStillCurrent()) return;
          deps.markSynced(userId, latest.updatedAt, resolved);
          deps.setNotice("Cloud copy changed on another device — this device now matches it.");
        } else {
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
          await deps.applySnapshot(resolved);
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
      await deps.saveRecoveryBackup(userId, await deps.captureSnapshot());
      if (!deps.isStillCurrent()) return;
      await deps.applySnapshot(latest.state);
      if (!deps.isStillCurrent()) return;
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

/** Puts a cloud snapshot onto this device: state, stored media and notebooks. */
async function applySnapshot(
  snapshot: CloudSnapshot,
  importState: (json: string) => boolean,
): Promise<void> {
  const { notes, restorePoints, modulePrintPages, ...appState } = snapshot;
  if (!importState(JSON.stringify(appState))) {
    throw new Error("The cloud copy could not be imported because its data is invalid.");
  }
  await saveAvatar(appState.settings?.avatarImage ?? null);
  await replaceCloudLocalContent({
    restorePoints: restorePoints ?? [],
    modulePrintPages: modulePrintPages ?? {},
  });
  if (notes && Array.isArray(notes.notebooks) && Array.isArray(notes.pages)) {
    await replaceAllNotes({ notebooks: notes.notebooks, pages: notes.pages });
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
  // Fix #1: one-shot pause for the auto-push effect, set by pauseAutoPush
  // before an "erase this device only" wipe. The effect consumes it on
  // its next firing; it is deliberately NOT sticky, or later edits would
  // never auto-sync again. markSynced clears it as a safety.
  const pauseAutoPushRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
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
    pauseAutoPushRef.current = false;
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
      // never resolve a later push — drop it and its resolver.
      setPendingConflict(null);
      conflictResolverRef.current = null;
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
            const fresh = freshDefaultSnapshot();
            const updatedAt = await createCloudAppState(userId, fresh);
            if (!active) return;
            await applySnapshot(fresh, importStateRef.current);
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
            const stashed = await readLocalSnapshot(userId);
            // The plan only picks this when a snapshot exists; fall back to
            // a fresh library if it vanished between the check and the read.
            const snapshot = stashed ?? freshDefaultSnapshot();
            const updatedAt = await createCloudAppState(userId, snapshot);
            if (!active) return;
            await applySnapshot(snapshot, importStateRef.current);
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
            await saveRecoveryBackup(userId, localSnapshot);
            await applySnapshot(raced.state, importStateRef.current);
            if (!active) return;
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
            await saveRecoveryBackup(userId, localSnapshot);
            await applySnapshot(loaded.state, importStateRef.current);
            if (!active) return;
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
  }, [configured, authLoading, hydrated, userId, markSynced, retryKey]);

  /** Pushes local changes shortly after they happen. */
  useEffect(() => {
    if (status !== "synced" || !user || !remoteAt.current || activeUser.current !== user.id) return;
    // Item 142: a conflict awaiting the user's choice pauses the
    // auto-push — firing another push now would re-race the same
    // conflict and silently pick a side.
    if (pendingConflict) return;

    const timer = window.setTimeout(() => {
      // Fix #1: an "erase this device only" wipe set the one-shot pause —
      // consume it and skip this push so the empty library never reaches
      // the cloud copy. The flag is checked here, at timer fire, not at
      // effect entry: the effect re-runs (and clears this timer) on every
      // state change, and clearing the flag there would swallow the pause
      // before any push was actually skipped.
      if (pauseAutoPushRef.current) {
        pauseAutoPushRef.current = false;
        return;
      }
      // Capture the user id at timer fire; runCloudPush re-checks after
      // every await that this user is still the signed-in one.
      const userId = user.id;
      void runCloudPush({
        userId,
        isStillCurrent: () => userRef.current?.id === userId,
        captureSnapshot: () => captureSnapshot(stateRef.current),
        getLastUploadedSerialized: () => lastUploaded.current,
        getRemoteUpdatedAt: () => remoteAt.current,
        replaceCloudAppState,
        loadCloudAppState,
        saveRecoveryBackup,
        applySnapshot: (snapshot) => applySnapshot(snapshot, importState),
        markSynced,
        setStatus,
        setNotice,
        setError,
        // Item 142: the push asks the user when another device won.
        // The promise resolves from the dialog's buttons; the resolver
        // is cleared on sign-out (below) so a stale dialog can never
        // resolve a push for the wrong account.
        onConflict: (conflict) =>
          new Promise<SyncConflictChoice>((resolve) => {
            conflictResolverRef.current = resolve;
            setPendingConflict(conflict);
          }),
      });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [state, notesRevision, status, user, importState, markSynced, pendingConflict]);

  const uploadThisDevice = useCallback(async () => {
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
  }, [user, markSynced]);

  /**
   * Fix #1: the explicit wipe path. Backs the cloud copy up as a recovery
   * backup first, then replaces it with an empty library and marks synced.
   * The guarded replace refuses when another device wrote since this
   * device last saw the copy — a cloud failure leaves the local library
   * intact, so callers must only wipe the device after this resolves.
   */
  const eraseCloudCopy = useCallback(async () => {
    if (!user) throw new Error("Sign in before erasing your cloud copy.");
    setStatus("syncing");
    setError(null);
    setNotice(null);
    try {
      const latest = await loadCloudAppState(user.id);
      if (!latest) throw new Error("There is no cloud copy to erase.");
      await saveRecoveryBackup(user.id, latest.state);
      const empty = freshDefaultSnapshot();
      const expectedUpdatedAt = remoteAt.current ?? latest.updatedAt;
      const updatedAt = await replaceCloudAppState(user.id, empty, expectedUpdatedAt);
      if (!updatedAt) {
        throw new Error("The cloud copy changed on another device — try erasing it again.");
      }
      markSynced(user.id, updatedAt, empty);
      setNotice("Cloud copy erased — a recovery backup was saved on this device first.");
      setStatus("synced");
    } catch (syncError: unknown) {
      console.error("[Cloud sync] Could not erase the cloud copy:", syncError);
      setError(describeError(syncError));
      setStatus("error");
      throw syncError;
    }
  }, [user, markSynced]);

  /**
   * Fix #1: one-shot pause for the auto-push effect, used before an
   * "erase this device only" wipe. The effect consumes it on its next
   * firing; markSynced clears it as a safety. Never sticky.
   */
  const pauseAutoPush = useCallback(() => {
    pauseAutoPushRef.current = true;
  }, []);

  const restoreFromCloud = useCallback(async () => {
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
      await saveRecoveryBackup(user.id, await captureSnapshot(stateRef.current));
      if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
        setError("Your account changed while loading the cloud copy, so nothing was replaced.");
        setStatus("error");
        return;
      }
      await applySnapshot(latest.state, importState);
      if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
        setError("Your account changed while loading the cloud copy, so it was not marked synced.");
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
  }, [user, importState, markSynced]);

  const downloadCloudBackup = useCallback(() => {
    if (!remote) throw new Error("There is no cloud backup to download.");
    downloadJson(remote.state, `knowly-cloud-backup-${stamp()}.json`);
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

  const restoreRecoveryBackup = useCallback(
    async (key: string) => {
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
        await applySnapshot(snapshot, importState);
        if (userRef.current?.id !== user.id) {
          // Signed out or switched accounts mid-restore: the backup is on
          // this device now, but it must not be uploaded to the new
          // account's cloud copy.
          setError("Your account changed while the backup was restoring, so it was not uploaded.");
          setStatus("error");
          return;
        }
        const restored = await captureSnapshot(stateRef.current);
        const updatedAt = await overwriteCloudAppState(user.id, restored);
        // Item #86: the existing check above guards `applySnapshot`; this
        // one guards the upload — an account change during it must not
        // mark the new account as synced with the restored copy.
        if (!isSyncIdentityUnchanged(userRef.current?.id, user.id)) {
          setError("Your account changed while the backup was restoring, so it was not uploaded.");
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
    },
    [user, importState, markSynced],
  );

  const retry = useCallback(() => {
    initializedFor.current = null;
    setRetryKey((count) => count + 1);
  }, []);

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

/** Keeps a local recovery copy before this device's data is replaced. */
export async function saveRecoveryBackup(userId: string, snapshot: CloudSnapshot) {
  try {
    await storage.setItem(`${BACKUP_PREFIX}.${userId}.${Date.now()}`, JSON.stringify(snapshot));
  } catch (backupError) {
    console.warn("[Cloud sync] Could not save a local recovery copy:", backupError);
    return;
  }
  try {
    await pruneRecoveryBackups(userId);
  } catch (pruneError) {
    console.warn("[Cloud sync] Could not prune old recovery backups:", pruneError);
  }
}
