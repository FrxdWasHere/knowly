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
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { rovingIndex, useOverlayFocus } from "@/hooks/use-overlay-focus";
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
  const baseId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tablistRef = useRef<HTMLDivElement>(null);
  // Escape closes and focus returns to the composer button that
  // opened the picker (previously focus was stranded in a removed
  // subtree, i.e. dropped to <body>).
  const dialogRef = useOverlayFocus<HTMLDivElement>({ onClose });
  // GIF responses can land out of order (slow trending vs a fast
  // search, or two searches): only the latest request may write.
  const gifRequestRef = useRef(0);

  useEffect(() => {
    if (tab !== "gifs" || !isGifPickerConfigured()) return;
    let cancelled = false;
    const request = ++gifRequestRef.current;
    setGifsLoading(true);
    setGifsError(null);
    void trendingGifs().then((result) => {
      if (cancelled || gifRequestRef.current !== request) return;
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
    const request = ++gifRequestRef.current;
    setGifsLoading(true);
    setGifsError(null);
    void searchGifs(query).then((result) => {
      if (gifRequestRef.current !== request) return;
      setGifsLoading(false);
      if (result.ok) setGifs(result.data);
      else setGifsError(result.message);
    });
  };

  const TABS: Tab[] = ["stickers", "gifs", "emoji"];
  const onTablistKeyDown = (event: React.KeyboardEvent) => {
    const next = rovingIndex(event.key, TABS.indexOf(tab), TABS.length, "horizontal");
    if (next === null) return;
    event.preventDefault();
    setTab(TABS[next]);
    tablistRef.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next]?.focus({ preventScroll: true });
  };

  const tabButton = (id: Tab, label: string, icon: ReactNode) => (
    <button
      key={id}
      type="button"
      role="tab"
      id={`${baseId}-tab-${id}`}
      aria-controls={`${baseId}-panel-${id}`}
      aria-selected={tab === id}
      tabIndex={tab === id ? 0 : -1}
      onClick={() => setTab(id)}
      className={cn(
        "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-paper",
        tab === id
          ? "bg-surface text-foreground shadow-sheet"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label="Stickers, GIFs and emoji"
      tabIndex={-1}
      className="anim-pop max-h-[calc(100dvh-2rem)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[24px] border border-border bg-surface p-3 shadow-float outline-none"
    >
      <div
        ref={tablistRef}
        className="mb-3 flex gap-1 rounded-full border border-border bg-surface-2 p-1"
        role="tablist"
        aria-label="Picker tabs"
        onKeyDown={onTablistKeyDown}
      >
        {tabButton("stickers", "Stickers", <Sticker className="size-3.5" aria-hidden />)}
        {tabButton("gifs", "GIFs", <Image className="size-3.5" aria-hidden />)}
        {tabButton("emoji", "Emoji", <Smile className="size-3.5" aria-hidden />)}
      </div>

      {tab === "stickers" && (
        <div
          className="grid max-h-60 grid-cols-5 gap-1.5 overflow-y-auto"
          role="tabpanel"
          id={`${baseId}-panel-stickers`}
          aria-labelledby={`${baseId}-tab-stickers`}
        >
          {CHAT_STICKERS.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              onClick={() => onPickSticker(sticker.id)}
              title={sticker.label}
              aria-label={`Send sticker: ${sticker.label}`}
              className="press grid aspect-square min-h-11 place-items-center rounded-2xl text-3xl transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {sticker.emoji}
            </button>
          ))}
        </div>
      )}

      {tab === "gifs" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-gifs`}
          aria-labelledby={`${baseId}-tab-gifs`}
          aria-busy={gifsLoading || undefined}
        >
          {!isGifPickerConfigured() ? (
            <p className="panel-quiet px-4 py-3.5 text-sm leading-6 text-muted-foreground">
              GIFs need a Tenor API key. Add{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs">
                VITE_TENOR_API_KEY
              </code>{" "}
              to{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs">
                .env.local
              </code>{" "}
              and rebuild — get a free key at{" "}
              <span className="text-foreground">developers.google.com/tenor</span> (Google account,
              no card). Stickers and emoji work without it.
            </p>
          ) : (
            <>
              <div className="mb-3 flex gap-2">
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
                  className="min-h-11 min-w-0 flex-1 rounded-2xl border border-input bg-surface px-3.5 py-2.5 text-sm transition-paper focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
                />
                <button
                  type="button"
                  onClick={runSearch}
                  disabled={gifsLoading}
                  className="press min-h-11 shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sheet transition-paper hover:bg-primary-hover disabled:opacity-50"
                >
                  Search
                </button>
              </div>
              {gifsLoading ? (
                <p className="py-6 text-center text-sm text-muted-foreground" role="status">
                  Loading GIFs…
                </p>
              ) : gifsError ? (
                <p
                  className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3.5 text-sm leading-6 text-destructive"
                  role="alert"
                >
                  {gifsError}
                </p>
              ) : gifs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No GIFs found — try another search.
                </p>
              ) : (
                <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto">
                  {gifs.map((gif) => (
                    <button
                      key={gif.id}
                      type="button"
                      onClick={() => onPickGif(gif)}
                      aria-label={`Send GIF${gif.title ? `: ${gif.title}` : ""}`}
                      className="press overflow-hidden rounded-2xl transition-paper hover:opacity-85 focus-visible:outline-2 focus-visible:outline-primary"
                    >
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
        <div
          className="grid max-h-60 grid-cols-6 gap-1 overflow-y-auto"
          role="tabpanel"
          id={`${baseId}-panel-emoji`}
          aria-labelledby={`${baseId}-tab-emoji`}
        >
          {CUSTOM_EMOJI_GRID.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPickEmoji(emoji)}
              aria-label={`Insert emoji ${emoji}`}
              className="press grid size-11 place-items-center rounded-2xl text-xl transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onClose}
        className="mt-3 min-h-11 w-full rounded-full px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
      >
        Close
      </button>
    </div>
  );
}
