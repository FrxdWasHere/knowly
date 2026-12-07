/**
 * Best-effort, read-only view of how much local storage the app is using.
 * Used by Settings to warn before a full browser quota silently stops saves.
 */
import * as storage from "@/lib/storage";
import { loadAvatar } from "@/lib/avatar-store";
import { loadWallpaper } from "@/lib/wallpaper-store";
import { exportAllNotes } from "@/lib/notes/db";

export interface StorageUsage {
  /** approximate bytes used by this origin (localStorage + IndexedDB) */
  usedBytes: number;
  /** total budget if the browser reports one */
  quotaBytes: number | null;
  /** 0–100, or null when the quota is unknown */
  percent: number | null;
}

/** Rough size (UTF-16) of everything currently in `localStorage`. */
export function localStorageBytes(): number {
  if (typeof window === "undefined") return 0;
  let total = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key == null) continue;
      total += (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2;
    }
  } catch {
    /* storage disabled — treat as empty */
  }
  return total;
}

/**
 * Uses `navigator.storage.estimate()` where available (it also accounts for
 * IndexedDB, where wallpapers live). Falls back to a `localStorage`-only
 * estimate with no quota when the API is missing.
 */
export async function estimateStorageUsage(): Promise<StorageUsage> {
  const fallback: StorageUsage = {
    usedBytes: localStorageBytes(),
    quotaBytes: null,
    percent: null,
  };
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return fallback;
  try {
    const { usage, quota } = await navigator.storage.estimate();
    const usedBytes = usage ?? fallback.usedBytes;
    const quotaBytes = quota ?? null;
    return {
      usedBytes,
      quotaBytes,
      percent:
        quotaBytes && quotaBytes > 0
          ? Math.min(100, Math.round((usedBytes / quotaBytes) * 100))
          : null,
    };
  } catch {
    return fallback;
  }
}

/** Human-readable byte size, e.g. `1.4 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

/**
 * Storage health breakdown (report item 145).
 *
 * The old meter only counted localStorage — not the IndexedDB where the
 * library actually lives — so it lied about the real pressure. The
 * breakdown reads each bucket where it actually lives: the state blob,
 * notebooks (IndexedDB), avatar/wallpaper (IndexedDB asset store),
 * per-account snapshots and recovery backups. `otherBytes` is the
 * remainder of the browser's reported usage, so the rows always add up
 * to the total the meter shows.
 */
export interface StorageBreakdown {
  stateBytes: number;
  notebooksBytes: number;
  avatarBytes: number;
  wallpaperBytes: number;
  snapshotBytes: number;
  recoveryBackupBytes: number;
  otherBytes: number;
  totalBytes: number;
  quotaBytes: number | null;
  percent: number | null;
}

const STATE_KEY = "studyforge.state.v1";
const LOCAL_SNAPSHOT_PREFIX = "knowly.cloud-sync.local-snapshot.v1.";
const RECOVERY_BACKUP_PREFIX = "knowly.cloud-sync.pre-download.v1.";

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  const [stateRaw, keys, avatar, wallpaper, notes, estimate] = await Promise.all([
    storage.getItem(STATE_KEY).catch(() => null),
    storage.keys().catch(() => [] as string[]),
    loadAvatar().catch(() => null),
    loadWallpaper().catch(() => null),
    exportAllNotes().catch(() => null),
    estimateStorageUsage(),
  ]);
  let snapshotBytes = 0;
  let recoveryBackupBytes = 0;
  for (const key of keys) {
    if (key.startsWith(LOCAL_SNAPSHOT_PREFIX) || key.startsWith(RECOVERY_BACKUP_PREFIX)) {
      const raw = await storage.getItem(key).catch(() => null);
      if (!raw) continue;
      const size = byteLength(raw);
      if (key.startsWith(LOCAL_SNAPSHOT_PREFIX)) snapshotBytes += size;
      else recoveryBackupBytes += size;
    }
  }
  const stateBytes = stateRaw ? byteLength(stateRaw) : 0;
  const notebooksBytes = notes ? byteLength(JSON.stringify(notes)) : 0;
  const avatarBytes = avatar ? byteLength(avatar) : 0;
  const wallpaperBytes = wallpaper ? byteLength(wallpaper) : 0;
  const known =
    stateBytes +
    notebooksBytes +
    avatarBytes +
    wallpaperBytes +
    snapshotBytes +
    recoveryBackupBytes;
  const totalBytes = Math.max(estimate.usedBytes, known);
  return {
    stateBytes,
    notebooksBytes,
    avatarBytes,
    wallpaperBytes,
    snapshotBytes,
    recoveryBackupBytes,
    otherBytes: Math.max(0, totalBytes - known),
    totalBytes,
    quotaBytes: estimate.quotaBytes,
    percent: estimate.percent,
  };
}
