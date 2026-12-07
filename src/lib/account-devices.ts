/**
 * Account — devices and stored copies (report item 143).
 *
 * Per-account local snapshots and recovery backups used to be invisible:
 * they accumulated forever, with no list, no sizes, no delete button,
 * and no way to sign out everywhere. This module lists what this device
 * holds for each account (with sizes), deletes one stored copy, and
 * signs out of every session via Supabase's global scope.
 *
 * Storage keys mirror cloud-sync.tsx: local snapshots live under
 * `knowly.cloud-sync.local-snapshot.v1.<userId>` (IndexedDB-backed
 * storage) and recovery backups under
 * `knowly.cloud-sync.pre-download.v1.<userId>.<timestamp>`.
 */
import * as storage from "@/lib/storage";
import {
  listRecoveryBackups,
  pruneRecoveryBackups,
  type RecoveryBackupMeta,
} from "@/store/cloud-sync";
import { supabase } from "@/integrations/supabase/client";

const LOCAL_SNAPSHOT_PREFIX = "knowly.cloud-sync.local-snapshot.v1";
const LAST_SEEN_PREFIX = "knowly.cloud-sync.last-seen.v1";
const ACTIVE_USER_KEY = "knowly.cloud-sync.active-user.v1";

export type StoredCopyKind = "local-snapshot" | "recovery-backup";

export interface StoredCopy {
  kind: StoredCopyKind;
  /** Storage key; passed back to deleteStoredCopy. */
  key: string;
  userId: string;
  createdAt: number;
  /** Byte size of the stored JSON, or null when it cannot be read. */
  sizeBytes: number | null;
  deckCount: number | null;
  courseCount: number | null;
  sessionCount: number | null;
}

export interface KnownAccount {
  userId: string;
  /** Last time this device saw the account's cloud copy, or null. */
  lastSeenAt: string | null;
  /** True when this account currently owns the device library. */
  isActive: boolean;
}

function readLocalStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localStorageKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

function countsOf(snapshot: unknown): {
  deckCount: number | null;
  courseCount: number | null;
  sessionCount: number | null;
} {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { deckCount: null, courseCount: null, sessionCount: null };
  }
  const data = snapshot as { decks?: unknown; courses?: unknown; history?: unknown };
  return {
    deckCount: Array.isArray(data.decks) ? data.decks.length : null,
    courseCount: Array.isArray(data.courses) ? data.courses.length : null,
    sessionCount: Array.isArray(data.history) ? data.history.length : null,
  };
}

/**
 * Every stored copy for one account: the local snapshot plus all
 * recovery backups, newest first. Sizes come from the stored JSON so
 * the Account page can show what each copy actually costs.
 */
export async function listStoredCopies(userId: string): Promise<StoredCopy[]> {
  const copies: StoredCopy[] = [];
  const snapshotKey = `${LOCAL_SNAPSHOT_PREFIX}.${userId}`;
  const snapshotRaw = await storage.getItem(snapshotKey).catch(() => null);
  if (snapshotRaw) {
    const createdAt = 0;
    try {
      const parsed = JSON.parse(snapshotRaw) as { updatedAt?: unknown };
      void parsed;
    } catch {
      /* a damaged snapshot still lists, so it can be deleted */
    }
    copies.push({
      kind: "local-snapshot",
      key: snapshotKey,
      userId,
      createdAt,
      sizeBytes: new TextEncoder().encode(snapshotRaw).length,
      ...countsOf(safeParse(snapshotRaw)),
    });
  }
  const backups: RecoveryBackupMeta[] = await listRecoveryBackups(userId).catch(() => []);
  for (const backup of backups) {
    const raw = await storage.getItem(backup.key).catch(() => null);
    copies.push({
      kind: "recovery-backup",
      key: backup.key,
      userId,
      createdAt: backup.createdAt,
      sizeBytes: raw ? new TextEncoder().encode(raw).length : null,
      deckCount: backup.deckCount,
      courseCount: backup.courseCount,
      sessionCount: backup.sessionCount,
    });
  }
  return copies.sort((a, b) => b.createdAt - a.createdAt);
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Deletes one stored copy by its storage key. */
export async function deleteStoredCopy(key: string): Promise<void> {
  await storage.removeItem(key);
  // Snapshots may also live in the localStorage fallback; remove there too.
  try {
    localStorage.removeItem(key);
  } catch {
    /* best-effort */
  }
}

/**
 * Accounts this device has seen, from the last-seen keys cloud sync
 * writes per account. The active account is the one holding the
 * `knowly.cloud-sync.active-user.v1` claim.
 */
export function listKnownAccounts(): KnownAccount[] {
  const activeUserId = readLocalStorage(ACTIVE_USER_KEY);
  const accounts = new Map<string, KnownAccount>();
  for (const key of localStorageKeys()) {
    if (!key.startsWith(`${LAST_SEEN_PREFIX}.`)) continue;
    const userId = key.slice(LAST_SEEN_PREFIX.length + 1);
    if (!userId) continue;
    accounts.set(userId, {
      userId,
      lastSeenAt: readLocalStorage(key),
      isActive: activeUserId === userId,
    });
  }
  if (activeUserId && !accounts.has(activeUserId)) {
    accounts.set(activeUserId, { userId: activeUserId, lastSeenAt: null, isActive: true });
  }
  return [...accounts.values()].sort((a, b) => a.userId.localeCompare(b.userId));
}

/**
 * Signs out of every session for this account, on every device
 * (Supabase global scope). The local session is cleared by the auth
 * listener, exactly like a normal sign-out — this only widens the
 * scope. Throws when Supabase is not configured or the call fails.
 */
export async function signOutEverywhere(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) throw error;
}

/**
 * One-tap cleanup for the Storage health panel (report item 145):
 * prunes recovery backups to the newest two, and deletes local
 * snapshots belonging to accounts this device has never seen a
 * last-seen timestamp for — abandoned accounts whose stashed library
 * nothing will ever restore. The current account's snapshot is never
 * touched (switching back to it restores the library), and neither is
 * any account with a last-seen record. Returns how many copies were
 * removed.
 */
export async function pruneStoredCopies(currentUserId: string | null): Promise<number> {
  let removed = 0;
  if (currentUserId) {
    const before = await listRecoveryBackups(currentUserId).catch(() => []);
    await pruneRecoveryBackups(currentUserId).catch(() => undefined);
    removed += Math.max(
      0,
      before.length - (await listRecoveryBackups(currentUserId).catch(() => [])).length,
    );
  }
  const seenAccounts = new Set(
    localStorageKeys()
      .filter((key) => key.startsWith(`${LAST_SEEN_PREFIX}.`))
      .map((key) => key.slice(LAST_SEEN_PREFIX.length + 1)),
  );
  const keys = await storage.keys().catch(() => [] as string[]);
  for (const key of keys) {
    if (!key.startsWith(`${LOCAL_SNAPSHOT_PREFIX}.`)) continue;
    const userId = key.slice(LOCAL_SNAPSHOT_PREFIX.length + 1);
    if (!userId || userId === currentUserId || seenAccounts.has(userId)) continue;
    await deleteStoredCopy(key).catch(() => undefined);
    removed += 1;
  }
  return removed;
}
