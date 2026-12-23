/**
 * Chat views (Knowly 5.2.3) — Discord-style presentation for the chat
 * route: the far-left rail, the conversation list, the message list with
 * Discord grouped rows, the header bar, the member sidebar, and the
 * composer bar. Study rooms live INSIDE this shell now (5.2.3 merge):
 * the rail lists DMs, groups and study rooms (hosted + joined), and
 * selecting a room opens it in the main pane instead of navigating
 * away.
 *
 * Reference: Discord's desktop layout (server rail 72px / channel list
 * 240px / flexible chat / member list 240px, toggleable) — see the
 * DESIGN.md layout diagram and the Discord support screenshots consulted
 * for this pass. Adapted to what Knowly 5.2 actually has:
 *
 * - No servers: the rail maps onto DMs (circular avatars), group chats
 *   (squircles with the group icon when set, else the group initial)
 *   and study rooms (squircles with a book icon, opening in-pane).
 * - Messages carry attachments, voice notes, stickers/GIFs and
 *   reactions, with quoted replies, threads, editing, forwarding,
 *   pins, markdown and link previews (chat features). No voice/video
 *   channels, calls or screen share — none of those exist, so none
 *   are faked here. The composer is a text bar + send, with
 *   @mention autocomplete for the thread's members (5.2.3).
 * - Chat presence (chat features): the member list groups by online
 *   status when presence data is available, and falls back to one
 *   "MEMBERS — n" group when it is not.
 * - Chat is DMs, groups and study rooms only — there is no bulletin
 *   board in this layout anymore (removed from the route in 5.2.4).
 * - Clicking an avatar opens that person's profile card as a popover
 *   (5.2.3); the route owns the popover, these components only report
 *   the click via `onAvatarClick`.
 *
 * These components take all data as props and run no effects, so they
 * render with react-dom/server's renderToStaticMarkup in tests (see
 * chat-view.test.tsx) — except the composer's mention popup, which is
 * driven by local typing state and is tested through the pure helpers
 * in `chat-logic.ts`. All data access, sending and Realtime stay in
 * `src/lib/social/chat.ts` / `study-rooms.ts` and the `chat.tsx` route.
 *
 * Bound Edition dress (Phase 2D): sheets on paper — white rail/header/
 * member columns, hairlines, a floating composer sheet and hover
 * toolbar (shadcn AI Elements / prompt-kit patterns, reimplemented;
 * MIT inspiration, no code vendored). Grouped no-bubble rows stay.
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
 * message author the viewer may see — including group members who are
 * not friends, via the 5.2.3 migration's group-chat policy exemption.
 * When a profile is genuinely missing (no row yet — the owner never
 * opened a social surface) the name falls back to "Someone" and no
 * badge renders. "Someone" is deliberate: it says the person is
 * unknown, where "Friend" used to pretend otherwise.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  BookOpen,
  Flag,
  MessageCircle,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Send,
  Share2,
  Smile,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { SocialAvatar } from "@/components/social/social-avatar";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { SharedResourceView } from "@/components/share/shared-resource-view";
import { PopoutButton } from "@/components/popout-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { splitShareMessage } from "@/lib/send-to-chat";
import type { ShareResourceType, SharedResource } from "@/lib/share-content";
import { demoGetShare } from "@/lib/social/demo-social";
import { ChatLinkPreview, ChatLinkPreviewSkeleton } from "@/components/social/chat-link-preview";
import { ChatMarkdown } from "@/components/social/chat-markdown";
import {
  ChatMessageActionsMenu,
  ChatMessageEditor,
} from "@/components/social/chat-message-actions";
import { ChatMessageMedia } from "@/components/social/chat-message-media";
import {
  DeliveryReceipt,
  PresenceDot,
  TypingIndicator,
} from "@/components/social/chat-presence-ui";
import { ChatReactionPicker, ChatReactionsRow } from "@/components/social/chat-reactions";
import { StickerGifPicker } from "@/components/social/chat-stickers";
import { VoiceNoteRecorder } from "@/components/social/chat-voice-note";
import { quoteExcerpt, replyCount } from "@/lib/social/chat-actions";
import { firstUrlInText, type GifResult, type LinkPreview } from "@/lib/social/chat-express";
import { formatLastSeen, sortMembersByPresence } from "@/lib/social/chat-presence";
import { computeDeliveryState, readersOf, type DeliveryState } from "@/lib/social/chat-receipts";
import {
  dmOtherMemberId,
  insertMention,
  mentionTokenFor,
  parseMentionQuery,
  threadDisplayName,
  threadPreview,
  type MentionQuery,
} from "@/lib/social/chat-logic";
import type {
  ChatMessage,
  ChatMessageReaction,
  ChatThreadMember,
  ChatThreadSummary,
  PublicProfileSummary,
  SocialProfile,
  StudyRoom,
} from "@/lib/social/types";
import { cn } from "@/lib/utils";
import { smoothScrollBehavior } from "@/lib/reduced-motion";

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

const SHARE_RESOURCE_LABELS: Record<ShareResourceType, string> = {
  deck: "deck",
  module: "module",
  course: "course",
  practice_quiz: "practice quiz",
  print_exam: "print exam",
  lesson: "lesson",
  cheat_sheet: "cheat sheet",
};

/**
 * Optional share-card behaviour for `renderMessageBody`. Omit it and a
 * `/share/<token>` card still opens through a plain anchor; omit
 * `onOpenDemoShare` and a demo card shows without an Open button (its
 * resource is only openable where the dialog state lives — see
 * `ChatMessageRow`).
 */
export interface MessageShareHandlers {
  /** Open a /share/<token> link in-app instead of a plain anchor. */
  onOpenShare?: (token: string, url: string) => void;
  /** Open a demo share (resolved resource, or null when it is gone). */
  onOpenDemoShare?: (id: string, resource: SharedResource | null) => void;
  /** The demo share this body references, resolved by the caller. */
  demoShare?: SharedResource | null;
}

/**
 * A share card inside a message: the shared title with an Open button.
 * A span, not a div — message bodies render inside a <p>, so a block
 * element would break out of it.
 */
function ShareMessageCard({
  title,
  label,
  url,
  token,
  onOpenShare,
  onOpenDemoShare,
}: {
  title: string;
  label: string;
  url?: string;
  token?: string;
  onOpenShare?: (token: string, url: string) => void;
  /** Undefined when there is nothing openable (demo share gone). */
  onOpenDemoShare?: () => void;
}) {
  return (
    <span className="mt-2 flex w-full max-w-md items-center gap-3.5 rounded-[20px] border border-border bg-surface px-4 py-3.5 text-left shadow-sheet">
      <span className="icon-tile size-10 shrink-0 bg-primary/10 text-primary" aria-hidden>
        <Share2 className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{label}</span>
      </span>
      {url && token ? (
        onOpenShare ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenShare(token, url)}>
            Open
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" asChild>
            <a href={url}>Open</a>
          </Button>
        )
      ) : onOpenDemoShare ? (
        <Button type="button" size="sm" variant="outline" onClick={onOpenDemoShare}>
          Open
        </Button>
      ) : (
        <span className="chip shrink-0">Unavailable</span>
      )}
    </span>
  );
}

/**
 * Render a message body with @mention chips: an "@username" that matches
 * a member's username (case-insensitive) becomes a highlighted chip;
 * anything else stays plain text. The chip is a button that opens the
 * mentioned person's profile when `onMentionClick` is provided. A
 * mention that matches nobody is never faked into a chip.
 *
 * Share content: a `/share/<token>` URL or a `knowly-share:demo:<id>`
 * marker line is never shown as raw text — the remaining lines render
 * with mentions as usual, and a clickable card ("Shared <type>:
 * <title>" with an Open button) is appended instead. The demo card
 * opens the stored share in a dialog (via `onOpenDemoShare`); the
 * link card navigates to `/share/<token>`.
 */
export function renderMessageBody(
  body: string,
  profilesByUsername: Map<string, PublicProfileSummary | SocialProfile>,
  onMentionClick?: (userId: string, event: React.MouseEvent) => void,
  share?: MessageShareHandlers,
): React.ReactNode[] {
  const parts = splitShareMessage(body);
  const nodes = renderMentionText(parts.text, profilesByUsername, onMentionClick);
  // The card's title is the body's last readable line — the resource
  // title `sendContentToChat` composes — unless the demo share itself
  // was resolved, which carries the real title and type.
  const titleLine =
    parts.text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? null;
  if (parts.shareLink) {
    nodes.push(
      <ShareMessageCard
        key="share-card"
        title={titleLine ?? "Shared content"}
        label="Shared link — tap Open to view it"
        url={parts.shareLink.url}
        token={parts.shareLink.token}
        onOpenShare={share?.onOpenShare}
      />,
    );
  }
  if (parts.demoShareId) {
    const resource = share?.demoShare ?? null;
    nodes.push(
      <ShareMessageCard
        key="demo-share-card"
        title={resource?.title ?? titleLine ?? "Shared content"}
        label={
          resource
            ? `Shared ${SHARE_RESOURCE_LABELS[resource.resourceType]} — tap Open to view it`
            : "Shared content"
        }
        onOpenDemoShare={
          resource ? () => share?.onOpenDemoShare?.(parts.demoShareId ?? "", resource) : undefined
        }
      />,
    );
  }
  return nodes.length > 0 ? nodes : [body];
}

/** The @mention half of `renderMessageBody`, over plain text. */
function renderMentionText(
  body: string,
  profilesByUsername: Map<string, PublicProfileSummary | SocialProfile>,
  onMentionClick?: (userId: string, event: React.MouseEvent) => void,
): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of body.matchAll(/(?:^|[\s])@([A-Za-z0-9_.-]{1,20})/g)) {
    const atIndex = (match.index ?? 0) + (match[0].startsWith("@") ? 0 : 1);
    const username = match[1];
    if (atIndex > last) parts.push(body.slice(last, atIndex));
    const profile = profilesByUsername.get(username.toLowerCase());
    if (profile) {
      const label = `@${profile.username ?? username}`;
      parts.push(
        onMentionClick ? (
          <button
            key={`mention-${key++}`}
            type="button"
            onClick={(event) => onMentionClick(profile.id, event)}
            aria-label={`View ${profile.display_name}'s profile`}
            className="rounded-md bg-primary/15 px-1.5 py-0.5 font-semibold text-primary transition-colors hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-primary"
          >
            {label}
          </button>
        ) : (
          <span
            key={`mention-${key++}`}
            className="rounded-md bg-primary/15 px-1.5 py-0.5 font-semibold text-primary"
          >
            {label}
          </span>
        ),
      );
    } else {
      parts.push(`@${username}`);
    }
    last = atIndex + 1 + username.length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts.length > 0 ? parts : [body];
}

/** Profiles keyed by lowercase username, for mention matching. */
export function profilesByUsername(
  profiles: Iterable<PublicProfileSummary | SocialProfile>,
): Map<string, PublicProfileSummary | SocialProfile> {
  const map = new Map<string, PublicProfileSummary | SocialProfile>();
  for (const profile of profiles) {
    if (profile.username) map.set(profile.username.toLowerCase(), profile);
  }
  // Username-less members are mentionable by display-name token too
  // (Item 72) — key them as well, but a display token never shadows a
  // real claimed username.
  for (const profile of profiles) {
    if (!profile.username) {
      const token = mentionTokenFor(profile).toLowerCase();
      if (!map.has(token)) map.set(token, profile);
    }
  }
  return map;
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
  homeSelected,
  onCreateGroup,
  studyRooms,
  selectedRoomCode,
  onOpenStudyRoom,
}: {
  threads: ChatThreadSummary[];
  myId: string;
  profiles: ProfileMap;
  selectedId: string | null;
  isUnread: (summary: ChatThreadSummary) => boolean;
  onSelectThread: (threadId: string) => void;
  onHome: () => void;
  /**
   * Whether the DM-home icon shows selected. Defaults to "no thread
   * selected" — the route passes false while a study room or the rooms
   * hub is open, so home and the room never both look selected.
   */
  homeSelected?: boolean;
  onCreateGroup: () => void;
  studyRooms: StudyRoom[];
  /** The open study room's join code, so its rail icon shows selected. */
  selectedRoomCode?: string | null;
  onOpenStudyRoom: (room: StudyRoom) => void;
}) {
  return (
    <nav
      aria-label="Conversations"
      className="hidden w-[76px] shrink-0 flex-col items-center gap-2.5 overflow-y-auto overflow-x-hidden border-r border-border bg-surface py-4 lg:flex"
    >
      <RailIcon
        label="Direct Messages home"
        title="Direct Messages"
        selected={homeSelected ?? selectedId === null}
        unread={threads.some(isUnread)}
        onClick={onHome}
        shape="circle"
      >
        <span className="grid size-12 place-items-center rounded-full border border-border bg-primary/10 text-primary shadow-sheet transition-paper hover:bg-primary/15">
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
                shape="circle"
                className="size-12 rounded-full text-2xl"
              />
            ) : summary.thread.icon_image ? (
              <img
                src={summary.thread.icon_image}
                referrerPolicy="no-referrer"
                alt=""
                aria-hidden
                className="size-12 rounded-2xl border border-border object-cover shadow-sheet transition-[border-radius] hover:rounded-full"
              />
            ) : (
              <span
                className={cn(
                  "grid size-12 place-items-center rounded-2xl border border-border text-xl font-semibold text-ink shadow-sheet transition-[border-radius] hover:rounded-full",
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
              selected={selectedRoomCode === room.code}
              unread={false}
              onClick={() => onOpenStudyRoom(room)}
              shape="squircle"
            >
              <span
                className="grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-primary shadow-sheet transition-[border-radius] hover:rounded-full"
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
        className="press grid size-12 shrink-0 place-items-center rounded-full border border-dashed border-input bg-surface text-muted-foreground transition-paper hover:border-primary hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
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
          "absolute -left-3.5 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-primary transition-paper",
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
          "press block shrink-0 transition-paper hover:ring-2 hover:ring-primary/50 focus-visible:outline-2 focus-visible:outline-primary",
          shape === "circle" ? "rounded-full" : "rounded-2xl",
          selected && "shadow-lift ring-2 ring-primary",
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
 * My study rooms in the second column (hosted + joined, newest first),
 * below the conversation list. Selecting one opens the room in the main
 * pane; "Browse rooms" opens the rooms hub (create / join / open rooms).
 */
export function StudyRoomList({
  rooms,
  selectedCode,
  onSelect,
  onBrowse,
}: {
  rooms: StudyRoom[];
  selectedCode: string | null;
  onSelect: (room: StudyRoom) => void;
  onBrowse: () => void;
}) {
  return (
    <div>
      <h3 className="eyebrow px-4 pb-2 pt-5">Study Rooms — {rooms.length}</h3>
      {rooms.length === 0 ? (
        <p className="px-4 py-1 text-sm leading-6 text-muted-foreground">
          No rooms yet — browse rooms below to join or start one.
        </p>
      ) : (
        <ul className="space-y-1 px-2.5 py-1">
          {rooms.map((room) => {
            const selected = selectedCode === room.code;
            return (
              <li key={room.id}>
                <button
                  type="button"
                  onClick={() => onSelect(room)}
                  aria-current={selected || undefined}
                  aria-label={`Open study room ${room.title}`}
                  className={cn(
                    "relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-2xl px-3 py-2.5 text-left transition-paper hover:bg-surface-2/70 focus-visible:outline-2 focus-visible:outline-primary",
                    selected &&
                      "bg-surface shadow-sheet before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
                  )}
                >
                  <span
                    className="icon-tile size-10 shrink-0 bg-primary/10 text-primary"
                    aria-hidden
                  >
                    <BookOpen className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{room.title}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {room.code}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="px-2.5 pb-3 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBrowse}
          className="w-full justify-start"
        >
          <BookOpen className="size-4" aria-hidden />
          Browse &amp; create rooms
        </Button>
      </div>
    </div>
  );
}

/**
 * One conversation row: avatar, name (+ verified badge for the DM
 * partner), last-message preview, timestamp, and a "New" pill when
 * unread. The unread flag is a boolean — the data layer
 * (`isThreadUnread`) has no per-thread unread count, so the badge says
 * "New" rather than inventing a number. Group rows show the group title
 * (not a username), so no verified badge there. A group's set icon
 * shows when one exists, else the initial tile. Clicking a DM partner's
 * avatar opens their profile card (via `onAvatarClick`); group icons
 * are not people, so they do not open a profile.
 */
export function ChatThreadListItem({
  summary,
  myId,
  profiles,
  unread,
  selected,
  onSelect,
  onAvatarClick,
  presence = null,
  muted = false,
}: {
  summary: ChatThreadSummary;
  myId: string;
  profiles: ProfileMap;
  unread: boolean;
  selected: boolean;
  onSelect: (threadId: string) => void;
  /** Clicking a DM partner's avatar opens their profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  /** Online presence for DM rows (null = no presence data). */
  presence?: { onlineIds: ReadonlySet<string>; lastSeenById: Map<string, string | null> } | null;
  /** True when I muted this thread (item 23) — shows the muted bell. */
  muted?: boolean;
}) {
  const name = threadDisplayName(summary, myId, profiles);
  const otherId = dmOtherMemberId(summary, myId);
  const other = otherId ? profiles.get(otherId) : null;
  return (
    <li>
      <div
        className={cn(
          "relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-2xl px-3 py-2.5 transition-paper hover:bg-surface-2/70",
          selected &&
            "bg-surface shadow-sheet before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
          unread && !selected && "bg-primary/10",
        )}
      >
        {other ? (
          <span className="relative shrink-0">
            <button
              type="button"
              onClick={(event) => {
                if (otherId) onAvatarClick?.(otherId, event);
              }}
              aria-label={`View ${other.display_name}'s profile`}
              className="rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary"
            >
              <SocialAvatar
                avatarEmoji={other.avatar_emoji}
                avatarImage={other.avatar_image}
                displayName={other.display_name}
                size="sm"
                className="size-10 rounded-full text-xl"
              />
            </button>
            {otherId && (
              <PresenceDot
                status={
                  !presence ? "unknown" : presence.onlineIds.has(otherId) ? "online" : "offline"
                }
                lastSeen={
                  presence ? formatLastSeen(presence.lastSeenById.get(otherId) ?? null) : null
                }
              />
            )}
          </span>
        ) : summary.thread.icon_image ? (
          <img
            src={summary.thread.icon_image}
            referrerPolicy="no-referrer"
            alt=""
            aria-hidden
            className="size-10 shrink-0 rounded-xl border border-border object-cover"
          />
        ) : (
          <span
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-xl border border-border text-sm font-semibold text-ink shadow-sheet",
              groupTileColor(summary.thread.id),
            )}
            aria-hidden
          >
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <button
          type="button"
          onClick={() => onSelect(summary.thread.id)}
          aria-current={selected || undefined}
          aria-label={`Open chat with ${name}${unread ? ", unread messages" : ""}`}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span
                className={cn(
                  "truncate text-[15px]",
                  unread ? "font-semibold text-foreground" : "font-medium",
                )}
              >
                {name}
              </span>
              {muted && (
                <BellOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Muted" />
              )}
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
                className="rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold text-primary-foreground shadow-sheet"
                aria-label="Unread messages"
              >
                New
              </span>
            )}
          </span>
        </button>
      </div>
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
  onAvatarClick,
  presence = null,
  isMuted,
}: {
  threads: ChatThreadSummary[];
  myId: string;
  profiles: ProfileMap;
  selectedId: string | null;
  isUnread: (summary: ChatThreadSummary) => boolean;
  onSelect: (threadId: string) => void;
  /** Clicking a DM partner's avatar opens their profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  /** Online presence for DM rows (null = no presence data). */
  presence?: { onlineIds: ReadonlySet<string>; lastSeenById: Map<string, string | null> } | null;
  /** True when the given thread is muted by me. */
  isMuted?: (summary: ChatThreadSummary) => boolean;
}) {
  if (threads.length === 0) {
    return (
      <p className="px-4 py-4 text-sm leading-6 text-muted-foreground">
        No chats yet — message a friend below to start one. DMs need an accepted friendship.
      </p>
    );
  }
  return (
    <ul className="space-y-1 px-2.5 py-1">
      {threads.map((summary) => (
        <ChatThreadListItem
          key={summary.thread.id}
          summary={summary}
          myId={myId}
          profiles={profiles}
          unread={isUnread(summary)}
          selected={selectedId === summary.thread.id}
          onSelect={onSelect}
          onAvatarClick={onAvatarClick}
          presence={presence}
          muted={isMuted?.(summary) ?? false}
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
 * subtitle, message search (filters the loaded messages of this thread;
 * the header also opens cross-thread search), a mute toggle, and the
 * member-list toggle.
 *
 * Mobile: the member toggle is always visible (it used to be
 * `hidden lg:inline-flex`, so on a phone there was no way to reach the
 * member list at all — the route renders it as a sheet below `lg`),
 * and the search input — hidden below `sm` — gets a search icon button
 * that expands a full-width search row under the header. Collapsing
 * that row clears the query, so a filter can never stay active with no
 * visible input to clear it from. Desktop is unchanged: the inline
 * search input and the member toggle sit where they always did.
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
  canEditGroupIcon,
  onEditGroupIcon,
  defaultSearchOpen = false,
  muted,
  onToggleMute,
  onOpenGlobalSearch,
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
  /** Group admins only: shows the "change group icon" pencil. */
  canEditGroupIcon?: boolean;
  onEditGroupIcon?: () => void;
  /** Test hook: start with the mobile search row expanded. */
  defaultSearchOpen?: boolean;
  /** True when I muted this thread (item 23) — shows the muted state. */
  muted?: boolean;
  /** Toggle the mute for this thread. */
  onToggleMute?: () => void;
  /** Open the cross-thread search panel (item 8). */
  onOpenGlobalSearch?: () => void;
}) {
  const [searchOpen, setSearchOpen] = useState(defaultSearchOpen);
  return (
    <div className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-3 sm:px-5">
      <Button variant="ghost" size="sm" className="shrink-0 lg:hidden" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        Back
      </Button>
      {avatar}
      {canEditGroupIcon && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onEditGroupIcon}
          aria-label="Change group icon"
          title="Change group icon"
          className="hidden shrink-0 sm:inline-flex"
        >
          <Pencil className="size-4" aria-hidden />
        </Button>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="flex items-center gap-1.5 truncate font-display text-base font-semibold tracking-tight">
          {title}
        </h2>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            if (searchOpen) {
              onSearchQuery("");
              setSearchOpen(false);
            } else {
              setSearchOpen(true);
            }
          }}
          aria-label={searchOpen ? "Close search" : "Search messages"}
          aria-expanded={searchOpen}
          className="sm:hidden"
        >
          {searchOpen ? (
            <X className="size-4" aria-hidden />
          ) : (
            <Search className="size-4" aria-hidden />
          )}
        </Button>
        <div className="relative hidden sm:block">
          <Input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchQuery(event.target.value)}
            placeholder="Search loaded messages"
            aria-label="Search loaded messages in this conversation"
            className="w-48 rounded-full pr-10 lg:w-60"
          />
          <span
            className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
            aria-hidden
          >
            <Search className="size-4" aria-hidden />
          </span>
        </div>
        {searchResultCount && (
          <span className="chip hidden shrink-0 sm:inline-flex">{searchResultCount}</span>
        )}
        {onOpenGlobalSearch && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onOpenGlobalSearch}
            aria-label="Search all chats"
            title="Search all chats"
            className="hidden sm:inline-flex"
          >
            <Search className="size-4" aria-hidden />
          </Button>
        )}
        {onToggleMute && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleMute}
            aria-label={
              muted
                ? "Unmute notifications for this conversation"
                : "Mute notifications for this conversation"
            }
            aria-pressed={muted ?? false}
            title={muted ? "Muted — only @mentions will notify" : "Mute notifications"}
            className="hidden sm:inline-flex"
          >
            {muted ? (
              <BellOff className="size-4" aria-hidden />
            ) : (
              <Bell className="size-4" aria-hidden />
            )}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleMembers}
          aria-label={membersOpen ? "Hide member list" : "Show member list"}
          aria-pressed={membersOpen}
        >
          <Users className="size-4" aria-hidden />
        </Button>
        <PopoutButton />
      </div>
      {searchOpen && (
        <div className="w-full sm:hidden">
          <div className="relative">
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchQuery(event.target.value)}
              placeholder="Search loaded messages"
              aria-label="Search loaded messages in this conversation"
              className="w-full rounded-full pr-10"
              autoFocus
            />
            <span
              className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
              aria-hidden
            >
              <Search className="size-4" aria-hidden />
            </span>
          </div>
          {searchResultCount && (
            <p className="mt-2 text-xs text-muted-foreground">{searchResultCount}</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Message list                                                        */
/* ------------------------------------------------------------------ */

/**
 * One message as a paper bubble (21st Chat 28186, reimplemented):
 * peer bubbles are paper sheets on the left, my own are coral-tinted
 * on the right, system separators are grape. At the start of a run
 * (sender changed, or the day changed)
 * the row shows the sender's avatar in the gutter and a header line
 * with the display name, verified badge when the profile carries one,
 * and the "Today at 10:00 AM" timestamp. Continuation messages in the
 * same run show the bubble only, with a small clock time in the gutter
 * that appears on hover (desktop). The hover
 * area at the row's right end holds the react button, the actions menu
 * (reply / forward / pin / edit / delete) and, for others' messages,
 * Report; delivery/read receipts render under my own latest message.
 */
function ChatMessageRow({
  message,
  mine,
  myId,
  sender,
  runStart,
  onDelete,
  profilesByUsernameMap,
  onAvatarClick,
  onMentionClick,
  onOpenShare,
  messagesById,
  profiles,
  onReply,
  onForward,
  onPinToggle,
  onEdit,
  onDeleteForMe,
  onJumpToMessage,
  onOpenThread,
  editing = false,
  onSaveEdit,
  onCancelEdit,
  savingEdit = false,
  receipt = null,
  readerNames = [],
  reactionsByMessage,
  onToggleReaction,
  linkPreviews,
  previewLoading,
  onReport,
}: {
  message: ChatMessage;
  mine: boolean;
  /** My user id (for reaction pills). */
  myId: string;
  sender: PublicProfileSummary | SocialProfile | undefined;
  runStart: boolean;
  onDelete: (messageId: string) => void;
  profilesByUsernameMap: Map<string, PublicProfileSummary | SocialProfile>;
  /** Clicking the run-start avatar opens the sender's profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  onMentionClick?: (userId: string, event: React.MouseEvent) => void;
  /** Open a /share/<token> card in-app; a plain anchor when omitted. */
  onOpenShare?: (token: string, url: string) => void;
  /** All loaded messages by id (for quote resolution). */
  messagesById?: Map<string, ChatMessage>;
  profiles: ProfileMap;
  onReply?: (message: ChatMessage) => void;
  onForward?: (message: ChatMessage) => void;
  onPinToggle?: (message: ChatMessage) => void;
  onEdit?: (message: ChatMessage) => void;
  onDeleteForMe?: (message: ChatMessage) => void;
  onJumpToMessage?: (messageId: string) => void;
  onOpenThread?: (message: ChatMessage) => void;
  /** True while this message is being edited inline. */
  editing?: boolean;
  onSaveEdit?: (body: string) => void;
  onCancelEdit?: () => void;
  savingEdit?: boolean;
  /** Delivery state for my own latest message (null = none). */
  receipt?: DeliveryState | null;
  readerNames?: string[];
  /** messageId -> its reactions (live; empty map = none loaded yet). */
  reactionsByMessage?: Map<string, ChatMessageReaction[]>;
  /** Toggle my reaction on a message. */
  onToggleReaction?: (messageId: string, emoji: string) => void;
  /** messageId -> fetched link preview for that message's first URL. */
  linkPreviews?: Map<string, LinkPreview>;
  /** messageIds whose preview is still loading. */
  previewLoading?: Set<string>;
  /** Report this message (theme E) — shown for other people's messages. */
  onReport?: (message: ChatMessage) => void;
}) {
  // "Someone", not "Friend": a missing profile means the person is
  // unknown to the viewer (no row yet), not a known friend.
  const displayName = sender?.display_name ?? (mine ? "You" : "Someone");
  // A demo share in this message opens in a dialog over the chat — the
  // resource lives in the demo blob, not behind a /share/<token> route.
  // Resolved synchronously here (a localStorage read); null when the
  // blob is gone, in which case the card renders without an Open button.
  const [demoShare, setDemoShare] = useState<{
    id: string;
    resource: SharedResource;
  } | null>(null);
  // Share content is split out of the body first: the readable text
  // renders as markdown, and the share reference renders as an Open
  // card below it (never as a raw URL/marker line).
  const shareParts = splitShareMessage(message.body);
  const demoShareResource = shareParts.demoShareId ? demoGetShare(shareParts.demoShareId) : null;
  // The card's title is the body's last readable line — the resource
  // title `sendContentToChat` composes.
  const shareTitleLine =
    shareParts.text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? null;
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  // While a popover (reaction picker / actions menu) is open, the
  // toolbar's stacking context must rise above later messages'
  // toolbars, or the menu/backdrop inside it paint underneath them.
  const toolbarRaised = reactionPickerOpen || actionsOpen;
  return (
    <div
      id={`message-${message.id}`}
      className={cn(
        // mt-3 below md: the always-visible toolbar floats 12px above
        // the row (-top-3), so give it a gap to sit in instead of
        // covering the previous message's last line. On md+ the
        // toolbar is hover-only and the dense spacing stays.
        "group relative mt-3 flex scroll-mt-6 gap-3 px-4 pb-1 sm:px-6 md:mt-0",
        mine && "flex-row-reverse",
        runStart ? "pt-4" : "pt-1",
      )}
    >
      <div className="w-11 shrink-0">
        {runStart ? (
          <button
            type="button"
            onClick={(event) => onAvatarClick?.(message.sender_id, event)}
            aria-label={
              sender ? `View ${sender.display_name}'s profile` : "View this person's profile"
            }
            className="rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary"
          >
            {sender ? (
              <SocialAvatar
                avatarEmoji={sender.avatar_emoji}
                avatarImage={sender.avatar_image}
                displayName={sender.display_name}
                size="sm"
                className="size-10 rounded-full text-xl"
              />
            ) : (
              <span
                className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-primary/10 text-primary shadow-sheet"
                aria-hidden
              >
                <Users className="size-4" aria-hidden />
              </span>
            )}
          </button>
        ) : (
          <time
            dateTime={message.created_at}
            className="hidden w-full pt-1.5 text-center text-[10px] tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 md:block"
          >
            {formatMessageTime(message.created_at)}
          </time>
        )}
      </div>
      <div
        className={cn(
          "flex min-w-0 max-w-[min(42rem,86%)] flex-1 flex-col sm:max-w-[min(42rem,78%)]",
          mine ? "items-end" : "items-start",
        )}
      >
        {runStart && (
          <p
            className={cn(
              "mb-1.5 flex flex-wrap items-baseline gap-x-2.5 px-1",
              mine && "flex-row-reverse text-right",
            )}
          >
            <span className="text-[15px] font-semibold text-foreground">{displayName}</span>
            {sender?.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
            <time dateTime={message.created_at} className="text-xs text-muted-foreground">
              {formatMessageHeaderTime(message.created_at)}
            </time>
          </p>
        )}
        {message.reply_to_message_id && messagesById?.get(message.reply_to_message_id) && (
          <button
            type="button"
            onClick={() => onJumpToMessage?.(message.reply_to_message_id as string)}
            className="mb-1.5 block min-h-9 max-w-full truncate rounded-r-xl border-l-[3px] border-primary/40 bg-surface-2/60 py-1.5 pl-3 pr-2.5 text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            Replying to{" "}
            {profiles.get(messagesById.get(message.reply_to_message_id)?.sender_id ?? "")
              ?.display_name ?? "Someone"}
            : {quoteExcerpt(messagesById.get(message.reply_to_message_id)?.body ?? "", 80)}
          </button>
        )}
        {message.forwarded_from && (
          <p className="mb-1.5 inline-flex rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
            Forwarded
          </p>
        )}
        <div
          className={cn(
            "max-w-full rounded-[1.4rem] border px-4 py-3 shadow-sheet",
            mine
              ? "rounded-br-md border-primary/30 bg-primary/10"
              : "rounded-bl-md border-border bg-surface",
          )}
        >
          {editing ? (
            <ChatMessageEditor
              message={message}
              onSave={(body) => onSaveEdit?.(body)}
              onCancel={() => onCancelEdit?.()}
              saving={savingEdit}
            />
          ) : (
            <ChatMarkdown
              body={shareParts.text}
              profilesByUsername={profilesByUsernameMap}
              onMentionClick={onMentionClick}
            />
          )}
          {shareParts.shareLink && (
            <ShareMessageCard
              title={shareTitleLine ?? "Shared content"}
              label="Shared link — tap Open to view it"
              url={shareParts.shareLink.url}
              token={shareParts.shareLink.token}
              onOpenShare={onOpenShare}
            />
          )}
          {shareParts.demoShareId && (
            <ShareMessageCard
              title={demoShareResource?.title ?? shareTitleLine ?? "Shared content"}
              label={
                demoShareResource
                  ? `Shared ${SHARE_RESOURCE_LABELS[demoShareResource.resourceType]} — tap Open to view it`
                  : "Shared content"
              }
              onOpenDemoShare={
                demoShareResource
                  ? () =>
                      setDemoShare({
                        id: shareParts.demoShareId ?? "",
                        resource: demoShareResource,
                      })
                  : undefined
              }
            />
          )}
          <ChatMessageMedia message={message} />
          {(() => {
            const url =
              message.kind === "text" || !message.kind ? firstUrlInText(shareParts.text) : null;
            if (!url) return null;
            const preview = linkPreviews?.get(message.id);
            if (preview) return <ChatLinkPreview preview={preview} />;
            if (previewLoading?.has(message.id)) return <ChatLinkPreviewSkeleton />;
            return null;
          })()}
        </div>
        <ChatReactionsRow
          reactions={reactionsByMessage?.get(message.id) ?? []}
          myId={myId}
          onToggle={(emoji) => onToggleReaction?.(message.id, emoji)}
          profileNames={
            new Map([...profilesByUsernameMap.values()].map((p) => [p.id, p.display_name]))
          }
        />
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {message.edited_at && <span className="italic">(edited)</span>}
          {onOpenThread && replyCount([...(messagesById?.values() ?? [])], message.id) > 0 && (
            <button
              type="button"
              onClick={() => onOpenThread(message)}
              className="inline-flex min-h-11 items-center rounded-full px-2.5 font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              View replies ({replyCount([...(messagesById?.values() ?? [])], message.id)})
            </button>
          )}
        </p>
        {mine && (
          <DeliveryReceipt state={receipt ?? null} readerNames={readerNames} className="pt-0.5" />
        )}
      </div>
      <div
        className={cn(
          "absolute -top-3 right-4 flex items-center gap-0.5 rounded-full border border-border bg-surface p-1 shadow-float transition-opacity focus-within:opacity-100",
          // Hidden must also mean unclickable, and hover:none
          // tablets (768/1024 touch) get it visible outright —
          // opacity-0 alone left invisible tap targets over the
          // message text.
          toolbarRaised
            ? "z-30 md:opacity-100"
            : "z-10 md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto [@media(hover:none)]:opacity-100",
        )}
      >
        <div className="relative">
          <button
            type="button"
            onClick={() => setReactionPickerOpen((v) => !v)}
            aria-label="React to this message"
            aria-haspopup="dialog"
            aria-expanded={reactionPickerOpen}
            className="press inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Smile className="size-3" aria-hidden />
          </button>
          {reactionPickerOpen && (
            <div className="absolute right-0 top-11 z-20">
              <ChatReactionPicker
                onPick={(emoji) => {
                  setReactionPickerOpen(false);
                  onToggleReaction?.(message.id, emoji);
                }}
                onClose={() => setReactionPickerOpen(false)}
              />
            </div>
          )}
        </div>
        <ChatMessageActionsMenu
          message={message}
          mine={mine}
          onReply={(m) => onReply?.(m)}
          onForward={(m) => onForward?.(m)}
          onPinToggle={(m) => onPinToggle?.(m)}
          onEdit={(m) => onEdit?.(m)}
          onDeleteForMe={(m) => onDeleteForMe?.(m)}
          onUnsend={(m) => onDelete(m.id)}
          onOpenChange={setActionsOpen}
        />
        {!mine && onReport && (
          <button
            type="button"
            onClick={() => onReport(message)}
            aria-label="Report message"
            className="press inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-paper hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Flag className="size-3" aria-hidden />
            <span className="hidden sm:inline">Report</span>
          </button>
        )}
      </div>
      {demoShare && (
        <Dialog open onOpenChange={(nextOpen) => !nextOpen && setDemoShare(null)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="break-words">{demoShare.resource.title}</DialogTitle>
            </DialogHeader>
            <SharedResourceView resource={demoShare.resource} shareId={`demo-${demoShare.id}`} />
          </DialogContent>
        </Dialog>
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
  onAvatarClick,
  hasOlder = false,
  loadingOlder = false,
  onLoadOlder,
  onOpenShare,
  messagesById,
  onReply,
  onForward,
  onPinToggle,
  onEdit,
  onDeleteForMe,
  onOpenThread,
  onJumpToMessage,
  editingMessageId = null,
  onSaveEdit,
  onCancelEdit,
  savingEdit = false,
  typingNames = [],
  members = [],
  reactionsByMessage,
  onToggleReaction,
  linkPreviews,
  previewLoading,
  onReportMessage,
  unreadDividerIndex = null,
}: {
  messages: ChatMessage[];
  myId: string;
  profiles: ProfileMap;
  onDeleteMessage: (messageId: string) => void;
  endRef: React.RefObject<HTMLDivElement | null>;
  /** Clicking a sender's avatar (or a mention chip) opens their profile. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  /** True when the thread holds messages older than the loaded page (Item 71). */
  hasOlder?: boolean;
  /** A load-older fetch is in flight. */
  loadingOlder?: boolean;
  /** Load the next older page of messages. */
  onLoadOlder?: () => void;
  /** Open a /share/<token> card in-app; a plain anchor when omitted. */
  onOpenShare?: (token: string, url: string) => void;
  /** All loaded messages by id (for quote resolution). */
  messagesById?: Map<string, ChatMessage>;
  onReply?: (message: ChatMessage) => void;
  onForward?: (message: ChatMessage) => void;
  onPinToggle?: (message: ChatMessage) => void;
  onEdit?: (message: ChatMessage) => void;
  onDeleteForMe?: (message: ChatMessage) => void;
  onOpenThread?: (message: ChatMessage) => void;
  onJumpToMessage?: (messageId: string) => void;
  editingMessageId?: string | null;
  onSaveEdit?: (body: string) => void;
  onCancelEdit?: () => void;
  savingEdit?: boolean;
  /** Display names of the members typing right now (empty = nobody). */
  typingNames?: string[];
  /** Thread member rows (carries last_read_at for delivery states). */
  members?: ChatThreadMember[];
  /** messageId -> its reactions (live; empty map = none loaded yet). */
  reactionsByMessage?: Map<string, ChatMessageReaction[]>;
  /** Toggle my reaction on a message. */
  onToggleReaction?: (messageId: string, emoji: string) => void;
  /** messageId -> fetched link preview for that message's first URL. */
  linkPreviews?: Map<string, LinkPreview>;
  /** messageIds whose preview is still loading. */
  previewLoading?: Set<string>;
  /** Report a message (theme E) — passed through to ChatMessageRow. */
  onReportMessage?: (message: ChatMessage) => void;
  /** Index into `messages` of the first unread message, or null (item 22). */
  unreadDividerIndex?: number | null;
}) {
  const byUsername = profilesByUsername(profiles.values());
  const listRef = useRef<HTMLDivElement | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  // Index of my latest message in the loaded list (receipts render
  // under that one only, never under anyone else's).
  const lastMyIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sender_id === myId) return i;
    }
    return -1;
  })();
  return (
    <div
      ref={listRef}
      className="min-h-0 flex-1 overflow-y-auto py-5"
      role="log"
      aria-label="Messages"
      aria-live="polite"
      onScroll={(event) => {
        const el = event.currentTarget;
        setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      }}
    >
      {hasOlder && (
        <div className="flex justify-center pb-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLoadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? "Loading older messages…" : "Load older messages"}
          </Button>
        </div>
      )}
      {messages.length === 0 ? (
        <p className="empty-state mx-5 my-8 text-sm leading-6 sm:mx-6">No messages yet — say hi.</p>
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
              {index === unreadDividerIndex && (
                <div
                  className="flex items-center gap-3 px-5 py-3 sm:px-6"
                  role="separator"
                  aria-label="New messages"
                >
                  <span className="h-px flex-1 bg-accent/40" aria-hidden />
                  <span className="rounded-full bg-accent px-3 py-1 text-[11px] font-bold text-accent-foreground shadow-sheet">
                    New messages
                  </span>
                  <span className="h-px flex-1 bg-accent/40" aria-hidden />
                </div>
              )}
              {dayChanged && (
                <div
                  className="flex items-center gap-3 px-5 py-3 sm:px-6"
                  role="separator"
                  aria-label={formatDayLabel(message.created_at)}
                >
                  <span className="h-px flex-1 bg-border" aria-hidden />
                  <span className="chip border-accent/30 bg-accent/10 px-3 py-1 text-accent shadow-sheet">
                    {formatDayLabel(message.created_at)}
                  </span>
                  <span className="h-px flex-1 bg-border" aria-hidden />
                </div>
              )}
              <ChatMessageRow
                message={message}
                mine={mine}
                myId={myId}
                sender={sender}
                runStart={runStart}
                onDelete={onDeleteMessage}
                profilesByUsernameMap={byUsername}
                onAvatarClick={onAvatarClick}
                onMentionClick={onAvatarClick}
                onOpenShare={onOpenShare}
                messagesById={messagesById}
                profiles={profiles}
                onReply={onReply}
                onForward={onForward}
                onPinToggle={onPinToggle}
                onEdit={onEdit}
                onDeleteForMe={onDeleteForMe}
                onJumpToMessage={onJumpToMessage}
                onOpenThread={onOpenThread}
                editing={editingMessageId === message.id}
                onSaveEdit={onSaveEdit}
                onCancelEdit={onCancelEdit}
                savingEdit={savingEdit}
                receipt={
                  index === lastMyIndex ? computeDeliveryState(message, members, myId) : null
                }
                readerNames={
                  index === lastMyIndex
                    ? readersOf(message, members, myId).map(
                        (id) => profiles.get(id)?.display_name ?? "Someone",
                      )
                    : []
                }
                reactionsByMessage={reactionsByMessage}
                onToggleReaction={onToggleReaction}
                linkPreviews={linkPreviews}
                previewLoading={previewLoading}
                onReport={onReportMessage}
              />
            </div>
          );
        })
      )}
      <TypingIndicator typingNames={typingNames} />
      <div ref={endRef} />
      {!atBottom && (
        <div className="sticky bottom-4 flex justify-center">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              listRef.current?.scrollTo({
                top: listRef.current.scrollHeight,
                behavior: smoothScrollBehavior(),
              })
            }
            className="shadow-float"
          >
            <ArrowDown className="size-4" aria-hidden />
            Jump to latest
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Member sidebar (right column)                                       */
/* ------------------------------------------------------------------ */

/**
 * Members of the active conversation. When presence data is available
 * the list splits into Online / Offline groups; otherwise it is one
 * "MEMBERS — n" group. Names carry verified badges where the profile
 * Message button on members who are actually friends (group members
 * need not be friends with each other — a non-friend gets the profile
 * card with an Add Friend button instead, via the avatar click).
 */
export function ChatMemberList({
  memberIds,
  myId,
  profiles,
  isGroup,
  onMessage,
  addMember,
  friendIds,
  onAvatarClick,
  isAdmin,
  onRemoveMember,
  onlineIds,
  lastSeenById,
  presenceAvailable = false,
  blockedIds,
  onBlock,
}: {
  memberIds: string[];
  myId: string;
  profiles: ProfileMap;
  isGroup: boolean;
  onMessage: (userId: string) => void;
  /** Group add-member controls, rendered at the top when provided. */
  addMember?: React.ReactNode;
  /** Accepted friend ids — the Message button only shows for these. */
  friendIds?: ReadonlySet<string>;
  /** Clicking a member's avatar opens their profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  /** True when I admin this group — enables the per-member Remove button. */
  isAdmin?: boolean;
  /** Admin-only: remove this member from the group. */
  onRemoveMember?: (userId: string) => void;
  /** Ids currently online in chat (presence). */
  onlineIds?: ReadonlySet<string>;
  /** userId -> last-seen ISO string (local, per device). */
  lastSeenById?: Map<string, string | null>;
  /** True when presence data is available (else one flat list). */
  presenceAvailable?: boolean;
  /** Blocked user ids (theme E) — the Block button toggles to Unblock. */
  blockedIds?: ReadonlySet<string>;
  /** Block/unblock a member from the thread (theme E). */
  onBlock?: (userId: string) => void;
}) {
  const onlineIdsSet = onlineIds ?? new Set<string>();
  const orderedIds = presenceAvailable ? sortMembersByPresence(memberIds, onlineIdsSet) : memberIds;
  const onlineOrdered = orderedIds.filter((id) => onlineIdsSet.has(id));
  const offlineOrdered = orderedIds.filter((id) => !onlineIdsSet.has(id));
  const renderMemberRow = (id: string) => {
    const profile = profiles.get(id);
    const name = profile?.display_name ?? (id === myId ? "You" : "Someone");
    const mine = id === myId;
    return (
      <li key={id}>
        <div className="flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface-2">
          <span className="relative shrink-0">
            <button
              type="button"
              onClick={(event) => onAvatarClick?.(id, event)}
              aria-label={`View ${name}'s profile`}
              className="rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary"
            >
              {profile ? (
                <SocialAvatar
                  avatarEmoji={profile.avatar_emoji}
                  avatarImage={profile.avatar_image}
                  displayName={profile.display_name}
                  size="sm"
                  className="size-9 rounded-full text-base"
                />
              ) : (
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-primary/10 text-primary shadow-sheet"
                  aria-hidden
                >
                  <Users className="size-3.5" aria-hidden />
                </span>
              )}
            </button>
            <PresenceDot
              status={!presenceAvailable ? "unknown" : onlineIdsSet.has(id) ? "online" : "offline"}
              lastSeen={formatLastSeen(lastSeenById?.get(id) ?? null)}
            />
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1">
            <span className="truncate text-sm font-medium">{name}</span>
            {profile?.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
            {mine && <span className="shrink-0 text-xs text-muted-foreground">(you)</span>}
          </span>
          {!mine && (!friendIds || friendIds.has(id)) && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onMessage(id)}
              aria-label={`Message ${name}`}
              className="hit-44 size-9 shrink-0 rounded-full px-0"
            >
              <MessageCircle className="size-4" aria-hidden />
            </Button>
          )}
          {isGroup && isAdmin && !mine && onRemoveMember && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onRemoveMember(id)}
              aria-label={`Remove ${name} from the group`}
              className="hit-44 size-9 shrink-0 rounded-full px-0 text-destructive hover:text-destructive"
            >
              <UserMinus className="size-4" aria-hidden />
            </Button>
          )}
          {!mine && onBlock && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onBlock(id)}
              aria-label={blockedIds?.has(id) ? `Unblock ${name}` : `Block ${name}`}
              className="hit-44 size-9 shrink-0 rounded-full px-0 text-destructive hover:text-destructive"
            >
              <Ban className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      </li>
    );
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
      {addMember}
      {memberIds.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">Loading members…</p>
      ) : presenceAvailable ? (
        <>
          {onlineOrdered.length > 0 && (
            <>
              <h3 className="eyebrow px-2 pb-2.5 pt-2">Online — {onlineOrdered.length}</h3>
              <ul className="space-y-0.5">{onlineOrdered.map(renderMemberRow)}</ul>
            </>
          )}
          {offlineOrdered.length > 0 && (
            <>
              <h3 className="eyebrow px-2 pb-2.5 pt-2">Offline — {offlineOrdered.length}</h3>
              <ul className="space-y-0.5">{offlineOrdered.map(renderMemberRow)}</ul>
            </>
          )}
        </>
      ) : (
        <>
          <h3 className="eyebrow px-2 pb-2.5 pt-2">Members — {memberIds.length}</h3>
          <ul className="space-y-0.5">{memberIds.map(renderMemberRow)}</ul>
        </>
      )}
      {!isGroup && (
        <p className="panel-quiet mt-5 px-4 py-3.5 text-xs leading-5 text-muted-foreground">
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
 * input row, with attach / sticker-GIF-emoji / voice-note buttons —
 * chat features). Enter sends, Shift+Enter adds a line.
 *
 * @mentions (5.2.3): typing "@" opens an autocomplete popup over the
 * thread's members (`mentionable` — the route passes the other members,
 * never yourself). Arrow keys move, Enter/Tab picks, Esc dismisses,
 * click picks. Picking inserts "@username " at the caret — or the
 * display-name token for a member who never claimed a username (Item 72).
 * The popup is local typing state; the pure query/insert rules live in chat-logic
 * and are unit-tested there.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  disabled,
  sending,
  mentionable = [],
  onTypingChange,
  onAttachFile,
  onSendSticker,
  onSendGif,
  onSendVoiceNote,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  sending: boolean;
  /** Members that can be @mentioned (display name + @username + avatar). */
  mentionable?: (SocialProfile | PublicProfileSummary)[];
  /** Fires when the draft gains/loses text (debounced upstream). */
  onTypingChange?: (isTyping: boolean) => void;
  /** A file picked from the attach button (route uploads + sends it). */
  onAttachFile?: (file: File) => void;
  /** A sticker picked from the picker (route calls sendChatSticker). */
  onSendSticker?: (stickerId: string) => void;
  /** A GIF picked from the picker (route calls sendChatGif). */
  onSendGif?: (gif: GifResult) => void;
  /** A finished voice recording (route calls sendVoiceNote). */
  onSendVoiceNote?: (blob: Blob, durationMs: number) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const mentionListboxId = `mention-listbox-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  // Clear a stale @mention popup when the composer is emptied (e.g. by
  // sending via the Send button while the popup was open).
  useEffect(() => {
    if (value === "") setMention(null);
  }, [value]);

  const refreshMention = (text: string, caret: number) => {
    const next = parseMentionQuery(text, caret);
    setMention(next);
    setActiveIndex(0);
  };

  const query = mention?.query.toLowerCase() ?? "";
  const matches =
    mention === null
      ? []
      : mentionable
          .filter(
            (profile) =>
              query === "" ||
              profile.display_name.toLowerCase().includes(query) ||
              (profile.username ?? "").toLowerCase().includes(query),
          )
          .slice(0, 8);
  const popupOpen = mention !== null && matches.length > 0;

  const pickMention = (profile: SocialProfile | PublicProfileSummary) => {
    if (!mention) return;
    // Username-less members are mentioned by display-name token
    // (Item 72) — never an early return that makes them unpickable.
    const { text, caret } = insertMention(value, mention, mentionTokenFor(profile));
    onChange(text);
    setMention(null);
    setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(caret, caret);
      }
    }, 0);
  };

  return (
    <div className="relative m-3 mt-1 flex shrink-0 items-end gap-1.5 rounded-[26px] border border-border bg-surface p-2 shadow-lift transition-paper focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-primary/10 sm:mx-5 sm:mb-4">
      {popupOpen && (
        <div
          role="listbox"
          id={mentionListboxId}
          aria-label="Mention a member"
          className="anim-pop absolute bottom-full left-0 right-0 mb-2 max-h-72 overflow-y-auto rounded-[24px] border border-border bg-surface p-2 shadow-float"
        >
          {matches.map((profile, index) => (
            <button
              key={profile.id}
              type="button"
              role="option"
              id={`${mentionListboxId}-option-${index}`}
              // Combobox pattern: focus stays in the textarea and
              // aria-activedescendant names the active option, so
              // options are not separate Tab stops.
              tabIndex={-1}
              aria-selected={index === activeIndex}
              onMouseDown={(event) => {
                // Keep focus in the textarea: a click must not blur it
                // away before the pick lands.
                event.preventDefault();
                pickMention(profile);
              }}
              onMouseEnter={() => setActiveIndex(index)}
              className={cn(
                "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                index === activeIndex ? "bg-surface-2" : "hover:bg-surface-2/60",
              )}
            >
              <SocialAvatar
                avatarEmoji={profile.avatar_emoji}
                avatarImage={profile.avatar_image}
                displayName={profile.display_name}
                size="sm"
                className="size-9 rounded-full text-base"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{profile.display_name}</span>
                  {profile.is_verified ? <VerifiedBadge className="size-3.5" /> : null}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  @{mentionTokenFor(profile)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/x-m4v,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,.pdf,.doc,.docx,.txt,.zip"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onAttachFile?.(file);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={disabled || sending}
        aria-label="Attach a photo, video or file"
        title="Attach a photo, video or file"
        className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface-2 text-muted-foreground transition-paper hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
      >
        <Paperclip className="size-5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => setPickerOpen((v) => !v)}
        disabled={disabled || sending}
        aria-label="Stickers, GIFs and emoji"
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
      >
        <Smile className="size-5" aria-hidden />
      </button>
      {voiceOpen ? (
        <VoiceNoteRecorder
          onDone={(blob, durationMs) => {
            setVoiceOpen(false);
            onSendVoiceNote?.(blob, durationMs);
          }}
          onCancel={() => setVoiceOpen(false)}
          disabled={disabled || sending}
        />
      ) : (
        <button
          type="button"
          onClick={() => setVoiceOpen(true)}
          disabled={disabled || sending}
          aria-label="Record a voice note"
          className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
        >
          <Mic className="size-5" aria-hidden />
        </button>
      )}
      {pickerOpen && (
        <div className="absolute bottom-full left-0 mb-2">
          <StickerGifPicker
            onPickSticker={(stickerId) => {
              setPickerOpen(false);
              onSendSticker?.(stickerId);
            }}
            onPickGif={(gif) => {
              setPickerOpen(false);
              onSendGif?.(gif);
            }}
            onPickEmoji={(emoji) => {
              setPickerOpen(false);
              onChange(value + emoji);
              textareaRef.current?.focus();
            }}
            onClose={() => setPickerOpen(false)}
          />
        </div>
      )}
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          onTypingChange?.(event.target.value.trim().length > 0);
          refreshMention(event.target.value, event.target.selectionStart ?? 0);
        }}
        onKeyDown={(event) => {
          if (popupOpen) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((current) => (current + 1) % matches.length);
              return;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((current) => (current - 1 + matches.length) % matches.length);
              return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              pickMention(matches[activeIndex]);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setMention(null);
              return;
            }
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend();
          }
        }}
        onSelect={(event) => {
          const target = event.target as HTMLTextAreaElement;
          refreshMention(value, target.selectionStart ?? 0);
        }}
        onClick={(event) => {
          const target = event.target as HTMLTextAreaElement;
          refreshMention(value, target.selectionStart ?? 0);
        }}
        placeholder="Write a message… (Enter to send, @ to mention)"
        rows={1}
        maxLength={2000}
        disabled={disabled || sending}
        className="min-h-11 resize-none border-0 bg-transparent px-2 py-2.5 shadow-none hover:border-transparent focus-visible:border-transparent focus-visible:ring-0"
        aria-label="Message"
        role="combobox"
        aria-expanded={popupOpen}
        aria-controls={popupOpen ? mentionListboxId : undefined}
        aria-activedescendant={popupOpen ? `${mentionListboxId}-option-${activeIndex}` : undefined}
        aria-autocomplete="list"
      />
      {value.length > 0 && (
        <span
          aria-hidden
          className={cn(
            "mb-3 hidden shrink-0 font-mono text-[11px] tabular-nums sm:block",
            value.length > 1800 ? "font-bold text-destructive" : "text-muted-foreground",
          )}
        >
          {value.length.toLocaleString()}/2,000
        </span>
      )}
      <Button
        type="button"
        size="icon"
        onClick={onSend}
        disabled={disabled || sending || !value.trim()}
        aria-label="Send message"
        className="size-11 shrink-0 rounded-full shadow-sheet"
      >
        <Send className="size-4" aria-hidden />
      </Button>
    </div>
  );
}
