/**
 * Rich link preview card (chat features, theme C — item 19).
 *
 * A clean thumbnail card for a shared link: og:image on the left,
 * og:title + og:description + the link's domain on the right, the
 * whole card a link to the URL. The preview data comes from the
 * `link-preview` edge function via `fetchLinkPreview` in
 * `chat-express.ts` — client-side OG fetching is blocked by CORS, so
 * it is never attempted here.
 *
 * Presentational only; renders with renderToStaticMarkup in tests.
 * When there is no preview (still loading, fetch failed, or the edge
 * function is not deployed) the caller renders nothing and the message
 * shows its plain link — a missing preview never breaks the message.
 */
import { Link2 } from "lucide-react";
import type { LinkPreview } from "@/lib/social/chat-express";
import { isSafeHttpsUrl } from "@/lib/safe-url";

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** One preview card. Renders nothing when the preview has no usable content. */
export function ChatLinkPreview({ preview }: { preview: LinkPreview }) {
  // SEC-36: preview URLs are untrusted; https only.
  if (!isSafeHttpsUrl(preview.url)) return null;
  const imageUrl = isSafeHttpsUrl(preview.image_url) ? preview.image_url : undefined;
  const hasContent = preview.title || preview.description || imageUrl;
  if (!hasContent) return null;
  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`Open link: ${preview.title ?? preview.url}`}
      className="mt-1.5 flex max-w-md gap-3 overflow-hidden rounded-xl border border-border bg-surface text-left transition-colors hover:border-primary/50"
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          referrerPolicy="no-referrer"
          alt=""
          aria-hidden
          loading="lazy"
          className="h-24 w-24 shrink-0 object-cover sm:h-28 sm:w-28"
        />
      ) : (
        <span className="grid h-24 w-24 shrink-0 place-items-center bg-surface-2 text-muted-foreground sm:h-28 sm:w-28" aria-hidden>
          <Link2 className="size-6" />
        </span>
      )}
      <span className="min-w-0 flex-1 py-2 pr-3">
        <span className="block truncate text-xs font-medium text-muted-foreground">
          {preview.site_name ?? domainOf(preview.url)}
        </span>
        {preview.title && (
          <span className="mt-0.5 block text-sm font-semibold leading-5 text-foreground [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
            {preview.title}
          </span>
        )}
        {preview.description && (
          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
            {preview.description}
          </span>
        )}
      </span>
    </a>
  );
}

/** Loading skeleton while the edge function fetches the preview. */
export function ChatLinkPreviewSkeleton() {
  return (
    <div className="mt-1.5 flex h-24 max-w-md animate-pulse gap-3 overflow-hidden rounded-xl border border-border bg-surface sm:h-28" aria-label="Loading link preview">
      <div className="h-full w-24 shrink-0 bg-surface-2 sm:w-28" />
      <div className="flex-1 space-y-2 py-3 pr-3">
        <div className="h-3 w-1/3 rounded bg-surface-2" />
        <div className="h-3 w-4/5 rounded bg-surface-2" />
        <div className="h-3 w-3/5 rounded bg-surface-2" />
      </div>
    </div>
  );
}
