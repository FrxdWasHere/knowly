/**
 * Emoji reactions UI (chat features, theme C — item 18).
 *
 * `ChatReactionsRow` renders under a message: one pill per emoji with
 * its count, highlighted when I reacted with it; tapping toggles my
 * reaction. `ChatReactionPicker` is the small picker (quick-react row
 * + custom-emoji grid) that opens when a message is tapped for a
 * reaction.
 *
 * Presentational only — all data access lives in
 * `src/lib/social/chat-express.ts` (`toggleReaction`, `groupReactions`,
 * `subscribeToReactions`). Renders with renderToStaticMarkup in tests.
 */
import { useId, useRef, useState } from "react";
import { rovingIndex, useOverlayFocus } from "@/hooks/use-overlay-focus";
import { cn } from "@/lib/utils";
import { CUSTOM_EMOJI_GRID, REACTION_EMOJIS, groupReactions } from "@/lib/social/chat-express";
import type { ChatMessageReaction } from "@/lib/social/types";

/** The reaction pills under one message. Empty when there are no reactions. */
export function ChatReactionsRow({
  reactions,
  myId,
  onToggle,
  disabled = false,
  profileNames = new Map<string, string>(),
}: {
  reactions: ChatMessageReaction[];
  myId: string;
  /** Toggle my reaction with this emoji (route calls `toggleReaction`). */
  onToggle: (emoji: string) => void;
  disabled?: boolean;
  /** userId -> display name, for the "reacted by" tooltip. */
  profileNames?: Map<string, string>;
}) {
  const groups = groupReactions(reactions, myId);
  if (groups.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Reactions">
      {groups.map((group) => {
        const names = group.userIds
          .map((id) => (id === myId ? "You" : (profileNames.get(id) ?? "Someone")))
          .slice(0, 3);
        const extra = group.userIds.length - names.length;
        const title =
          extra > 0
            ? `${names.join(", ")} and ${extra} more reacted ${group.emoji}`
            : `${names.join(", ")} reacted ${group.emoji}`;
        return (
          <button
            key={group.emoji}
            type="button"
            onClick={() => onToggle(group.emoji)}
            disabled={disabled}
            title={title}
            aria-label={`${title} — tap to ${group.mine ? "remove your" : "add your"} reaction`}
            aria-pressed={group.mine}
            className={cn(
              "press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs leading-5 shadow-sheet transition-paper focus-visible:outline-2 focus-visible:outline-primary",
              group.mine
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border bg-surface text-muted-foreground hover:border-primary/50 hover:text-foreground",
            )}
          >
            <span aria-hidden>{group.emoji}</span>
            <span className="font-medium tabular-nums">{group.count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Small emoji picker: quick-react row on top, custom-emoji grid below. */
export function ChatReactionPicker({
  onPick,
  onClose,
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"quick" | "emoji">("quick");
  const baseId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tablistRef = useRef<HTMLDivElement>(null);
  const dialogRef = useOverlayFocus<HTMLDivElement>({ onClose });
  const TABS = ["quick", "emoji"] as const;
  const onTablistKeyDown = (event: React.KeyboardEvent) => {
    const next = rovingIndex(event.key, TABS.indexOf(tab), TABS.length, "horizontal");
    if (next === null) return;
    event.preventDefault();
    setTab(TABS[next]);
    tablistRef.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next]?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label="React with an emoji"
      tabIndex={-1}
      className="anim-pop max-h-[calc(100dvh-2rem)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[24px] border border-border bg-surface p-3 shadow-float outline-none"
    >
      <div
        ref={tablistRef}
        className="mb-3 flex gap-1 rounded-full border border-border bg-surface-2 p-1"
        role="tablist"
        aria-label="Emoji picker tabs"
        onKeyDown={onTablistKeyDown}
      >
        <button
          type="button"
          role="tab"
          id={`${baseId}-tab-quick`}
          aria-controls={`${baseId}-panel-quick`}
          aria-selected={tab === "quick"}
          tabIndex={tab === "quick" ? 0 : -1}
          onClick={() => setTab("quick")}
          className={cn(
            "min-h-11 flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-paper",
            tab === "quick"
              ? "bg-surface text-foreground shadow-sheet"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Quick react
        </button>
        <button
          type="button"
          role="tab"
          id={`${baseId}-tab-emoji`}
          aria-controls={`${baseId}-panel-emoji`}
          aria-selected={tab === "emoji"}
          tabIndex={tab === "emoji" ? 0 : -1}
          onClick={() => setTab("emoji")}
          className={cn(
            "min-h-11 flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-paper",
            tab === "emoji"
              ? "bg-surface text-foreground shadow-sheet"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          All emoji
        </button>
      </div>
      {tab === "quick" ? (
        <div
          className="flex flex-wrap gap-1.5"
          role="tabpanel"
          id={`${baseId}-panel-quick`}
          aria-labelledby={`${baseId}-tab-quick`}
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              aria-label={`React ${emoji}`}
              className="press grid size-11 place-items-center rounded-2xl text-xl transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : (
        <div
          className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto"
          role="tabpanel"
          id={`${baseId}-panel-emoji`}
          aria-labelledby={`${baseId}-tab-emoji`}
        >
          {CUSTOM_EMOJI_GRID.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              aria-label={`React ${emoji}`}
              className="press grid size-11 place-items-center rounded-2xl text-lg transition-paper hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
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
