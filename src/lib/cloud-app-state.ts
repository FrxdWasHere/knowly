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

/** Sanity ceiling when decompressing a cloud copy (zip-bomb guard). */
const MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;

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

function isSyncManifest(payload: unknown): payload is SyncManifest {
  return (
    !!payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    (payload as Record<string, unknown>)[SYNC_MARKER] === 2
  );
}

/** A sync envelope from a newer Knowly: refuse, never apply as a library. */
function isUnknownSyncEnvelope(payload: unknown): boolean {
  return (
    !!payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    SYNC_MARKER in (payload as Record<string, unknown>) &&
    !isSyncManifest(payload)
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
 * Kept for callers that want a size signal. A large library is no longer
 * refused — it is compressed and chunked — so this never throws for size.
 */
export function checkSnapshotSize(_snapshot: CloudSnapshot): void {
  // Intentionally no ceiling: see MAX_CLOUD_SNAPSHOT_BYTES note above.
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
    ) => {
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
      lt: (column: string, value: string) => PromiseLike<{ error: unknown }>;
    };
  };
}

function chunkTable(): ChunkTable {
  return (supabase as unknown as { from: (table: string) => ChunkTable }).from(
    "user_app_state_chunks",
  );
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

/** Best-effort removal of chunk generations older than a week. */
async function pruneOldChunks(userId: string): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    await chunkTable().delete().eq("user_id", userId).lt("created_at", cutoff);
  } catch {
    /* orphaned chunks are harmless; the next sync retries the prune */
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
}

async function preparePayload(userId: string, state: CloudSnapshot): Promise<PreparedPayload> {
  const plainBytes = snapshotByteSize(state);
  if (plainBytes <= MAX_CLOUD_SNAPSHOT_BYTES) {
    return { payload: JSON.parse(JSON.stringify(state)) as Json, formatVersion: 1 };
  }
  const encoded = await encodeSnapshot(state);
  const generation = newGeneration();
  const wroteChunks = await writeChunks(userId, generation, encoded.chunks);
  if (wroteChunks) {
    return { payload: { ...encoded.manifest, generation } as unknown as Json, formatVersion: 2 };
  }
  const inline: SyncManifest = { ...encoded.manifest, storage: "inline", data: encoded.chunks };
  const inlineBytes = new TextEncoder().encode(JSON.stringify(inline)).length;
  if (inlineBytes <= MAX_CLOUD_SNAPSHOT_BYTES) {
    return { payload: inline as unknown as Json, formatVersion: 3 };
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
  if (isSyncManifest(data.payload)) {
    const manifest = data.payload;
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
      if (
        retry.data &&
        isSyncManifest(retry.data.payload) &&
        retry.data.payload.generation !== manifest.generation
      ) {
        const next = retry.data.payload;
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

/** After a legacy/inline flip, chunk rows are obsolete; remove them. */
async function clearChunks(userId: string): Promise<void> {
  try {
    await chunkTable()
      .delete()
      .eq("user_id", userId)
      .lt("created_at", new Date(Date.now() + 60_000).toISOString());
  } catch {
    /* best-effort; age prune collects leftovers */
  }
}

async function afterManifestWrite(userId: string, prepared: PreparedPayload): Promise<void> {
  if (prepared.formatVersion === 2) void pruneOldChunks(userId);
  else void clearChunks(userId);
}

export async function createCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const prepared = await preparePayload(userId, state);
  await writeManifestRow(
    prepared,
    (row) =>
      supabase
        .from("user_app_state")
        .insert(row as never)
        .then(({ error }) => ({ error })),
    { user_id: userId, updated_at: updatedAt },
  );
  await afterManifestWrite(userId, prepared);
  return updatedAt;
}

export async function replaceCloudAppState(
  userId: string,
  state: CloudSnapshot,
  expectedUpdatedAt: string,
) {
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)).toISOString();
  // Chunks land first; the manifest flip below is the atomic commit point
  // and stays compare-and-swap on updated_at, exactly as before.
  const prepared = await preparePayload(userId, state);
  const { data } = await writeManifestRow(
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
  );
  if (!data) return null;
  await afterManifestWrite(userId, prepared);
  return data.updated_at;
}

export async function overwriteCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const prepared = await preparePayload(userId, state);
  await writeManifestRow(
    prepared,
    (row) =>
      supabase
        .from("user_app_state")
        .upsert(row as never, { onConflict: "user_id" })
        .then(({ error }) => ({ error })),
    { user_id: userId, updated_at: updatedAt },
  );
  await afterManifestWrite(userId, prepared);
  return updatedAt;
}
