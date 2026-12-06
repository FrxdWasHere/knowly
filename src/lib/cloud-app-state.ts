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
 * Item 101: the cloud column holds one JSON blob per account, and every
 * push uploads the whole library — so a large library fails with a generic
 * Supabase error and no warning. Cap the payload: above this, the upload
 * is refused with an actionable message instead of failing mysteriously.
 * 10 MB is a conservative app-level ceiling (the exact Supabase-side limit
 * still needs a live check with a large library); delta sync — sending
 * only changed collections — is the longer-term fix, not this cap.
 */
export const MAX_CLOUD_SNAPSHOT_BYTES = 10 * 1024 * 1024;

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
 * One-line breakdown of what makes a snapshot big, for the too-large
 * message — counts, not content, so no library data leaks into the error.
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
 * Refuses a snapshot over the sync ceiling with an actionable message:
 * the size, the limit, and what to shrink (notebook images and restore
 * points dominate). The breakdown is counts only — no library content.
 */
export function checkSnapshotSize(snapshot: CloudSnapshot): void {
  const bytes = snapshotByteSize(snapshot);
  if (bytes <= MAX_CLOUD_SNAPSHOT_BYTES) return;
  throw new Error(
    `Your library is too large to sync (${formatBytes(bytes)} — the limit is ${formatBytes(MAX_CLOUD_SNAPSHOT_BYTES)}). ` +
      `It contains ${describeSnapshotSize(snapshot)}. ` +
      `Remove large notebook images or delete old restore points in Snapshots & Backup, then try again.`,
  );
}

export function toJson(value: CloudSnapshot): Json {
  checkSnapshotSize(value);
  const serialized = JSON.stringify(value);
  if (!serialized) throw new Error("Could not serialize the app state for cloud sync.");
  return JSON.parse(serialized) as Json;
}

function asSnapshot(payload: unknown): CloudSnapshot {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The cloud backup has an invalid format.");
  }
  return payload as CloudSnapshot;
}

export async function loadCloudAppState(userId: string): Promise<CloudAppState | null> {
  const { data, error } = await supabase
    .from("user_app_state")
    .select("payload, updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    state: asSnapshot(data.payload),
    updatedAt: data.updated_at,
  };
}

export async function createCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const { error } = await supabase
    .from("user_app_state")
    .insert({ user_id: userId, payload: toJson(state), updated_at: updatedAt });

  if (error) throw error;
  return updatedAt;
}

export async function replaceCloudAppState(
  userId: string,
  state: CloudSnapshot,
  expectedUpdatedAt: string,
) {
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)).toISOString();
  const { data, error } = await supabase
    .from("user_app_state")
    .update({ payload: toJson(state), updated_at: updatedAt })
    .eq("user_id", userId)
    .eq("updated_at", expectedUpdatedAt)
    .select("updated_at")
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return data.updated_at;
}

export async function overwriteCloudAppState(userId: string, state: CloudSnapshot) {
  const updatedAt = new Date().toISOString();
  const { error } = await supabase
    .from("user_app_state")
    .upsert(
      { user_id: userId, payload: toJson(state), updated_at: updatedAt },
      { onConflict: "user_id" },
    );

  if (error) throw error;
  return updatedAt;
}
