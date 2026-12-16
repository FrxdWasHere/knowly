/**
 * Chat expression & media (chat features, theme C).
 *
 * Emoji reactions, media + file sharing, voice notes, rich link
 * previews, stickers, GIFs and custom emoji — everything that makes a
 * chat message more than plain text.
 *
 * AUDIT (verified 8 Dec 2026 by reading the code, before building):
 * - Chat is text-only today. `chat-view.tsx` says so in its header
 *   ("Text only: no voice/video channels, calls, screen share, gifts,
 *   emoji picker or attachments"). There are NO reactions, NO stickers
 *   / GIFs, NO link previews, NO voice notes and NO video/document
 *   sharing anywhere in the chat code.
 * - The image input in the route (`chat.tsx` ~line 1328,
 *   `accept="image/jpeg,image/png,image/webp,image/gif"`) is NOT a
 *   message attachment picker — it is the GROUP ICON picker (admins
 *   only), wired to `uploadGroupIcon` → the public `knowly-images`
 *   bucket at `group-icons/<thread-id>/<uuid>.<ext>`. No message
 *   image is ever sent today: the composer is a textarea + send
 *   button, and `handleSend` calls plain `sendMessage(threadId,
 *   draft)`. So "extend the image flow" here means BUILD the
 *   message-attachment flow, reusing the bucket pattern.
 * - The public bucket only allows uploads under `banners/<my-id>/`
 *   and `group-icons/<thread-id>/` (5.2.3 migration policies). Chat
 *   attachments originally reused it under a `chat-attachments/`
 *   prefix; since the 13 Dec 2026 bucket split they live in the
 *   PRIVATE `chat-attachments` bucket at
 *   `<thread-id>/<uploader-id>/<uuid>.<ext>`, messages store a
 *   `chat-attachment://` marker, and the renderer exchanges it for
 *   a short-lived signed URL (see chat-attachments.ts).
 * - `sendMessage` already accepts `{kind, attachmentUrl,
 *   attachmentMeta}` (coordinator foundation) and retries as plain
 *   text on an unmigrated database, so media sends degrade to text
 *   instead of failing. It still requires a non-empty body, so a
 *   media send carries a caption, or a default label ("📷 Photo",
 *   "🎥 Video", …) that renders as the caption under the media.
 *
 * Graceful degradation (contract): every function returns
 * `SocialResult<T>` and never throws. A missing `chat_message_reactions`
 * table or missing `kind`/`attachment_*` columns (unmigrated DB) is
 * caught and falls back to the old behaviour — reactions read as
 * empty, media sends fall back through `sendMessage`'s own retry.
 * Demo mode mirrors against the localStorage blob via
 * `readDemoSocial`/`updateDemoSocialData`; reactions work in the
 * demo, stickers/GIFs work in the demo (no upload involved), uploads
 * do NOT work in the demo (no Supabase session — a data-URL
 * workaround would bloat the blob past localStorage quota, the same
 * reason group icons are demo-blocked in `image-uploads.ts`), except
 * short voice notes (≤ 1 MB data URL).
 */
import { sendMessage } from "./chat";
import { isDemoSocialActive, readDemoSocial, updateDemoSocialData } from "./demo-social";
import { MAX_IMAGE_BYTES, reencodeImageFile } from "./image-uploads";
import { CHAT_ATTACHMENT_BUCKET, chatAttachmentMarker } from "./chat-attachments";
import {
  getSocialClient,
  isSocialConfigured,
  requireSocialUser,
  socialError,
  toSocialErrorCode,
  type SocialResult,
} from "./social-client";
import type {
  ChatMessage,
  ChatMessageAttachmentMeta,
  ChatMessageKind,
  ChatMessageReaction,
} from "./types";

/* ------------------------------------------------------------------ */
/* Limits                                                             */
/* ------------------------------------------------------------------ */

/** Images keep the existing 5 MB cap exactly — imported from image-uploads.ts (single source of truth). */
/** Video: generous enough for a phone clip, small enough for the bucket cap. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/** Documents / other files. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Voice notes: 10 MB covers ~5 minutes of Opus audio. */
export const MAX_VOICE_BYTES = 10 * 1024 * 1024;
/** A voice note stops itself at 5 minutes. */
export const MAX_VOICE_DURATION_MS = 5 * 60 * 1000;
/** Demo voice notes ride as data URLs in the blob — keep them tiny. */
export const MAX_DEMO_VOICE_BYTES = 1 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"]);

const ALLOWED_AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
]);

/** Extensions never accepted as a chat file (executables / scripts). */
const BLOCKED_FILE_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "com",
  "scr",
  "msi",
  "apk",
  "appimage",
  "deb",
  "dmg",
  "sh",
  "ps1",
  "js",
  "jar",
  "vbs",
  "php",
  "py",
  "rb",
  "pl",
  // SEC-09: web content must never be hosted on a storage origin
  // (phishing / stored-XSS primitive).
  "html",
  "htm",
  "xhtml",
  "xml",
  "svg",
  "hta",
  "mhtml",
]);

/** MIME types refused regardless of extension (SEC-09). */
const BLOCKED_FILE_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/javascript",
  "application/javascript",
]);

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                         */
/* ------------------------------------------------------------------ */

export type ChatFileValidation =
  | { ok: true; kind: Exclude<ChatMessageKind, "text" | "sticker" | "gif"> }
  | { ok: false; error: string };

function fileExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

/** Which media kind a file is, from its MIME type. Null = not a media file. */
export function classifyChatFile(file: { type: string }): "image" | "video" | "voice" | null {
  if (ALLOWED_IMAGE_TYPES.has(file.type)) return "image";
  if (ALLOWED_VIDEO_TYPES.has(file.type)) return "video";
  if (ALLOWED_AUDIO_TYPES.has(file.type)) return "voice";
  return null;
}

/**
 * Validate a file picked for sending. Images keep the 5 MB cap;
 * video 50 MB, other files 25 MB, audio 10 MB. Executables and
 * scripts are refused outright.
 */
export function validateChatFile(file: {
  name: string;
  type: string;
  size: number;
}): ChatFileValidation {
  if (file.size === 0) return { ok: false, error: "That file is empty." };
  const ext = fileExtension(file.name);
  if (BLOCKED_FILE_EXTENSIONS.has(ext) || BLOCKED_FILE_TYPES.has(file.type)) {
    return {
      ok: false,
      error: "That kind of file can't be sent — executables, scripts and web pages are blocked.",
    };
  }
  const kind = classifyChatFile(file);
  if (kind === "image" && file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: "That image is too big — 5 MB max." };
  }
  if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
    return { ok: false, error: "That video is too big — 50 MB max." };
  }
  if (kind === "voice" && file.size > MAX_VOICE_BYTES) {
    return { ok: false, error: "That audio file is too big — 10 MB max." };
  }
  if (!kind && file.size > MAX_FILE_BYTES) {
    return { ok: false, error: "That file is too big — 25 MB max." };
  }
  return { ok: true, kind: kind ?? "file" };
}

/** "1.5 MB", "842 KB", "12 B" — for file cards. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes % 1024 === 0 ? 0 : 1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 0:07, 1:05, 12:34 — voice-note lengths and player times. */
export function formatVoiceDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

const URL_PATTERN = /https?:\/\/[^\s<>"')\]]+/g;

/** Every http(s) URL in a message body, in order, deduped. */
export function extractUrls(text: string): string[] {
  const found = text.match(URL_PATTERN) ?? [];
  const seen = new Set<string>();
  const cleaned = found.map((url) =>
    // Trim trailing punctuation the regex swept up (".", ",", "!", "?", ")").
    url.replace(/[.,!?;:]+$/, ""),
  );
  return cleaned.filter((url) => {
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

/** The first URL in a message body, or null — the link-preview target. */
export function firstUrlInText(text: string): string | null {
  return extractUrls(text)[0] ?? null;
}

/** Default caption/body for a media send with no caption (sendMessage needs a body). */
export function mediaDefaultBody(kind: ChatMessageKind, meta?: ChatMessageAttachmentMeta): string {
  switch (kind) {
    case "image":
      return "📷 Photo";
    case "video":
      return "🎥 Video";
    case "voice":
      return `🎤 Voice note${meta?.duration_ms ? ` (${formatVoiceDuration(meta.duration_ms)})` : ""}`;
    case "file":
      return meta?.name ? `📎 ${meta.name}` : "📎 File";
    case "sticker":
      return meta?.name ? `Sticker: ${meta.name}` : "Sticker";
    case "gif":
      return "GIF";
    default:
      return "Attachment";
  }
}

/* ------------------------------------------------------------------ */
/* Reactions                                                          */
/* ------------------------------------------------------------------ */

/** The quick-react row: the eight emoji Discord/Messenger users reach for first. */
export const REACTION_EMOJIS = ["❤️", "😂", "👍", "🔥", "😮", "😢", "🎉", "👏"] as const;

/** Custom-emoji picker grid: user-picked unicode emoji, no service involved. */
export const CUSTOM_EMOJI_GRID: string[] = [
  "😀",
  "😁",
  "😂",
  "🤣",
  "😊",
  "😍",
  "😘",
  "😎",
  "🤔",
  "😮",
  "😲",
  "😢",
  "😭",
  "😡",
  "🤯",
  "🥳",
  "😴",
  "🤢",
  "🤮",
  "🥺",
  "😤",
  "🙃",
  "😉",
  "😋",
  "❤️",
  "🧡",
  "💛",
  "💚",
  "💙",
  "💜",
  "🖤",
  "🤍",
  "💯",
  "✨",
  "🔥",
  "💥",
  "🎉",
  "👏",
  "👍",
  "👎",
  "🙏",
  "💪",
  "👀",
  "🧠",
  "📚",
  "✏️",
  "🎓",
  "🏆",
];

export interface GroupedReaction {
  emoji: string;
  count: number;
  userIds: string[];
  /** I reacted with this emoji. */
  mine: boolean;
}

/** Group a message's reactions by emoji, most-used first. Pure. */
export function groupReactions(reactions: ChatMessageReaction[], myId: string): GroupedReaction[] {
  const byEmoji = new Map<string, GroupedReaction>();
  for (const reaction of reactions) {
    const group = byEmoji.get(reaction.emoji);
    if (group) {
      group.count += 1;
      group.userIds.push(reaction.user_id);
      if (reaction.user_id === myId) group.mine = true;
    } else {
      byEmoji.set(reaction.emoji, {
        emoji: reaction.emoji,
        count: 1,
        userIds: [reaction.user_id],
        mine: reaction.user_id === myId,
      });
    }
  }
  return [...byEmoji.values()].sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
}

/**
 * Optimistic toggle for the UI / demo: add my reaction if absent,
 * remove it if present. Pure — the server/demo mirror is the source
 * of truth and overwrites this on the next fetch.
 */
export function toggleReactionLocal(
  reactions: ChatMessageReaction[],
  messageId: string,
  userId: string,
  emoji: string,
): ChatMessageReaction[] {
  const at = reactions.findIndex(
    (r) => r.message_id === messageId && r.user_id === userId && r.emoji === emoji,
  );
  if (at !== -1) return reactions.filter((_, i) => i !== at);
  return [
    ...reactions,
    { message_id: messageId, user_id: userId, emoji, created_at: new Date().toISOString() },
  ];
}

function isMissingRelationError(error: { code?: string; message?: string }): boolean {
  if (error.code === "42P01" || error.code === "PGRST204") return true;
  return /relation .* does not exist/i.test(error.message ?? "");
}

const REACTIONS_MISSING_MESSAGE =
  "Reactions aren't set up yet — run the chat-features migration in Supabase first.";

/** All reactions on the given messages (empty list when ids is empty). */
export async function listReactions(
  messageIds: string[],
): Promise<SocialResult<ChatMessageReaction[]>> {
  if (messageIds.length === 0) return { ok: true, data: [] };
  if (await isDemoSocialActive()) return demoListReactions(messageIds);
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const result = await client
    .from("chat_message_reactions")
    .select("*")
    .in("message_id", messageIds)
    .order("created_at", { ascending: true });
  if (result.error) {
    if (isMissingRelationError(result.error)) return { ok: true, data: [] };
    return wrapQueryFallback(result);
  }
  return { ok: true, data: (result.data ?? []) as ChatMessageReaction[] };
}

function wrapQueryFallback(result: {
  error: { code?: string; status?: number; message?: string } | null;
}): SocialResult<never> {
  return socialError(
    toSocialErrorCode(result.error ?? {}),
    result.error?.message || "Supabase request failed.",
  );
}

/**
 * Toggle my reaction on a message: add it when absent, remove it when
 * present. Returns the message's reactions afterwards.
 */
export async function toggleReaction(
  messageId: string,
  emoji: string,
): Promise<SocialResult<ChatMessageReaction[]>> {
  const trimmed = emoji.trim();
  if (!trimmed || trimmed.length > 12) {
    return socialError("unknown", "Pick an emoji to react with.");
  }
  if (await isDemoSocialActive()) return demoToggleReaction(messageId, trimmed);
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const existing = await client
    .from("chat_message_reactions")
    .select("*")
    .eq("message_id", messageId)
    .eq("user_id", auth.userId)
    .eq("emoji", trimmed)
    .maybeSingle();
  if (existing.error && !isMissingRelationError(existing.error)) {
    return wrapQueryFallback(existing);
  }
  if (isMissingRelationError(existing.error ?? {})) {
    return socialError("unavailable", REACTIONS_MISSING_MESSAGE);
  }
  if (existing.data) {
    const removed = await client
      .from("chat_message_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("user_id", auth.userId)
      .eq("emoji", trimmed);
    if (removed.error) return wrapQueryFallback(removed);
  } else {
    const added = await client
      .from("chat_message_reactions")
      .insert({ message_id: messageId, user_id: auth.userId, emoji: trimmed });
    if (added.error) {
      if (isMissingRelationError(added.error)) {
        return socialError("unavailable", REACTIONS_MISSING_MESSAGE);
      }
      return wrapQueryFallback(added);
    }
  }
  return listReactions([messageId]);
}

/** Demo mirror: reactions for the given messages, from the blob. */
export function demoListReactions(messageIds: string[]): SocialResult<ChatMessageReaction[]> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const wanted = new Set(messageIds);
  return { ok: true, data: (data.reactions ?? []).filter((r) => wanted.has(r.message_id)) };
}

/** Demo mirror: toggle my reaction in the blob. Returns the message's reactions. */
export function demoToggleReaction(
  messageId: string,
  emoji: string,
): SocialResult<ChatMessageReaction[]> {
  const data = readDemoSocial();
  if (!data) return socialError("unavailable", "No demo data loaded.");
  const reactions = data.reactions ?? [];
  const next = toggleReactionLocal(reactions, messageId, data.me.id, emoji);
  updateDemoSocialData((d) => {
    d.reactions = next;
  });
  return { ok: true, data: next.filter((r) => r.message_id === messageId) };
}

export interface ReactionSubscriptionCallbacks {
  /** Ids of the messages currently on screen. */
  getCurrentMessageIds?: () => string[];
  /** Fresh reactions for those messages. */
  onReactionsChange?: (reactions: ChatMessageReaction[]) => void;
}

/**
 * Live reactions for one open thread. A channel per thread
 * (`chat-reactions:<threadId>`) carrying every change on
 * `chat_message_reactions` — the table has no thread column, so there
 * is no filter; RLS only delivers rows in threads I belong to, and
 * the callback refetches just the on-screen message ids. Same shape
 * as `subscribeToThread` in chat.ts. Demo: no-op (the demo has no
 * Realtime; the route re-reads the blob after each toggle).
 */
export function subscribeToReactions(
  threadId: string,
  callbacks: ReactionSubscriptionCallbacks,
): () => void {
  if (typeof window !== "undefined" && !isSocialConfigured()) return () => {};
  const client = getSocialClient();
  if (!client) return () => {};
  const channel = client.channel(`chat-reactions:${threadId}`);
  const refetch = async () => {
    const ids = callbacks.getCurrentMessageIds?.() ?? [];
    if (ids.length === 0) return;
    const reactions = await listReactions(ids);
    if (reactions.ok) callbacks.onReactionsChange?.(reactions.data);
  };
  channel
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "chat_message_reactions" },
      () => {
        void refetch();
      },
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") void refetch();
    });
  return () => {
    void client.removeChannel(channel);
  };
}

/* ------------------------------------------------------------------ */
/* Stickers (built-in local set — no external service)                */
/* ------------------------------------------------------------------ */

export interface ChatSticker {
  id: string;
  /** The sticker glyph — rendered large, no image fetch needed. */
  emoji: string;
  label: string;
}

/** The whole sticker pack: 24 local stickers, zero network, zero keys. */
export const CHAT_STICKERS: ChatSticker[] = [
  { id: "party", emoji: "🥳", label: "Party" },
  { id: "love", emoji: "😍", label: "In love" },
  { id: "laugh", emoji: "🤣", label: "Laughing" },
  { id: "cool", emoji: "😎", label: "Cool" },
  { id: "mind-blown", emoji: "🤯", label: "Mind blown" },
  { id: "pleading", emoji: "🥺", label: "Pleading" },
  { id: "sleepy", emoji: "😴", label: "Sleepy" },
  { id: "angry", emoji: "😡", label: "Angry" },
  { id: "heart", emoji: "❤️", label: "Heart" },
  { id: "fire", emoji: "🔥", label: "Fire" },
  { id: "star", emoji: "⭐", label: "Star" },
  { id: "trophy", emoji: "🏆", label: "Trophy" },
  { id: "books", emoji: "📚", label: "Books" },
  { id: "pencil", emoji: "✏️", label: "Pencil" },
  { id: "bulb", emoji: "💡", label: "Idea" },
  { id: "muscle", emoji: "💪", label: "Strong" },
  { id: "pray", emoji: "🙏", label: "Please" },
  { id: "clap", emoji: "👏", label: "Applause" },
  { id: "thumbs-up", emoji: "👍", label: "Thumbs up" },
  { id: "thumbs-down", emoji: "👎", label: "Thumbs down" },
  { id: "eyes", emoji: "👀", label: "Looking" },
  { id: "ghost", emoji: "👻", label: "Ghost" },
  { id: "rocket", emoji: "🚀", label: "Rocket" },
  { id: "sun", emoji: "🌞", label: "Sunny" },
];

export function findSticker(stickerId: string): ChatSticker | null {
  return CHAT_STICKERS.find((s) => s.id === stickerId) ?? null;
}

/** Send a sticker: kind='sticker', attachment_url `sticker://<id>`, body is the label. */
export async function sendChatSticker(
  threadId: string,
  stickerId: string,
): Promise<SocialResult<ChatMessage>> {
  const sticker = findSticker(stickerId);
  if (!sticker) return socialError("unknown", "That sticker doesn't exist.");
  return sendMessage(threadId, mediaDefaultBody("sticker", { name: sticker.label }), {
    kind: "sticker",
    attachmentUrl: `sticker://${sticker.id}`,
    attachmentMeta: { name: sticker.label, mime: "text/emoji" },
  });
}

/* ------------------------------------------------------------------ */
/* GIFs (Tenor picker — pluggable provider, key required)             */
/* ------------------------------------------------------------------ */

export interface GifResult {
  id: string;
  /** Full-size GIF URL (the message attachment). */
  url: string;
  /** Small preview for the picker grid. */
  previewUrl: string;
  width?: number;
  height?: number;
  title?: string;
}

function tenorApiKey(): string | null {
  try {
    const key = import.meta.env["VITE_TENOR_API_KEY"];
    return typeof key === "string" && key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

/** True when a Tenor key is configured — the picker shows the setup note otherwise. */
export function isGifPickerConfigured(): boolean {
  return tenorApiKey() !== null;
}

const TENOR_MISSING_KEY_MESSAGE =
  "GIFs need a Tenor API key — add VITE_TENOR_API_KEY to .env.local and rebuild. " +
  "Get a free key at https://developers.google.com/tenor/guides/quickstart (Google account, no card).";

async function tenorFetch(path: string): Promise<SocialResult<GifResult[]>> {
  // Demo invariant (audit item 12): the demo never connects to the
  // internet, so GIF search is off there even with a key configured.
  if (await isDemoSocialActive()) {
    return socialError(
      "unavailable",
      "GIFs are off in the demo — it never connects to the internet.",
    );
  }
  const key = tenorApiKey();
  if (!key) return socialError("unavailable", TENOR_MISSING_KEY_MESSAGE);
  let response: Response;
  try {
    response = await fetch(
      `https://tenor.googleapis.com/v2${path}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}&limit=12&media_filter=gif,tinygif`,
    );
  } catch {
    return socialError("network", "Couldn't reach Tenor — check your connection.");
  }
  if (!response.ok) {
    return socialError("unknown", `Tenor returned ${response.status} — the API key may be wrong.`);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return socialError("unknown", "Tenor sent a reply we couldn't read.");
  }
  const results = (json as { results?: unknown[] }).results ?? [];
  const gifs: GifResult[] = [];
  for (const item of results) {
    const row = item as {
      id?: unknown;
      title?: unknown;
      media_formats?: { gif?: { url?: unknown; dims?: unknown }; tinygif?: { url?: unknown } };
    };
    const gifUrl = row.media_formats?.gif?.url;
    if (typeof row.id !== "string" || typeof gifUrl !== "string") continue;
    const dims = row.media_formats?.gif?.dims;
    const preview = row.media_formats?.tinygif?.url;
    gifs.push({
      id: row.id,
      url: gifUrl,
      previewUrl: typeof preview === "string" ? preview : gifUrl,
      width: Array.isArray(dims) && typeof dims[0] === "number" ? dims[0] : undefined,
      height: Array.isArray(dims) && typeof dims[1] === "number" ? dims[1] : undefined,
      title: typeof row.title === "string" ? row.title : undefined,
    });
  }
  return { ok: true, data: gifs };
}

/** Tenor trending GIFs for the picker home tab. */
export async function trendingGifs(): Promise<SocialResult<GifResult[]>> {
  return tenorFetch("/featured");
}

/** Tenor search for the picker's search box. */
export async function searchGifs(query: string): Promise<SocialResult<GifResult[]>> {
  const q = query.trim();
  if (!q) return trendingGifs();
  return tenorFetch(`/search?q=${encodeURIComponent(q)}`);
}

/** Send a GIF: kind='gif', attachment_url is the Tenor GIF URL. */
export async function sendChatGif(
  threadId: string,
  gif: GifResult,
): Promise<SocialResult<ChatMessage>> {
  if (!gif.url.startsWith("https://")) {
    return socialError("unknown", "That GIF link doesn't look right.");
  }
  return sendMessage(threadId, mediaDefaultBody("gif"), {
    kind: "gif",
    attachmentUrl: gif.url,
    attachmentMeta: {
      name: gif.title ?? "GIF",
      mime: "image/gif",
      width: gif.width,
      height: gif.height,
    },
  });
}

/* ------------------------------------------------------------------ */
/* Media + file uploads                                               */
/* ------------------------------------------------------------------ */

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function storageExtension(file: { name: string; type: string }): string {
  // SEC-34: media extensions come from the validated MIME type. Plain
  // files keep a sanitized filename extension (blocked types were
  // already refused by validateChatFile) so downloads open correctly.
  const byType: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-m4v": "m4v",
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
  };
  if (byType[file.type]) return byType[file.type];
  const fromName = fileExtension(file.name);
  if (/^[a-z0-9]{2,5}$/.test(fromName) && !BLOCKED_FILE_EXTENSIONS.has(fromName)) {
    return fromName;
  }
  return "bin";
}

/**
 * Image dimensions for the attachment meta (so the renderer can
 * reserve the right aspect ratio). Browser-only; null in Node and
 * when the file cannot be decoded. Never throws.
 */
export async function getImageDimensions(
  file: File,
): Promise<{ width: number; height: number } | null> {
  if (typeof window === "undefined" || typeof createImageBitmap === "undefined") return null;
  try {
    const bitmap = await createImageBitmap(file);
    const dims = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dims;
  } catch {
    return null;
  }
}

async function uploadToChatBucket(
  file: File | Blob,
  path: string,
  contentType: string,
): Promise<SocialResult<string>> {
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const client = getSocialClient();
  if (!client) return socialError("unavailable", "Social features need Supabase configured.");
  const uploaded = await client.storage
    .from(CHAT_ATTACHMENT_BUCKET)
    .upload(path, file, { contentType, upsert: false });
  if (uploaded.error) {
    const message = uploaded.error.message || "";
    if (/bucket not found/i.test(message) || /not found/i.test(message)) {
      return socialError(
        "unavailable",
        "Chat uploads are not set up yet — run the pending migrations in Supabase first.",
      );
    }
    if (/row-level security|policy/i.test(message)) {
      return socialError("forbidden", "You cannot upload to that chat.");
    }
    return socialError("unknown", uploaded.error.message || "Could not upload the file.");
  }
  // Private bucket: the message stores a marker, never a URL. The
  // renderer exchanges it for a signed URL when viewed.
  return { ok: true, data: chatAttachmentMarker(path) };
}

/**
 * Upload a picked file for a thread. Images keep the 5 MB cap; video
 * 50 MB, other files 25 MB. Path is fixed by the caller, never by user
 * input: `<thread-id>/<uploader-id>/<uuid>.<ext>` in the private
 * `chat-attachments` bucket; the returned marker is what the message
 * stores.
 *
 * Demo: uploads need a Supabase session, so they are unavailable in
 * the demo — the UI says so instead of faking it.
 */
export async function uploadChatAttachment(
  file: File,
  threadId: string,
): Promise<SocialResult<{ url: string; kind: ChatMessageKind; meta: ChatMessageAttachmentMeta }>> {
  const valid = validateChatFile(file);
  if (!valid.ok) return socialError("unknown", valid.error);
  if (await isDemoSocialActive()) {
    return socialError(
      "unavailable",
      "File uploads aren't available in the demo — sign in to send files.",
    );
  }
  const dims = valid.kind === "image" ? await getImageDimensions(file) : null;
  // SEC-33: still images are re-encoded (EXIF/GPS stripped). SEC-09:
  // plain files are stored as application/octet-stream so storage
  // serves them as downloads, never as rendered web content;
  // the original MIME stays in attachment meta for display.
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const clean = valid.kind === "image" ? await reencodeImageFile(file) : file;
  const path = `${threadId}/${auth.userId}/${randomId()}.${storageExtension(clean)}`;
  const uploaded = await uploadToChatBucket(
    clean,
    path,
    valid.kind === "file" ? "application/octet-stream" : clean.type,
  );
  if (!uploaded.ok) return uploaded;
  return {
    ok: true,
    data: {
      url: uploaded.data,
      kind: valid.kind,
      meta: {
        name: file.name,
        size_bytes: clean.size,
        mime: file.type,
        ...(dims ? { width: dims.width, height: dims.height } : {}),
      },
    },
  };
}

/** Upload a file and send it as a message in one call. Caption or the default label is the body. */
export async function sendChatMedia(
  threadId: string,
  file: File,
  caption?: string,
): Promise<SocialResult<ChatMessage>> {
  const uploaded = await uploadChatAttachment(file, threadId);
  if (!uploaded.ok) return uploaded;
  const body = caption?.trim()
    ? caption.trim()
    : mediaDefaultBody(uploaded.data.kind, uploaded.data.meta);
  return sendMessage(threadId, body, {
    kind: uploaded.data.kind,
    attachmentUrl: uploaded.data.url,
    attachmentMeta: uploaded.data.meta,
  });
}

/* ------------------------------------------------------------------ */
/* Voice notes                                                        */
/* ------------------------------------------------------------------ */

/**
 * Upload a recorded voice note. Signed-in: the Opus/WebM blob goes to
 * `<thread-id>/<uploader-id>/voice-<uuid>.webm` in the private
 * `chat-attachments` bucket. Demo: the blob rides as a data URL in the
 * message (≤ 1 MB — about 30 seconds at Opus bitrates); longer demo
 * notes are refused with a clear message rather than blowing the
 * localStorage quota.
 */
export async function uploadVoiceNote(
  blob: Blob,
  threadId: string,
  durationMs: number,
): Promise<SocialResult<{ url: string; meta: ChatMessageAttachmentMeta }>> {
  if (blob.size === 0) return socialError("unknown", "That recording is empty.");
  if (blob.size > MAX_VOICE_BYTES) {
    return socialError("unknown", "That voice note is too big — 10 MB max.");
  }
  const meta: ChatMessageAttachmentMeta = {
    name: `Voice note (${formatVoiceDuration(durationMs)})`,
    size_bytes: blob.size,
    mime: blob.type || "audio/webm",
    duration_ms: Math.round(durationMs),
  };
  if (await isDemoSocialActive()) {
    if (blob.size > MAX_DEMO_VOICE_BYTES) {
      return socialError(
        "unavailable",
        "That voice note is too long for the demo — keep it under ~30 seconds, or sign in.",
      );
    }
    const url = await blobToDataUrl(blob);
    if (!url) return socialError("unknown", "Couldn't read the recording.");
    return { ok: true, data: { url, meta } };
  }
  const auth = await requireSocialUser();
  if (!auth.ok) return auth;
  const path = `${threadId}/${auth.userId}/voice-${randomId()}.webm`;
  // Strip codec parameters ("audio/webm;codecs=opus") so the stored
  // content type matches the bucket's allowed-MIME list exactly.
  const contentType = (blob.type || "audio/webm").split(";")[0].trim();
  const uploaded = await uploadToChatBucket(blob, path, contentType);
  if (!uploaded.ok) return uploaded;
  return { ok: true, data: { url: uploaded.data, meta } };
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

/** Send a recorded voice note: kind='voice', meta carries `duration_ms`. */
export async function sendVoiceNote(
  threadId: string,
  blob: Blob,
  durationMs: number,
): Promise<SocialResult<ChatMessage>> {
  const uploaded = await uploadVoiceNote(blob, threadId, durationMs);
  if (!uploaded.ok) return uploaded;
  return sendMessage(threadId, mediaDefaultBody("voice", uploaded.data.meta), {
    kind: "voice",
    attachmentUrl: uploaded.data.url,
    attachmentMeta: uploaded.data.meta,
  });
}

/* ------------------------------------------------------------------ */
/* Link previews (edge function client + shared OG parser)            */
/* ------------------------------------------------------------------ */

export interface LinkPreview {
  url: string;
  title?: string;
  description?: string;
  image_url?: string;
  site_name?: string;
}

/**
 * Parse Open Graph / Twitter Card tags out of a page's HTML. Pure,
 * so it is unit-tested here; the `link-preview` edge function carries
 * its own copy (edge functions cannot import repo source). Title
 * falls back to `<title>`, description to `meta[name=description]`,
 * image to `og:image` then `twitter:image`; relative image URLs are
 * resolved against the page URL.
 */
export function parseOpenGraph(html: string, pageUrl: string): LinkPreview {
  const preview: LinkPreview = { url: pageUrl };
  const meta = (property: string): string | null => {
    const patterns = [
      new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, "i"),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) return decodeHtmlEntities(match[1].trim());
    }
    return null;
  };
  const namedMeta = (name: string): string | null => {
    const match = html.match(
      new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"),
    );
    return match?.[1] ? decodeHtmlEntities(match[1].trim()) : null;
  };
  // Twitter cards use name=, Open Graph uses property= — check both.
  const title = meta("og:title") ?? namedMeta("twitter:title");
  const description =
    meta("og:description") ?? namedMeta("twitter:description") ?? namedMeta("description");
  const image = meta("og:image") ?? namedMeta("twitter:image");
  const siteName = meta("og:site_name");
  const docTitle = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (title) preview.title = title;
  else if (docTitle) preview.title = decodeHtmlEntities(docTitle.trim());
  if (description) preview.description = description;
  if (image) {
    try {
      preview.image_url = new URL(image, pageUrl).toString();
    } catch {
      preview.image_url = image;
    }
  }
  if (siteName) preview.site_name = siteName;
  return preview;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : "";
    });
}

/**
 * Fetch a link preview through the `link-preview` edge function.
 * Client-side OG fetching is blocked by CORS, so the function fetches
 * server-side. The function must be deployed (see the deploy steps in
 * the agent report) — until then this returns "unavailable" and the
 * UI shows the plain link instead of a card. Demo: no backend, so no
 * previews.
 */
export async function fetchLinkPreview(url: string): Promise<SocialResult<LinkPreview>> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return socialError("unknown", "That doesn't look like a link.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return socialError("unknown", "Only http(s) links get previews.");
  }
  if (await isDemoSocialActive()) {
    return socialError("unavailable", "Link previews aren't available in the demo.");
  }
  if (!isSocialConfigured()) {
    return socialError("unavailable", "Social features need Supabase configured.");
  }
  let baseUrl: string;
  let anonKey: string;
  try {
    baseUrl = import.meta.env["VITE_SUPABASE_URL"];
    anonKey = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  } catch {
    return socialError("unavailable", "Social features need Supabase configured.");
  }
  if (!baseUrl || !anonKey) {
    return socialError("unavailable", "Social features need Supabase configured.");
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/functions/v1/link-preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({ url }),
    });
  } catch {
    return socialError("network", "Couldn't reach the link-preview service.");
  }
  if (response.status === 404) {
    return socialError(
      "unavailable",
      "Link previews aren't deployed yet — deploy the link-preview edge function first.",
    );
  }
  if (!response.ok) {
    return socialError("unknown", `Link preview failed (${response.status}).`);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return socialError("unknown", "The preview service sent a reply we couldn't read.");
  }
  const row = json as Partial<LinkPreview>;
  if (typeof row.url !== "string") {
    return socialError("unknown", "The preview service sent a reply we couldn't read.");
  }
  return {
    ok: true,
    data: {
      url: row.url,
      title: typeof row.title === "string" ? row.title : undefined,
      description: typeof row.description === "string" ? row.description : undefined,
      image_url: typeof row.image_url === "string" ? row.image_url : undefined,
      site_name: typeof row.site_name === "string" ? row.site_name : undefined,
    },
  };
}
