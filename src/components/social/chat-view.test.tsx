/**
 * Chat view tests (Knowly 5.2.1, Discord layout).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * components render with react-dom/server's renderToStaticMarkup — they
 * take all data as props and need no effects to render.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessageActionsMenu } from "./chat-message-actions";
import { NotificationBadge } from "./notification-badge";
import { VerifiedBadge } from "./profile-chip";
import {
  ChatComposer,
  ChatHeaderBar,
  ChatMemberList,
  ChatMessageList,
  ChatRail,
  ChatThreadList,
  StudyRoomList,
  formatDayLabel,
  formatMessageHeaderTime,
  profilesByUsername,
  renderMessageBody,
  type ProfileMap,
} from "./chat-view";
import type { ChatMessage, ChatThreadSummary, SocialProfile, StudyRoom } from "@/lib/social/types";

const noop = () => {};

function profile(overrides: Partial<SocialProfile> = {}): SocialProfile {
  return {
    id: "user-b",
    username: "jade",
    display_name: "Jade",
    avatar_emoji: "🌊",
    avatar_image: null,
    is_verified: false,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "",
    school: "",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const profiles: ProfileMap = new Map([
  ["user-a", profile({ id: "user-a", username: "me", display_name: "Me", avatar_emoji: "🧑" })],
  ["user-b", profile()],
  [
    "user-c",
    profile({
      id: "user-c",
      username: "verified",
      display_name: "Vera",
      avatar_emoji: "⭐",
      is_verified: true,
    }),
  ],
]);

function summary(overrides: Partial<ChatThreadSummary> = {}): ChatThreadSummary {
  return {
    thread: {
      id: "thread-1",
      kind: "dm",
      title: null,
      created_by: "user-a",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
    member_ids: ["user-a", "user-b"],
    latest_message: null,
    last_message_at: null,
    ...overrides,
  };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m-1",
    thread_id: "thread-1",
    sender_id: "user-b",
    body: "hello",
    created_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

/** Local-time ISO for today / yesterday at 10:00, so day labels are stable. */
function dayIso(offsetDays: number): string {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + offsetDays,
    10,
    0,
    0,
  ).toISOString();
}

const dmWithUnread = summary({
  latest_message: message({ id: "m-9", body: "see you at 8" }),
  last_message_at: "2026-12-01T10:00:00Z",
});
const dmRead = summary({
  thread: { ...summary().thread, id: "thread-2" },
  latest_message: message({ id: "m-8", sender_id: "user-a", body: "ok" }),
  last_message_at: "2026-12-01T09:00:00Z",
});
const group = summary({
  thread: { ...summary().thread, id: "thread-3", kind: "group", title: "Science cram" },
  member_ids: ["user-a", "user-b", "user-c"],
  latest_message: message({ id: "m-7", sender_id: "user-c", body: "quiz friday" }),
  last_message_at: "2026-12-01T08:00:00Z",
});

const isUnread = (s: ChatThreadSummary) => s.thread.id === "thread-1";
const neverUnread = () => false;

describe("formatDayLabel", () => {
  it("says Today / Yesterday relative to now", () => {
    const now = new Date("2026-12-01T15:00:00Z");
    expect(formatDayLabel("2026-12-01T10:00:00Z", now)).toBe("Today");
    expect(formatDayLabel("2026-11-30T10:00:00Z", now)).toBe("Yesterday");
  });
  it("shows a dated label otherwise, with the year when it differs", () => {
    const now = new Date("2026-12-01T15:00:00Z");
    expect(formatDayLabel("2026-11-15T10:00:00Z", now)).toContain("Nov 15");
    expect(formatDayLabel("2025-11-15T10:00:00Z", now)).toContain("2025");
  });
});

describe("formatMessageHeaderTime", () => {
  it("says Today / Yesterday at the time", () => {
    const now = new Date("2026-12-01T15:00:00Z");
    expect(formatMessageHeaderTime("2026-12-01T10:00:00Z", now)).toMatch(
      /^Today at \d{1,2}:\d{2} [AP]M$/,
    );
    expect(formatMessageHeaderTime("2026-11-30T10:00:00Z", now)).toMatch(
      /^Yesterday at \d{1,2}:\d{2} [AP]M$/,
    );
  });
  it("shows a dated label otherwise, with the time", () => {
    const now = new Date("2026-12-01T15:00:00Z");
    const label = formatMessageHeaderTime("2026-11-15T10:00:00Z", now);
    expect(label).toContain("Nov 15");
    expect(label).toMatch(/at \d{1,2}:\d{2} [AP]M$/);
  });
});

describe("ChatThreadList", () => {
  const listProps = {
    threads: [dmWithUnread, dmRead, group],
    myId: "user-a",
    profiles,
    selectedId: "thread-2",
    isUnread,
    onSelect: noop,
  };

  it("shows the name, preview, time and a New pill for the unread thread", () => {
    const html = renderToStaticMarkup(<ChatThreadList {...listProps} />);
    expect(html).toContain("Jade");
    expect(html).toContain("see you at 8");
    expect(html).toContain('aria-label="Unread messages"');
    expect(html).toContain(">New<");
  });

  it("shows the verified badge next to the DM partner's name when verified", () => {
    const verifiedDm = summary({
      thread: { ...summary().thread, id: "thread-v" },
      member_ids: ["user-a", "user-c"],
      latest_message: message({ id: "m-v", sender_id: "user-c", body: "hi" }),
      last_message_at: "2026-12-01T10:00:00Z",
    });
    const html = renderToStaticMarkup(
      <ChatThreadList {...listProps} threads={[verifiedDm]} selectedId={null} />,
    );
    expect(html).toContain("Vera");
    expect(html).toContain('aria-label="Verified by Knowly&#x27;s operator"');
  });

  it("shows no verified badge for a group title (not a username)", () => {
    const html = renderToStaticMarkup(
      <ChatThreadList {...listProps} threads={[group]} selectedId={null} />,
    );
    expect(html).toContain("Science cram");
    expect(html).not.toContain("Verified by Knowly's operator");
  });

  it("marks the selected thread with aria-current", () => {
    const html = renderToStaticMarkup(<ChatThreadList {...listProps} />);
    expect(html).toContain('aria-current="true"');
  });
});

describe("ChatMessageList", () => {
  const messages = [
    message({ id: "m-1", sender_id: "user-b", body: "yesterday one", created_at: dayIso(-1) }),
    message({ id: "m-2", sender_id: "user-a", body: "my reply", created_at: dayIso(0) }),
    message({ id: "m-3", sender_id: "user-b", body: "today one", created_at: dayIso(0) }),
  ];
  const listProps = {
    messages,
    myId: "user-a",
    profiles,
    onDeleteMessage: noop,
    endRef: { current: null },
  };

  it("groups consecutive messages from the same sender: avatar + name + timestamp once per run", () => {
    const run = [
      message({ id: "r-1", sender_id: "user-b", body: "first", created_at: dayIso(0) }),
      message({ id: "r-2", sender_id: "user-b", body: "second", created_at: dayIso(0) }),
      message({ id: "r-3", sender_id: "user-b", body: "third", created_at: dayIso(0) }),
      message({ id: "r-4", sender_id: "user-a", body: "my reply", created_at: dayIso(0) }),
    ];
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} messages={run} />);
    // One run for Jade (3 messages), one run for me: avatar and name once each.
    expect(html.split("🌊").length - 1).toBe(1);
    expect(html.split(">Jade<").length - 1).toBe(1);
    expect(html.split(">Me<").length - 1).toBe(1);
    // Every message carries exactly one <time>: run-start header or hover gutter time.
    expect(html.split("<time").length - 1).toBe(4);
    // Bubble system: peer paper bubbles left, my coral-tinted bubble
    // right (flex-row-reverse), grape system separators.
    expect(html).toContain("flex-row-reverse");
    expect(html).toContain("bg-primary/10");
    expect(html).toContain("bg-surface");
    expect(html).toContain("rounded-bl-md");
    expect(html).toContain("rounded-br-md");
  });

  it("starts a new run when the sender changes or the day changes", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} />);
    // Fixture: Jade yesterday, me today, Jade today — three runs, so Jade's avatar shows twice.
    expect(html.split("🌊").length - 1).toBe(2);
    expect(html.split(">Jade<").length - 1).toBe(2);
  });

  it("shows a per-message time and date separators for each day", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} />);
    expect(html).toContain('role="separator"');
    expect(html).toContain("Yesterday");
    expect(html).toContain("Today");
    expect(html).toContain("<time");
  });

  it("shows the incoming sender's avatar", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} />);
    expect(html).toContain("🌊");
  });

  it("shows the sender name + verified badge at a run start", () => {
    const groupMessages = [
      message({
        id: "g-1",
        sender_id: "user-c",
        body: "quiz friday",
        created_at: dayIso(0),
      }),
    ];
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} messages={groupMessages} />);
    expect(html).toContain("Vera");
    expect(html).toContain('aria-label="Verified by Knowly&#x27;s operator"');
  });

  it("shows the message-actions menu on my own messages, with delete controls inside", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...listProps} />);
    // Delete moved into the per-message "•••" menu (chat features): the
    // trigger renders per row; the items render with the menu open.
    expect(html).toContain('aria-label="Message actions"');
    const menuHtml = renderToStaticMarkup(
      <ChatMessageActionsMenu
        message={message({
          id: "m-own",
          sender_id: "user-a",
          body: "my reply",
          created_at: new Date().toISOString(),
        })}
        mine
        onReply={noop}
        onForward={noop}
        onPinToggle={noop}
        onEdit={noop}
        onDeleteForMe={noop}
        onUnsend={noop}
        defaultOpen
      />,
    );
    expect(menuHtml).toContain("Delete for me");
    expect(menuHtml).toContain("Unsend for everyone");
  });
});

describe("ChatComposer", () => {
  it("renders the message input and a labelled send button", () => {
    const html = renderToStaticMarkup(
      <ChatComposer value="" onChange={noop} onSend={noop} disabled={false} sending={false} />,
    );
    expect(html).toContain('aria-label="Message"');
    expect(html).toContain('aria-label="Send message"');
    expect(html).toContain("Write a message");
  });

  it("disables send while the draft is empty", () => {
    const html = renderToStaticMarkup(
      <ChatComposer value="   " onChange={noop} onSend={noop} disabled={false} sending={false} />,
    );
    expect(html).toContain("disabled");
  });
});

describe("ChatRail", () => {
  const room: StudyRoom = {
    id: "room-1",
    code: "ABC123",
    host_id: "user-a",
    title: "Focus room",
    focus_minutes: 25,
    focus_started_at: null,
    status: "open",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
  const railProps = {
    threads: [dmWithUnread, group],
    myId: "user-a",
    profiles,
    selectedId: "thread-1",
    isUnread,
    onSelectThread: noop,
    onHome: noop,
    onCreateGroup: noop,
    studyRooms: [room],
    onOpenStudyRoom: noop,
  };

  it("renders the DM home icon, a circle per DM, a squircle per group, and the add button", () => {
    const html = renderToStaticMarkup(<ChatRail {...railProps} />);
    expect(html).toContain('aria-label="Direct Messages home"');
    expect(html).toContain("Open chat with Jade");
    expect(html).toContain("Open chat with Science cram");
    expect(html).toContain('aria-label="Create a group chat"');
  });

  it("includes the hosted study room as a rail icon", () => {
    const html = renderToStaticMarkup(<ChatRail {...railProps} />);
    expect(html).toContain("Open study room Focus room");
  });

  it("marks the selected conversation with aria-current", () => {
    const html = renderToStaticMarkup(<ChatRail {...railProps} />);
    expect(html).toContain('aria-current="true"');
  });

  it("shows no badge text in the rail (icons only)", () => {
    const html = renderToStaticMarkup(<ChatRail {...railProps} isUnread={neverUnread} />);
    expect(html).not.toContain("Verified by Knowly's operator");
  });
});

describe("ChatHeaderBar", () => {
  it("shows the conversation title with the verified badge, search and member toggle", () => {
    const html = renderToStaticMarkup(
      <ChatHeaderBar
        avatar={<span>avatar</span>}
        title={
          <>
            Jade <VerifiedBadge />
          </>
        }
        subtitle="Direct message · text only"
        onBack={noop}
        searchQuery=""
        onSearchQuery={noop}
        searchResultCount={null}
        membersOpen
        onToggleMembers={noop}
      />,
    );
    expect(html).toContain("Jade");
    expect(html).toContain("Direct message");
    expect(html).toContain('aria-label="Search loaded messages in this conversation"');
    expect(html).toContain('aria-label="Hide member list"');
    expect(html).toContain('aria-label="Pop out in a popup window"');
  });

  it("shows the search result count while filtering", () => {
    const html = renderToStaticMarkup(
      <ChatHeaderBar
        avatar={null}
        title="Science cram"
        subtitle="3 members · text only"
        onBack={noop}
        searchQuery="quiz"
        onSearchQuery={noop}
        searchResultCount="2 of 10"
        membersOpen={false}
        onToggleMembers={noop}
      />,
    );
    expect(html).toContain("2 of 10");
    expect(html).toContain('aria-label="Show member list"');
  });
});

describe("ChatHeaderBar — mobile (F10/F11)", () => {
  function headerHtml(
    overrides: {
      searchQuery?: string;
      searchResultCount?: string | null;
      defaultSearchOpen?: boolean;
      membersOpen?: boolean;
    } = {},
  ) {
    return renderToStaticMarkup(
      <ChatHeaderBar
        avatar={null}
        title="Science cram"
        subtitle="3 members · text only"
        onBack={noop}
        searchQuery={overrides.searchQuery ?? ""}
        onSearchQuery={noop}
        searchResultCount={overrides.searchResultCount ?? null}
        membersOpen={overrides.membersOpen ?? false}
        onToggleMembers={noop}
        defaultSearchOpen={overrides.defaultSearchOpen}
      />,
    );
  }

  it("keeps the member toggle visible at every width (F10)", () => {
    const html = headerHtml();
    expect(html).toContain('aria-label="Show member list"');
    // The toggle used to be `hidden lg:inline-flex`, so on a phone there
    // was no way to reach the member list at all — the route now renders
    // it as a sheet below `lg` instead.
    expect(html).not.toContain("hidden lg:inline-flex");
  });

  it("shows a search toggle on mobile that expands the search input (F11)", () => {
    const closed = headerHtml();
    expect(closed).toContain('aria-label="Search messages"');
    expect(closed).toContain('aria-expanded="false"');
    // Closed: only the toggle renders, not the mobile search row.
    expect(closed).not.toContain("w-full sm:hidden");

    const open = headerHtml({
      defaultSearchOpen: true,
      searchQuery: "quiz",
      searchResultCount: "2 of 10",
    });
    expect(open).toContain('aria-label="Close search"');
    expect(open).toContain('aria-expanded="true"');
    // The expanded row is a full-width row under the header, mobile only.
    expect(open).toContain("w-full sm:hidden");
    expect(open).toContain("2 of 10");
  });
});

describe("ChatMemberList", () => {
  it("lists members with a count, names and verified badges, and a Message button for others", () => {
    const html = renderToStaticMarkup(
      <ChatMemberList
        memberIds={["user-a", "user-b", "user-c"]}
        myId="user-a"
        profiles={profiles}
        isGroup
        onMessage={noop}
      />,
    );
    expect(html).toContain("Members — 3");
    expect(html).toContain("Jade");
    expect(html).toContain("Vera");
    expect(html).toContain('aria-label="Verified by Knowly&#x27;s operator"');
    expect(html).toContain('aria-label="Message Jade"');
    expect(html).toContain("(you)");
  });

  // Item 67: an admin sees a Remove button on every other member, and
  // never on themselves; non-admins see none at all.
  it("shows an admin-only Remove button on other members", () => {
    const html = renderToStaticMarkup(
      <ChatMemberList
        memberIds={["user-a", "user-b", "user-c"]}
        myId="user-a"
        profiles={profiles}
        isGroup
        onMessage={noop}
        isAdmin
        onRemoveMember={noop}
      />,
    );
    expect(html).toContain('aria-label="Remove Jade from the group"');
    expect(html).toContain('aria-label="Remove Vera from the group"');
    expect(html).not.toContain("Remove You from the group");
  });

  it("shows no Remove button when I am not the admin", () => {
    const html = renderToStaticMarkup(
      <ChatMemberList
        memberIds={["user-a", "user-b", "user-c"]}
        myId="user-a"
        profiles={profiles}
        isGroup
        onMessage={noop}
        onRemoveMember={noop}
      />,
    );
    expect(html).not.toContain("from the group");
  });
});

describe("StudyRoomList", () => {
  const rooms: StudyRoom[] = [
    {
      id: "room-1",
      code: "ABC123",
      host_id: "user-a",
      title: "Focus room",
      focus_minutes: 25,
      focus_started_at: null,
      status: "open",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
    {
      id: "room-2",
      code: "DEF456",
      host_id: "user-b",
      title: "Jade's room",
      focus_minutes: 50,
      focus_started_at: null,
      status: "open",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
  ];

  it("lists hosted and joined rooms with their codes and a browse button", () => {
    const html = renderToStaticMarkup(
      <StudyRoomList rooms={rooms} selectedCode={null} onSelect={noop} onBrowse={noop} />,
    );
    expect(html).toContain("Study Rooms — 2");
    expect(html).toContain("Focus room");
    expect(html).toContain("ABC123");
    expect(html).toContain("Jade&#x27;s room");
    expect(html).toContain("Browse &amp; create rooms");
  });

  it("marks the open room with aria-current", () => {
    const html = renderToStaticMarkup(
      <StudyRoomList rooms={rooms} selectedCode="ABC123" onSelect={noop} onBrowse={noop} />,
    );
    expect(html).toContain('aria-current="true"');
  });

  it("shows an empty state when there are no rooms", () => {
    const html = renderToStaticMarkup(
      <StudyRoomList rooms={[]} selectedCode={null} onSelect={noop} onBrowse={noop} />,
    );
    expect(html).toContain("No rooms yet");
    expect(html).toContain("Browse &amp; create rooms");
  });
});

describe("renderMessageBody", () => {
  const byUsername = profilesByUsername(profiles.values());

  function render(body: string): string {
    return renderToStaticMarkup(<p>{renderMessageBody(body, byUsername)}</p>);
  }

  it("turns a known @username into a highlighted chip", () => {
    const html = render("hi @jade, ready?");
    expect(html).toContain("@jade");
    expect(html).toContain("bg-primary/15");
    expect(html).toContain("hi ");
  });

  it("leaves an unknown @name as plain text (never fakes a chip)", () => {
    const html = render("hi @nobody here");
    expect(html).toContain("@nobody");
    expect(html).not.toContain("bg-primary/15");
  });

  it("matches usernames case-insensitively", () => {
    expect(render("hey @JADE")).toContain("bg-primary/15");
  });

  it("leaves plain messages untouched", () => {
    expect(render("just a message")).toBe("<p>just a message</p>");
  });
});

describe("NotificationBadge", () => {
  it("renders the real count in a red circle", () => {
    const html = renderToStaticMarkup(
      <NotificationBadge count={3} label="3 pending friend requests" />,
    );
    expect(html).toContain(">3<");
    expect(html).toContain("bg-destructive");
    expect(html).toContain('aria-label="3 pending friend requests"');
  });

  it("renders nothing at zero (no badge means nothing needs you)", () => {
    expect(renderToStaticMarkup(<NotificationBadge count={0} label="0 pending" />)).toBe("");
  });

  it("caps at 99+", () => {
    const html = renderToStaticMarkup(
      <NotificationBadge count={150} label="150 pending friend requests" />,
    );
    expect(html).toContain("99+");
  });
});

describe("profilesByUsername (Item 72)", () => {
  it("keys username-less members by their display-name token", () => {
    const map = profilesByUsername([
      profile({ id: "user-d", username: null, display_name: "Mary Jane" }),
    ]);
    expect(map.get("maryjane")?.id).toBe("user-d");
  });
  it("never lets a display token shadow a claimed username", () => {
    const map = profilesByUsername([
      profile({ id: "user-e", username: "maryjane", display_name: "Mary" }),
      profile({ id: "user-d", username: null, display_name: "Mary Jane" }),
    ]);
    expect(map.get("maryjane")?.id).toBe("user-e");
  });
  it("renders a display-name mention as a chip", () => {
    const map = profilesByUsername([
      profile({ id: "user-d", username: null, display_name: "Mary Jane" }),
    ]);
    const html = renderToStaticMarkup(<div>{renderMessageBody("hi @MaryJane", map)}</div>);
    expect(html).toContain("@MaryJane");
    expect(html).toContain("bg-primary/15");
  });
});

describe("ChatMessageList load-older (Item 71)", () => {
  const base = {
    messages: [message({ id: "m-1", body: "latest", created_at: dayIso(0) })],
    myId: "user-a",
    profiles,
    onDeleteMessage: noop,
    endRef: { current: null },
  };
  it("shows a Load older messages button when older pages exist", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...base} hasOlder onLoadOlder={noop} />);
    expect(html).toContain("Load older messages");
  });
  it("shows a loading label while the older page loads", () => {
    const html = renderToStaticMarkup(
      <ChatMessageList {...base} hasOlder loadingOlder onLoadOlder={noop} />,
    );
    expect(html).toContain("Loading older messages");
  });
  it("shows no button when the whole thread is loaded", () => {
    const html = renderToStaticMarkup(<ChatMessageList {...base} />);
    expect(html).not.toContain("Load older messages");
  });
});

describe("renderMessageBody share cards", () => {
  const byUsername = profilesByUsername(profiles.values());

  function render(body: string, share?: Parameters<typeof renderMessageBody>[3]): string {
    return renderToStaticMarkup(<p>{renderMessageBody(body, byUsername, undefined, share)}</p>);
  }

  it("renders a /share/<token> URL as a card, not raw text", () => {
    const html = render("Bio Deck\nhttps://sols-knowly.vercel.app/share/abc123token");
    expect(html).toContain("Bio Deck");
    expect(html).toContain("Open");
    expect(html).toContain('href="https://sols-knowly.vercel.app/share/abc123token"');
    expect(html).not.toContain(">https://sols-knowly.vercel.app/share/abc123token<");
    expect(html).toContain("Shared link");
  });

  it("keeps @mention chips working alongside a share card", () => {
    const html = render("hey @jade, check this\nBio Deck\nhttps://example.test/share/abc");
    expect(html).toContain("bg-primary/15");
    expect(html).toContain("@jade");
    expect(html).toContain("Open");
  });

  it("renders a demo marker as a card and never shows the marker line", () => {
    const html = render("Bio Deck\nknowly-share:demo:share-abc", {
      demoShare: {
        title: "Bio Deck",
        resourceType: "deck",
        payload: { version: 1, resourceType: "deck", title: "Bio Deck" },
      },
    });
    expect(html).toContain("Bio Deck");
    expect(html).toContain("Shared deck");
    expect(html).toContain("Open");
    expect(html).not.toContain("knowly-share:demo");
  });

  it("renders a demo card without an Open button when the share is gone", () => {
    const html = render("Bio Deck\nknowly-share:demo:share-gone", { demoShare: null });
    expect(html).toContain("Bio Deck");
    expect(html).toContain("Unavailable");
    expect(html).not.toContain("knowly-share:demo");
    expect(html).not.toContain(">Open<");
  });

  it("leaves a plain message with no share reference untouched", () => {
    expect(render("just a message")).toBe("<p>just a message</p>");
  });
});
