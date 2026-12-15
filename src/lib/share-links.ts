import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { getSocialClient } from "@/lib/social/social-client";
import {
  normalizeInviteEmails,
  parseShareSnapshot,
  validateShareSnapshot,
  SHARE_RESOURCE_TYPES,
  isValidInviteEmail,
  type ShareResourceType,
  type ShareSnapshot,
  type SharedResource,
} from "@/lib/share-content";

export type ShareVisibility = "anyone" | "restricted";

export interface ShareLinkSettings {
  token: string;
  customSlug: string | null;
  visibility: ShareVisibility;
  allowedEmails: string[];
}

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CUSTOM_SHARE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export function normalizeCustomShareSlug(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidCustomShareSlug(value: string): boolean {
  return CUSTOM_SHARE_SLUG_PATTERN.test(value);
}

export function isValidShareIdentifier(value: string): boolean {
  return SHARE_TOKEN_PATTERN.test(value) || isValidCustomShareSlug(value);
}

function isShareVisibility(value: string): value is ShareVisibility {
  return value === "anyone" || value === "restricted";
}

function isShareResourceType(value: string): value is ShareResourceType {
  return SHARE_RESOURCE_TYPES.some((resourceType) => resourceType === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toJson(value: ShareSnapshot): Json {
  const serialized = JSON.stringify(value);
  if (!serialized) throw new Error("Could not serialize this resource for sharing.");
  return JSON.parse(serialized) as Json;
}

function createShareToken(): string {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("This browser cannot create a secure share link.");
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export async function loadShareLink(
  ownerId: string,
  resourceType: ShareResourceType,
  resourceId: string,
): Promise<ShareLinkSettings | null> {
  const { data, error } = await supabase
    .from("share_links")
    .select("share_token, custom_slug, visibility, allowed_emails")
    .eq("owner_id", ownerId)
    .eq("resource_type", resourceType)
    .eq("resource_id", resourceId)
    .maybeSingle();

  if (error) throw error;
  if (!data || !isShareVisibility(data.visibility)) return null;
  return {
    token: data.share_token,
    customSlug: data.custom_slug,
    visibility: data.visibility,
    allowedEmails: normalizeInviteEmails(data.allowed_emails),
  };
}

export async function saveShareLink(input: {
  ownerId: string;
  resourceType: ShareResourceType;
  resourceId: string;
  title: string;
  payload: ShareSnapshot;
  visibility: ShareVisibility;
  allowedEmails: string[];
  customSlug?: string;
  existingToken?: string;
  /**
   * Optional expiry (SEC-14). Scoped snapshot links (live rooms,
   * duels) set this so they stop working after the event; ordinary
   * share links omit it and never expire. Requires the security
   * migration's expires_at column — only sent when provided, so
   * ordinary sharing keeps working on an unmigrated database.
   */
  expiresAt?: string | null;
}): Promise<ShareLinkSettings> {
  const allowedEmails =
    input.visibility === "restricted" ? normalizeInviteEmails(input.allowedEmails) : [];
  const customSlug = normalizeCustomShareSlug(input.customSlug ?? "") || null;
  if (customSlug && !isValidCustomShareSlug(customSlug)) {
    throw new Error(
      "Custom URLs must be 3–40 characters using lowercase letters, numbers, or hyphens.",
    );
  }
  if (allowedEmails.some((email) => !isValidInviteEmail(email))) {
    throw new Error("One or more invited email addresses are invalid.");
  }
  if (input.visibility === "restricted" && !allowedEmails.length) {
    throw new Error("Add at least one email address for a restricted link.");
  }
  if (allowedEmails.length > 50) {
    throw new Error("A share link can be restricted to at most 50 people.");
  }
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new Error("Add a title before sharing this resource.");
  if (input.payload.resourceType !== input.resourceType) {
    throw new Error("The shared content does not match this resource type.");
  }
  // Never publish a snapshot the reader would reject (unfinished
  // structured blocks): the author gets the invalid fields instead of
  // a link recipients cannot open, and any previous readable snapshot
  // under this token stays untouched.
  const snapshotErrors = validateShareSnapshot(input.payload);
  if (snapshotErrors.length > 0) {
    throw new Error(
      `This content isn't ready to share yet — finish these fields first: ${snapshotErrors.slice(0, 5).join("; ")}${snapshotErrors.length > 5 ? `; and ${snapshotErrors.length - 5} more` : ""}`,
    );
  }
  // SEC-32: mirror the database payload cap client-side so the error
  // is a clear message, not a constraint violation.
  if (JSON.stringify(input.payload).length > 10 * 1024 * 1024) {
    throw new Error("This is too large to share as a link (10 MB max).");
  }

  const { data, error } = await supabase
    .from("share_links")
    .upsert(
      {
        owner_id: input.ownerId,
        resource_type: input.resourceType,
        resource_id: input.resourceId,
        title,
        payload: toJson(input.payload),
        visibility: input.visibility,
        allowed_emails: allowedEmails,
        custom_slug: customSlug,
        ...(input.expiresAt !== undefined ? { expires_at: input.expiresAt } : {}),
        share_token: input.existingToken ?? createShareToken(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,resource_type,resource_id" },
    )
    .select("share_token, custom_slug, visibility, allowed_emails")
    .single();

  if (error) {
    if (error.code === "23505" && error.message.includes("share_links_custom_slug_key")) {
      throw new Error("That custom URL is already in use. Choose another one.");
    }
    if (error.code === "23514") {
      // The resource_type CHECK on share_links only allows the types the
      // database migration knows about. Until the migration that adds a
      // newer type (lesson / cheat_sheet) is run, saving one of those
      // links is rejected here — a plain error the share dialog shows as
      // a toast, never a crash.
      throw new Error(
        "Sharing this kind of content needs a database update that hasn't been run yet. Ask the workspace owner to run the latest migration, then try again.",
      );
    }
    throw error;
  }
  if (!isShareVisibility(data.visibility)) {
    throw new Error("The share link was saved with an unsupported access setting.");
  }
  return {
    token: data.share_token,
    customSlug: data.custom_slug,
    visibility: data.visibility,
    allowedEmails: normalizeInviteEmails(data.allowed_emails),
  };
}

export async function deleteShareLink(
  ownerId: string,
  resourceType: ShareResourceType,
  resourceId: string,
): Promise<void> {
  const { error } = await supabase
    .from("share_links")
    .delete()
    .eq("owner_id", ownerId)
    .eq("resource_type", resourceType)
    .eq("resource_id", resourceId);
  if (error) throw error;
}

/**
 * What opening a shared resource can come back with. The "unavailable"
 * case is typed (report item #90): a build without Supabase configured
 * reports `unconfigured` instead of throwing on the lazy Supabase Proxy
 * and landing the recipient in a generic "could not open" error.
 */
export type SharedResourceResult =
  | { status: "ready"; resource: SharedResource }
  | { status: "unavailable"; reason: "unconfigured" | "not-found" }
  | { status: "error"; message: string };

/**
 * Reads a shared resource by token. Routes through `getSocialClient()`
 * (report item #90): the old direct `supabase.rpc(...)` threw on first
 * property access in builds without `VITE_SUPABASE_*` vars, so recipients
 * there got a generic error instead of "sharing isn't set up". Never
 * throws for an expected failure — the caller renders the typed result.
 */
export async function readSharedResource(token: string): Promise<SharedResourceResult> {
  const client = getSocialClient();
  if (!client) {
    return { status: "unavailable", reason: "unconfigured" };
  }
  let data: unknown;
  let error: { message?: string } | null;
  try {
    ({ data, error } = await client.rpc("read_shared_resource", { p_token: token }));
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not load the shared resource.",
    };
  }
  if (error) {
    return {
      status: "error",
      message: error.message || "Could not load the shared resource.",
    };
  }
  if (!isRecord(data) || typeof data.title !== "string" || typeof data.resourceType !== "string") {
    return { status: "unavailable", reason: "not-found" };
  }

  const payload = parseShareSnapshot(data.payload);
  if (
    !payload ||
    !isShareResourceType(data.resourceType) ||
    payload.resourceType !== data.resourceType
  ) {
    return { status: "unavailable", reason: "not-found" };
  }

  return {
    status: "ready",
    resource: {
      title: data.title,
      resourceType: data.resourceType,
      payload,
    },
  };
}

export function isValidShareToken(token: string): boolean {
  return SHARE_TOKEN_PATTERN.test(token);
}
