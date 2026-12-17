import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { AppState } from "@/lib/types";
import type { NotesBackup } from "@/lib/notes/db";
import type { CloudLocalContent } from "@/lib/cloud-local-content";

/**
 * One account snapshot. Everything Knowly owns travels together: decks,
 * courses, modules, progress, settings, media, notebook pages, restore points
 * and the text pages attached to module print layouts.
 */
export type CloudSnapshot = Partial<AppState> &
  Partial<CloudLocalContent> & { notes?: NotesBackup };

export interface CloudAppState {
  state: CloudSnapshot;
  updatedAt: string;
}

/**
 * Per-row ceiling for the legacy single-row payload (also enforced in the
 * database by the pack-pass migration). This is no longer a library-size
 * limit: snapshots that do not fit are gzip-compressed and, when even the
 * compressed form is too big for one row, split across chunk rows in
 * `user_app_state_chunks` with a small manifest left in this row. There is
 * no app-level cap on how many decks/courses/modules a library may hold;
 * the only remaining ceiling is the account's Supabase storage quota.
 */
export const MAX_CLOUD_SNAPSHOT_BYTES = 10 * 1024 * 1024;

/** Raw compressed bytes per chunk row (base64 inflates this by ~4/3). */
export const SYNC_CHUNK_RAW_BYTES = 512 * 1024;

/**
 * Hard ceiling on a snapshot's raw (uncompressed) size, enforced by the
 * writer before anything is uploaded and by the reader before anything
 * is opened (zip-bomb guard). The two must agree: a writer that commits
 * a snapshot the reader refuses would replace a readable cloud copy
 * with an unreadable one. 256 MiB of JSON is far beyond any real
 * library; the chunk quota bounds compressed size separately.
 */
export const MAX_CLOUD_RAW_BYTES = 256 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = MAX_CLOUD_RAW_BYTES;

const SYNC_MARKER = "__knowly_sync";

interface SyncManifest {
  [SYNC_MARKER]: 2;
  /** "chunks": data lives in user_app_state_chunks. "inline": base64 below. */
  storage: "chunks" | "inline";
  generation?: string;
  chunkCount?: number;
  /** Inline storage only: base64 gzip chunks, in order. */
  data?: string[];
  compressedBytes: number;
  rawBytes: number;
  sha256: string;
}

/**
 * Manifests travel array-wrapped: `["__knowly_sync", manifest]`. A
 * legacy client accepts any plain object as a library and defaults the
 * absent fields, so an object manifest would look like a mostly empty
 * library it could then upload over the real cloud copy. Its snapshot
 * check rejects arrays, so a wrapped manifest makes it refuse and leave
 * both copies untouched. The bare-object form is still read (the first
 * unlimited-sync build wrote it), never written.
 */
export function wrapSyncManifest(manifest: SyncManifest): unknown {
  return [SYNC_MARKER, manifest];
}

export function unwrapSyncManifest(payload: unknown): SyncManifest | null {
  if (Array.isArray(payload)) {
    const [marker, manifest] = payload as unknown[];
    if (
      marker === SYNC_MARKER &&
      manifest &&
      typeof manifest === "object" &&
      !Array.isArray(manifest) &&
      (manifest as Record<string, unknown>)[SYNC_MARKER] === 2
    ) {
      return manifest as SyncManifest;
    }
    return null;
  }
  if (
    payload &&
    typeof payload === "object" &&
    (payload as Record<string, unknown>)[SYNC_MARKER] === 2
  ) {
    return payload as SyncManifest;
  }
  return null;
}

/** A sync envelope from a newer Knowly: refuse, never apply as a library. */
function isUnknownSyncEnvelope(payload: unknown): boolean {
  if (unwrapSyncManifest(payload)) return false;
  if (Array.isArray(payload)) return payload[0] === SYNC_MARKER;
  return (
    !!payload && typeof payload === "object" && SYNC_MARKER in (payload as Record<string, unknown>)
  );
}

/** Byte size of a snapshot once serialised (UTF-8, as it travels). */
export function snapshotByteSize(snapshot: CloudSnapshot): number {
  const serialized = JSON.stringify(snapshot);
  if (!serialized) return 0;
  return new TextEncoder().encode(serialized).length;
}

function countItems(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * One-line breakdown of what makes a snapshot big — counts, not content,
 * so no library data leaks into logs or errors.
 */
export function describeSnapshotSize(snapshot: CloudSnapshot): string {
  const notes = snapshot.notes;
  const notebookPages = notes && Array.isArray(notes.pages) ? notes.pages.length : 0;
  return [
    `${countItems(snapshot.decks)} decks`,
    `${countItems(snapshot.courses)} courses`,
    `${countItems(snapshot.modules)} modules`,
    `${countItems(snapshot.restorePoints)} restore points`,
    `${notebookPages} notebook pages`,
  ].join(" · ");
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Refuses a snapshot past the raw-size ceiling the reader enforces,
 * before any chunk or manifest write, so the existing cloud copy stays
 * readable. Below the ceiling nothing is refused for size: oversized
 * snapshots are compressed and chunked.
 */
export function assertRawBytesWithinCeiling(rawBytes: number): void {
  if (rawBytes > MAX_CLOUD_RAW_BYTES) {
    throw new Error(
      `Your library is too large to sync (${formatBytes(rawBytes)} — the limit is ` +
        `${formatBytes(MAX_CLOUD_RAW_BYTES)}). Remove large notebook images or delete old ` +
        `restore points in Snapshots & Backup, then try again. Your existing cloud copy ` +
        `was left untouched.`,
    );
  }
}

export function checkSnapshotSize(snapshot: CloudSnapshot): void {
  assertRawBytesWithinCeiling(snapshotByteSize(snapshot));
}

// ---------------------------------------------------------------------------
// Codec: JSON -> gzip -> base64 chunks, and back, with integrity checks.
// ---------------------------------------------------------------------------

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes: Uint8Array, expectedRawBytes: number): Promise<Uint8Array> {
  if (expectedRawBytes > MAX_DECOMPRESSED_BYTES) {
    throw new Error("The cloud backup declares an implausible size and was not opened.");
  }
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECOMPRESSED_BYTES || total > expectedRawBytes) {
      await reader.cancel();
      throw new Error("The cloud backup decompressed past its declared size and was not opened.");
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export interface EncodedSnapshot {
  manifest: SyncManifest;
  /** Base64 chunks in order (also embedded in the manifest when inline). */
  chunks: string[];
}

/** Compresses and chunks a snapshot. Pure: no network, unit-testable. */
export async function encodeSnapshot(snapshot: CloudSnapshot): Promise<EncodedSnapshot> {
  const serialized = JSON.stringify(snapshot);
  if (!serialized) throw new Error("Could not serialize the app state for cloud sync.");
  const raw = new TextEncoder().encode(serialized);
  assertRawBytesWithinCeiling(raw.length);
  const [compressed, sha256] = await Promise.all([gzip(raw), sha256Hex(raw)]);
  const chunks: string[] = [];
  for (let i = 0; i < compressed.length; i += SYNC_CHUNK_RAW_BYTES) {
    chunks.push(bytesToBase64(compressed.subarray(i, i + SYNC_CHUNK_RAW_BYTES)));
  }
  if (chunks.length === 0) chunks.push("");
  return {
    chunks,
    manifest: {
      [SYNC_MARKER]: 2,
      storage: "chunks",
      chunkCount: chunks.length,
      compressedBytes: compressed.length,
      rawBytes: raw.length,
      sha256,
    },
  };
}

/** Reassembles, decompresses and integrity-checks an encoded snapshot. */
export async function decodeSnapshot(
  manifest: SyncManifest,
  chunks: string[],
): Promise<CloudSnapshot> {
  if (
    !Number.isInteger(manifest.rawBytes) ||
    manifest.rawBytes < 0 ||
    !Number.isInteger(manifest.compressedBytes) ||
    manifest.compressedBytes < 0 ||
    typeof manifest.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(manifest.sha256) ||
    (manifest.chunkCount !== undefined &&
      (!Number.isInteger(manifest.chunkCount) ||
        manifest.chunkCount < 1 ||
        manifest.compressedBytes > manifest.chunkCount * SYNC_CHUNK_RAW_BYTES ||
        manifest.compressedBytes <= (manifest.chunkCount - 1) * SYNC_CHUNK_RAW_BYTES))
  ) {
    throw new Error(
      "The cloud backup has an invalid sync manifest. Your local library was left untouched.",
    );
  }
  if (manifest.chunkCount !== undefined && chunks.length !== manifest.chunkCount) {
    throw new Error(
      `The cloud backup is incomplete (${chunks.length} of ${manifest.chunkCount} parts). ` +
        `Your local library was left untouched.`,
    );
  }
  const parts = chunks.map(base64ToBytes);
  const compressed = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    compressed.set(part, offset);
    offset += part.length;
  }
  if (compressed.length !== manifest.compressedBytes) {
    throw new Error(
      "The cloud backup is damaged (size mismatch). Your local library was left untouched.",
    );
  }
  const raw = await gunzip(compressed, manifest.rawBytes);
  if (raw.length !== manifest.rawBytes || (await sha256Hex(raw)) !== manifest.sha256) {
    throw new Error(
      "The cloud backup failed its integrity check. Your local library was left untouched.",
    );
  }
  const parsed: unknown = JSON.parse(new TextDecoder().decode(raw));
  return asSnapshot(parsed);
}

function asSnapshot(payload: unknown): CloudSnapshot {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The cloud backup has an invalid format.");
  }
  return payload as CloudSnapshot;
}

// ---------------------------------------------------------------------------
// Chunk-row storage (user_app_state_chunks, migration 20261217110000).
// The generated Supabase types do not know the table until regenerated, so
// it is accessed through a narrow local interface.
// ---------------------------------------------------------------------------

interface ChunkRow {
  user_id: string;
  generation: string;
  chunk_index: number;
  data: string;
}

interface ChunkTable {
  upsert: (
    rows: ChunkRow[],
    options: { onConflict: string; ignoreDuplicates?: boolean },
  ) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  select: (columns: string) => {
    eq: (
      column: string,
      value: string,
    ) => PromiseLike<{
      data: { generation: string; created_at: string }[] | null;
      error: { message: string; code?: string } | null;
    }> & {
      eq: (
        column: string,
        value: string,
      ) => {
        order: (column: string) => {
          range: (
            from: number,
            to: number,
          ) => PromiseLike<{
            data: { chunk_index: number; data: string }[] | null;
            error: { message: string; code?: string } | null;
          }>;
        };
      };
    };
  };
  delete: () => {
    eq: (
      column: string,
      value: string,
    ) => {
      eq: (column: string, value: string) => PromiseLike<{ error: unknown }>;
    };
  };
}

function chunkTable(): ChunkTable {
  return (supabase as unknown as { from: (table: string) => ChunkTable }).from(
    "user_app_state_chunks",
  );
}

interface PruneRpc {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ error: { message: string; code?: string } | null }>;
}

function isMissingChunkTable(error: { message: string; code?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (/user_app_state_chunks/.test(error.message) &&
      /(does not exist|schema cache|not find)/i.test(error.message))
  );
}

function newGeneration(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Writes every chunk of a new generation. Returns false when the chunk
 * table does not exist yet (migration not run) so the caller can fall back
 * to an inline compressed envelope; other errors throw. Chunks are written
 * before the manifest flips, so a failure here never touches the live
 * cloud copy.
 */
async function writeChunks(userId: string, generation: string, chunks: string[]): Promise<boolean> {
  const table = chunkTable();
  const batchSize = 4; // ~2.7 MB of base64 per request at most
  for (let i = 0; i < chunks.length; i += batchSize) {
    const rows = chunks.slice(i, i + batchSize).map((data, j) => ({
      user_id: userId,
      generation,
      chunk_index: i + j,
      data,
    }));
    const { error } = await table.upsert(rows, {
      onConflict: "user_id,generation,chunk_index",
      ignoreDuplicates: true,
    });
    if (error) {
      if (isMissingChunkTable(error)) return false;
      throw new Error(`Cloud sync could not upload part of your library: ${error.message}`);
    }
  }
  return true;
}

async function readChunks(userId: string, generation: string): Promise<string[]> {
  const table = chunkTable();
  const rows: { chunk_index: number; data: string }[] = [];
  const pageSize = 200;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await table
      .select("chunk_index, data")
      .eq("user_id", userId)
      .eq("generation", generation)
      .order("chunk_index")
      .range(from, from + pageSize - 1);
    if (error) {
      throw new Error(`Cloud sync could not download your library: ${error.message}`);
    }
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  rows.sort((a, b) => a.chunk_index - b.chunk_index);
  return rows.map((row) => row.data);
}

/**
 * Grace before a non-live generation may be reclaimed. A generation
 * another device is still staging (or has just committed) is younger
 * than this, so cleanup can never delete the bytes behind a live or
 * in-flight backup. Generations abandoned by a crashed or quota-blocked
 * upload age past it and are reclaimed before the next upload, so they
 * cannot exhaust the account quota and deadlock sync.
 */
const CHUNK_RECLAIM_GRACE_MS = 15 * 60 * 1000;

/**
 * Which generations may be deleted: every generation except the live
 * one whose newest chunk is older than the grace cutoff. Pure, so the
 * safety rule is unit-testable without a database.
 */
export function generationsToReclaim(
  rows: { generation: string; created_at: string }[],
  liveGeneration: string | null,
  cutoffMs: number,
): string[] {
  const newestByGeneration = new Map<string, number>();
  for (const row of rows) {
    const created = Date.parse(row.created_at);
    if (!Number.isFinite(created)) continue;
    newestByGeneration.set(
      row.generation,
      Math.max(newestByGeneration.get(row.generation) ?? 0, created),
    );
  }
  return [...newestByGeneration.entries()]
    .filter(([generation, newest]) => generation !== liveGeneration && newest < cutoffMs)
    .map(([generation]) => generation);
}

async function liveGeneration(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("user_app_state")
    .select("payload")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const manifest = data ? unwrapSyncManifest(data.payload) : null;
  return manifest?.storage === "chunks" ? (manifest.generation ?? null) : null;
}

/**
 * Reclaims obsolete chunk generations: everything except the live
 * generation and generations still within the grace window (concurrent
 * staging). Runs before an upload so quota held by obsolete or
 * abandoned generations is freed first, and after a manifest flip.
 * The database function serializes against manifest flips with the
 * same advisory lock the format guard takes, and re-reads the live
 * generation inside that lock; the client-side path is the fallback
 * for a database where the updated migration has not run yet, and it
 * applies the same live-generation + grace rule. With `force` (erase)
 * the grace window is skipped but the live generation is still
 * preserved, and failures throw instead of being swallowed.
 */
async function reclaimObsoleteChunks(
  userId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  const graceSeconds = options.force ? 0 : CHUNK_RECLAIM_GRACE_MS / 1000;
  const { error } = await (supabase as unknown as PruneRpc).rpc("prune_user_app_state_chunks", {
    p_grace_seconds: graceSeconds,
  });
  if (!error) return;
  if (options.force) {
    // Erase must not report success on a fallback that cannot prove
    // deletion; still try the client path, then surface any failure.
    await reclaimObsoleteChunksClientSide(userId, options);
    return;
  }
  try {
    await reclaimObsoleteChunksClientSide(userId, options);
  } catch {
    /* best-effort; the next sync retries the reclaim */
  }
}

async function reclaimObsoleteChunksClientSide(
  userId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  const live = await liveGeneration(userId);
  const { data, error } = await chunkTable().select("generation, created_at").eq("user_id", userId);
  if (error) {
    if (isMissingChunkTable(error)) return;
    throw new Error(`Cloud sync could not clean up old backups: ${error.message}`);
  }
  const cutoff = options.force ? Date.now() + 60_000 : Date.now() - CHUNK_RECLAIM_GRACE_MS;
  for (const generation of generationsToReclaim(data ?? [], live, cutoff)) {
    const { error: deleteError } = (await chunkTable()
      .delete()
      .eq("user_id", userId)
      .eq("generation", generation)) as {
      error: { message: string } | null;
    };
    if (deleteError) {
      throw new Error(`Cloud sync could not clean up old backups: ${deleteError.message}`);
    }
  }
}

/** Removes a staged generation this device uploaded but never committed. */
async function discardStagedGeneration(userId: string, generation: string): Promise<void> {
  try {
    await chunkTable().delete().eq("user_id", userId).eq("generation", generation);
  } catch {
    /* the grace-window reclaim collects it later */
  }
}

/**
 * Decides how a snapshot travels:
 * - fits the legacy row as plain JSON -> plain (old clients still read it);
 * - otherwise compressed into chunk rows + manifest (unlimited size);
 * - chunk table missing (migration not run) but compressed form fits the
 *   legacy row -> inline compressed envelope, so a 12 MB library syncs
 *   today with no migration;
 * - neither -> actionable error naming the migration.
 */
interface PreparedPayload {
  payload: Json;
  /** 1 legacy plain, 2 chunk manifest, 3 inline compressed envelope. */
  formatVersion: 1 | 2 | 3;
  /** Staged chunk generation (format 2), discarded if never committed. */
  generation?: string;
}

async function preparePayload(userId: string, state: CloudSnapshot): Promise<PreparedPayload> {
  const plainBytes = snapshotByteSize(state);
  if (plainBytes <= MAX_CLOUD_SNAPSHOT_BYTES) {
    return { payload: JSON.parse(JSON.stringify(state)) as Json, formatVersion: 1 };
  }
  const encoded = await encodeSnapshot(state);
  // Free quota held by obsolete/abandoned generations before staging a
  // new one, so a full quota cannot block the upload that would have
  // triggered cleanup. Best-effort: a failed reclaim surfaces as the
  // upload's own quota error if it actually matters.
  await reclaimObsoleteChunks(userId).catch(() => undefined);
  const generation = newGeneration();
  let wroteChunks: boolean;
  try {
    wroteChunks = await writeChunks(userId, generation, encoded.chunks);
  } catch (uploadError) {
    // A partial generation must not sit on the quota: it was never
    // committed, so deleting exactly it is always safe.
    await discardStagedGeneration(userId, generation);
    throw uploadError;
  }
  if (wroteChunks) {
    return {
      payload: wrapSyncManifest({ ...encoded.manifest, generation }) as Json,
      formatVersion: 2,
      generation,
    };
  }
  const inline: SyncManifest = { ...encoded.manifest, storage: "inline", data: encoded.chunks };
  const inlinePayload = wrapSyncManifest(inline);
  const inlineBytes = new TextEncoder().encode(JSON.stringify(inlinePayload)).length;
  if (inlineBytes <= MAX_CLOUD_SNAPSHOT_BYTES) {
    return { payload: inlinePayload as Json, formatVersion: 3 };
  }
  throw new Error(
    `Your library is ${formatBytes(plainBytes)} (${describeSnapshotSize(state)}), ` +
      `${formatBytes(inlineBytes)} even compressed, and chunked sync is not set up yet. ` +
      `Run migration 20261217110000_unlimited_sync_chunks.sql in Supabase once, then retry — ` +
      `after that there is no library-size limit. Your local library is untouched.`,
  );
}

export async function loadCloudAppState(userId: string): Promise<CloudAppState | null> {
  const { data, error } = await supabase
    .from("user_app_state")
    .select("payload, updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  if (isUnknownSyncEnvelope(data.payload)) {
    throw new Error(
      "This cloud copy was saved by a newer version of Knowly. Update Knowly on this device to open it — your local library was left untouched.",
    );
  }
  const manifest = unwrapSyncManifest(data.payload);
  if (manifest) {
    try {
      const chunks =
        manifest.storage === "inline"
          ? (manifest.data ?? [])
          : await readChunks(userId, manifest.generation ?? "");
      return { state: await decodeSnapshot(manifest, chunks), updatedAt: data.updated_at };
    } catch (loadError) {
      // Another device may have flipped the manifest mid-download and
      // pruned the generation we were reading. Re-read once; only retry
      // when the generation actually changed.
      if (manifest.storage === "inline") throw loadError;
      const retry = await supabase
        .from("user_app_state")
        .select("payload, updated_at")
        .eq("user_id", userId)
        .maybeSingle();
      const next = retry.data ? unwrapSyncManifest(retry.data.payload) : null;
      if (retry.data && next && next.generation !== manifest.generation) {
        const chunks =
          next.storage === "inline"
            ? (next.data ?? [])
            : await readChunks(userId, next.generation ?? "");
        return { state: await decodeSnapshot(next, chunks), updatedAt: retry.data.updated_at };
      }
      throw loadError;
    }
  }
  return { state: asSnapshot(data.payload), updatedAt: data.updated_at };
}

function isMissingFormatColumn(error: { message: string; code?: string } | null): boolean {
  return (
    !!error &&
    /format_version/.test(error.message) &&
    /(column|schema cache|does not exist)/i.test(error.message)
  );
}

/**
 * Writes the manifest row. Before the migration runs there is no
 * format_version column (and no chunk table, so only legacy/inline
 * payloads reach here): retry once without it. After the migration, the
 * column plus its guard trigger stop an old client overwriting a chunk
 * manifest with a wiped legacy library.
 */
async function writeManifestRow(
  prepared: PreparedPayload,
  write: (row: Record<string, unknown>) => PromiseLike<{
    data?: { updated_at: string } | null;
    error: { message: string; code?: string } | null;
  }>,
  baseRow: Record<string, unknown>,
): Promise<{ data?: { updated_at: string } | null }> {
  const withFormat = await write({
    ...baseRow,
    payload: prepared.payload,
    format_version: prepared.formatVersion,
  });
  if (!withFormat.error) return withFormat;
  if (prepared.formatVersion !== 2 && isMissingFormatColumn(withFormat.error)) {
    const withoutFormat = await write({ ...baseRow, payload: prepared.payload });
    if (!withoutFormat.error) return withoutFormat;
    throw withoutFormat.error;
  }
  throw withFormat.error;
}

/**
 * After a manifest flip the previous generation is obsolete, but only
 * the safe reclaim may remove it: the live generation and anything
 * another device is still staging stay untouched. Normally
 * best-effort in the background; with `requireChunkCleanup` (erase
 * everywhere) it is awaited with no grace window and failures throw,
 * so erasure is only confirmed once the old bytes are actually gone.
 */
async function afterManifestWrite(
  userId: string,
  _prepared: PreparedPayload,
  options: { requireChunkCleanup?: boolean } = {},
): Promise<void> {
  if (options.requireChunkCleanup) {
    await reclaimObsoleteChunks(userId, { force: true });
    return;
  }
  void reclaimObsoleteChunks(userId).catch(() => undefined);
}

export async function createCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const prepared = await preparePayload(userId, state);
  try {
    await writeManifestRow(
      prepared,
      (row) =>
        supabase
          .from("user_app_state")
          .insert(row as never)
          .then(({ error }) => ({ error })),
      { user_id: userId, updated_at: updatedAt },
    );
  } catch (writeError) {
    if (prepared.generation) await discardStagedGeneration(userId, prepared.generation);
    throw writeError;
  }
  await afterManifestWrite(userId, prepared);
  return updatedAt;
}

export async function replaceCloudAppState(
  userId: string,
  state: CloudSnapshot,
  expectedUpdatedAt: string,
  options: { requireChunkCleanup?: boolean } = {},
) {
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)).toISOString();
  // Chunks land first; the manifest flip below is the atomic commit point
  // and stays compare-and-swap on updated_at, exactly as before.
  const prepared = await preparePayload(userId, state);
  let data: { updated_at: string } | null | undefined;
  try {
    ({ data } = await writeManifestRow(
      prepared,
      (row) =>
        supabase
          .from("user_app_state")
          .update(row as never)
          .eq("user_id", userId)
          .eq("updated_at", expectedUpdatedAt)
          .select("updated_at")
          .maybeSingle(),
      { updated_at: updatedAt },
    ));
  } catch (writeError) {
    if (prepared.generation) await discardStagedGeneration(userId, prepared.generation);
    throw writeError;
  }
  if (!data) {
    // Lost the compare-and-swap: the staged generation was never
    // committed, so remove it instead of leaving it on the quota.
    if (prepared.generation) await discardStagedGeneration(userId, prepared.generation);
    return null;
  }
  await afterManifestWrite(userId, prepared, options);
  return data.updated_at;
}

export async function overwriteCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const prepared = await preparePayload(userId, state);
  try {
    await writeManifestRow(
      prepared,
      (row) =>
        supabase
          .from("user_app_state")
          .upsert(row as never, { onConflict: "user_id" })
          .then(({ error }) => ({ error })),
      { user_id: userId, updated_at: updatedAt },
    );
  } catch (writeError) {
    if (prepared.generation) await discardStagedGeneration(userId, prepared.generation);
    throw writeError;
  }
  await afterManifestWrite(userId, prepared);
  return updatedAt;
}
