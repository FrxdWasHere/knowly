/**
 * Full backup v2 (report item 141) — one file, everything, with a restore
 * preview.
 *
 * v1 backups were the raw app-state JSON: notebooks and restore points
 * lived elsewhere, avatar and wallpaper were separate, and importing
 * applied without showing what was about to be replaced. A v2 bundle is
 * a versioned envelope around all of it, with a manifest (counts, byte
 * size, created date) so the import UI can preview before applying — and
 * a bundle whose version is newer than this app is refused, never
 * silently half-applied.
 *
 * The bundle is deliberately plain JSON so it stays portable (the same
 * file a user can move between devices). `buildBackupBundle` assembles
 * it from the pieces the caller gathered; `parseBackupBundle` validates
 * and previews it; `applyBackupBundle` writes it back through the
 * caller's own import functions, so this module never touches storage
 * itself and stays unit-testable.
 */
import type { AppState } from "@/lib/types";
import type { NotesBackup } from "@/lib/notes/db";
import type { CloudLocalContent } from "@/lib/cloud-local-content";
import { exportAllNotes } from "@/lib/notes/db";
import {
  exportCloudLocalContent,
  stripRestorePointDeviceSettings,
} from "@/lib/cloud-local-content";
import { loadAvatar } from "@/lib/avatar-store";
import { loadWallpaper } from "@/lib/wallpaper-store";

/** The bundle format this build of the app writes. */
export const BACKUP_BUNDLE_VERSION = 2;

export interface BackupManifest {
  /** Bundle format version. Bundles newer than the app are refused. */
  version: number;
  /** The app version that wrote the bundle (package.json version). */
  appVersion: string;
  createdAt: string;
  /** Display name of the account/library owner, when known. */
  owner: string;
  counts: {
    decks: number;
    cards: number;
    courses: number;
    modules: number;
    sessions: number;
    notebooks: number;
    notebookPages: number;
    restorePoints: number;
    modulePrintPages: number;
  };
  /** Byte size of the whole bundle JSON, as written. */
  byteSize: number;
}

export interface BackupBundle {
  kind: "knowly-backup";
  version: number;
  manifest: BackupManifest;
  /** The app state blob (what v1 backups contained on their own). */
  state: AppState;
  notes: NotesBackup;
  /** Restore points + saved module print pages (the cloud local content). */
  localContent: CloudLocalContent;
  /** Avatar image data URL, or null. */
  avatar: string | null;
  /** Wallpaper image data URL, or null. */
  wallpaper: string | null;
}

export interface BackupPreview {
  version: number;
  appVersion: string;
  createdAt: string;
  owner: string;
  counts: BackupManifest["counts"];
  byteSize: number;
  /** True when the bundle is newer than this app and must be refused. */
  tooNew: boolean;
}

function countCards(state: AppState): number {
  return state.decks.reduce(
    (total, deck) => total + (Array.isArray(deck.questions) ? deck.questions.length : 0),
    0,
  );
}

/**
 * Potato Mode is device-local: it must never ride in a backup file
 * (top-level state or any restore point) and a restored bundle must
 * never re-apply another device's value. Defined here rather than
 * imported from the store to avoid a lib -> store cycle; it mirrors
 * `withoutDeviceLocalSettings` in src/store/knowly.tsx. Inline media
 * is nulled in the state copy too — avatar/wallpaper travel as the
 * bundle's top-level fields, not duplicated inside settings.
 */
export function stripBackupDeviceSettings(state: AppState): AppState {
  const settings = (state.settings ?? {}) as unknown as Record<string, unknown>;
  const { potatoMode: _deviceLocal, ...rest } = settings;
  void _deviceLocal;
  return {
    ...state,
    settings: {
      ...rest,
      avatarImage: null,
      wallpaper: null,
    } as unknown as AppState["settings"],
  };
}

export interface BackupBundleParts {
  state: AppState;
  notes: NotesBackup;
  localContent: CloudLocalContent;
  avatar: string | null;
  wallpaper: string | null;
  appVersion: string;
}

/** Gathers every piece of a full backup from where it actually lives. */
export async function assembleBackupBundle(
  state: AppState,
  appVersion: string,
): Promise<BackupBundle> {
  const [notes, localContent, avatar, wallpaper] = await Promise.all([
    exportAllNotes(),
    exportCloudLocalContent(),
    loadAvatar(),
    loadWallpaper(),
  ]);
  // Fail closed: a backup that silently omits malformed restore
  // points/print pages looks complete until restore day. The user
  // must hear about it now, while the originals still exist.
  const { skippedEntries, ...content } = localContent;
  if (skippedEntries) {
    throw new Error(
      `${skippedEntries} saved ${skippedEntries === 1 ? "entry is" : "entries are"} damaged and would be left out of the backup, so no backup was created.`,
    );
  }
  return buildBackupBundle({ state, notes, localContent: content, avatar, wallpaper, appVersion });
}
/** Assembles a versioned bundle from the pieces the caller gathered. */
export function buildBackupBundle(parts: BackupBundleParts): BackupBundle {
  const { notes } = parts;
  const state = stripBackupDeviceSettings(parts.state);
  const localContent: CloudLocalContent = {
    ...parts.localContent,
    restorePoints: parts.localContent.restorePoints.map(stripRestorePointDeviceSettings),
  };
  const manifest: BackupManifest = {
    version: BACKUP_BUNDLE_VERSION,
    appVersion: parts.appVersion,
    createdAt: new Date().toISOString(),
    owner: state.settings?.displayName ?? "",
    counts: {
      decks: state.decks.length,
      cards: countCards(state),
      courses: state.courses.length,
      modules: state.modules.length,
      sessions: state.history.length,
      notebooks: notes.notebooks.length,
      notebookPages: notes.pages.length,
      restorePoints: localContent.restorePoints.length,
      modulePrintPages: Object.keys(localContent.modulePrintPages).length,
    },
    byteSize: 0,
  };
  const bundle: BackupBundle = {
    kind: "knowly-backup",
    version: BACKUP_BUNDLE_VERSION,
    manifest,
    state,
    notes,
    localContent,
    avatar: parts.avatar,
    wallpaper: parts.wallpaper,
  };
  // The manifest reports the size of the file the user actually gets.
  manifest.byteSize = new TextEncoder().encode(JSON.stringify(bundle)).length;
  return bundle;
}

/** One-line preview for the import dialog, e.g. "12 decks, 3 notebooks, 214 cards". */
export function describeBackupPreview(preview: BackupPreview): string {
  const parts = [
    `${preview.counts.decks} ${preview.counts.decks === 1 ? "deck" : "decks"}`,
    `${preview.counts.cards} ${preview.counts.cards === 1 ? "card" : "cards"}`,
    `${preview.counts.notebooks} ${preview.counts.notebooks === 1 ? "notebook" : "notebooks"}`,
    `${preview.counts.restorePoints} restore ${preview.counts.restorePoints === 1 ? "point" : "points"}`,
  ];
  return `${parts.join(", ")} — replaces your current library?`;
}

export type ParseBackupResult =
  { ok: true; bundle: BackupBundle; preview: BackupPreview } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Parses and previews a backup file without applying it. A v1 (raw
 * state) file is recognised and reported as a legacy backup, not
 * silently treated as v2. A bundle newer than this app is refused.
 */
export function parseBackupBundle(text: string): ParseBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "We can't read that file — is it the right backup file?" };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: "That file doesn't look like a Knowly backup." };
  }
  // v1: raw app-state JSON (no envelope). Callers can still import it
  // through the old path; v2 preview refuses to guess at it.
  if (parsed.kind !== "knowly-backup") {
    if (Array.isArray(parsed.decks)) {
      return {
        ok: false,
        error:
          "That's an older (v1) backup — it holds decks only, not notebooks or restore points. Import it from Snapshots & Backup, which still reads v1 files.",
      };
    }
    return { ok: false, error: "That file doesn't look like a Knowly backup." };
  }
  const version = parsed.version;
  if (typeof version !== "number" || !Number.isFinite(version)) {
    return { ok: false, error: "That backup file is missing its version — it may be damaged." };
  }
  if (version > BACKUP_BUNDLE_VERSION) {
    return {
      ok: false,
      error: `That backup was made by a newer Knowly (v${version}) — update the app before restoring it.`,
    };
  }
  if (version !== BACKUP_BUNDLE_VERSION) {
    // A knowly-backup envelope at any other version (1, 1.5, 0, …) is
    // not a shape this build wrote or can preview honestly.
    return { ok: false, error: "That backup file's version isn't supported — it may be damaged." };
  }
  if (!isRecord(parsed.state) || !Array.isArray(parsed.state.decks)) {
    return { ok: false, error: "That backup file is missing its library — it may be damaged." };
  }
  if (
    !isRecord(parsed.notes) ||
    !Array.isArray(parsed.notes.notebooks) ||
    !Array.isArray(parsed.notes.pages)
  ) {
    return { ok: false, error: "That backup file is missing its notebooks — it may be damaged." };
  }
  if (
    !isRecord(parsed.localContent) ||
    !Array.isArray(parsed.localContent.restorePoints) ||
    !isRecord(parsed.localContent.modulePrintPages)
  ) {
    return {
      ok: false,
      error: "That backup file is missing its restore points — it may be damaged.",
    };
  }
  if (
    (parsed.avatar !== null && parsed.avatar !== undefined && typeof parsed.avatar !== "string") ||
    (parsed.wallpaper !== null &&
      parsed.wallpaper !== undefined &&
      typeof parsed.wallpaper !== "string")
  ) {
    return { ok: false, error: "That backup file is damaged — its images aren't readable." };
  }
  const bundle = parsed as unknown as BackupBundle;
  bundle.avatar = typeof parsed.avatar === "string" ? parsed.avatar : null;
  bundle.wallpaper = typeof parsed.wallpaper === "string" ? parsed.wallpaper : null;
  // A bundle written by an older build (or crafted) may carry another
  // device's Potato Mode in the state or a restore point: strip it at
  // parse time so no apply path can re-apply or re-export it. Inline
  // media in settings is preserved here for old bundles whose
  // top-level fields are empty — apply decides which copy wins.
  const { potatoMode: _parsedDeviceLocal, ...parsedSettings } = (bundle.state.settings ??
    {}) as unknown as Record<string, unknown>;
  void _parsedDeviceLocal;
  bundle.state = {
    ...bundle.state,
    settings: parsedSettings as unknown as AppState["settings"],
  };
  bundle.localContent = {
    ...bundle.localContent,
    restorePoints: bundle.localContent.restorePoints.map((point) =>
      point && typeof point === "object" ? stripRestorePointDeviceSettings(point) : point,
    ),
  };
  const manifest = isRecord(parsed.manifest) ? (parsed.manifest as Partial<BackupManifest>) : {};
  // The preview is the consent surface for replacing the whole library,
  // so its counts are recomputed from the bundle itself — never trusted
  // from the manifest, which a crafted file can set to all zeroes while
  // carrying a full library. Missing optional collections count as 0
  // instead of throwing out of the parser.
  const lengthOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0);
  const counts = {
    decks: bundle.state.decks.length,
    cards: countCards(bundle.state),
    courses: lengthOf(bundle.state.courses),
    modules: lengthOf(bundle.state.modules),
    sessions: lengthOf(bundle.state.history),
    notebooks: bundle.notes.notebooks.length,
    notebookPages: bundle.notes.pages.length,
    restorePoints: bundle.localContent.restorePoints.length,
    modulePrintPages: Object.keys(bundle.localContent.modulePrintPages).length,
  };
  return {
    ok: true,
    bundle,
    preview: {
      version,
      appVersion: typeof manifest.appVersion === "string" ? manifest.appVersion : "unknown",
      createdAt: typeof manifest.createdAt === "string" ? manifest.createdAt : "",
      owner: typeof manifest.owner === "string" ? manifest.owner : "",
      counts,
      byteSize: new TextEncoder().encode(text).length,
      tooNew: false,
    },
  };
}

export interface BackupApplyDeps {
  /** The store's importState: normalises and applies the state blob. */
  importState: (json: string) => boolean;
  replaceNotes: (backup: NotesBackup) => Promise<void>;
  replaceLocalContent: (content: CloudLocalContent) => Promise<void>;
  saveAvatar: (dataUrl: string | null) => Promise<void>;
  saveWallpaper: (dataUrl: string | null) => Promise<void>;
}

/**
 * Applies a parsed bundle through the caller's import functions.
 * The state blob goes through `importState` (which normalises it), so
 * a damaged state still fails cleanly instead of half-applying. Returns
 * false when the state itself would not import — nothing is written
 * in that case.
 */
export async function applyBackupBundle(
  bundle: BackupBundle,
  deps: BackupApplyDeps,
): Promise<boolean> {
  // Strip again at the apply boundary (a bundle object can reach here
  // without going through parse): restoring must never re-apply the
  // exporting device's Potato Mode on this device.
  const stripped = stripBackupDeviceSettings(bundle.state);
  // The bundle's top-level images are the authoritative copies; merge
  // them back into live settings (strip nulled the inline fields), or
  // the avatar/wallpaper vanish until reload — their display hooks
  // read settings, not the image stores. Old bundles with empty
  // top-level fields keep any inline image they carried. Potato Mode
  // stays stripped: it is this device's choice, never the bundle's.
  const inline = (bundle.state.settings ?? {}) as unknown as Record<string, unknown>;
  const state: AppState = {
    ...stripped,
    settings: {
      ...stripped.settings,
      avatarImage:
        bundle.avatar ?? (typeof inline.avatarImage === "string" ? inline.avatarImage : null),
      wallpaper:
        bundle.wallpaper ?? (typeof inline.wallpaper === "string" ? inline.wallpaper : null),
    } as AppState["settings"],
  };
  const localContent: CloudLocalContent = {
    ...bundle.localContent,
    restorePoints: bundle.localContent.restorePoints.map(stripRestorePointDeviceSettings),
  };
  if (!deps.importState(JSON.stringify(state))) return false;
  await deps.replaceLocalContent(localContent);
  await deps.replaceNotes(bundle.notes);
  await deps.saveAvatar(bundle.avatar);
  await deps.saveWallpaper(bundle.wallpaper);
  return true;
}
