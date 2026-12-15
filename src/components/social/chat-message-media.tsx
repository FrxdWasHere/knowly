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
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText } from "lucide-react";
import { findSticker, formatFileSize } from "@/lib/social/chat-express";
import type { ChatMessage } from "@/lib/social/types";
import { VoiceNotePlayer } from "./chat-voice-note";
import { isSafeHttpsUrl, isSafeVoiceUrl } from "@/lib/safe-url";
import {
  parseChatAttachmentMarker,
  resolveChatAttachmentUrl,
  SIGNED_URL_TTL_SECONDS,
} from "@/lib/social/chat-attachments";

/**
 * Exchange a stored attachment value for a viewable URL. Private
 * markers resolve to a short-lived signed URL on view; legacy /
 * external / demo values pass through synchronously.
 *
 * A marker that fails to resolve (offline, transient error) is
 * retried when connectivity returns and via the placeholder's
 * retry button, so the attachment appears without leaving the
 * conversation. A resolved URL is refreshed shortly before its
 * signed expiry while the message stays mounted, so full-size and
 * download links never point at an expired signature.
 */
function useResolvedAttachmentUrl(value: string | null): {
  url: string | null;
  failed: boolean;
  retry: () => void;
} {
  const isMarker = parseChatAttachmentMarker(value) !== null;
  const [resolved, setResolved] = useState<string | null>(isMarker ? null : value);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const resolvedRef = useRef<string | null>(null);
  resolvedRef.current = resolved;

  useEffect(() => {
    if (!isMarker) {
      setResolved(value);
      setFailed(false);
      return;
    }
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const resolve = () => {
      // Re-resolve periodically: cache hits are free, and once the
      // cached signature enters its early-refresh margin the next
      // resolve mints a fresh one before expiry — however old the
      // cached URL was when we mounted. Scheduled regardless of
      // outcome so one failed refresh does not end the chain.
      refreshTimer = setTimeout(resolve, Math.min(4 * 60 * 1000, SIGNED_URL_TTL_SECONDS * 1000));
      void resolveChatAttachmentUrl(value).then((url) => {
        if (cancelled) return;
        if (url) {
          setResolved(url);
          setFailed(false);
        } else if (!resolvedRef.current) {
          setFailed(true);
        }
      });
    };
    if (attempt === 0) setResolved(null);
    setFailed(false);
    resolve();
    const onOnline = () => {
      if (!resolvedRef.current) resolve();
    };
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      window.removeEventListener("online", onOnline);
    };
  }, [value, isMarker, attempt]);

  return { url: resolved, failed, retry };
}

export function ChatMessageMedia({ message }: { message: ChatMessage }) {
  const kind = message.kind ?? "text";
  const stored = message.attachment_url ?? null;
  const meta = message.attachment_meta;
  const isMarker = parseChatAttachmentMarker(stored) !== null;
  const { url, failed, retry } = useResolvedAttachmentUrl(stored);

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
        className="mt-2 flex max-w-md items-center gap-3 rounded-[20px] border border-border bg-surface px-4 py-3 text-sm text-muted-foreground shadow-sheet"
        role="status"
      >
        <FileText className="size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{meta?.name ?? "Attachment"}</span>
        {failed && (
          <button
            type="button"
            onClick={retry}
            className="press min-h-11 shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (kind === "sticker") {
    const sticker = findSticker(url.replace("sticker://", ""));
    return (
      <div
        className="mt-2 text-6xl leading-none"
        role="img"
        aria-label={sticker ? `Sticker: ${sticker.label}` : "Sticker"}
      >
        {sticker ? sticker.emoji : "⭐"}
      </div>
    );
  }

  if (kind === "image") {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        aria-label="Open image full size"
        className="mt-2 block max-w-md rounded-[20px] focus-visible:outline-2 focus-visible:outline-primary"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          referrerPolicy="no-referrer"
          alt={meta?.name ?? "Shared image"}
          loading="lazy"
          className="max-h-80 w-auto max-w-full rounded-[20px] border border-border object-contain shadow-sheet"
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
        className="mt-2 max-h-80 w-full max-w-md rounded-[20px] border border-border bg-black shadow-sheet"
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
        className="mt-2 max-h-80 w-auto max-w-full rounded-[20px] border border-border shadow-sheet"
      />
    );
  }

  if (kind === "voice") {
    return (
      <div className="mt-2 max-w-md">
        <VoiceNotePlayer src={url} durationMs={meta?.duration_ms} />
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
      className="hover-lift mt-2 flex max-w-md items-center gap-3.5 rounded-[20px] border border-border bg-surface px-4 py-3.5 shadow-sheet transition-paper hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span className="icon-tile size-11 shrink-0 bg-primary/10 text-primary" aria-hidden>
        <FileText className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">
          {meta?.name ?? "File"}
        </span>
        <span className="block text-xs text-muted-foreground">
          {meta?.size_bytes !== undefined ? formatFileSize(meta.size_bytes) : "Unknown size"}
          {meta?.mime ? ` · ${meta.mime}` : ""}
        </span>
      </span>
      <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </a>
  );
}
