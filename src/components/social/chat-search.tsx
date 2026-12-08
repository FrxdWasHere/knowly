/**
 * Cross-thread search panel (chat features, item 8).
 *
 * A prop-driven panel — the route owns the query and calls
 * `searchChatMessages` / `searchContacts` from `chat-organize.ts`.
 * Shows matching contacts ("People") above message hits, each hit with
 * its thread name, sender, time and a snippet window around the match.
 * Renders with `renderToStaticMarkup` in tests: no effects, no data
 * access of its own.
 */
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatMessageTime } from "./chat-view";
import type { ChatSearchSnippet } from "@/lib/social/chat-organize";
import type { ChatMessage, PublicProfileSummary, SocialProfile } from "@/lib/social/types";

export interface ChatSearchHit {
  message: ChatMessage;
  threadName: string;
  senderName: string;
  snippet: ChatSearchSnippet;
}

export interface ChatSearchContact {
  id: string;
  displayName: string;
  handle: string;
}

export function toChatSearchContact(
  profile: PublicProfileSummary | SocialProfile,
): ChatSearchContact {
  return {
    id: profile.id,
    displayName: profile.display_name,
    handle: profile.username ? `@${profile.username}` : "No username yet",
  };
}

export function ChatSearchPanel({
  open,
  query,
  onQueryChange,
  loading,
  error,
  hits,
  contacts,
  onSelectHit,
  onSelectContact,
  onClose,
}: {
  /** False renders nothing (the route keeps the panel mounted). */
  open: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  loading: boolean;
  error: string | null;
  hits: ChatSearchHit[];
  contacts: ChatSearchContact[];
  /** Open the hit's thread (the route toasts when the hit is older than the loaded page). */
  onSelectHit: (hit: ChatSearchHit) => void;
  /** Open a DM with the contact. */
  onSelectContact: (contact: ChatSearchContact) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const trimmed = query.trim();
  const showResults = trimmed.length > 0;
  return (
    <div
      role="dialog"
      aria-label="Search all chats"
      className="absolute inset-x-3 top-3 z-20 mx-auto max-w-2xl rounded-xl border border-border bg-card p-3 shadow-lg"
    >
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search messages… (try @name to search by author)"
            aria-label="Search all chats"
            className="pr-7"
            autoFocus
          />
          <span
            className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
            aria-hidden
          >
            <Search className="size-4" aria-hidden />
          </span>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close search">
          <X className="size-4" aria-hidden />
        </Button>
      </div>

      {loading && <p className="px-1 pt-3 text-sm text-muted-foreground">Searching…</p>}
      {error && <p className="px-1 pt-3 text-sm text-destructive">{error}</p>}

      {showResults && !loading && !error && hits.length === 0 && contacts.length === 0 && (
        <p className="px-1 pt-3 text-sm text-muted-foreground">
          No messages or people match “{trimmed}”.
        </p>
      )}

      {contacts.length > 0 && (
        <div className="pt-3">
          <h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
            People — {contacts.length}
          </h3>
          <ul className="space-y-0.5">
            {contacts.map((contact) => (
              <li key={contact.id}>
                <button
                  type="button"
                  onClick={() => onSelectContact(contact)}
                  aria-label={`Message ${contact.displayName}`}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {contact.displayName}
                  </span>
                  <span className="shrink-0 truncate text-xs text-muted-foreground">
                    {contact.handle}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hits.length > 0 && (
        <div className="pt-3">
          <h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
            Messages — {hits.length}
          </h3>
          <ul className="max-h-80 space-y-0.5 overflow-y-auto">
            {hits.map((hit) => (
              <li key={hit.message.id}>
                <button
                  type="button"
                  onClick={() => onSelectHit(hit)}
                  aria-label={`Open message from ${hit.senderName} in ${hit.threadName}`}
                  className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold">
                      {hit.senderName} · {hit.threadName}
                    </span>
                    <time
                      dateTime={hit.message.created_at}
                      className="shrink-0 text-xs text-muted-foreground"
                    >
                      {formatMessageTime(hit.message.created_at)}
                    </time>
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                    {hit.snippet.before}
                    {hit.snippet.match && (
                      <mark className="rounded bg-primary/20 px-0.5 text-foreground">
                        {hit.snippet.match}
                      </mark>
                    )}
                    {hit.snippet.after}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showResults && !loading && !error && (
        <p className="px-1 pt-2 text-xs text-muted-foreground">
          Searching your chats only — messages from people you do not chat with never appear.
        </p>
      )}
    </div>
  );
}
