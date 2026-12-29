import type { AppState } from "@/lib/types";
import * as storage from "@/lib/storage";

export const MODULE_PRINT_PAGES_PREFIX = "knowly.module-print-pages.v1.";
const RESTORE_POINTS_KEY = "studyforge.snapshots.v1";

export interface RestorePoint {
  id: string;
  label: string;
  createdAt: number;
  deckCount: number;
  cardCount: number;
  data: AppState;
}

export interface CloudLocalContent {
  restorePoints: RestorePoint[];
  modulePrintPages: Record<string, string[]>;
  /**
   * Entries skipped while exporting because they were malformed. The export
   * never throws for a bad entry (one corrupt restore point used to brick
   * every sync), so the count is how callers learn something was dropped.
   */
  skippedEntries?: number;
}

/**
 * Potato Mode is device-local (see theme-dom.ts): a restore point taken
 * before that change — or restored from an old cloud copy — may still
 * carry `settings.potatoMode` in its data. Strip it from every restore
 * point that leaves this device or is written back from the cloud, so
 * the account snapshot never carries (or re-seeds) a device choice.
 * Everything else in the restore point is preserved untouched. Defined
 * here rather than imported from the store to avoid a lib -> store cycle;
 * it mirrors `withoutDeviceLocalSettings` in src/store/knowly.tsx.
 */
export function stripRestorePointDeviceSettings(point: RestorePoint): RestorePoint {
  const settings = point.data?.settings as unknown as Record<string, unknown> | undefined;
  // A damaged point can carry non-object settings (e.g. a string): the
  // `in` check would throw and take every valid point down with it.
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return point;
  if (!("potatoMode" in settings)) return point;
  const { potatoMode: _deviceLocal, ...rest } = settings;
  void _deviceLocal;
  return {
    ...point,
    data: { ...point.data, settings: rest as unknown as RestorePoint["data"]["settings"] },
  };
}

function isRestorePoint(value: unknown): value is RestorePoint {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const point = value as Partial<RestorePoint>;
  return (
    typeof point.id === "string" &&
    typeof point.label === "string" &&
    typeof point.createdAt === "number" &&
    typeof point.deckCount === "number" &&
    typeof point.cardCount === "number" &&
    Boolean(point.data && typeof point.data === "object" && Array.isArray(point.data.decks))
  );
}

function isModulePrintPages(value: unknown): value is Record<string, string[]> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (pages) => Array.isArray(pages) && pages.every((page) => typeof page === "string"),
    )
  );
}

function localStorageKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

function readLocalStorageItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const changeListeners = new Set<() => void>();

export function subscribeCloudLocalContent(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export function notifyCloudLocalContentChanged(): void {
  for (const listener of changeListeners) listener();
}

export function loadRestorePoints(): RestorePoint[] {
  try {
    const raw = localStorage.getItem(RESTORE_POINTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Strip device-local Potato Mode on the way out too: a point taken
    // before it went device-local (or restored from an old cloud copy)
    // must not re-apply it on restore or leak it into a download.
    return (parsed as RestorePoint[]).map((point) =>
      point && typeof point === "object" ? stripRestorePointDeviceSettings(point) : point,
    );
  } catch {
    return [];
  }
}

/**
 * Saves the restore-point list. Returns false instead of throwing when the
 * write fails: restore points live in localStorage (small quota) while the
 * main state lives in IndexedDB, so a big library's snapshot can exceed it
 * and the old unguarded `setItem` crashed the backup button instead of
 * saving (report item #85). Callers show the download-a-backup fallback
 * when this returns false. Returns true on success.
 */
export function saveRestorePoints(restorePoints: RestorePoint[]): boolean {
  try {
    localStorage.setItem(
      RESTORE_POINTS_KEY,
      JSON.stringify(restorePoints.map(stripRestorePointDeviceSettings)),
    );
  } catch (err) {
    console.warn("[Snapshots] Could not save restore points (storage full?):", err);
    return false;
  }
  notifyCloudLocalContentChanged();
  return true;
}

export async function exportCloudLocalContent(): Promise<CloudLocalContent> {
  // One malformed entry must never brick the export (and therefore sync):
  // skip it with a warning and count it, instead of throwing.
  let skippedEntries = 0;
  const keys = [...new Set([...(await storage.keys()), ...localStorageKeys()])];
  const pageKeys = keys.filter((key) => key.startsWith(MODULE_PRINT_PAGES_PREFIX));
  const pageEntries = await Promise.all(
    pageKeys.map(async (key) => {
      const raw = (await storage.getItem(key)) ?? readLocalStorageItem(key);
      if (raw === null) return null;
      let pages: unknown;
      try {
        pages = JSON.parse(raw);
      } catch {
        console.warn(`[Cloud sync] Skipping saved module print pages with invalid JSON (${key}).`);
        skippedEntries += 1;
        return null;
      }
      if (!Array.isArray(pages) || !pages.every((page) => typeof page === "string")) {
        console.warn(`[Cloud sync] Skipping invalid saved module print pages (${key}).`);
        skippedEntries += 1;
        return null;
      }
      return [key.slice(MODULE_PRINT_PAGES_PREFIX.length), pages] as const;
    }),
  );
  let restorePoints: RestorePoint[] = [];
  try {
    const restorePointsRaw = localStorage.getItem(RESTORE_POINTS_KEY);
    const parsed: unknown = restorePointsRaw ? JSON.parse(restorePointsRaw) : [];
    if (!Array.isArray(parsed)) {
      console.warn("[Cloud sync] Skipping saved restore points: not a list.");
      skippedEntries += 1;
    } else {
      restorePoints = parsed
        .filter((point) => {
          if (isRestorePoint(point)) return true;
          console.warn("[Cloud sync] Skipping an invalid saved restore point.");
          skippedEntries += 1;
          return false;
        })
        .map(stripRestorePointDeviceSettings);
    }
  } catch {
    console.warn("[Cloud sync] Skipping saved restore points with invalid JSON.");
    skippedEntries += 1;
    restorePoints = [];
  }

  return {
    restorePoints,
    modulePrintPages: Object.fromEntries(
      pageEntries.filter((entry): entry is readonly [string, string[]] => entry !== null),
    ),
    skippedEntries,
  };
}

/**
 * Whether a saved-content payload is well-formed enough to replace the
 * local copy with. Exported so a multi-store snapshot apply can preflight
 * every store before mutating any of them (CodeRabbit, PR #78: a quota or
 * shape failure mid-apply left the library split across versions).
 */
export function isValidCloudLocalContent(content: unknown): content is CloudLocalContent {
  if (!content || typeof content !== "object" || Array.isArray(content)) return false;
  const candidate = content as Partial<CloudLocalContent>;
  return (
    Array.isArray(candidate.restorePoints) &&
    candidate.restorePoints.every(isRestorePoint) &&
    isModulePrintPages(candidate.modulePrintPages)
  );
}

export async function replaceCloudLocalContent(content: CloudLocalContent): Promise<void> {
  if (!isValidCloudLocalContent(content)) {
    throw new Error("The cloud copy contains invalid saved content.");
  }

  // Same quota trap as `saveRestorePoints` (item #85): a big restore-point
  // list can exceed the localStorage quota, so fail with a clear message
  // instead of the raw QuotaExceededError.
  try {
    localStorage.setItem(
      RESTORE_POINTS_KEY,
      JSON.stringify(content.restorePoints.map(stripRestorePointDeviceSettings)),
    );
  } catch (err) {
    throw new Error(
      "The cloud copy's restore points are too large to save locally — download a backup file instead.",
      { cause: err },
    );
  }

  const keys = [...new Set([...(await storage.keys()), ...localStorageKeys()])];
  const existingPageKeys = keys.filter((key) => key.startsWith(MODULE_PRINT_PAGES_PREFIX));
  const fallbackKeys = new Set(localStorageKeys());
  await Promise.all(existingPageKeys.map((key) => storage.removeItem(key)));
  for (const key of existingPageKeys) {
    if (fallbackKeys.has(key)) localStorage.removeItem(key);
  }
  await Promise.all(
    Object.entries(content.modulePrintPages).map(([moduleId, pages]) =>
      storage.setItem(`${MODULE_PRINT_PAGES_PREFIX}${moduleId}`, JSON.stringify(pages)),
    ),
  );
  notifyCloudLocalContentChanged();
}

/**
 * P1 data wave: synchronously empties the restore-point store.
 * Restore points are full library copies; an erase that left them
 * behind resurrected the erased library on the next cloud capture
 * (which re-exports them) and left it one tap from restoring locally.
 * Synchronous on purpose: callers wipe the live library immediately
 * after, and the debounced cloud push must never capture the points
 * in between. Throws when the removal cannot be verified, so an
 * erase never reports success while copies remain.
 */
export function clearRestorePoints(): void {
  try {
    localStorage.removeItem(RESTORE_POINTS_KEY);
  } catch (err) {
    throw new Error("Restore points could not be erased from this device.", { cause: err });
  }
  if (readLocalStorageItem(RESTORE_POINTS_KEY) !== null) {
    throw new Error("Restore points could not be erased from this device.");
  }
  // No shared-storage shadow to chase: restore points are only ever
  // read from localStorage (loadRestorePoints / export above), so
  // removing this key is the whole delete — and an async shadow
  // removal could land after the user creates a fresh restore point
  // and delete that instead.
  notifyCloudLocalContentChanged();
}

/**
 * P1 data wave: clears every saved-content store an erase must reach —
 * restore points and module print pages, in both the shared storage
 * layer and any localStorage fallback copies — so the next cloud
 * capture has nothing erased left to re-upload.
 */
export async function clearCloudLocalContent(): Promise<void> {
  clearRestorePoints();
  const keys = [...new Set([...(await storage.keys()), ...localStorageKeys()])];
  const pageKeys = keys.filter((key) => key.startsWith(MODULE_PRINT_PAGES_PREFIX));
  for (const key of pageKeys) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* the shared-layer removal below still runs */
    }
  }
  await Promise.all(pageKeys.map((key) => storage.removeItem(key)));
  notifyCloudLocalContentChanged();
}
