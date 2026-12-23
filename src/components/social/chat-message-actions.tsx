/**
 * Per-message actions menu + inline editor (chat features, theme B).
 *
 * The menu replaces the single "Delete" button `ChatMessageRow`
 * renders for own messages (see the integration spec in the wave
 * report): one "•••" trigger per row, opening Reply / Forward /
 * Pin / Edit / Delete for me / Unsend. "Unsend for everyone" (the
 * existing hard delete) appears only for my own messages inside the
 * 60-minute window (`canUnsend`); after that only "Delete for me".
 *
 * Pure props + local open state only, so the closed menu renders
 * with renderToStaticMarkup in tests.
 */
import { useEffect, useRef, useState } from "react";
import { rovingIndex, useOverlayFocus } from "@/hooks/use-overlay-focus";
import { EyeOff, Forward, MoreHorizontal, Pencil, Pin, Reply, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { canUnsend, quoteExcerpt } from "@/lib/social/chat-actions";
import type { ChatMessage } from "@/lib/social/types";
import { cn } from "@/lib/utils";

export interface ChatMessageActionsProps {
  message: ChatMessage;
  /** True when the viewer sent this message. */
  mine: boolean;
  /** Open a reply to this message (composer focuses with the quote set). */
  onReply: (message: ChatMessage) => void;
  /** Open the forward picker for this message. */
  onForward: (message: ChatMessage) => void;
  /** Pin when unpinned, unpin when pinned. */
  onPinToggle: (message: ChatMessage) => void;
  /** Open the inline editor for this message. */
  onEdit: (message: ChatMessage) => void;
  /** Hide this message for the viewer only. */
  onDeleteForMe: (message: ChatMessage) => void;
  /** Hard-delete for everyone (existing `deleteMessage` path). */
  onUnsend: (message: ChatMessage) => void;
  /** Render the menu open (tests only). */
  defaultOpen?: boolean;
  /**
   * Notified whenever the menu opens/closes, so the row can raise its
   * toolbar stacking context while open — otherwise the backdrop/menu
   * (z-40/z-50 inside the toolbar's z-10 context) paint beneath the
   * toolbars of later messages.
   */
  onOpenChange?: (open: boolean) => void;
}

function MenuItem({
  onClick,
  label,
  destructive = false,
  children,
}: {
  onClick: () => void;
  label: string;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-menu-item
      // Roving tabindex: the menu is one Tab stop; arrows move inside.
      tabIndex={-1}
      onClick={onClick}
      className={cn(
        "flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
        destructive ? "text-destructive" : "text-foreground",
      )}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function ChatMessageActionsMenu({
  message,
  mine,
  onReply,
  onForward,
  onPinToggle,
  onEdit,
  onDeleteForMe,
  onUnsend,
  defaultOpen = false,
  onOpenChange,
}: ChatMessageActionsProps) {
  const [open, setOpenState] = useState(defaultOpen);
  const pinned = Boolean(message.pinned_at);
  const showUnsend = mine && canUnsend(message.created_at);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  const closeAndRefocus = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  // Menu keyboard contract (the old comment promised an Escape
  // catcher that was never wired): opening moves focus to the first
  // item, ArrowUp/Down/Home/End rove, Escape/Tab close and return
  // focus to the trigger instead of dropping it at <body>.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus({ preventScroll: true });
  }, [open]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeAndRefocus();
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? [],
    );
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = rovingIndex(event.key, current, items.length);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus({ preventScroll: true });
    }
  };

  const pick = (fn: (message: ChatMessage) => void) => () => {
    setOpen(false);
    fn(message);
  };

  return (
    <div className="relative">
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => (open ? closeAndRefocus() : setOpen(true))}
        aria-label="Message actions"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Message actions"
        className="hit-44 size-9 rounded-full text-muted-foreground hover:text-foreground"
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </Button>
      {open && (
        <>
          {/* Click-outside catcher: pointer-only, out of the tab
              order (Escape/Tab on the menu itself close it). */}
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            ref={menuRef}
            role="menu"
            aria-label="Message actions"
            onKeyDown={onMenuKeyDown}
            className="anim-pop absolute right-0 z-50 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-[24px] border border-border bg-surface p-2 shadow-float"
          >
            <MenuItem onClick={pick(onReply)} label="Reply">
              <Reply className="size-4" aria-hidden />
            </MenuItem>
            <MenuItem onClick={pick(onForward)} label="Forward">
              <Forward className="size-4" aria-hidden />
            </MenuItem>
            <MenuItem onClick={pick(onPinToggle)} label={pinned ? "Unpin message" : "Pin message"}>
              <Pin className="size-4" aria-hidden />
            </MenuItem>
            {mine && (
              <MenuItem onClick={pick(onEdit)} label="Edit message">
                <Pencil className="size-4" aria-hidden />
              </MenuItem>
            )}
            <MenuItem onClick={pick(onDeleteForMe)} label="Delete for me">
              <EyeOff className="size-4" aria-hidden />
            </MenuItem>
            {showUnsend && (
              <MenuItem onClick={pick(onUnsend)} label="Unsend for everyone" destructive>
                <Trash2 className="size-4" aria-hidden />
              </MenuItem>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Inline message editor                                               */
/* ------------------------------------------------------------------ */
export function ChatMessageEditor({
  message,
  onSave,
  onCancel,
  saving = false,
}: {
  message: ChatMessage;
  /** Called with the trimmed new body (1–2000 chars, validated upstream). */
  onSave: (body: string) => void;
  onCancel: () => void;
  saving?: boolean;
}) {
  const [draft, setDraft] = useState(message.body);
  const trimmed = draft.trim();
  const canSave = trimmed.length > 0 && trimmed.length <= 2000 && trimmed !== message.body;

  return (
    <div className="panel-quiet mt-2 p-3">
      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canSave) {
            onSave(trimmed);
          }
        }}
        aria-label="Edit message"
        maxLength={2000}
        rows={2}
        autoFocus
        disabled={saving}
        className="text-sm"
      />
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Escape to cancel · Ctrl+Enter to save · {trimmed.length}/2000
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => onSave(trimmed)}
          disabled={!canSave || saving}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Forward destination picker                                          */
/* ------------------------------------------------------------------ */

/** One row in the forward picker: a conversation to forward into. */
export interface ForwardTarget {
  id: string;
  /** Display name (group title or the other person's name). */
  title: string;
  kind: "dm" | "group";
}

/**
 * Pick the conversation a message is forwarded into. The route feeds
 * it from the thread list (`ChatThreadSummary` → title via
 * `threadDisplayName`) and calls `onPick` with the chosen thread id;
 * the route then calls `forwardMessage(source, threadId)`.
 */
export function ChatForwardPicker({
  message,
  targets,
  onPick,
  onCancel,
}: {
  /** The message being forwarded (shown as context). */
  message: ChatMessage;
  targets: ForwardTarget[];
  onPick: (threadId: string) => void;
  onCancel: () => void;
}) {
  // Modal: focus in on open, Tab trapped, Escape cancels, focus
  // returns to the message-actions trigger on close.
  const dialogRef = useOverlayFocus<HTMLDivElement>({ onClose: onCancel, modal: true });
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Forward message to…"
      tabIndex={-1}
      className="anim-pop max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-[28px] border border-border bg-surface p-6 shadow-overlay outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-lg font-semibold tracking-tight">Forward to…</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="panel-quiet mt-3 truncate px-3.5 py-2.5 text-xs text-muted-foreground">
        “{quoteExcerpt(message.body, 80)}”
      </p>
      {targets.length === 0 ? (
        <p className="empty-state mt-4 text-sm leading-6">No conversations to forward to yet.</p>
      ) : (
        <ul className="mt-4 max-h-72 space-y-1 overflow-y-auto">
          {targets.map((target) => (
            <li key={target.id}>
              <button
                type="button"
                onClick={() => onPick(target.id)}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="min-w-0 truncate">{target.title}</span>
                <span className="chip shrink-0">
                  {target.kind === "group" ? "Group" : "Direct"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
