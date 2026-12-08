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
 * - Text only: no voice/video channels, calls, screen share, gifts,
 *   emoji picker or attachments — none of those exist in 5.2, so none
 *   are faked here. The composer is a single-row text bar + send, with
 *   @mention autocomplete for the thread's members (5.2.3).
 * - No chat presence: the member list cannot group by online status
 *   (chat has no presence data), so it is one "MEMBERS — n" group.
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
import { useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  Share2,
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { splitShareMessage } from "@/lib/send-to-chat";
import type { ShareResourceType, SharedResource } from "@/lib/share-content";
import { demoGetShare } from "@/lib/social/demo-social";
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
    <span className="mt-1 flex w-full max-w-md items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left">
      <Share2 className="size-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{label}</span>
      </span>
      {url && token ? (
        onOpenShare ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenShare(token, url)}
          >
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
        <span className="shrink-0 text-xs text-muted-foreground">Unavailable</span>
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
          resource
            ? () => share?.onOpenDemoShare?.(parts.demoShareId ?? "", resource)
            : undefined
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
            className="rounded bg-primary/15 px-1 py-px font-medium text-primary hover:bg-primary/25"
          >
            {label}
          </button>
        ) : (
          <span
            key={`mention-${key++}`}
            className="rounded bg-primary/15 px-1 py-px font-medium text-primary"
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
      className="hidden w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto overflow-x-hidden border-r border-border bg-surface-2/60 py-3 lg:flex"
    >
      <RailIcon
        label="Direct Messages home"
        title="Direct Messages"
        selected={homeSelected ?? selectedId === null}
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
            ) : summary.thread.icon_image ? (
              <img
                src={summary.thread.icon_image}
                alt=""
                aria-hidden
                className="size-12 rounded-2xl object-cover transition-[border-radius] hover:rounded-full"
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
              selected={selectedRoomCode === room.code}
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
      <h3 className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
        Study Rooms — {rooms.length}
      </h3>
      {rooms.length === 0 ? (
        <p className="px-3 py-1 text-sm leading-6 text-muted-foreground">
          No rooms yet — browse rooms below to join or start one.
        </p>
      ) : (
        <ul className="space-y-0.5 px-2 py-1">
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
                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2",
                    selected && "bg-surface-2",
                  )}
                >
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-2 text-foreground"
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
      <div className="px-2 pb-2">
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
}: {
  summary: ChatThreadSummary;
  myId: string;
  profiles: ProfileMap;
  unread: boolean;
  selected: boolean;
  onSelect: (threadId: string) => void;
  /** Clicking a DM partner's avatar opens their profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
}) {
  const name = threadDisplayName(summary, myId, profiles);
  const otherId = dmOtherMemberId(summary, myId);
  const other = otherId ? profiles.get(otherId) : null;
  return (
    <li>
      <div
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2",
          selected && "bg-surface-2",
          unread && "bg-primary/5",
        )}
      >
        {other ? (
          <button
            type="button"
            onClick={(event) => {
              if (otherId) onAvatarClick?.(otherId, event);
            }}
            aria-label={`View ${other.display_name}'s profile`}
            className="shrink-0 rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <SocialAvatar
              avatarEmoji={other.avatar_emoji}
              avatarImage={other.avatar_image}
              displayName={other.display_name}
              size="sm"
              className="rounded-full"
            />
          </button>
        ) : summary.thread.icon_image ? (
          <img
            src={summary.thread.icon_image}
            alt=""
            aria-hidden
            className="size-9 shrink-0 rounded-lg object-cover"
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
        <button
          type="button"
          onClick={() => onSelect(summary.thread.id)}
          aria-current={selected || undefined}
          aria-label={`Open chat with ${name}${unread ? ", unread messages" : ""}`}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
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
}: {
  threads: ChatThreadSummary[];
  myId: string;
  profiles: ProfileMap;
  selectedId: string | null;
  isUnread: (summary: ChatThreadSummary) => boolean;
  onSelect: (threadId: string) => void;
  /** Clicking a DM partner's avatar opens their profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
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
          onAvatarClick={onAvatarClick}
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
}) {
  const [searchOpen, setSearchOpen] = useState(defaultSearchOpen);
  return (
    <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-3 border-b border-border px-3 py-2">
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
        <h2 className="flex items-center gap-1.5 truncate font-display text-base font-bold">
          {title}
        </h2>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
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
              className="w-full pr-7"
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
            <p className="mt-1 text-xs text-muted-foreground">{searchResultCount}</p>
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
  profilesByUsernameMap,
  onAvatarClick,
  onMentionClick,
  onOpenShare,
}: {
  message: ChatMessage;
  mine: boolean;
  sender: PublicProfileSummary | SocialProfile | undefined;
  runStart: boolean;
  onDelete: (messageId: string) => void;
  profilesByUsernameMap: Map<string, PublicProfileSummary | SocialProfile>;
  /** Clicking the run-start avatar opens the sender's profile card. */
  onAvatarClick?: (userId: string, event: React.MouseEvent) => void;
  onMentionClick?: (userId: string, event: React.MouseEvent) => void;
  /** Open a /share/<token> card in-app; a plain anchor when omitted. */
  onOpenShare?: (token: string, url: string) => void;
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
  const demoShareId = splitShareMessage(message.body).demoShareId;
  const demoShareResource = demoShareId ? demoGetShare(demoShareId) : null;
  return (
    <div className="group relative flex gap-3 px-4 py-0.5 hover:bg-surface-2/50">
      <div className="w-10 shrink-0">
        {runStart ? (
          <button
            type="button"
            onClick={(event) => onAvatarClick?.(message.sender_id, event)}
            aria-label={
              sender ? `View ${sender.display_name}'s profile` : "View this person's profile"
            }
            className="rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-primary"
          >
            {sender ? (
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
            )}
          </button>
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
          {renderMessageBody(message.body, profilesByUsernameMap, onMentionClick, {
            demoShare: demoShareResource,
            onOpenShare,
            onOpenDemoShare: (id, resource) => {
              if (resource) setDemoShare({ id, resource });
            },
          })}
        </p>
      </div>
      {mine && (
        <button
          type="button"
          onClick={() => onDelete(message.id)}
          aria-label="Delete message"
          // Report item #81: the delete control used to be `hidden …
          // md:inline-flex` with a hover-only reveal, so on a phone there
          // was no way to delete a message at all. It is now always
          // rendered: an icon-only button on small screens (the label
          // shows from `sm` up), and the hover reveal only applies from
          // `md` up, where hover exists.
          className="absolute right-2 top-1 inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground shadow-sm transition-opacity hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        >
          <Trash2 className="size-3" aria-hidden />
          <span className="hidden sm:inline">Delete</span>
        </button>
      )}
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
}) {
  const byUsername = profilesByUsername(profiles.values());
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto py-4"
      role="log"
      aria-label="Messages"
      aria-live="polite"
    >
      {hasOlder && (
        <div className="flex justify-center pb-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onLoadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? "Loading older messages…" : "Load older messages"}
          </Button>
        </div>
      )}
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
                profilesByUsernameMap={byUsername}
                onAvatarClick={onAvatarClick}
                onMentionClick={onAvatarClick}
                onOpenShare={onOpenShare}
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
            const name = profile?.display_name ?? (id === myId ? "You" : "Someone");
            const mine = id === myId;
            return (
              <li key={id}>
                <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <button
                    type="button"
                    onClick={(event) => onAvatarClick?.(id, event)}
                    aria-label={`View ${name}'s profile`}
                    className="shrink-0 rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-primary"
                  >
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
                  </button>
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
                      className="h-7 shrink-0 px-2"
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
                      className="h-7 shrink-0 px-2 text-destructive hover:text-destructive"
                    >
                      <UserMinus className="size-4" aria-hidden />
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
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  sending: boolean;
  /** Members that can be @mentioned (display name + @username + avatar). */
  mentionable?: (SocialProfile | PublicProfileSummary)[];
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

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
    <div className="relative flex shrink-0 items-end gap-2 border-t border-border bg-card px-3 py-3">
      {popupOpen && (
        <div
          role="listbox"
          aria-label="Mention a member"
          className="absolute bottom-full left-3 right-3 mb-2 max-h-56 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          {matches.map((profile, index) => (
            <button
              key={profile.id}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => {
                // Keep focus in the textarea: a click must not blur it
                // away before the pick lands.
                event.preventDefault();
                pickMention(profile);
              }}
              onMouseEnter={() => setActiveIndex(index)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left",
                index === activeIndex ? "bg-surface-2" : "hover:bg-surface-2/60",
              )}
            >
              <SocialAvatar
                avatarEmoji={profile.avatar_emoji}
                avatarImage={profile.avatar_image}
                displayName={profile.display_name}
                size="sm"
                className="size-8 rounded-full text-base"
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
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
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
