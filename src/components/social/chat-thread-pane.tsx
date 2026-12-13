/**
 * Reply-thread pane + pinned strip (chat features, theme B).
 *
 * Threads are reply chains, so "View replies" opens the parent plus
 * its direct replies. CHOSEN LAYOUT: a right-side panel (Discord-style
 * thread panel) that sits where the member list sits — the main feed
 * stays clean and the thread reads as its own conversation, instead
 * of an inline expansion that would push the feed around and bury the
 * parent under its own replies. The route renders this pane in place
 * of `ChatMemberList` while a thread is open (see the integration
 * spec in the wave report).
 *
 * The pinned strip sits at the top of the thread, above the message
 * list: one row per pinned message (sender + excerpt), tap to jump
 * to the message in the feed.
 *
 * Props-only + local composer state, so both components render with
 * renderToStaticMarkup in tests.
 */
import { useState } from "react";
import { Pin, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { quoteExcerpt } from "@/lib/social/chat-actions";
import type { ChatMessage } from "@/lib/social/types";

/** Minimal sender info: display name for the strip / pane rows. */
export type ThreadSender = { display_name: string };

function senderName(
  profiles: Map<string, ThreadSender>,
  userId: string,
  myId: string,
): string {
  if (userId === myId) return "You";
  return profiles.get(userId)?.display_name ?? "Someone";
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/* ------------------------------------------------------------------ */
/* Pinned strip (top of the thread)                                    */
/* ------------------------------------------------------------------ */

export function ChatPinnedStrip({
  pinned,
  profiles,
  myId,
  onJumpToMessage,
  onUnpin,
}: {
  /** Pinned messages, newest pin first (`pinnedMessages` in chat-actions). */
  pinned: ChatMessage[];
  profiles: Map<string, ThreadSender>;
  myId: string;
  /** Scroll the feed to this message (the row carries id `message-<id>`). */
  onJumpToMessage: (messageId: string) => void;
  /** Unpin from the strip (optional — the actions menu also unpins). */
  onUnpin?: (message: ChatMessage) => void;
}) {
  if (pinned.length === 0) return null;
  return (
    <div
      className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border bg-surface-2/60 px-3 py-1.5"
      role="region"
      aria-label={`Pinned messages, ${pinned.length}`}
    >
      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
        <Pin className="size-3.5" aria-hidden />
        Pinned
      </span>
      {pinned.map((message) => (
        <span key={message.id} className="flex min-w-0 shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onJumpToMessage(message.id)}
            title={`${senderName(profiles, message.sender_id, myId)}: ${message.body}`}
            className="max-w-56 truncate rounded-full border border-border bg-card px-2.5 py-1 text-left text-xs text-foreground hover:border-primary"
          >
            <span className="font-semibold">{senderName(profiles, message.sender_id, myId)}</span>
            <span className="text-muted-foreground">: {quoteExcerpt(message.body, 60)}</span>
          </button>
          {onUnpin && (
            <button
              type="button"
              onClick={() => onUnpin(message)}
              aria-label={`Unpin message from ${senderName(profiles, message.sender_id, myId)}`}
              title="Unpin"
              className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Thread pane (right-side panel)                                      */
/* ------------------------------------------------------------------ */

function ThreadRow({
  message,
  profiles,
  myId,
  quotedById,
}: {
  message: ChatMessage;
  profiles: Map<string, ThreadSender>;
  myId: string;
  /** All loaded messages, to resolve a nested quote. */
  quotedById?: Map<string, ChatMessage>;
}) {
  const quoted =
    message.reply_to_message_id && quotedById
      ? (quotedById.get(message.reply_to_message_id) ?? null)
      : null;
  return (
    <div className="px-4 py-1.5 hover:bg-surface-2/50">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-semibold text-foreground">
          {senderName(profiles, message.sender_id, myId)}
        </span>
        <time dateTime={message.created_at} className="text-xs text-muted-foreground">
          {formatTime(message.created_at)}
        </time>
        {message.edited_at && (
          <span className="text-xs italic text-muted-foreground">(edited)</span>
        )}
      </p>
      {quoted && (
        <p className="mt-0.5 truncate border-l-2 border-border pl-2 text-xs text-muted-foreground">
          Replying to {senderName(profiles, quoted.sender_id, myId)}:{" "}
          {quoteExcerpt(quoted.body, 80)}
        </p>
      )}
      {message.forwarded_from && (
        <p className="mt-0.5 text-xs italic text-muted-foreground">Forwarded</p>
      )}
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
        {message.body}
      </p>
    </div>
  );
}

export function ChatThreadPane({
  parent,
  replies,
  profiles,
  myId,
  onClose,
  onSendReply,
  sending = false,
  messagesById,
}: {
  /** The message the thread hangs under. */
  parent: ChatMessage;
  /** Direct replies, oldest first (`getReplies` in chat-actions). */
  replies: ChatMessage[];
  profiles: Map<string, ThreadSender>;
  myId: string;
  onClose: () => void;
  /** Send a reply inside this thread (route calls sendMessage with replyToMessageId). */
  onSendReply: (body: string) => void;
  sending?: boolean;
  /** All loaded messages, to resolve nested quotes inside the pane. */
  messagesById?: Map<string, ChatMessage>;
}) {
  const [draft, setDraft] = useState("");
  const trimmed = draft.trim();
  const canSend = trimmed.length > 0 && trimmed.length <= 2000;

  const send = () => {
    if (!canSend) return;
    onSendReply(trimmed);
    setDraft("");
  };

  return (
    <aside
      className="hidden w-80 shrink-0 flex-col border-l border-border bg-surface-2/60 lg:flex"
      aria-label={`Thread: replies to ${senderName(profiles, parent.sender_id, myId)}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h3 className="min-w-0 truncate text-sm font-semibold">
          Thread · {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close thread"
          className="hit-44-sm size-7 shrink-0"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-2" role="log" aria-label="Thread replies">
        <div className="border-b border-border pb-2">
          <ThreadRow
            message={parent}
            profiles={profiles}
            myId={myId}
            quotedById={messagesById}
          />
        </div>
        {replies.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">
            No replies yet — start the thread.
          </p>
        ) : (
          replies.map((reply) => (
            <ThreadRow
              key={reply.id}
              message={reply}
              profiles={profiles}
              myId={myId}
              quotedById={messagesById}
            />
          ))
        )}
      </div>

      <div className="flex shrink-0 items-end gap-2 border-t border-border p-3">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          placeholder="Reply in thread…"
          aria-label="Reply in thread"
          maxLength={2000}
          rows={1}
          disabled={sending}
          className="min-h-9 resize-none text-sm"
        />
        <Button
          type="button"
          size="icon"
          onClick={send}
          disabled={!canSend || sending}
          aria-label="Send reply"
        >
          <Send className="size-4" aria-hidden />
        </Button>
      </div>
    </aside>
  );
}
