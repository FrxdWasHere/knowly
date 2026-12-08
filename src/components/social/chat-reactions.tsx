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
import { useState } from "react";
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
    <div className="mt-1 flex flex-wrap gap-1" aria-label="Reactions">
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
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs leading-5 transition-colors",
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
  return (
    <div
      role="dialog"
      aria-label="React with an emoji"
      className="w-64 rounded-xl border border-border bg-card p-2 shadow-lg"
    >
      <div className="mb-2 flex gap-1" role="tablist" aria-label="Emoji picker tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "quick"}
          onClick={() => setTab("quick")}
          className={cn(
            "flex-1 rounded-md px-2 py-1 text-xs font-medium",
            tab === "quick" ? "bg-surface-2 text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Quick react
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "emoji"}
          onClick={() => setTab("emoji")}
          className={cn(
            "flex-1 rounded-md px-2 py-1 text-xs font-medium",
            tab === "emoji" ? "bg-surface-2 text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          All emoji
        </button>
      </div>
      {tab === "quick" ? (
        <div className="flex flex-wrap gap-1">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              aria-label={`React ${emoji}`}
              className="grid size-9 place-items-center rounded-lg text-xl transition-colors hover:bg-surface-2"
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : (
        <div className="grid max-h-44 grid-cols-8 gap-0.5 overflow-y-auto">
          {CUSTOM_EMOJI_GRID.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              aria-label={`React ${emoji}`}
              className="grid size-8 place-items-center rounded-md text-lg transition-colors hover:bg-surface-2"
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
