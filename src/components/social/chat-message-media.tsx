/**
 * Message media renderer (chat features, theme C — item 7).
 *
 * Renders a message's attachment inline, under its text body:
 * - image: a preview (click opens the full image in a new tab)
 * - video: a `<video>` player with native controls
 * - file: a card with name, size and a download link
 * - voice: `VoiceNotePlayer` (pause / scrub / 1.5x / 2x)
 * - sticker: the sticker glyph, large
 * - gif: the GIF, looping
 *
 * Text messages (or messages with no attachment) render nothing —
 * the row's body paragraph is the whole message. Presentational only;
 * renders with renderToStaticMarkup in tests.
 */
import { useEffect, useState } from "react";
import { Download, FileText } from "lucide-react";
import { findSticker, formatFileSize } from "@/lib/social/chat-express";
import type { ChatMessage } from "@/lib/social/types";
import { VoiceNotePlayer } from "./chat-voice-note";
import { isSafeHttpsUrl, isSafeVoiceUrl } from "@/lib/safe-url";
import {
  parseChatAttachmentMarker,
  resolveChatAttachmentUrl,
} from "@/lib/social/chat-attachments";

/**
 * Exchange a stored attachment value for a viewable URL. Private
 * markers resolve to a short-lived signed URL on view (refreshed
 * from cache shortly before expiry); legacy/external/demo values
 * pass through synchronously. Null while a marker is resolving or
 * when it cannot be resolved (not a member, demo, offline).
 */
function useResolvedAttachmentUrl(value: string | null): string | null {
  const isMarker = parseChatAttachmentMarker(value) !== null;
  const [resolved, setResolved] = useState<string | null>(isMarker ? null : value);
  useEffect(() => {
    if (!isMarker) {
      setResolved(value);
      return;
    }
    let cancelled = false;
    setResolved(null);
    void resolveChatAttachmentUrl(value).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [value, isMarker]);
  return resolved;
}

export function ChatMessageMedia({ message }: { message: ChatMessage }) {
  const kind = message.kind ?? "text";
  const stored = message.attachment_url ?? null;
  const meta = message.attachment_meta;
  const isMarker = parseChatAttachmentMarker(stored) !== null;
  const url = useResolvedAttachmentUrl(stored);

  if (kind === "text" || !stored) return null;
  // SEC-36: attachment URLs are other users' DB rows — https only
  // (voice also allows demo data:audio URLs). Private markers are
  // ours by construction and resolve to signed https URLs.
  if (!isMarker && kind !== "sticker" && kind !== "voice" && !isSafeHttpsUrl(stored)) return null;
  if (!isMarker && kind === "voice" && !isSafeVoiceUrl(stored)) return null;
  if (!url) {
    // Marker still resolving (or unresolvable): a quiet placeholder
    // in the same footprint, never a broken-image glyph.
    return (
      <div
        className="mt-1.5 flex max-w-md items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-muted-foreground"
        role="status"
      >
        <FileText className="size-5 shrink-0" aria-hidden />
        <span className="truncate">{meta?.name ?? "Attachment"}</span>
      </div>
    );
  }

  if (kind === "sticker") {
    const sticker = findSticker(url.replace("sticker://", ""));
    return (
      <div className="mt-1 text-6xl leading-none" role="img" aria-label={sticker ? `Sticker: ${sticker.label}` : "Sticker"}>
        {sticker ? sticker.emoji : "⭐"}
      </div>
    );
  }

  if (kind === "image") {
    return (
      <a href={url} target="_blank" rel="noreferrer noopener" aria-label="Open image full size" className="mt-1.5 block max-w-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          referrerPolicy="no-referrer"
          alt={meta?.name ?? "Shared image"}
          loading="lazy"
          className="max-h-80 w-auto max-w-full rounded-xl border border-border object-contain"
        />
      </a>
    );
  }

  if (kind === "video") {
    return (
      <video
        src={url}
        controls
        preload="metadata"
        playsInline
        aria-label={meta?.name ?? "Shared video"}
        className="mt-1.5 max-h-80 w-full max-w-md rounded-xl border border-border bg-black"
      />
    );
  }

  if (kind === "gif") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        referrerPolicy="no-referrer"
        alt={meta?.name ?? "Shared GIF"}
        loading="lazy"
        className="mt-1.5 max-h-80 w-auto max-w-full rounded-xl border border-border"
      />
    );
  }

  if (kind === "voice") {
    return (
      <div className="mt-1.5 max-w-md">
        <VoiceNotePlayer src={url} durationMs={meta?.duration_ms} />
        referrerPolicy="no-referrer"
      </div>
    );
  }

  // file (and any unknown kind with an attachment): a download card.
  return (
    <a
      href={url}
      download={meta?.name}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`Download ${meta?.name ?? "file"}`}
      className="mt-1.5 flex max-w-md items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 transition-colors hover:border-primary/50"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground" aria-hidden>
        <FileText className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{meta?.name ?? "File"}</span>
        <span className="block text-xs text-muted-foreground">
          {meta?.size_bytes !== undefined ? formatFileSize(meta.size_bytes) : "Unknown size"}
          {meta?.mime ? ` · ${meta.mime}` : ""}
        </span>
      </span>
      <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </a>
  );
}
