/**
 * IndexedDB storage abstraction for Knowly.
 * Replaces localStorage with higher quota (~50 MB) and better reliability.
 * Falls back to localStorage for environments without IndexedDB (private browsing, older browsers).
 *
 * P1 data wave — fallback coherence. IndexedDB and the localStorage
 * fallback used to split-brain: a write that fell back to localStorage
 * was shadowed by the stale IndexedDB copy once IndexedDB recovered, a
 * delete that landed in IndexedDB left the fallback copy to resurrect
 * later, and keys() never saw fallback-only keys. The rules now:
 *
 * - A fallback write records its key in a small localStorage index
 *   (`FALLBACK_KEYS_KEY`), so reads know the localStorage copy is the
 *   newer one, serve it, and heal it back into IndexedDB.
 * - A successful IndexedDB write removes any localStorage shadow, so a
 *   later IndexedDB outage can never serve stale data as current.
 * - Deletes remove both copies. When the IndexedDB delete itself
 *   fails, a tombstone index (`DELETED_KEYS_KEY`) makes the next
 *   successful read finish the delete instead of resurrecting it.
 * - Legacy shadows (written before the index existed) are adopted on
 *   read when IndexedDB has no copy, and dropped when IndexedDB does
 *   and a newer write lands.
 * - keys() unions both stores (minus the index keys and tombstones),
 *   so fallback-only snapshots/backups stay listable and deletable.
 * - clear() clears this abstraction's keys from both stores without
 *   nuking unrelated localStorage entries (Potato Mode, theme, …).
 */

const DB_NAME = "knowly-db";
/** Sync marker so the error page can tell a local account exists (state is in IndexedDB). */
const LOCAL_STATE_MARKER_KEY = "knowly.has-local-state.v1";
const LOCAL_STATE_KEY = "studyforge.state.v1";
/** Index of keys whose localStorage copy is newer than IndexedDB's. */
const FALLBACK_KEYS_KEY = "knowly.storage.fallback-keys.v1";
/** Index of keys deleted while IndexedDB was unreachable. */
const DELETED_KEYS_KEY = "knowly.storage.deleted-keys.v1";
const META_KEYS = new Set([FALLBACK_KEYS_KEY, DELETED_KEYS_KEY]);

function syncLocalStateMarker(key: string, present: boolean): void {
  if (key !== LOCAL_STATE_KEY) return;
  try {
    if (present) window.localStorage.setItem(LOCAL_STATE_MARKER_KEY, "1");
    else window.localStorage.removeItem(LOCAL_STATE_MARKER_KEY);
  } catch {
    /* Marker is best-effort; the async IndexedDB check still applies. */
  }
}
const DB_VERSION = 1;
const STORE_NAME = "data";

const hasIndexedDb = () => typeof window !== "undefined" && typeof window.indexedDB !== "undefined";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB"));
  });
}

function localGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function localKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

function readIndex(indexKey: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(indexKey) ?? "[]");
    return new Set(
      Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [],
    );
  } catch {
    return new Set();
  }
}

function writeIndex(indexKey: string, keys: Set<string>): void {
  try {
    if (keys.size === 0) window.localStorage.removeItem(indexKey);
    else window.localStorage.setItem(indexKey, JSON.stringify([...keys]));
  } catch {
    /* Index is best-effort; the value itself already landed. */
  }
}

function indexAdd(indexKey: string, key: string): void {
  const keys = readIndex(indexKey);
  if (!keys.has(key)) {
    keys.add(key);
    writeIndex(indexKey, keys);
  }
}

function indexRemove(indexKey: string, key: string): void {
  const keys = readIndex(indexKey);
  if (keys.delete(key)) writeIndex(indexKey, keys);
}

async function idbRequest<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Get a value, honouring whichever store holds the current copy (see
 * the coherence rules at the top of this file). A fallback copy that
 * wins is healed back into IndexedDB so the stores converge.
 */
export async function getItem(key: string): Promise<string | null> {
  if (!hasIndexedDb()) return localGet(key);

  try {
    const value = await idbRequest((store) => store.get(key));
    const idbValue = (value as string | undefined) ?? null;

    if (readIndex(DELETED_KEYS_KEY).has(key)) {
      // Deleted while IndexedDB was down: finish the delete, never
      // resurrect the copy that could not be removed at the time.
      if (idbValue !== null) await idbRequest((store) => store.delete(key));
      indexRemove(DELETED_KEYS_KEY, key);
      localRemove(key);
      indexRemove(FALLBACK_KEYS_KEY, key);
      return null;
    }

    const localValue = localGet(key);
    const fallbackIsNewer = readIndex(FALLBACK_KEYS_KEY).has(key);
    if (localValue !== null && (fallbackIsNewer || idbValue === null)) {
      // The localStorage copy is current (a recorded fallback write, or
      // a legacy shadow IndexedDB never received). Heal it into
      // IndexedDB and drop the shadow so the stores agree again.
      try {
        await idbRequest((store) => store.put(localValue, key));
        localRemove(key);
        indexRemove(FALLBACK_KEYS_KEY, key);
      } catch {
        /* Healing is best-effort; the fallback copy stays authoritative. */
      }
      syncLocalStateMarker(key, true);
      return localValue;
    }
    if (fallbackIsNewer) indexRemove(FALLBACK_KEYS_KEY, key);
    return idbValue;
  } catch (err) {
    console.warn(`[Storage] Error reading from IndexedDB (${key}):`, err);
    // IndexedDB unreachable: the fallback copy (kept current by the
    // write/delete rules above) is the best available truth.
    if (readIndex(DELETED_KEYS_KEY).has(key)) return null;
    return localGet(key);
  }
}

/**
 * Set a value in IndexedDB, with localStorage fallback.
 *
 * Rejects when the value could not be written anywhere, so callers that
 * must know about a failed save (e.g. the autosave) can react. A successful
 * localStorage fallback still resolves: the value did land, and the
 * fallback index records that it is newer than the IndexedDB copy.
 */
export async function setItem(key: string, value: string): Promise<void> {
  if (!hasIndexedDb()) {
    try {
      window.localStorage.setItem(key, value);
      indexAdd(FALLBACK_KEYS_KEY, key);
      indexRemove(DELETED_KEYS_KEY, key);
      syncLocalStateMarker(key, true);
      return;
    } catch (err) {
      console.warn(
        `[Storage] Could not save to localStorage (${key}): quota exceeded or private mode`,
      );
      throw err instanceof Error ? err : new Error(`Could not save to localStorage (${key})`);
    }
  }

  try {
    await idbRequest((store) => store.put(value, key));
    // IndexedDB holds the current copy now: drop any fallback shadow
    // so a later outage cannot serve it as if it were current.
    localRemove(key);
    indexRemove(FALLBACK_KEYS_KEY, key);
    indexRemove(DELETED_KEYS_KEY, key);
    syncLocalStateMarker(key, true);
    return;
  } catch (err) {
    console.warn(`[Storage] Error writing to IndexedDB (${key}):`, err);
  }

  try {
    window.localStorage.setItem(key, value);
    indexAdd(FALLBACK_KEYS_KEY, key);
    indexRemove(DELETED_KEYS_KEY, key);
    syncLocalStateMarker(key, true);
  } catch (fallbackError) {
    console.warn(
      `[Storage] Could not save to localStorage (${key}): quota exceeded or private mode`,
    );
    throw fallbackError instanceof Error ? fallbackError : new Error(`Could not save (${key})`);
  }
}

/**
 * Remove a value from both stores. If the IndexedDB delete fails, a
 * tombstone is recorded so the surviving copy is finished off on the
 * next read instead of resurrecting.
 */
export async function removeItem(key: string): Promise<void> {
  localRemove(key);
  indexRemove(FALLBACK_KEYS_KEY, key);
  syncLocalStateMarker(key, false);
  if (!hasIndexedDb()) {
    indexRemove(DELETED_KEYS_KEY, key);
    return;
  }
  try {
    await idbRequest((store) => store.delete(key));
    indexRemove(DELETED_KEYS_KEY, key);
  } catch (err) {
    console.warn(`[Storage] Error deleting from IndexedDB (${key}):`, err);
    indexAdd(DELETED_KEYS_KEY, key);
  }
}

/**
 * Clear this abstraction's keys from both stores. Unrelated
 * localStorage entries (device-local choices such as Potato Mode)
 * are preserved — the old fallback path wiped all of localStorage.
 */
export async function clear(): Promise<void> {
  const fallbackKeys = readIndex(FALLBACK_KEYS_KEY);
  let idbKeys: string[] = [];
  let idbCleared = !hasIndexedDb();
  if (hasIndexedDb()) {
    try {
      idbKeys = (await idbRequest((store) => store.getAllKeys())) as string[];
      await idbRequest((store) => store.clear());
      idbCleared = true;
    } catch (err) {
      console.warn(`[Storage] Error clearing IndexedDB:`, err);
    }
  }
  for (const key of new Set([...idbKeys, ...fallbackKeys])) {
    localRemove(key);
    if (!idbCleared) indexAdd(DELETED_KEYS_KEY, key);
  }
  writeIndex(FALLBACK_KEYS_KEY, new Set());
  if (idbCleared) writeIndex(DELETED_KEYS_KEY, new Set());
  syncLocalStateMarker(LOCAL_STATE_KEY, false);
}

/**
 * Get all keys from both stores, minus the coherence indexes and any
 * tombstoned (deleted-while-IndexedDB-was-down) keys.
 */
export async function keys(): Promise<string[]> {
  const deleted = readIndex(DELETED_KEYS_KEY);
  const union = new Set<string>();
  for (const key of localKeys()) {
    if (!META_KEYS.has(key) && !deleted.has(key)) union.add(key);
  }
  if (hasIndexedDb()) {
    try {
      const allKeys = (await idbRequest((store) => store.getAllKeys())) as string[];
      for (const key of allKeys) {
        if (!deleted.has(key)) union.add(key);
      }
    } catch (err) {
      console.warn(`[Storage] Error getting keys from IndexedDB:`, err);
    }
  }
  return [...union];
}
