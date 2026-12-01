/**
 * Chat views (Knowly 5.2.1) — Discord-style presentation for the chat
 * route: the far-left rail, the conversation list, the message list with
 * Discord grouped rows, the header bar, the member sidebar, and the
 * composer bar.
 *
 * Reference: Discord's desktop layout (server rail 72px / channel list
 * 240px / flexible chat / member list 240px, toggleable) — see the
 * DESIGN.md layout diagram and the Discord support screenshots consulted
 * for this pass. Adapted to what Knowly 5.2 actually has:
 *
 * - No servers: the rail maps onto DMs (circular avatars), group chats
 *   (squircles with the group initial) and study rooms I host
 *   (squircles with a book icon, linking out to the room page).
 * - Text only: no voice/video channels, calls, screen share, gifts,
 *   emoji picker or attachments — none of those exist in 5.2, so none
 *   are faked here. The composer is a single-row text bar + send.
 * - No chat presence: the member list cannot group by online status
 *   (chat has no presence data), so it is one "MEMBERS — n" group.
 * - The bulletin board is a board, not a chat, and stays out of this
 *   layout (it renders below the shell in the route).
 *
 * These components take all data as props and run no effects, so they
 * render with react-dom/server's renderToStaticMarkup in tests (see
 * chat-view.test.tsx). All data access, sending and Realtime stay in
 * `src/lib/social/chat.ts` / `study-rooms.ts` and the `chat.tsx` route.
 *
 * Colours are theme tokens only (bg-primary / bg-surface-2 / bg-muted /
 * text-muted-foreground / border-border, …) — no hardcoded light-only
 * colours, so the chat reads in both Daylight and Night. Brand block
 * colours (--block-*) are theme-constant by design and always paired
 * with --ink, per styles.css.
 *
 * Verified badges: the shared `VerifiedBadge` renders next to a display
 * name whenever the profile data at hand carries `is_verified`. The
 * route's `profiles` map is built from friend ids + thread member ids via
 * `getProfilesByIds`, so a sender's flag is genuinely available for every
 * message author the viewer may see; when a profile is missing (unknown
 * / not visible to the viewer) the name falls back to "Friend" and no
 * badge renders — that safe default is deliberate, never faked.
 */
import {
  ArrowLeft,
  BookOpen,
  MessageCircle,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { SocialAvatar } from "@/components/social/social-avatar";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { dmOtherMemberId, threadDisplayName, threadPreview } from "@/lib/social/chat-logic";
import type {
  ChatMessage,
  ChatThreadSummary,
  PublicProfileSummary,
  SocialProfile,
  StudyRoom,
} from "@/lib/social/types";
import { cn } from "@/lib/utils";

/** Profiles by user id, as the route loads them (friends + thread members). */
export type ProfileMap = Map<string, PublicProfileSummary | SocialProfile>;

/** Short clock time for today, "Dec 1" style date otherwise. */
export function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Day label for the separator between message days. */
export function formatDayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const today = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === today) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/**
 * Timestamp for a run-start header, Discord style: "Today at 10:00 AM",
 * "Yesterday at 9:30 PM", "Sat, Nov 15 at 10:00 AM" otherwise.
 */
export function formatMessageHeaderTime(iso: string, now = new Date()): string {
  const time = new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${formatDayLabel(iso, now)} at ${time}`;
}

function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** Deterministic brand-block tile colour for a group, from its thread id. */
const GROUP_TILE_COLORS = [
  "bg-block-coral",
  "bg-block-lemon",
  "bg-block-grape",
  "bg-block-mint",
  "bg-block-sky",
  "bg-block-pink",
] as const;

export function groupTileColor(threadId: string): string {
  let hash = 0;
  for (let i = 0; i < threadId.length; i++) {
    hash = (hash * 31 + threadId.charCodeAt(i)) >>> 0;
  }
  return GROUP_TILE_COLORS[hash % GROUP_TILE_COLORS.length];
}

/* ------------------------------------------------------------------ */
/* Far-left rail (72px, Discord server rail)                           */
/* ------------------------------------------------------------------ */

/**
 * The rail: DM home at the top, a separator, one icon per conversation
 * (circles for DM avatars, squircles for groups), study rooms I host,
 * and a + button that opens the new-group form. Unread threads get the
 * white pill on the rail's left edge; the selected icon's pill is long.
 * Icons carry a native title tooltip — no name text fits in 72px, so no
 * verified badge lives here.
 */
export function ChatRail({
  threads,
  myId,
  profiles,
  selectedId,
  isUnread,
  onSelectThread,
  onHome,
  onCreateGroup,
  studyRooms,
  onOpenStudyRoom,
}: {
  threads: ChatThreadSummary[];
  myId: string;
  profiles: ProfileMap;
  selectedId: string | null;
  isUnread: (summary: ChatThreadSummary) => boolean;
  onSelectThread: (threadId: string) => void;
  onHome: () => void;
  onCreateGroup: () => void;
  studyRooms: StudyRoom[];
  onOpenStudyRoom: (room: StudyRoom) => void;
}) {
  return (
    <nav
      aria-label="Conversations"
      className="hidden w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto overflow-x-hidden border-r border-border bg-surface-2/60 py-3 lg:flex"
    >
      <RailIcon
        label="Direct Messages home"
        title="Direct Messages"
        selected={selectedId === null}
        unread={threads.some(isUnread)}
        onClick={onHome}
        shape="circle"
      >
        <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-foreground transition-colors hover:bg-surface-hover">
          <MessageCircle className="size-6" aria-hidden />
        </span>
      </RailIcon>

      <span className="h-px w-8 shrink-0 bg-border" aria-hidden />

      {threads.map((summary) => {
        const name = threadDisplayName(summary, myId, profiles);
        const otherId = dmOtherMemberId(summary, myId);
        const other = otherId ? profiles.get(otherId) : null;
        const selected = selectedId === summary.thread.id;
        return (
          <RailIcon
            key={summary.thread.id}
            label={`Open chat with ${name}`}
            title={name}
            selected={selected}
            unread={isUnread(summary)}
            onClick={() => onSelectThread(summary.thread.id)}
            shape={other ? "circle" : "squircle"}
          >
            {other ? (
              <SocialAvatar
                avatarEmoji={other.avatar_emoji}
                avatarImage={other.avatar_image}
                displayName={other.display_name}
                size="md"
                className="size-12 rounded-full text-2xl"
              />
            ) : (
              <span
                className={cn(
                  "grid size-12 place-items-center rounded-2xl text-xl font-bold text-ink transition-[border-radius] hover:rounded-full",
                  groupTileColor(summary.thread.id),
                  selected && "rounded-full",
                )}
                aria-hidden
              >
                {name.charAt(0).toUpperCase()}
              </span>
            )}
          </RailIcon>
        );
      })}

      {studyRooms.length > 0 && (
        <>
          <span className="h-px w-8 shrink-0 bg-border" aria-hidden />
          {studyRooms.map((room) => (
            <RailIcon
              key={room.id}
              label={`Open study room ${room.title}`}
              title={`${room.title} (study room)`}
              selected={false}
              unread={false}
              onClick={() => onOpenStudyRoom(room)}
              shape="squircle"
            >
              <span
                className="grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-foreground transition-[border-radius] hover:rounded-full"
                aria-hidden
              >
                <BookOpen className="size-5" aria-hidden />
              </span>
            </RailIcon>
          ))}
        </>
      )}

      <button
        type="button"
        onClick={onCreateGroup}
        aria-label="Create a group chat"
        title="Create a group chat"
        className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-dashed border-border bg-surface text-muted-foreground transition-colors hover:border-primary hover:text-primary"
      >
        <Plus className="size-5" aria-hidden />
      </button>
    </nav>
  );
}

function RailIcon({
  label,
  title,
  selected,
  unread,
  onClick,
  shape,
  children,
}: {
  label: string;
  title: string;
  selected: boolean;
  unread: boolean;
  onClick: () => void;
  shape: "circle" | "squircle";
  children: React.ReactNode;
}) {
  return (
    <div className="relative shrink-0">
      <span
        className={cn(
          "absolute -left-3 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all",
          selected ? "h-10" : unread ? "h-2.5" : "h-0",
        )}
        aria-hidden
      />
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-current={selected || undefined}
        title={title}
        className={cn(
          "block shrink-0 transition-transform hover:scale-[1.03]",
          shape === "circle" ? "rounded-full" : "rounded-2xl",
          selected && "ring-2 ring-primary",
        )}
      >
        {children}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Conversation list (second column)                                   */
/* ------------------------------------------------------------------ */

/**
 * One conversation row: avatar, name (+ verified badge for the DM
 * partner), last-message preview, timestamp, and a "New" pill when
 * unread. The unread flag is a boolean — the data layer
 * (`isThreadUnread`) has no per-thread unread count, so the badge says
 * "New" rather than inventing a number. Group rows show the group title
 * (not a username), so no verified badge there.
 */
export function ChatThreadListItem({
  summary,
  myId,
  profiles,
  unread,
  selected,
  onSelect,
}: {
  summary: ChatThreadSummary;
  myId: string;
  profiles: ProfileMap;
  unread: boolean;
  selected: boolean;
  onSelect: (threadId: string) => void;
}) {
  const name = threadDisplayName(summary, myId, profiles);
  const otherId = dmOtherMemberId(summary, myId);
  const other = otherId ? profiles.get(otherId) : null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(summary.thread.id)}
        aria-current={selected || undefined}
        aria-label={`Open chat with ${name}${unread ? ", unread messages" : ""}`}
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2",
          selected && "bg-surface-2",
          unread && "bg-primary/5",
        )}
      >
        {other ? (
          <SocialAvatar
            avatarEmoji={other.avatar_emoji}
            avatarImage={other.avatar_image}
            displayName={other.display_name}
            size="sm"
            className="rounded-full"
          />
        ) : (
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold text-ink",
              groupTileColor(summary.thread.id),
            )}
            aria-hidden
          >
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn("truncate text-sm", unread ? "font-bold" : "font-semibold")}>
              {name}
            </span>
            {other?.is_verified ? <VerifiedBadge /> : null}
          </span>
          <span
            className={cn(
              "block truncate text-[13px]",
              unread ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {threadPreview(summary)}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {summary.last_message_at && (
            <time
              dateTime={summary.last_message_at}
              className={cn(
                "text-xs",
                unread ? "font-semibold text-primary" : "text-muted-foreground",
              )}
            >
              {formatMessageTime(summary.last_message_at)}
            </time>
          )}
          {unread && (
            <span
              className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground"
              aria-label="Unread messages"
            >
              New
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

export function ChatThreadList({
  threads,
  myId,
  profiles,
  selectedId,
  isUnread,
  onSelect,
}: {
  threads: ChatThreadSummary[];
  myId: string;
  profiles: ProfileMap;
  selectedId: string | null;
  isUnread: (summary: ChatThreadSummary) => boolean;
  onSelect: (threadId: string) => void;
}) {
  if (threads.length === 0) {
    return (
      <p className="px-2 py-3 text-sm leading-6 text-muted-foreground">
        No chats yet — message a friend below to start one. DMs need an accepted friendship.
      </p>
    );
  }
  return (
    <ul className="space-y-0.5 px-2 py-1">
      {threads.map((summary) => (
        <ChatThreadListItem
          key={summary.thread.id}
          summary={summary}
          myId={myId}
          profiles={profiles}
          unread={isUnread(summary)}
          selected={selectedId === summary.thread.id}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Header bar (top of the main area)                                   */
/* ------------------------------------------------------------------ */

/**
 * The conversation header: back (mobile), avatar, name + verified badge
 * (passed in as `title` by the route, which owns the profile lookup),
 * subtitle, message search (filters the loaded messages of this thread
 * — no server search exists in 5.2), and the member-list toggle.
 */
export function ChatHeaderBar({
  avatar,
  title,
  subtitle,
  onBack,
  searchQuery,
  onSearchQuery,
  searchResultCount,
  membersOpen,
  onToggleMembers,
}: {
  avatar: React.ReactNode;
  title: React.ReactNode;
  subtitle: string;
  onBack: () => void;
  searchQuery: string;
  onSearchQuery: (query: string) => void;
  /** Shown while filtering: "3 of 42" or null when not filtering. */
  searchResultCount: string | null;
  membersOpen: boolean;
  onToggleMembers: () => void;
}) {
  return (
    <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border px-3 py-2">
      <Button variant="ghost" size="sm" className="shrink-0 lg:hidden" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        Back
      </Button>
      {avatar}
      <div className="min-w-0 flex-1">
        <h2 className="flex items-center gap-1.5 truncate font-display text-base font-bold">
          {title}
        </h2>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <div className="relative hidden sm:block">
          <Input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchQuery(event.target.value)}
            placeholder="Search messages"
            aria-label="Search messages in this conversation"
            className="w-44 pr-7 lg:w-56"
          />
          <span
            className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
            aria-hidden
          >
            <Search className="size-4" aria-hidden />
          </span>
        </div>
        {searchResultCount && (
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
            {searchResultCount}
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleMembers}
          aria-label={membersOpen ? "Hide member list" : "Show member list"}
          aria-pressed={membersOpen}
          className="hidden lg:inline-flex"
        >
          <Users className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Message list                                                        */
/* ------------------------------------------------------------------ */

/**
 * One message as a Discord grouped row: full-width, left-aligned, no
 * bubble. At the start of a run (sender changed, or the day changed)
 * the row shows the sender's avatar in the gutter and a header line
 * with the display name, verified badge when the profile carries one,
 * and the "Today at 10:00 AM" timestamp. Continuation messages in the
 * same run show text only, with a small clock time in the gutter that
 * appears on hover (desktop). Own messages render exactly like anyone
 * else's — Discord does not right-align or recolour them. The delete
 * control for own messages sits in the hover area at the row's right
 * end; the data layer carries no delivery/read receipts, so the only
 * sent state is the message appearing here right after sending.
 */
function ChatMessageRow({
  message,
  mine,
  sender,
  runStart,
  onDelete,
}: {
  message: ChatMessage;
  mine: boolean;
  sender: PublicProfileSummary | SocialProfile | undefined;
  runStart: boolean;
  onDelete: (messageId: string) => void;
}) {
  const displayName = sender?.display_name ?? (mine ? "You" : "Friend");
  return (
    <div className="group relative flex gap-3 px-4 py-0.5 hover:bg-surface-2/50">
      <div className="w-10 shrink-0">
        {runStart ? (
          sender ? (
            <SocialAvatar
              avatarEmoji={sender.avatar_emoji}
              avatarImage={sender.avatar_image}
              displayName={sender.display_name}
              size="sm"
              className="rounded-full"
            />
          ) : (
            <span
              className="grid size-9 shrink-0 place-items-center rounded-full border-[3px] border-border bg-block-lemon text-ink"
              aria-hidden
            >
              <Users className="size-4" aria-hidden />
            </span>
          )
        ) : (
          <time
            dateTime={message.created_at}
            className="hidden w-full pt-1 text-center text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 md:block"
          >
            {formatMessageTime(message.created_at)}
          </time>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {runStart && (
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold text-foreground">{displayName}</span>
            {sender?.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
            <time dateTime={message.created_at} className="text-xs text-muted-foreground">
              {formatMessageHeaderTime(message.created_at)}
            </time>
          </p>
        )}
        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
          {message.body}
        </p>
      </div>
      {mine && (
        <button
          type="button"
          onClick={() => onDelete(message.id)}
          aria-label="Delete message"
          className="absolute right-2 top-1 hidden items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
        >
          <Trash2 className="size-3" aria-hidden />
          Delete
        </button>
      )}
    </div>
  );
}

/**
 * The scrollable message list: date separators between days, then
 * Discord grouped rows — avatar + name + timestamp once per run, text
 * only for the rest of the run. A new run starts whenever the sender
 * changes or the day changes. Names show for every sender (including
 * your own) at the run start, in DMs and groups alike.
 */
export function ChatMessageList({
  messages,
  myId,
  profiles,
  onDeleteMessage,
  endRef,
}: {
  messages: ChatMessage[];
  myId: string;
  profiles: ProfileMap;
  onDeleteMessage: (messageId: string) => void;
  endRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto py-4"
      role="log"
      aria-label="Messages"
      aria-live="polite"
    >
      {messages.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No messages yet — say hi.</p>
      ) : (
        messages.map((message, index) => {
          const mine = message.sender_id === myId;
          const previous = index > 0 ? messages[index - 1] : null;
          const dayChanged = !previous || !sameDay(previous.created_at, message.created_at);
          const senderChanged = !previous || previous.sender_id !== message.sender_id;
          const runStart = dayChanged || senderChanged;
          const sender = profiles.get(message.sender_id);
          return (
            <div key={message.id}>
              {dayChanged && (
                <div
                  className="flex justify-center py-2"
                  role="separator"
                  aria-label={formatDayLabel(message.created_at)}
                >
                  <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                    {formatDayLabel(message.created_at)}
                  </span>
                </div>
              )}
              <ChatMessageRow
                message={message}
                mine={mine}
                sender={sender}
                runStart={runStart}
                onDelete={onDeleteMessage}
              />
            </div>
          );
        })
      )}
      <div ref={endRef} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Member sidebar (right column)                                       */
/* ------------------------------------------------------------------ */

/**
 * Members of the active conversation. Chat has no presence data, so
 * there is no online/offline split — one "MEMBERS — n" group, names
 * with verified badges where the profile carries `is_verified`, and a
 * Message button on other members (opens a DM; they are friends by
 * construction in groups, or the DM partner in a DM).
 */
export function ChatMemberList({
  memberIds,
  myId,
  profiles,
  isGroup,
  onMessage,
  addMember,
}: {
  memberIds: string[];
  myId: string;
  profiles: ProfileMap;
  isGroup: boolean;
  onMessage: (userId: string) => void;
  /** Group add-member controls, rendered at the top when provided. */
  addMember?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3">
      {addMember}
      <h3 className="px-1 pb-2 pt-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
        Members — {memberIds.length}
      </h3>
      {memberIds.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">Loading members…</p>
      ) : (
        <ul className="space-y-0.5">
          {memberIds.map((id) => {
            const profile = profiles.get(id);
            const name = profile?.display_name ?? (id === myId ? "You" : "Friend");
            const mine = id === myId;
            return (
              <li key={id}>
                <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  {profile ? (
                    <SocialAvatar
                      avatarEmoji={profile.avatar_emoji}
                      avatarImage={profile.avatar_image}
                      displayName={profile.display_name}
                      size="sm"
                      className="size-8 rounded-full text-base"
                    />
                  ) : (
                    <span
                      className="grid size-8 shrink-0 place-items-center rounded-full border-[3px] border-border bg-block-lemon text-ink"
                      aria-hidden
                    >
                      <Users className="size-3.5" aria-hidden />
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 items-center gap-1">
                    <span className="truncate text-sm font-medium">{name}</span>
                    {profile?.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
                    {mine && <span className="shrink-0 text-xs text-muted-foreground">(you)</span>}
                  </span>
                  {!mine && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onMessage(id)}
                      aria-label={`Message ${name}`}
                      className="h-7 shrink-0 px-2"
                    >
                      <MessageCircle className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!isGroup && (
        <p className="mt-4 px-1 text-xs leading-5 text-muted-foreground">
          Direct message — only the two of you can see this conversation.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Composer                                                            */
/* ------------------------------------------------------------------ */

/**
 * Single-row message bar at the bottom of the main area (Discord's
 * input row, minus the attach/emoji/gif buttons — 5.2 chat is text-only
 * and has none of those). Enter sends, Shift+Enter adds a line.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  disabled,
  sending,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  sending: boolean;
}) {
  return (
    <div className="flex shrink-0 items-end gap-2 border-t border-border bg-card px-3 py-3">
      <Textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend();
          }
        }}
        placeholder="Write a message… (Enter to send)"
        rows={1}
        maxLength={2000}
        disabled={disabled || sending}
        className="min-h-[var(--control-h)] resize-none py-2"
        aria-label="Message"
      />
      <Button
        type="button"
        size="icon"
        onClick={onSend}
        disabled={disabled || sending || !value.trim()}
        aria-label="Send message"
        className="rounded-full"
      >
        <Send className="size-4" aria-hidden />
      </Button>
    </div>
  );
}
