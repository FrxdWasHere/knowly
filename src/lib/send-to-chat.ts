/**
 * Send any shared resource to a DM or group chat ("send to chat").
 *
 * The caller picks the thread (see `SendToChatDialog`); this module
 * resolves the share URL, composes the message body, and sends it
 * through the existing text-only `sendMessage` — it never creates the
 * thread itself.
 *
 * Real path: reuse the resource's existing share link when one exists,
 * otherwise create an "anyone with the link" link (`saveShareLink`)
 * and send its URL. Share links need Supabase + a signed-in user, so
 * without an owner id (and without a caller-supplied URL) this reports
 * `unavailable` with a ShareButton-style message instead of failing
 * cryptically.
 *
 * Demo path: demo-social has no user and no Supabase, so no share
 * link is created. The resource is stored in the demo blob instead
 * (`demoSaveShare`) and the body carries a machine-readable marker
 * line `knowly-share:demo:<id>` that the chat renderer turns into an
 * Open card. The share lives in the blob, so it survives reloads and
 * never depends on developer mode.
 *
 * Bodies are capped at 2000 chars (the `sendMessage` limit). The
 * prefix is truncated first, then the title — the URL / marker line
 * is NEVER truncated, or the card would point nowhere.
 */
import { loadShareLink, saveShareLink } from "@/lib/share-links";
import { createId } from "@/lib/id";
import { buildShareUrl } from "@/lib/share-url";
import type { ShareResourceType, ShareSnapshot } from "@/lib/share-content";
import { sendMessage } from "@/lib/social/chat";
import { demoSaveShare, isDemoSocialActive } from "@/lib/social/demo-social";
import { socialError, type SocialResult } from "@/lib/social/social-client";
import type { ChatMessage } from "@/lib/social/types";

/** The `sendMessage` body limit — a share message must fit inside it. */
export const SEND_TO_CHAT_MAX_BODY = 2000;

/** Marker line a demo share message carries (last line of the body). */
export const DEMO_SHARE_MARKER_PREFIX = "knowly-share:demo:";

/** `knowly-share:demo:<id>` anywhere in a body; group 1 is the id. */
export const DEMO_SHARE_MARKER_PATTERN = /knowly-share:demo:([A-Za-z0-9_-]+)/;

/** A `/share/<token-or-slug>` URL; group 1 is the identifier. */
export const SHARE_URL_PATTERN = /https?:\/\/[^\s]+\/share\/([A-Za-z0-9_-]+)/;

export interface SendContentToChatInput {
  resourceType: ShareResourceType;
  resourceId: string;
  title: string;
  payload: ShareSnapshot;
  threadId: string;
  /** Signed-in owner's id. Required for the real path unless `shareUrl` is given. */
  ownerId?: string;
  /** Skip link resolution entirely and send this URL (or marker) as-is. */
  shareUrl?: string;
  /** Optional first line, e.g. a quiz score — truncated before anything else. */
  messagePrefix?: string;
}

export interface FoundShareLink {
  url: string;
  token: string;
}

/** The demo-share id a body references, or null when it references none. */
export function extractDemoShareId(body: string): string | null {
  return body.match(DEMO_SHARE_MARKER_PATTERN)?.[1] ?? null;
}

/** The first `/share/<identifier>` URL in a body, or null. */
export function findShareLink(body: string): FoundShareLink | null {
  const match = body.match(SHARE_URL_PATTERN);
  if (!match) return null;
  return { url: match[0], token: match[1] };
}

export interface ShareMessageParts {
  /** Body with the share-URL / demo-marker lines removed (may be ""). */
  text: string;
  shareLink: FoundShareLink | null;
  demoShareId: string | null;
}

/**
 * Split a chat body into its readable text and its share reference.
 * The URL / marker line is dropped (a bare URL inside a line is cut
 * out of that line); everything else is kept verbatim, so @mentions
 * and the title/prefix lines still render.
 */
export function splitShareMessage(body: string): ShareMessageParts {
  const demoShareId = extractDemoShareId(body);
  const shareLink = findShareLink(body);
  const lines = body.split("\n").map((line) => {
    let kept = line;
    if (demoShareId) kept = kept.replace(DEMO_SHARE_MARKER_PATTERN, "").trim();
    if (shareLink) kept = kept.replace(shareLink.url, "").trim();
    return kept;
  });
  return {
    text: lines.filter((line) => line.length > 0).join("\n"),
    shareLink,
    demoShareId,
  };
}

/**
 * Compose the message body: `[prefix\n]title\nurl-or-marker`, at most
 * 2000 chars. The prefix is shortened first (with an ellipsis when
 * anything is cut), then the title; the last line is never touched.
 */
export function composeShareMessageBody(input: {
  title: string;
  shareUrl: string;
  messagePrefix?: string;
}): string {
  const lastLine = input.shareUrl.trim();
  let title = input.title.trim();
  let prefix = (input.messagePrefix ?? "").trim();

  const join = (prefixLine: string, titleLine: string) =>
    [prefixLine, titleLine, lastLine].filter((line) => line.length > 0).join("\n");

  // The title + last line must fit on their own: shrink the title.
  if (join("", title).length > SEND_TO_CHAT_MAX_BODY) {
    const allowed = SEND_TO_CHAT_MAX_BODY - lastLine.length - 1;
    title = allowed > 1 ? `${title.slice(0, allowed - 1).trimEnd()}…` : "";
  }

  // Then fit the prefix around them, or drop it entirely.
  if (prefix && join(prefix, title).length > SEND_TO_CHAT_MAX_BODY) {
    const allowed = SEND_TO_CHAT_MAX_BODY - join("", title).length - 1;
    prefix = allowed > 1 ? `${prefix.slice(0, allowed - 1).trimEnd()}…` : "";
  }

  return join(prefix, title);
}

/** Message shown when no share link can be made (mirrors ShareButton's wording). */
export const SEND_TO_CHAT_UNAVAILABLE_MESSAGE =
  "Sharing to chat needs a share link, which requires a Supabase-backed Knowly account. Sign in to send this to chat.";

/**
 * Resolve the share URL for a resource and send it to a thread.
 *
 * Order: caller-supplied URL wins; in demo mode the resource is stored
 * in the demo blob and the body carries a `knowly-share:demo:<id>`
 * marker; otherwise reuse the existing share link or create an
 * "anyone with the link" one, then send `[prefix\n]title\nurl`.
 */
export async function sendContentToChat(
  input: SendContentToChatInput,
): Promise<SocialResult<ChatMessage>> {
  const suppliedUrl = input.shareUrl?.trim() ?? "";
  if (suppliedUrl) {
    return sendMessage(
      input.threadId,
      composeShareMessageBody({
        title: input.title,
        shareUrl: suppliedUrl,
        messagePrefix: input.messagePrefix,
      }),
    );
  }

  if (await isDemoSocialActive()) {
    const id = demoSaveShare({
      title: input.title,
      resourceType: input.resourceType,
      payload: input.payload,
    });
    if (!id) {
      return socialError(
        "unavailable",
        "The demo profile isn't loaded, so this can't be shared to chat.",
      );
    }
    return sendMessage(
      input.threadId,
      composeShareMessageBody({
        title: input.title,
        shareUrl: `${DEMO_SHARE_MARKER_PREFIX}${id}`,
        messagePrefix: input.messagePrefix,
      }),
    );
  }

  if (!input.ownerId) {
    return socialError("unavailable", SEND_TO_CHAT_UNAVAILABLE_MESSAGE);
  }

  let url: string;
  try {
    const existing = await loadShareLink(input.ownerId, input.resourceType, input.resourceId);
    // SEC-13: reuse the owner's link only when it is already
    // anyone-with-the-link. A restricted link would not open for most
    // thread members, and overwriting it would silently downgrade it —
    // so restricted (or missing) links get a scoped snapshot row that
    // leaves the owner's share settings untouched.
    const identifier =
      existing && existing.visibility === "anyone"
        ? (existing.customSlug ?? existing.token)
        : (
            await saveShareLink({
              ownerId: input.ownerId,
              resourceType: input.resourceType,
              resourceId: existing
                ? `chat:${input.resourceId}:${createId("chat-share")}`
                : input.resourceId,
              title: input.title,
              payload: input.payload,
              visibility: "anyone",
              allowedEmails: [],
            })
          ).token;
    url = buildShareUrl(identifier);
  } catch (error) {
    console.error("[Send to chat] Could not create a share link:", error);
    return socialError(
      "unknown",
      error instanceof Error ? error.message : "Could not create a share link for this resource.",
    );
  }
  if (!url) {
    return socialError("unavailable", SEND_TO_CHAT_UNAVAILABLE_MESSAGE);
  }

  return sendMessage(
    input.threadId,
    composeShareMessageBody({
      title: input.title,
      shareUrl: url,
      messagePrefix: input.messagePrefix,
    }),
  );
}
