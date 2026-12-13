/**
 * Stickers, GIFs & custom emoji picker (chat features, theme C — item 20).
 *
 * Three tabs:
 * - Stickers: the built-in local set (`CHAT_STICKERS`) — no external
 *   service, no key, works offline and in the demo.
 * - GIFs: Tenor search + trending, through `searchGifs` /
 *   `trendingGifs` in `chat-express.ts`. Tenor needs an API key: when
 *   `VITE_TENOR_API_KEY` is not set the tab shows exactly what to add
 *   instead of a broken grid — see the agent report for the steps.
 * - Emoji: the custom-emoji grid — a user-picked unicode emoji, which
 *   the route inserts into the composer text (or uses as a reaction).
 *
 * Presentational + local fetch state only; sending is the route's job
 * (`sendChatSticker` / `sendChatGif`).
 */
import { useEffect, useState, type ReactNode } from "react";
import { Image, Smile, Sticker } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CHAT_STICKERS,
  CUSTOM_EMOJI_GRID,
  isGifPickerConfigured,
  searchGifs,
  trendingGifs,
  type GifResult,
} from "@/lib/social/chat-express";

type Tab = "stickers" | "gifs" | "emoji";

export function StickerGifPicker({
  onPickSticker,
  onPickGif,
  onPickEmoji,
  onClose,
}: {
  onPickSticker: (stickerId: string) => void;
  onPickGif: (gif: GifResult) => void;
  /** Insert this emoji into the composer text. */
  onPickEmoji: (emoji: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("stickers");
  const [query, setQuery] = useState("");
  const [gifs, setGifs] = useState<GifResult[]>([]);
  const [gifsLoading, setGifsLoading] = useState(false);
  const [gifsError, setGifsError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "gifs" || !isGifPickerConfigured()) return;
    let cancelled = false;
    setGifsLoading(true);
    setGifsError(null);
    void trendingGifs().then((result) => {
      if (cancelled) return;
      setGifsLoading(false);
      if (result.ok) setGifs(result.data);
      else setGifsError(result.message);
    });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const runSearch = () => {
    if (!isGifPickerConfigured()) return;
    setGifsLoading(true);
    setGifsError(null);
    void searchGifs(query).then((result) => {
      setGifsLoading(false);
      if (result.ok) setGifs(result.data);
      else setGifsError(result.message);
    });
  };

  const tabButton = (id: Tab, label: string, icon: ReactNode) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium",
        tab === id ? "bg-surface-2 text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-label="Stickers, GIFs and emoji"
      className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-2 shadow-lg"
    >
      <div className="mb-2 flex gap-1" role="tablist" aria-label="Picker tabs">
        {tabButton("stickers", "Stickers", <Sticker className="size-3.5" aria-hidden />)}
        {tabButton("gifs", "GIFs", <Image className="size-3.5" aria-hidden />)}
        {tabButton("emoji", "Emoji", <Smile className="size-3.5" aria-hidden />)}
      </div>

      {tab === "stickers" && (
        <div className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto" role="tabpanel" aria-label="Stickers">
          {CHAT_STICKERS.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              onClick={() => onPickSticker(sticker.id)}
              title={sticker.label}
              aria-label={`Send sticker: ${sticker.label}`}
              className="grid aspect-square place-items-center rounded-lg text-3xl transition-colors hover:bg-surface-2"
            >
              {sticker.emoji}
            </button>
          ))}
        </div>
      )}

      {tab === "gifs" && (
        <div role="tabpanel" aria-label="GIFs">
          {!isGifPickerConfigured() ? (
            <p className="rounded-lg bg-surface-2/60 px-3 py-3 text-sm leading-6 text-muted-foreground">
              GIFs need a Tenor API key. Add <code className="rounded bg-surface px-1 py-0.5 text-xs">VITE_TENOR_API_KEY</code> to{" "}
              <code className="rounded bg-surface px-1 py-0.5 text-xs">.env.local</code> and rebuild — get a free key at{" "}
              <span className="text-foreground">developers.google.com/tenor</span> (Google account, no card). Stickers and emoji work without it.
            </p>
          ) : (
            <>
              <div className="mb-2 flex gap-1">
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      runSearch();
                    }
                  }}
                  placeholder="Search GIFs…"
                  aria-label="Search GIFs"
                  className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  onClick={runSearch}
                  disabled={gifsLoading}
                  className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  Search
                </button>
              </div>
              {gifsLoading ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Loading GIFs…</p>
              ) : gifsError ? (
                <p className="rounded-lg bg-destructive/5 px-3 py-3 text-sm text-destructive" role="alert">
                  {gifsError}
                </p>
              ) : gifs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No GIFs found — try another search.</p>
              ) : (
                <div className="grid max-h-56 grid-cols-3 gap-1 overflow-y-auto">
                  {gifs.map((gif) => (
                    <button
                      key={gif.id}
                      type="button"
                      onClick={() => onPickGif(gif)}
                      aria-label={`Send GIF${gif.title ? `: ${gif.title}` : ""}`}
                      className="overflow-hidden rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={gif.previewUrl}
                        referrerPolicy="no-referrer"
                        alt={gif.title ?? "GIF"}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "emoji" && (
        <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto" role="tabpanel" aria-label="Emoji">
          {CUSTOM_EMOJI_GRID.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPickEmoji(emoji)}
              aria-label={`Insert emoji ${emoji}`}
              className="grid size-9 place-items-center rounded-md text-xl transition-colors hover:bg-surface-2"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onClose}
        className="mt-2 w-full rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground"
      >
        Close
      </button>
    </div>
  );
}
