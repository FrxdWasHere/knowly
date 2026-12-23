/**
 * Chat (Knowly 5.2.3) — ONE unified social space, full-bleed.
 *
 * The chat page is home for DMs, groups AND study rooms: the rail lists
 * all three, selecting a room opens it in the main pane (presence,
 * member list, focus timer — the whole room, via `StudyRoomPane`),
 * and the rooms hub (create / join / open rooms) lives in the main
 * pane too. The old `/study-rooms` routes redirect here, so existing
 * share/deep links to a room still land in that room.
 *
 * Full-bleed: the app shell gives this route an unpadded `<main>`
 * and no footer (see `isFullBleedRoute`), so the shell fills the
 * ENTIRE content area edge-to-edge by flex — no rounded card, no
 * fixed-height applet frame, no bg-card box around it. The app's
 * outer chrome (sidebar, header) stays as is. Nothing renders below
 * the shell — chat takes up whatever space is available. (The old
 * approach — negative margins cancelling the shell padding plus a
 * viewport-height calc — never quite reached the edges: the bottom
 * padding was never cancelled and the footer sat below it, so the
 * page read as a framed box.)
 *
 * Notifications (5.2.3, item #82): a Realtime subscription on `chat_messages`
 * toasts for real new messages in threads I am not currently reading
 * (never my own sends, never the open thread), @mentions get their own
 * "mentioned you" toast, and the thread list's "New" badge refreshes
 * with the thread list. When the tab is in the background, the same
 * message also fires an opt-in OS notification (see
 * `lib/social/chat-notifications.ts`) — mentions-only by default.
 *
 * First-message race (5.2.3): opening a thread fires the initial
 * fetch and the Realtime subscription in parallel. Fetched lists now
 * MERGE into the messages on screen (`mergeMessagesById`) instead of
 * replacing them, and the channel refetches when it reaches SUBSCRIBED,
 * so the first message in a brand-new DM or group never vanishes
 * until a refresh.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { MessageCircle, Plus, Search, Settings, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { SocialAvatar } from "@/components/social/social-avatar";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  ChatComposer,
  ChatHeaderBar,
  ChatMemberList,
  ChatMessageList,
  ChatRail,
  ChatThreadList,
  StudyRoomList,
  groupTileColor,
  type ProfileMap,
} from "@/components/social/chat-view";
import {
  ProfilePopover,
  anchorProfilePopover,
  type ProfilePopoverAnchor,
} from "@/components/social/profile-popover";
import {
  blockUserFromChat,
  canMessageUser,
  CHAT_REPORT_REASONS,
  filterBlockedMessages,
  filterBlockedThreads,
  getBlockedUserIds,
  reportMessage,
  reportUser,
  unblockUserFromChat,
} from "@/lib/social/chat-safety";
import { ChatForwardPicker } from "@/components/social/chat-message-actions";
import {
  ChatSearchPanel,
  toChatSearchContact,
  type ChatSearchContact,
  type ChatSearchHit,
} from "@/components/social/chat-search";
import { ChatPinnedStrip, ChatThreadPane } from "@/components/social/chat-thread-pane";
import { StudyRoomPane } from "@/components/social/study-room-pane";
import { StudyRoomsHubPane } from "@/components/social/study-rooms-hub";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { describeSocialError, displayHandle } from "@/lib/friends-ui";
import {
  addGroupMember,
  createDM,
  createGroup,
  deleteGroupIconFile,
  deleteGroupThread,
  deleteMessage,
  ensureMyProfileRow,
  extractMentionedUsernames,
  fallbackMentionProfile,
  getDemoMyId,
  getFriendIds,
  getProfilesByIds,
  getThreadMessages,
  hasDemoSocial,
  isSocialConfigured,
  isThreadUnread,
  leaveThread,
  listMyStudyRooms,
  listThreadMembers,
  listThreads,
  mentionTokenFor,
  mergeMessagesById,
  readLastReadAt,
  removeGroupMember,
  renameGroup,
  sendMessage,
  setGroupIcon,
  sortMessagesForDisplay,
  subscribeToNewMessages,
  subscribeToThread,
  syncProfileFromSettings,
  threadDisplayName,
  threadPreview,
  uploadGroupIcon,
  validateGroupMemberIds,
  validateImageFile,
  CHAT_HISTORY_LIMIT,
  type ChatMessage,
  type ChatMessageReaction,
  type ChatThreadMember,
  type ChatThreadSummary,
  type PublicProfileSummary,
  type SocialProfile,
  type SocialResult,
  type StudyRoom,
} from "@/lib/social";
import { notifyChatMessage } from "@/lib/social/chat-notifications";
import {
  deleteMessageForMe,
  editMessage,
  filterDeletedForMe,
  forwardMessage,
  getMessageById,
  getReplies,
  getThreadMessagesForParent,
  pinnedMessages,
  setMessagePin,
} from "@/lib/social/chat-actions";
import {
  fetchLinkPreview,
  firstUrlInText,
  listReactions,
  sendChatGif,
  sendChatMedia,
  sendChatSticker,
  sendVoiceNote,
  subscribeToReactions,
  toggleReaction,
  type GifResult,
  type LinkPreview,
} from "@/lib/social/chat-express";
import {
  clearChatDraft,
  findFirstUnreadIndex,
  isThreadMutedForMe,
  listMyMutedThreadIds,
  readChatDraft,
  resolveAuthorIds,
  saveChatDraft,
  searchChatMessages,
  searchContacts,
  searchSnippet,
  setThreadMuted,
  shouldNotifyForMessageWithMute,
} from "@/lib/social/chat-organize";
import {
  readLastSeenOnline,
  recordSeenOnline,
  subscribeToChatPresence,
  subscribeToGlobalChatPresence,
  type PresenceMap,
  type TypingUser,
} from "@/lib/social/chat-presence";
import { markThreadRead as markThreadReadServer, shouldMarkRead } from "@/lib/social/chat-receipts";
import { useAuth } from "@/store/auth-context";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import { smoothScrollBehavior } from "@/lib/reduced-motion";

export const Route = createFileRoute("/_authenticated/chat")({
  head: () => ({
    meta: [
      { title: "Chat — Knowly" },
      {
        name: "description",
        content:
          "Messages with your friends: one-to-one DMs, groups of up to 20, and study rooms with a shared focus timer.",
      },
      { property: "og:title", content: "Chat — Knowly" },
      {
        name: "og:description",
        content:
          "Message your friends, plan a study session in a group, or sit in a study room together.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    /** Open a study room by its 6-char code (from /study-rooms redirects). */
    room: typeof search.room === "string" ? search.room : undefined,
    /** Open the rooms hub (from the /study-rooms redirect). */
    rooms: search.rooms === true ? true : undefined,
  }),
  component: () => (
    <AppPage>
      <ChatPage />
    </AppPage>
  ),
});

/**
 * True while the viewport is below Tailwind's `xl` breakpoint (1280px).
 * The member sheet mounts only then: at xl+ the member list is the
 * inline aside, and mounting a Radix modal there — even a visually
 * hidden one — would trap focus and block the page behind it. Below
 * xl the fixed columns (expanded app sidebar ~284px + rail 76px +
 * conversation list 288px + member panel 288px) would squeeze the
 * conversation itself to ~216px at a 1152px viewport and overflow
 * the composer, so members stay in the sheet until xl. Same
 * `matchMedia` shape as `useCoarsePointer` in `src/hooks/use-mobile.tsx`.
 */
function useIsBelowXl(): boolean {
  const [belowXl, setBelowXl] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1279.5px)").matches,
  );

  useEffect(() => {
    const mql = window.matchMedia("(max-width: 1279.5px)");
    const onChange = () => setBelowXl(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return belowXl;
}

function ChatPage() {
  const { user } = useAuth();
  const { state, updateSettings } = useKnowly();
  const navigate = useNavigate();
  const search = Route.useSearch();
  // Demo profile (offline): a stored demo dataset stands in for a signed-in user.
  const configured = isSocialConfigured() || hasDemoSocial();
  const myId = user?.id ?? getDemoMyId();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Chat safety (theme E): blocked users are hidden from the thread
  // list and message list, and DMs/sends to them are refused.
  const [blockedIds, setBlockedIds] = useState<ReadonlySet<string>>(new Set());
  // Report target: a message, or a user (from the profile popover).
  // The dialog lists CHAT_REPORT_REASONS; confirm calls handleConfirmReport.
  const [reportTarget, setReportTarget] = useState<
    { message: ChatMessage; userId?: never } | { userId: string; message?: never } | null
  >(null);
  const [reportReason, setReportReason] = useState<string>(CHAT_REPORT_REASONS[0]);
  // Message actions (theme B): reply target, open thread pane, inline edit, forward picker.
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [threadParentId, setThreadParentId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null);
  // Unified selection: a thread, a study room (by code), or the rooms hub.
  const [selectedRoomCode, setSelectedRoomCode] = useState<string | null>(
    () => search.room ?? null,
  );
  const [roomHubOpen, setRoomHubOpen] = useState(() => search.rooms === true);
  const [myRooms, setMyRooms] = useState<
    { room: StudyRoom; member: import("@/lib/social").StudyRoomMember }[]
  >([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Reactions + link previews (theme C): live per-message state.
  const [reactionsByMessage, setReactionsByMessage] = useState<Map<string, ChatMessageReaction[]>>(
    new Map(),
  );
  const [linkPreviews, setLinkPreviews] = useState<Map<string, LinkPreview>>(new Map());
  const [previewLoading, setPreviewLoading] = useState<Set<string>>(new Set());
  const [members, setMembers] = useState<string[]>([]);
  const [memberRows, setMemberRows] = useState<ChatThreadMember[]>([]);
  // Presence + typing (theme A) for the open thread and DM rows.
  const [presence, setPresence] = useState<PresenceMap>({});
  const [globalPresence, setGlobalPresence] = useState<PresenceMap>({});
  const [presenceAvailable, setPresenceAvailable] = useState(false);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const lastReadMarkRef = useRef<number | null>(null);
  const presenceSubRef = useRef<{ setTyping: (isTyping: boolean) => void } | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);
  // Item 71: the thread view loads the latest 100 messages; older pages
  // load on demand. True while the last fetch returned a full page.
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  // Item 22: last-read marker snapshotted when the thread opened (the
  // "New messages" divider compares against this, not the live marker).
  const [unreadSince, setUnreadSince] = useState<string | null>(null);
  // Item 23: thread ids I muted (ref so the notification handler, which
  // is subscribed once, always sees the current set).
  const [mutedThreadIds, setMutedThreadIds] = useState<ReadonlySet<string>>(new Set());
  const mutedThreadIdsRef = useRef<ReadonlySet<string>>(new Set());
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [profilePopover, setProfilePopover] = useState<{
    userId: string;
    fallbackName: string;
    anchor: ProfilePopoverAnchor;
  } | null>(null);

  // Discord-shell UI state (presentation only, no data-layer effect).
  const [membersOpen, setMembersOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  // Below `xl` the member list renders as a sheet, not the aside.
  const belowXl = useIsBelowXl();
  const [threadQuery, setThreadQuery] = useState("");
  const [messageQuery, setMessageQuery] = useState("");
  // Item 8: cross-thread search panel state.
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchHits, setGlobalSearchHits] = useState<ChatSearchHit[]>([]);
  const [globalSearchContacts, setGlobalSearchContacts] = useState<ChatSearchContact[]>([]);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState<string | null>(null);
  const [showGroupForm, setShowGroupForm] = useState(false);

  // New group form.
  const [groupTitle, setGroupTitle] = useState("");
  const [groupPicks, setGroupPicks] = useState<string[]>([]);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  // Add-to-group picker (inside the member sidebar of a group thread).
  const [addPick, setAddPick] = useState("");
  const [addBusy, setAddBusy] = useState(false);

  // Group management (Item 67): rename / leave / delete, admin-only
  // Remove per member. The rename box is uncontrolled and keyed by
  // thread so it resets to the group's current name on switch.
  const groupRenameInputRef = useRef<HTMLInputElement>(null);
  const [groupManageBusy, setGroupManageBusy] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const groupIconInputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const threadsRef = useRef<ChatThreadSummary[]>([]);
  const profilesRef = useRef<ProfileMap>(new Map());
  const selectedIdRef = useRef<string | null>(null);
  const myUsernameRef = useRef<string | null>(null);
  const ensuredProfileRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  });
  useEffect(() => {
    threadsRef.current = threads;
  });
  useEffect(() => {
    profilesRef.current = profiles;
  });
  useEffect(() => {
    selectedIdRef.current = selectedId;
  });
  useEffect(() => {
    mutedThreadIdsRef.current = mutedThreadIds;
  }, [mutedThreadIds]);

  // Item 17: save the composer text per thread as it changes.
  const handleDraftChange = useCallback((value: string) => {
    setDraft(value);
    if (selectedIdRef.current) saveChatDraft(selectedIdRef.current, value);
  }, []);

  // Item 23: reload the muted set (call from loadAll / refreshThreads).
  const refreshMuted = useCallback(async () => {
    const result = await listMyMutedThreadIds();
    if (result.ok) setMutedThreadIds(new Set(result.data));
  }, []);
  useEffect(() => {
    myUsernameRef.current = myId ? (profiles.get(myId)?.username ?? null) : null;
  });

  const selected = useMemo(
    () => threads.find((t) => t.thread.id === selectedId) ?? null,
    [threads, selectedId],
  );
  // Declared here (before the effects below) so the presence effects
  // can read my display name in their deps without hitting TDZ.
  const myProfile = myId ? profiles.get(myId) : undefined;

  const loadAll = useCallback(async () => {
    if (!configured || !myId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const [threadsResult, idsResult, roomsResult, blockedResult] = await Promise.all([
      listThreads(),
      getFriendIds(),
      listMyStudyRooms(),
      getBlockedUserIds(),
    ]);
    const failed = [threadsResult, idsResult].find((r) => !r.ok);
    if (failed && !failed.ok) {
      setLoadError(describeSocialError(failed.error, failed.message));
      setLoading(false);
      return;
    }
    const threadList = threadsResult.ok ? threadsResult.data : [];
    const ids = idsResult.ok ? idsResult.data : [];
    setThreads(threadList);
    setFriendIds(ids);
    setBlockedIds(new Set(blockedResult.ok ? blockedResult.data : []));
    // Rail + second column: study rooms I host OR joined, newest first.
    // A rooms failure just leaves the rail without room icons — chat
    // itself never depends on it.
    if (roomsResult.ok) setMyRooms(roomsResult.data);
    const profileIds = new Set<string>(ids);
    for (const summary of threadList) {
      for (const id of summary.member_ids) profileIds.add(id);
    }
    const fetched = await getProfilesByIds([...profileIds]);
    if (fetched.ok) {
      setProfiles(new Map(fetched.data.map((p) => [p.id, p])));
    }
    setLoading(false);
    void refreshMuted();
  }, [configured, myId, refreshMuted]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Backfill (5.2.3 hardening): a profile row must exist before anyone
  // can see my name/pfp — rows are created in onboarding and the
  // social-profile editor only, so anyone who skipped those has none.
  // This creates the row from local Settings the first time a social
  // surface loads; it never overwrites an existing row. It is NOT the
  // fix for blank profiles in group chats (that is the 5.2.3 migration's
  // group-chat policy exemption).
  useEffect(() => {
    if (!configured || !myId || ensuredProfileRef.current) return;
    ensuredProfileRef.current = true;
    const settings = state.settings;
    // Item 97: when an onboarding profile sync failed (usually offline),
    // this mount IS the retry — push the fields with an upsert, not just
    // ensure the row exists, and clear the queued flag on success. The
    // server onboarding flag follows the local one, so a mid-onboarding
    // failure never marks the server profile complete early.
    if (settings.profileSyncPending) {
      void syncProfileFromSettings(settings, state.onboardingComplete).then((result) => {
        if (result.ok) updateSettings({ profileSyncPending: false });
      });
      return;
    }
    void ensureMyProfileRow({
      display_name: settings.displayName?.trim() || "Scholar",
      avatar_emoji: settings.avatarEmoji,
      avatar_image: settings.avatarImage,
      grade_level: settings.gradeLevel,
      school: settings.school,
      study_reason: settings.studyReason,
      focus_subjects: settings.focusSubjects,
      daily_goal: settings.dailyGoal,
    });
    // Runs once per mount; settings are read at that moment only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, myId]);

  // Refresh just the thread list (latest message / ordering) after a send
  // or a Realtime event, without touching the selected thread's messages.
  const refreshThreads = useCallback(async () => {
    const result = await listThreads();
    if (result.ok) {
      setThreads(result.data);
      void refreshMuted();
      const ids = new Set<string>();
      for (const summary of result.data) {
        for (const id of summary.member_ids) ids.add(id);
      }
      const fetched = await getProfilesByIds([...ids]);
      if (fetched.ok) {
        setProfiles((prev) => {
          const next = new Map(prev);
          for (const p of fetched.data) next.set(p.id, p);
          return next;
        });
      }
    }
  }, [refreshMuted]);

  // --- Unified selection (thread / room / hub), kept in sync with the URL
  // so room deep links and refreshes land in the same place. ---

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setSelectedRoomCode(null);
    setRoomHubOpen(false);
  }, []);

  const selectRoom = useCallback(
    (room: StudyRoom) => {
      setSelectedId(null);
      setRoomHubOpen(false);
      setSelectedRoomCode(room.code);
      setProfilePopover(null);
      void navigate({ to: "/chat", search: { room: room.code, rooms: undefined }, replace: true });
    },
    [navigate],
  );

  const openRoomHub = useCallback(() => {
    setSelectedId(null);
    setSelectedRoomCode(null);
    setRoomHubOpen(true);
    setProfilePopover(null);
    void navigate({ to: "/chat", search: { room: undefined, rooms: true }, replace: true });
  }, [navigate]);

  const goHome = useCallback(() => {
    clearSelection();
    setProfilePopover(null);
    void navigate({ to: "/chat", search: { room: undefined, rooms: undefined }, replace: true });
  }, [clearSelection, navigate]);

  // External navigation into /chat (the /study-rooms redirects, shared
  // room links): apply the search params when they change under us.
  useEffect(() => {
    if (search.room && search.room !== selectedRoomCode) {
      setSelectedId(null);
      setRoomHubOpen(false);
      setSelectedRoomCode(search.room);
    } else if (search.rooms && !roomHubOpen) {
      setSelectedId(null);
      setSelectedRoomCode(null);
      setRoomHubOpen(true);
    }
    // Only reacts to the URL; selection handlers set state directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.room, search.rooms]);

  const openThread = useCallback(async (threadId: string) => {
    setSelectedId(threadId);
    setSelectedRoomCode(null);
    setRoomHubOpen(false);
    setProfilePopover(null);
    setThreadError(null);
    setMessageQuery("");
    setMessages([]);
    setMembers([]);
    setMemberRows([]);
    setHasOlderMessages(false);
    setUnreadSince(null);
    setLoadingOlder(false);
    setThreadBusy(true);
    // Item 17: restore this thread's saved draft.
    setDraft(readChatDraft(threadId) ?? "");
    // Item 22: snapshot the last-read marker BEFORE marking read —
    // the local marker is overwritten below, and (theme A) the server
    // marker is overwritten by mark_thread_read, so the server value
    // must be read from the members fetch in this same open, before
    // any mark call runs.
    const localLastRead = readLastReadAt(threadId);
    setUnreadSince(localLastRead);
    const [messagesResult, membersResult] = await Promise.all([
      getThreadMessages(threadId),
      listThreadMembers(threadId),
    ]);
    setThreadBusy(false);
    if (!messagesResult.ok) {
      setThreadError(describeSocialError(messagesResult.error, messagesResult.message));
      return;
    }
    // A full page means older messages may exist (Item 71).
    setHasOlderMessages(messagesResult.data.length >= CHAT_HISTORY_LIMIT);
    // MERGE, never replace (5.2.3 first-message race): a send that
    // landed while this fetch was in flight must survive it.
    setMessages((prev) => mergeMessagesById(prev, messagesResult.data));
    if (membersResult.ok) {
      setMemberRows(membersResult.data);
      setMembers(membersResult.data.map((m) => m.user_id));
      // Item 22: prefer the server read marker for the divider; the
      // local snapshot above is the fallback (migration not run yet).
      const myRow = membersResult.data.find((m) => m.user_id === myId);
      setUnreadSince(myRow?.last_read_at ?? localLastRead);
      // A member added after the page loaded has no profile in the map
      // yet — fetch the open thread's members so they render by name.
      const fetched = await getProfilesByIds(membersResult.data.map((m) => m.user_id));
      if (fetched.ok) {
        setProfiles((prev) => {
          const next = new Map(prev);
          for (const p of fetched.data) next.set(p.id, p);
          return next;
        });
      }
    }
    // Server receipt (theme A) — AFTER the members fetch read the old
    // marker above, otherwise the divider never shows. Falls back to
    // the local marker pre-migration.
    void markThreadReadServer(threadId).then((result) => {
      if (result.ok) lastReadMarkRef.current = Date.now();
    });
  }, []);

  // Item 71: page one step older than the oldest loaded message. The
  // merge re-sorts oldest-first so the new page lands above the current
  // list instead of appending after it.
  const loadOlderMessages = useCallback(async () => {
    if (!selectedId || loadingOlder || !hasOlderMessages) return;
    const oldest = messagesRef.current[0]?.created_at;
    if (!oldest) return;
    setLoadingOlder(true);
    const result = await getThreadMessages(selectedId, oldest);
    setLoadingOlder(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    if (result.data.length < CHAT_HISTORY_LIMIT) setHasOlderMessages(false);
    setMessages((prev) => sortMessagesForDisplay(mergeMessagesById(result.data, prev)));
  }, [selectedId, loadingOlder, hasOlderMessages]);

  // Realtime: one channel per open thread; refetch on any message change.
  useEffect(() => {
    if (!selectedId) return;
    const unsubscribe = subscribeToThread(selectedId, {
      myId: myId ?? undefined,
      getCurrentMessages: () => messagesRef.current,
      onMessagesChange: (next) => {
        setMessages(filterDeletedForMe(next, myId ?? ""));
        void refreshThreads();
        // While reading, mark the thread read as new messages arrive
        // (throttled — at most once per 10s).
        const now = Date.now();
        if (shouldMarkRead(now, lastReadMarkRef.current)) {
          lastReadMarkRef.current = now;
          void markThreadReadServer(selectedId);
        }
        // Receipts need fresh member rows: a member's last_read_at
        // changed, but chat_messages did not, so the message channel
        // alone never refetches them.
        void listThreadMembers(selectedId).then((r) => {
          if (r.ok) setMemberRows(r.data);
        });
      },
    });
    return unsubscribe;
  }, [selectedId, refreshThreads, myId]);

  // Presence + typing for the open thread (chat features, theme A).
  useEffect(() => {
    if (!selectedId || !myId) return;
    setPresence({});
    setTypingUsers([]);
    setPresenceAvailable(false);
    const sub = subscribeToChatPresence(selectedId, myId, myProfile?.display_name ?? "Someone", {
      onPresenceSync: (state) => {
        setPresence(state);
        setPresenceAvailable(true);
        for (const id of Object.keys(state)) recordSeenOnline(id);
      },
      onTypingChange: (typing) => setTypingUsers(typing),
      onPresenceUnavailable: () => setPresenceAvailable(false),
    });
    presenceSubRef.current = sub;
    return () => {
      presenceSubRef.current = null;
      sub.unsubscribe();
    };
  }, [selectedId, myId, myProfile?.display_name]);

  // Chat notifications (5.2.3, item #82): toast for real new messages in threads
  // I am not currently reading. In-app toast always; when the tab is in the
  // background, an opt-in OS notification fires too (mentions-only by
  // default — see `notifyChatMessage`). Never my own sends, never the open
  // thread, never a stranger's message (RLS only delivers my threads).
  // @mentions get their own "mentioned you" toast.
  //
  // Item 69: the thread list also refreshes when the notification
  // channel goes live (a message that arrived between the first load
  // and the subscription produced no event) and whenever the tab
  // regains focus or becomes visible, so the list never sits stale
  // while the page is open.
  useEffect(() => {
    if (!configured || !myId) return;
    const unsubscribe = subscribeToNewMessages(
      (message) => {
        const myThreadIds = new Set(threadsRef.current.map((t) => t.thread.id));
        const myUsername = myUsernameRef.current;
        // Item 72: a null username used to silently disable mention
        // notifications. Match my display-name token too, so members who
        // never claimed a username still get "mentioned you" toasts.
        const myProfile = myId ? profilesRef.current.get(myId) : undefined;
        const myTokens = new Set<string>();
        if (myUsername) myTokens.add(myUsername.toLowerCase());
        if (myProfile) myTokens.add(mentionTokenFor(myProfile).toLowerCase());
        // Item 23: a muted thread never notifies except on a direct
        // @mention of me (shouldNotifyForMessageWithMute extends the
        // base rule — own sends and the open thread still never notify).
        if (
          !shouldNotifyForMessageWithMute(message, {
            myId,
            openThreadId: selectedIdRef.current,
            myThreadIds,
            mutedThreadIds: mutedThreadIdsRef.current,
            myMentionTokens: myTokens,
          })
        ) {
          return;
        }
        const sender = profilesRef.current.get(message.sender_id);
        const thread = threadsRef.current.find((t) => t.thread.id === message.thread_id);
        const threadName = thread ? threadDisplayName(thread, myId, profilesRef.current) : "Chat";
        const senderName = sender?.display_name ?? "Someone";
        const mentioned = extractMentionedUsernames(message.body).some((token) =>
          myTokens.has(token),
        );
        const preview = message.body.length > 80 ? `${message.body.slice(0, 80)}…` : message.body;
        toast(mentioned ? `${senderName} mentioned you` : `${senderName} · ${threadName}`, {
          description: preview,
          action: {
            label: "View",
            onClick: () => void openThread(message.thread_id),
          },
        });
        // Item #82: the OS side — only fires while the tab is hidden and
        // the user opted in (mentions-only by default).
        notifyChatMessage({
          title: mentioned ? `${senderName} mentioned you` : `${senderName} · ${threadName}`,
          body: preview,
          threadId: message.thread_id,
          mentioned,
          onClick: () => void openThread(message.thread_id),
        });
        void refreshThreads();
      },
      () => {
        // Item 69: the channel just went live — close the gap between
        // the first thread-list load and the subscription.
        void refreshThreads();
      },
    );
    return unsubscribe;
  }, [configured, myId, openThread, refreshThreads]);

  // Global presence for DM-row dots (chat features, theme A).
  useEffect(() => {
    if (!configured || !myId) return;
    const unsubscribe = subscribeToGlobalChatPresence(myId, myProfile?.display_name ?? "Someone", {
      onPresenceSync: (state) => {
        setGlobalPresence(state);
        for (const id of Object.keys(state)) recordSeenOnline(id);
      },
    });
    return unsubscribe;
  }, [configured, myId, myProfile?.display_name]);

  // Reactions: live updates for the open thread (chat features, theme C).
  useEffect(() => {
    if (!configured || !myId || !selectedId) return;
    return subscribeToReactions(selectedId, {
      getCurrentMessageIds: () => messagesRef.current.map((m) => m.id),
      onReactionsChange: (reactions) => {
        setReactionsByMessage((prev) => {
          const next = new Map(prev);
          const ids = new Set(messagesRef.current.map((m) => m.id));
          for (const id of ids) next.delete(id);
          for (const r of reactions) {
            const list = next.get(r.message_id) ?? [];
            list.push(r);
            next.set(r.message_id, list);
          }
          return next;
        });
      },
    });
  }, [configured, myId, selectedId]);

  // Reactions: (re)load for the messages on screen — the subscription
  // above only fires on change, so a fresh page needs its own fetch.
  useEffect(() => {
    if (!configured || !myId || !selectedId) return;
    const ids = messagesRef.current.map((m) => m.id);
    if (ids.length === 0) {
      setReactionsByMessage(new Map());
      return;
    }
    let cancelled = false;
    void listReactions(ids).then((result) => {
      if (cancelled || !result.ok) return;
      const grouped = new Map<string, ChatMessageReaction[]>();
      for (const r of result.data) {
        const list = grouped.get(r.message_id) ?? [];
        list.push(r);
        grouped.set(r.message_id, list);
      }
      setReactionsByMessage(grouped);
    });
    return () => {
      cancelled = true;
    };
  }, [configured, myId, selectedId, messages]);

  // Item 69: refresh the thread list when the tab regains focus or
  // becomes visible — a conversation that moved while the tab sat in
  // the background shows up without a reload.
  useEffect(() => {
    if (!configured || !myId) return;
    const onVisible = () => {
      if (!document.hidden) void refreshThreads();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [configured, myId, refreshThreads]);

  // Keep the message list pinned to the latest message.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: smoothScrollBehavior(), block: "end" });
  }, [messages, selectedId]);

  const handleSend = async () => {
    if (!selectedId || !draft.trim() || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    if (selected?.thread.kind === "dm") {
      const otherId = selected.member_ids.find((id) => id !== myId);
      if (otherId && blockedIds.has(otherId)) {
        setThreadError("You can't message this person — they're blocked.");
        setSendBusy(false);
        return;
      }
    }
    const result = await sendMessage(
      selectedId,
      draft,
      replyingTo ? { replyToMessageId: replyingTo.id } : undefined,
    );
    setSendBusy(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    presenceSubRef.current?.setTyping(false);
    clearChatDraft(selectedId);
    setDraft("");
    setReplyingTo(null);
    setMessages((prev) =>
      prev.some((m) => m.id === result.data.id) ? prev : [...prev, result.data],
    );
    void refreshThreads();
  };

  // Shared tail for every media send: append the message or show the error.
  // Returns whether the send landed, so callers can keep the typed
  // caption when an attachment fails instead of discarding it.
  const handleMediaResult = (result: SocialResult<ChatMessage>): boolean => {
    setSendBusy(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return false;
    }
    setMessages((prev) =>
      prev.some((m) => m.id === result.data.id) ? prev : [...prev, result.data],
    );
    void refreshThreads();
    return true;
  };

  const handleAttachFile = async (file: File) => {
    if (!selectedId || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    const sent = handleMediaResult(
      await sendChatMedia(selectedId, file, draft.trim() || undefined),
    );
    // Only clear the caption once the attachment actually sent; on
    // failure the typed text stays put so it can be retried.
    if (sent) {
      clearChatDraft(selectedId);
      setDraft("");
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    if (!selectedId || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    handleMediaResult(await sendChatSticker(selectedId, stickerId));
  };

  const handleSendGif = async (gif: GifResult) => {
    if (!selectedId || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    handleMediaResult(await sendChatGif(selectedId, gif));
  };

  const handleSendVoiceNote = async (blob: Blob, durationMs: number) => {
    if (!selectedId || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    handleMediaResult(await sendVoiceNote(selectedId, blob, durationMs));
  };

  const handleDeleteMessage = async (messageId: string) => {
    const result = await deleteMessage(messageId);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    void refreshThreads();
  };

  const handleDeleteForMe = async (messageId: string) => {
    const result = await deleteMessageForMe(messageId);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    void refreshThreads();
  };

  const handleSaveEdit = async (body: string) => {
    if (!editingMessageId) return;
    setSavingEdit(true);
    const result = await editMessage(editingMessageId, body);
    setSavingEdit(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMessages((prev) => prev.map((m) => (m.id === result.data.id ? result.data : m)));
    setEditingMessageId(null);
    void refreshThreads();
  };

  const handlePinToggle = async (message: ChatMessage) => {
    const result = await setMessagePin(message.id, !message.pinned_at);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMessages((prev) => prev.map((m) => (m.id === result.data.id ? result.data : m)));
  };

  const handleForwardPick = async (threadId: string) => {
    if (!forwardingMessage) return;
    const result = await forwardMessage(forwardingMessage, threadId);
    setForwardingMessage(null);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    if (threadId === selectedId) {
      setMessages((prev) =>
        prev.some((m) => m.id === result.data.id) ? prev : [...prev, result.data],
      );
    }
    void refreshThreads();
  };

  const jumpToMessage = async (messageId: string) => {
    const el = document.getElementById(`message-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: smoothScrollBehavior(), block: "center" });
      return;
    }
    // Original is older than the loaded page: resolve it, then page
    // older until it loads (or give up silently after one page).
    const found = await getMessageById(messageId);
    if (found.ok) void loadOlderMessages();
  };

  const handleSendThreadReply = async (body: string) => {
    if (!selectedId || !threadParentId) return;
    const result = await sendMessage(selectedId, body, { replyToMessageId: threadParentId });
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMessages((prev) =>
      prev.some((m) => m.id === result.data.id) ? prev : [...prev, result.data],
    );
    void refreshThreads();
  };

  // Item 23: mute / unmute the open thread.
  const handleToggleMute = useCallback(async () => {
    if (!selectedId) return;
    const next = !isThreadMutedForMe(memberRows, myId ?? "");
    const result = await setThreadMuted(selectedId, next);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setMemberRows((prev) => prev.map((m) => (m.user_id === myId ? { ...m, muted: next } : m)));
    toast.success(next ? "Muted — only @mentions will notify" : "Unmuted");
    void refreshMuted();
  }, [selectedId, memberRows, myId, refreshMuted]);

  // Chat safety (theme E): block/unblock from a thread, and confirm a report.
  const handleBlockFromChat = async (userId: string) => {
    const profile = profiles.get(userId);
    const name = profile?.display_name ?? "this person";
    const isBlocked = blockedIds.has(userId);
    const result = isBlocked ? await unblockUserFromChat(userId) : await blockUserFromChat(userId);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(isBlocked ? `Unblocked ${name}` : `Blocked ${name}`);
    const blocked = await getBlockedUserIds();
    if (blocked.ok) setBlockedIds(new Set(blocked.data));
    void refreshThreads();
  };

  const handleConfirmReport = async (reason: string) => {
    if (!reportTarget) return;
    const result =
      reportTarget.message !== undefined
        ? await reportMessage(reportTarget.message.id, reason)
        : await reportUser(reportTarget.userId, reason, selectedId ?? undefined);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("Report sent — thanks for flagging this.");
    setReportTarget(null);
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    // Optimistic: flip it locally, the subscription corrects it.
    setReactionsByMessage((prev) => {
      const next = new Map(prev);
      const list = [...(next.get(messageId) ?? [])];
      const at = list.findIndex((r) => r.user_id === myId && r.emoji === emoji);
      if (at !== -1) list.splice(at, 1);
      else if (myId)
        list.push({
          message_id: messageId,
          user_id: myId,
          emoji,
          created_at: new Date().toISOString(),
        });
      next.set(messageId, list);
      return next;
    });
    const result = await toggleReaction(messageId, emoji);
    if (result.ok) {
      setReactionsByMessage((prev) => new Map(prev).set(messageId, result.data));
    } else {
      setThreadError(describeSocialError(result.error, result.message));
    }
  };

  // Item 8: cross-thread search. A leading "@name" is an author search:
  // the name resolves to sender ids from the loaded profiles and the
  // rest of the query (if any) filters their messages' bodies.
  const runGlobalSearch = useCallback(
    async (query: string) => {
      setGlobalSearchQuery(query);
      const trimmed = query.trim();
      setGlobalSearchContacts(
        searchContacts(profilesRef.current.values(), trimmed).map(toChatSearchContact),
      );
      if (!trimmed) {
        setGlobalSearchHits([]);
        setGlobalSearchError(null);
        return;
      }
      setGlobalSearchLoading(true);
      setGlobalSearchError(null);
      let authorIds: string[] | undefined;
      let bodyQuery = trimmed;
      if (trimmed.startsWith("@")) {
        const [authorToken, ...rest] = trimmed.split(/\s+/);
        authorIds = resolveAuthorIds(profilesRef.current.values(), authorToken);
        bodyQuery = rest.join(" ");
      }
      const result = await searchChatMessages(bodyQuery, authorIds ? { authorIds } : undefined);
      setGlobalSearchLoading(false);
      if (!result.ok) {
        setGlobalSearchError(describeSocialError(result.error, result.message));
        return;
      }
      const myIdForNames = myId ?? "";
      setGlobalSearchHits(
        result.data.map((message) => {
          const thread = threadsRef.current.find((t) => t.thread.id === message.thread_id);
          return {
            message,
            threadName: thread
              ? threadDisplayName(thread, myIdForNames, profilesRef.current)
              : "Chat",
            senderName: profilesRef.current.get(message.sender_id)?.display_name ?? "Someone",
            snippet: searchSnippet(message.body, bodyQuery),
          };
        }),
      );
    },
    [myId],
  );

  const handleCreateDM = async (friendId: string) => {
    setThreadError(null);
    const allowed = await canMessageUser(friendId);
    if (!allowed.ok || !allowed.data) {
      setThreadError(
        allowed.ok
          ? "You can't message this person — they're blocked. Unblock them from the Friends page to message them again."
          : describeSocialError(allowed.error, allowed.message),
      );
      return;
    }
    const result = await createDM(friendId);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    await refreshThreads();
    void openThread(result.data.id);
  };

  const handleCreateGroup = async () => {
    setGroupError(null);
    const picks = validateGroupMemberIds(groupPicks, myId ?? "");
    if (!picks.ok) {
      setGroupError(picks.error);
      return;
    }
    setGroupBusy(true);
    const result = await createGroup(groupTitle, picks.memberIds);
    setGroupBusy(false);
    if (!result.ok) {
      setGroupError(describeSocialError(result.error, result.message));
      return;
    }
    setGroupTitle("");
    setGroupPicks([]);
    setShowGroupForm(false);
    await refreshThreads();
    void openThread(result.data.id);
  };

  const handleAddMember = async () => {
    if (!selectedId || !addPick) return;
    setAddBusy(true);
    const result = await addGroupMember(selectedId, addPick);
    setAddBusy(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setAddPick("");
    void openThread(selectedId);
    void refreshThreads();
  };

  // Group management (Item 67).
  const handleLeaveGroup = async () => {
    if (!selectedId) return;
    setGroupManageBusy(true);
    const result = await leaveThread(selectedId);
    setGroupManageBusy(false);
    setLeaveConfirmOpen(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("You left the group");
    clearSelection();
    void refreshThreads();
  };

  const handleRemoveMember = async () => {
    if (!selectedId || !removeTarget) return;
    setGroupManageBusy(true);
    const result = await removeGroupMember(selectedId, removeTarget.id);
    setGroupManageBusy(false);
    const name = removeTarget.name;
    setRemoveTarget(null);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(`Removed ${name} from the group`);
    void openThread(selectedId);
    void refreshThreads();
  };

  const handleRenameGroup = async () => {
    if (!selectedId) return;
    const title = groupRenameInputRef.current?.value ?? "";
    setGroupManageBusy(true);
    const result = await renameGroup(selectedId, title);
    setGroupManageBusy(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("Group renamed");
    void refreshThreads();
  };

  const handleDeleteGroup = async () => {
    if (!selectedId) return;
    setGroupManageBusy(true);
    const result = await deleteGroupThread(selectedId);
    setGroupManageBusy(false);
    setDeleteConfirmOpen(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("Group deleted");
    clearSelection();
    void refreshThreads();
  };

  const handleGroupIconFile = async (file: File | undefined) => {
    if (!file || !selectedId) return;
    const valid = validateImageFile(file);
    if (!valid.ok) {
      setThreadError(valid.error);
      return;
    }
    // Item 74: remember the old icon so it can be deleted from storage
    // once the new one is stored — replaced icons used to orphan forever.
    const previousIcon = selected?.thread.icon_image ?? null;
    const uploaded = await uploadGroupIcon(file, selectedId);
    if (!uploaded.ok) {
      setThreadError(describeSocialError(uploaded.error, uploaded.message));
      return;
    }
    const updated = await setGroupIcon(selectedId, uploaded.data);
    if (!updated.ok) {
      setThreadError(describeSocialError(updated.error, updated.message));
      return;
    }
    void deleteGroupIconFile(previousIcon);
    toast.success("Group icon updated");
    void refreshThreads();
  };

  const openProfile = useCallback((userId: string, event: React.MouseEvent) => {
    const known = profilesRef.current.get(userId);
    setProfilePopover({
      userId,
      fallbackName: known?.display_name ?? "Someone",
      anchor: anchorProfilePopover(event.clientX, event.clientY),
    });
  }, []);

  const friendProfiles = friendIds
    .map((id) => profiles.get(id))
    .filter((p): p is PublicProfileSummary | SocialProfile => Boolean(p));
  const friendIdSet = useMemo(() => new Set(friendIds), [friendIds]);
  const addableFriends = friendProfiles.filter((p) => !members.includes(p.id));
  const selectedName = selected && myId ? threadDisplayName(selected, myId, profiles) : "";
  const selectedIsGroup = selected?.thread.kind === "group";
  const selectedOtherId =
    selected?.thread.kind === "dm" && myId
      ? selected.member_ids.find((id) => id !== myId)
      : undefined;
  const selectedOther = selectedOtherId ? (profiles.get(selectedOtherId) ?? null) : null;
  const myThreadRole = myId ? (memberRows.find((m) => m.user_id === myId)?.role ?? null) : null;
  // Item 73: built from thread member ids, not from the profiles map —
  // a member with no profile row is still mentionable (as "Someone"),
  // instead of being silently dropped from the popup.
  const mentionable = members
    .filter((id) => id !== myId)
    .map((id) => profiles.get(id) ?? fallbackMentionProfile(id));

  const isUnread = useCallback(
    (summary: ChatThreadSummary) =>
      myId != null && isThreadUnread(summary, myId, readLastReadAt(summary.thread.id)),
    [myId],
  );

  // Conversation-list search (Discord's "Find or start a conversation").
  // Chat safety (theme E): DM threads with a blocked user never render.
  const visibleThreads = useMemo(() => {
    const unblocked = filterBlockedThreads(threads, blockedIds, myId ?? "");
    const query = threadQuery.trim().toLowerCase();
    if (!query || !myId) return unblocked;
    return unblocked.filter((summary) =>
      threadDisplayName(summary, myId, profiles).toLowerCase().includes(query),
    );
  }, [threads, threadQuery, myId, profiles, blockedIds]);

  // Header search: filters the loaded messages of the open thread.
  // Chat safety (theme E): a blocked member's lines never render.
  const visibleMessages = useMemo(() => {
    const unblocked = filterBlockedMessages(messages, blockedIds);
    const query = messageQuery.trim().toLowerCase();
    if (!query) return unblocked;
    return unblocked.filter((m) => m.body.toLowerCase().includes(query));
  }, [messages, messageQuery, blockedIds]);
  const messagesById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const openThreadView = threadParentId
    ? getThreadMessagesForParent(messages, threadParentId)
    : null;
  const searchResultCount =
    messageQuery.trim() && messages.length > 0
      ? `${visibleMessages.length} of ${messages.length} loaded`
      : null;

  // Fetch a preview once per text message that contains a link.
  useEffect(() => {
    if (!configured || !selectedId) return;
    for (const message of visibleMessages) {
      if (message.kind && message.kind !== "text") continue;
      const url = firstUrlInText(message.body);
      if (!url || linkPreviews.has(message.id) || previewLoading.has(message.id)) continue;
      setPreviewLoading((prev) => new Set(prev).add(message.id));
      void fetchLinkPreview(url).then((result) => {
        setPreviewLoading((prev) => {
          const next = new Set(prev);
          next.delete(message.id);
          return next;
        });
        if (result.ok && (result.data.title || result.data.description || result.data.image_url)) {
          setLinkPreviews((prev) => new Map(prev).set(message.id, result.data));
        }
        // Any failure (incl. function not deployed) = no card, plain link stays. Never an error toast.
      });
    }
  }, [configured, selectedId, visibleMessages, linkPreviews, previewLoading]);

  const headerAvatar = selected ? (
    selectedOther ? (
      <button
        type="button"
        onClick={(event) => {
          if (selectedOtherId) openProfile(selectedOtherId, event);
        }}
        aria-label={`View ${selectedOther.display_name}'s profile`}
        className="shrink-0 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary"
      >
        <SocialAvatar
          avatarEmoji={selectedOther.avatar_emoji}
          avatarImage={selectedOther.avatar_image}
          displayName={selectedOther.display_name}
          size="sm"
          className="size-10 rounded-full text-xl"
        />
      </button>
    ) : selected.thread.icon_image ? (
      <img
        src={selected.thread.icon_image}
        referrerPolicy="no-referrer"
        alt=""
        aria-hidden
        className="size-10 shrink-0 rounded-xl border border-border object-cover shadow-sheet"
      />
    ) : (
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl border border-border text-sm font-semibold text-ink shadow-sheet",
          groupTileColor(selected.thread.id),
        )}
        aria-hidden
      >
        {selectedName.charAt(0).toUpperCase()}
      </span>
    )
  ) : null;

  // The member panel (group settings + member list) is shared by the
  // desktop aside and the mobile sheet below — one copy of the JSX,
  // two mounts, so leaving a group or the admin controls never drift
  // between the two. The sheet mount is below-`xl` only (see
  // `useIsBelowXl`); the aside is `xl:flex` only.
  const memberPanel = selected ? (
    <>
      {selectedIsGroup && (
        <div className="space-y-3 border-b border-border px-4 py-4">
          <h3 className="eyebrow px-1">Group settings</h3>
          {myThreadRole === "admin" ? (
            <div className="flex gap-2">
              <Input
                key={selected.thread.id}
                ref={groupRenameInputRef}
                defaultValue={selected.thread.title ?? ""}
                maxLength={100}
                disabled={!configured || groupManageBusy}
                aria-label="Group name"
                className="min-h-11 min-w-0 flex-1"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleRenameGroup()}
                disabled={!configured || groupManageBusy}
                className="min-h-11 shrink-0"
              >
                Rename
              </Button>
            </div>
          ) : (
            <p className="px-1 text-xs leading-5 text-muted-foreground">
              Only the group admin can rename it, remove members or delete it.
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setLeaveConfirmOpen(true)}
              disabled={!configured || groupManageBusy}
              className="flex-1"
            >
              Leave group
            </Button>
            {myThreadRole === "admin" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={!configured || groupManageBusy}
                className="flex-1 text-destructive hover:text-destructive"
              >
                Delete group
              </Button>
            )}
          </div>
        </div>
      )}
      <ChatMemberList
        memberIds={members}
        myId={myId ?? ""}
        profiles={profiles}
        isGroup={selectedIsGroup ?? false}
        onMessage={(userId) => void handleCreateDM(userId)}
        friendIds={friendIdSet}
        onAvatarClick={openProfile}
        onlineIds={new Set(Object.keys(presence))}
        lastSeenById={new Map(members.map((id) => [id, readLastSeenOnline(id)] as const))}
        presenceAvailable={presenceAvailable}
        blockedIds={blockedIds}
        onBlock={(userId) => void handleBlockFromChat(userId)}
        isAdmin={selectedIsGroup === true && myThreadRole === "admin"}
        onRemoveMember={(userId) => {
          const profile = profiles.get(userId);
          setRemoveTarget({
            id: userId,
            name: profile?.display_name ?? "this member",
          });
        }}
        addMember={
          selectedIsGroup && addableFriends.length > 0 ? (
            <div className="mb-4 space-y-2.5 border-b border-border pb-4">
              <Label htmlFor="add-member" className="block eyebrow">
                Add a friend
              </Label>
              <select
                id="add-member"
                value={addPick}
                onChange={(event) => setAddPick(event.target.value)}
                disabled={!configured || addBusy}
                aria-label="Add a friend to this group"
                className="min-h-11 w-full rounded-2xl border border-input bg-surface px-3.5 py-2.5 text-sm transition-paper focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
              >
                <option value="">Add a friend…</option>
                {addableFriends.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.display_name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => void handleAddMember()}
                disabled={!addPick || addBusy}
              >
                <UserPlus className="size-4" aria-hidden />
                Add
              </Button>
            </div>
          ) : undefined
        }
      />
    </>
  ) : null;

  const somethingSelected = selectedId !== null || selectedRoomCode !== null || roomHubOpen;

  return (
    // Full-bleed under the shell's floating header (+ mobile nav): the
    // shell column is min-h-screen with a sticky header, and <main> is
    // flex-1/min-h-0, so this root taking flex-1/min-h-0 (with every
    // column scrolling internally) pins the composer to the viewport
    // bottom at any header height — no fixed dvh arithmetic to drift
    // when the header wraps.
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {!configured && (
        <p className="mx-3 mb-3 mt-3 shrink-0 rounded-2xl border border-warning/50 bg-warning/10 px-5 py-4 text-sm leading-6 text-foreground sm:mx-5 lg:mx-6">
          Chat is off in this build — Supabase isn&apos;t configured, so there&apos;s no account to
          message from. Solo study still works as normal.
        </p>
      )}

      {loadError && (
        <p className="mx-3 mb-3 mt-3 shrink-0 rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm leading-6 text-destructive sm:mx-5 lg:mx-6">
          {loadError}
        </p>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center p-6" role="status">
          <div className="panel w-full max-w-sm space-y-3 p-6 text-center">
            <div className="skeleton mx-auto h-4 w-2/5" aria-hidden />
            <div className="skeleton mx-auto h-4 w-3/5" aria-hidden />
            <p className="text-sm text-muted-foreground">Loading your chats…</p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Far-left rail: DM home, conversations, study rooms, create. */}
          <ChatRail
            threads={threads}
            myId={myId ?? ""}
            profiles={profiles}
            selectedId={selectedId}
            isUnread={isUnread}
            onSelectThread={(threadId) => void openThread(threadId)}
            onHome={() => goHome()}
            homeSelected={selectedId === null && selectedRoomCode === null && !roomHubOpen}
            onCreateGroup={() => setShowGroupForm((v) => !v)}
            studyRooms={myRooms.map((entry) => entry.room)}
            selectedRoomCode={selectedRoomCode}
            onOpenStudyRoom={(room) => selectRoom(room)}
          />

          {/* Second column: conversation list, rooms, friends, new group. */}
          <div
            className={cn(
              "flex w-full min-w-0 flex-col border-r border-border bg-surface-2/50 lg:w-72 lg:shrink-0",
              somethingSelected && "hidden lg:flex",
            )}
          >
            <div className="shrink-0 px-3.5 pb-2 pt-4">
              <h1 className="mb-3 font-display text-xl font-bold tracking-tight">Chat</h1>
              <div className="relative">
                <Input
                  type="search"
                  value={threadQuery}
                  onChange={(event) => setThreadQuery(event.target.value)}
                  placeholder="Find or start a conversation"
                  aria-label="Find a conversation"
                  className="rounded-full pr-10"
                />
                <span
                  className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
                  aria-hidden
                >
                  <Search className="size-4" aria-hidden />
                </span>
              </div>
            </div>

            <div className="shrink-0 space-y-0.5 px-2.5 pb-2">
              <Link
                to="/friends"
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                Friends
              </Link>
            </div>

            <div className="flex shrink-0 items-center justify-between px-4 pb-1 pt-2">
              <h2 className="eyebrow">Direct Messages</h2>
              <button
                type="button"
                onClick={() => setShowGroupForm((v) => !v)}
                aria-label={showGroupForm ? "Hide new group form" : "Create a group chat"}
                aria-expanded={showGroupForm}
                className="hit-44 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <Plus className="size-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-3">
              {visibleThreads.length === 0 && threadQuery.trim() ? (
                <p className="px-4 py-4 text-sm leading-6 text-muted-foreground">
                  No conversations match “{threadQuery.trim()}”.
                </p>
              ) : (
                <ChatThreadList
                  threads={visibleThreads}
                  myId={myId ?? ""}
                  profiles={profiles}
                  selectedId={selectedId}
                  isUnread={isUnread}
                  onSelect={(threadId) => void openThread(threadId)}
                  onAvatarClick={openProfile}
                  presence={
                    configured
                      ? {
                          onlineIds: new Set(Object.keys(globalPresence)),
                          lastSeenById: new Map(
                            visibleThreads.flatMap((s) =>
                              s.member_ids.map((id) => [id, readLastSeenOnline(id)] as const),
                            ),
                          ),
                        }
                      : null
                  }
                  isMuted={(summary) => mutedThreadIds.has(summary.thread.id)}
                />
              )}

              <StudyRoomList
                rooms={myRooms.map((entry) => entry.room)}
                selectedCode={selectedRoomCode}
                onSelect={(room) => selectRoom(room)}
                onBrowse={() => openRoomHub()}
              />

              <div className="mt-4 px-2.5">
                <h3 className="eyebrow px-2 pb-2">Message a friend</h3>
                {friendProfiles.length === 0 ? (
                  <p className="px-2 py-2 text-sm leading-6 text-muted-foreground">
                    No friends yet — add friends from the Friends page first, then you can message
                    them here.
                  </p>
                ) : (
                  <ul className="space-y-0.5">
                    {friendProfiles.map((profile) => (
                      <li
                        key={profile.id}
                        className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-surface-2"
                      >
                        <SocialAvatar
                          avatarEmoji={profile.avatar_emoji}
                          avatarImage={profile.avatar_image}
                          displayName={profile.display_name}
                          size="sm"
                          className="rounded-full"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1 truncate text-sm font-medium">
                            <span className="truncate">{profile.display_name}</span>
                            {profile.is_verified ? <VerifiedBadge /> : null}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {displayHandle(profile)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleCreateDM(profile.id)}
                          disabled={!configured}
                          aria-label={`Message ${profile.display_name}`}
                          className="hit-44 size-9 shrink-0 rounded-full px-0"
                        >
                          <MessageCircle className="size-4" aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4 px-2.5">
                {showGroupForm ? (
                  <div>
                    <div className="flex items-center justify-between px-2 pb-2">
                      <h3 className="eyebrow">New group (up to 20 people)</h3>
                      <button
                        type="button"
                        onClick={() => setShowGroupForm(false)}
                        aria-label="Hide new group form"
                        className="hit-44 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </div>
                    <div className="panel-quiet space-y-4 p-4">
                      <div>
                        <Label htmlFor="group-title">Group name</Label>
                        <Input
                          id="group-title"
                          value={groupTitle}
                          onChange={(event) => setGroupTitle(event.target.value)}
                          placeholder="e.g. Science cram crew"
                          maxLength={100}
                          disabled={!configured}
                          className="mt-1"
                        />
                      </div>
                      {friendProfiles.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          Add friends first — groups can only include your friends.
                        </p>
                      ) : (
                        <fieldset>
                          <legend className="text-sm font-medium">
                            Pick friends ({groupPicks.length}/19)
                          </legend>
                          <div className="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto">
                            {friendProfiles.map((profile) => {
                              const checked = groupPicks.includes(profile.id);
                              const capped = !checked && groupPicks.length >= 19;
                              return (
                                <label
                                  key={profile.id}
                                  className={cn(
                                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-surface-2",
                                    capped && "cursor-not-allowed opacity-50",
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={capped || !configured}
                                    onChange={(event) =>
                                      setGroupPicks((prev) =>
                                        event.target.checked
                                          ? [...prev, profile.id]
                                          : prev.filter((id) => id !== profile.id),
                                      )
                                    }
                                    className="size-5 shrink-0 accent-primary"
                                  />
                                  <span className="truncate">{profile.display_name}</span>
                                  {profile.is_verified ? (
                                    <VerifiedBadge className="size-3.5" />
                                  ) : null}
                                  <span className="truncate text-xs text-muted-foreground">
                                    {displayHandle(profile)}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      )}
                      {groupError && <p className="text-sm text-destructive">{groupError}</p>}
                      <Button
                        className="w-full"
                        onClick={() => void handleCreateGroup()}
                        disabled={!configured || groupBusy}
                      >
                        <Plus className="size-4" aria-hidden />
                        {groupBusy ? "Creating group…" : "Create group"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowGroupForm(true)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    New group chat
                  </button>
                )}
              </div>
            </div>

            {/* Bottom user panel (Discord's bottom-left user card). */}
            <div className="flex shrink-0 items-center gap-3 border-t border-border bg-surface px-4 py-3">
              <button
                type="button"
                onClick={(event) => {
                  if (myId) openProfile(myId, event);
                }}
                aria-label="View my profile"
                className="shrink-0 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary"
              >
                {myProfile ? (
                  <SocialAvatar
                    avatarEmoji={myProfile.avatar_emoji}
                    avatarImage={myProfile.avatar_image}
                    displayName={myProfile.display_name}
                    size="sm"
                    className="rounded-full"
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
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {myProfile?.display_name ?? "You"}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {myProfile ? displayHandle(myProfile) : "Signed in"}
                </span>
              </span>
              <Link
                to="/settings"
                aria-label="Settings"
                className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Settings className="size-4" aria-hidden />
              </Link>
            </div>
          </div>

          {/* Main center area: thread, room, or hub. */}
          <div
            className={cn(
              "relative flex min-w-0 flex-1 flex-col bg-background",
              !somethingSelected && "hidden lg:flex",
            )}
          >
            {selectedRoomCode ? (
              <StudyRoomPane
                key={selectedRoomCode}
                code={selectedRoomCode}
                onExit={() => goHome()}
              />
            ) : roomHubOpen ? (
              <StudyRoomsHubPane onOpenRoom={(room) => selectRoom(room)} />
            ) : !selected ? (
              <div className="flex flex-1 items-center justify-center px-6 py-10">
                <div className="empty-state w-full max-w-md">
                  <span className="icon-tile size-14 bg-primary/10 text-primary" aria-hidden>
                    <MessageCircle className="size-6" />
                  </span>
                  <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
                    Pick a chat to read it
                  </h2>
                  <p className="text-sm leading-6">
                    {threads.length > 0
                      ? `${threads.length} conversation${threads.length === 1 ? "" : "s"} on the left${
                          threads.filter(isUnread).length > 0
                            ? `, ${threads.filter(isUnread).length} unread`
                            : ""
                        }. Open one, or message a friend to start a new one.`
                      : "No conversations yet — message a friend to start the first one."}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="outline" size="sm" className="min-h-11" asChild>
                      <Link to="/friends">Find friends</Link>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setShowGroupForm(true)}
                    >
                      <Plus className="size-4" aria-hidden /> New group chat
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <ChatSearchPanel
                  open={globalSearchOpen}
                  query={globalSearchQuery}
                  onQueryChange={(query) => void runGlobalSearch(query)}
                  loading={globalSearchLoading}
                  error={globalSearchError}
                  hits={globalSearchHits}
                  contacts={globalSearchContacts}
                  onSelectHit={(hit) => {
                    setGlobalSearchOpen(false);
                    const messageId = hit.message.id;
                    void openThread(hit.message.thread_id).then(() => {
                      // The hit may be older than the loaded latest-100
                      // page — say so instead of silently landing on the
                      // newest messages.
                      if (!messagesRef.current.some((m) => m.id === messageId)) {
                        toast(
                          "That message is older than the loaded history — use “Load older messages” to reach it.",
                        );
                      }
                    });
                  }}
                  onSelectContact={(contact) => {
                    setGlobalSearchOpen(false);
                    void handleCreateDM(contact.id);
                  }}
                  onClose={() => setGlobalSearchOpen(false)}
                />
                <ChatHeaderBar
                  avatar={headerAvatar}
                  title={
                    <>
                      <span className="truncate">{selectedName}</span>
                      {selectedOther?.is_verified ? <VerifiedBadge /> : null}
                    </>
                  }
                  subtitle={
                    selectedIsGroup
                      ? `${members.length} member${members.length === 1 ? "" : "s"}`
                      : "Direct message"
                  }
                  onBack={() => clearSelection()}
                  searchQuery={messageQuery}
                  onSearchQuery={setMessageQuery}
                  searchResultCount={searchResultCount}
                  membersOpen={membersOpen}
                  onToggleMembers={() => setMembersOpen((v) => !v)}
                  muted={isThreadMutedForMe(memberRows, myId ?? "")}
                  onToggleMute={() => void handleToggleMute()}
                  onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
                  canEditGroupIcon={
                    selectedIsGroup === true &&
                    myThreadRole === "admin" &&
                    // Item 74: icons aren't available in the demo — hide
                    // the pencil instead of offering a button that fails.
                    !hasDemoSocial()
                  }
                  onEditGroupIcon={() => groupIconInputRef.current?.click()}
                />

                <ChatPinnedStrip
                  pinned={pinnedMessages(messages)}
                  profiles={profiles}
                  myId={myId ?? ""}
                  onJumpToMessage={(id) => void jumpToMessage(id)}
                  onUnpin={(m) => void handlePinToggle(m)}
                />

                {threadBusy ? (
                  <p
                    className="flex-1 px-6 py-10 text-center text-sm text-muted-foreground"
                    role="status"
                  >
                    Loading messages…
                  </p>
                ) : (
                  <ChatMessageList
                    messages={visibleMessages}
                    myId={myId ?? ""}
                    profiles={profiles}
                    onDeleteMessage={(messageId) => void handleDeleteMessage(messageId)}
                    endRef={messagesEndRef}
                    onAvatarClick={openProfile}
                    hasOlder={hasOlderMessages}
                    loadingOlder={loadingOlder}
                    onLoadOlder={() => void loadOlderMessages()}
                    messagesById={messagesById}
                    onReply={(m) => setReplyingTo(m)}
                    onForward={(m) => setForwardingMessage(m)}
                    onPinToggle={(m) => void handlePinToggle(m)}
                    onEdit={(m) => setEditingMessageId(m.id)}
                    onDeleteForMe={(m) => void handleDeleteForMe(m.id)}
                    onOpenThread={(m) => setThreadParentId(m.id)}
                    onJumpToMessage={(id) => void jumpToMessage(id)}
                    editingMessageId={editingMessageId}
                    onSaveEdit={(body) => void handleSaveEdit(body)}
                    onCancelEdit={() => setEditingMessageId(null)}
                    savingEdit={savingEdit}
                    typingNames={typingUsers.map(
                      (u) => profiles.get(u.user_id)?.display_name ?? "Someone",
                    )}
                    members={memberRows}
                    reactionsByMessage={reactionsByMessage}
                    onToggleReaction={(messageId, emoji) =>
                      void handleToggleReaction(messageId, emoji)
                    }
                    linkPreviews={linkPreviews}
                    previewLoading={previewLoading}
                    onReportMessage={(message) => setReportTarget({ message })}
                    unreadDividerIndex={
                      messageQuery.trim()
                        ? null
                        : findFirstUnreadIndex(visibleMessages, unreadSince, myId ?? "")
                    }
                  />
                )}

                {threadError && (
                  <p className="mx-3 mb-2 shrink-0 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm leading-6 text-destructive sm:mx-5">
                    {threadError}
                  </p>
                )}

                {replyingTo && (
                  <div className="mx-3 mb-1 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-2 text-xs sm:mx-5">
                    <span className="min-w-0 truncate text-muted-foreground">
                      Replying to {profiles.get(replyingTo.sender_id)?.display_name ?? "Someone"}:{" "}
                      {replyingTo.body.length > 80
                        ? `${replyingTo.body.slice(0, 80)}…`
                        : replyingTo.body}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="press min-h-9 shrink-0 rounded-full px-3 py-1.5 font-semibold text-primary transition-colors hover:bg-primary/10"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <ChatComposer
                  value={draft}
                  onChange={handleDraftChange}
                  onSend={() => void handleSend()}
                  disabled={!configured}
                  sending={sendBusy}
                  mentionable={mentionable}
                  onTypingChange={(isTyping) => presenceSubRef.current?.setTyping(isTyping)}
                  onAttachFile={(file) => void handleAttachFile(file)}
                  onSendSticker={(stickerId) => void handleSendSticker(stickerId)}
                  onSendGif={(gif) => void handleSendGif(gif)}
                  onSendVoiceNote={(blob, durationMs) => void handleSendVoiceNote(blob, durationMs)}
                />
                {forwardingMessage && (
                  <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
                    <ChatForwardPicker
                      message={forwardingMessage}
                      targets={threads.map((t) => ({
                        id: t.thread.id,
                        title: threadDisplayName(t, myId ?? "", profiles),
                        kind: t.thread.kind,
                      }))}
                      onPick={(id) => void handleForwardPick(id)}
                      onCancel={() => setForwardingMessage(null)}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right sidebar: thread pane while a thread is open, else the member list. */}
          {selected && openThreadView ? (
            <ChatThreadPane
              parent={openThreadView.parent}
              replies={getReplies(messages, openThreadView.parent.id)}
              profiles={profiles}
              myId={myId ?? ""}
              onClose={() => setThreadParentId(null)}
              onSendReply={(body) => void handleSendThreadReply(body)}
              sending={sendBusy}
              messagesById={messagesById}
            />
          ) : (
            selected &&
            membersOpen && (
              <aside className="hidden w-72 shrink-0 flex-col border-l border-border bg-surface xl:flex">
                {memberPanel}
              </aside>
            )
          )}

          {/* Below xl: the same panel as a sheet — the only way to
              reach group members, leave a group, or the admin controls
              without squeezing the conversation. Below-`xl` only, so
              the Radix modal never mounts beside the inline aside. */}
          {selected && belowXl && (
            <Sheet open={membersOpen} onOpenChange={setMembersOpen}>
              <SheetContent side="right" className="p-0">
                <SheetHeader className="px-4 pt-4 text-left">
                  <SheetTitle>{selectedName}</SheetTitle>
                  <SheetDescription className="sr-only">
                    {selectedIsGroup
                      ? "Members and settings for this group."
                      : "Members of this conversation."}
                  </SheetDescription>
                </SheetHeader>
                <div className="flex min-h-0 flex-1 flex-col">{memberPanel}</div>
              </SheetContent>
            </Sheet>
          )}
        </div>
      )}

      {/* Hidden file picker for the group icon (admins only). */}
      <input
        ref={groupIconInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          void handleGroupIconFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {profilePopover && (
        <ProfilePopover
          userId={profilePopover.userId}
          fallbackName={profilePopover.fallbackName}
          anchor={profilePopover.anchor}
          onClose={() => setProfilePopover(null)}
          onOpenThread={(threadId) => void openThread(threadId)}
          onReportUser={(userId) => setReportTarget({ userId })}
        />
      )}

      <ConfirmDialog
        open={leaveConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setLeaveConfirmOpen(false);
        }}
        title={`Leave “${selectedName}”?`}
        description="You'll stop seeing this group's messages. If you're the admin, the earliest-joined member left becomes the admin instead. If you're the last one here, the group is deleted."
        confirmLabel="Leave group"
        destructive
        onConfirm={() => handleLeaveGroup()}
      />
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={`Remove ${removeTarget?.name ?? "this member"}?`}
        description="They'll stop seeing this group's messages. They can be added back later."
        confirmLabel="Remove from group"
        destructive
        onConfirm={() => handleRemoveMember()}
      />
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirmOpen(false);
        }}
        title={`Delete “${selectedName}”?`}
        description="The group, its members and all its messages are deleted for everyone. This can't be undone."
        confirmLabel="Delete group"
        destructive
        onConfirm={() => handleDeleteGroup()}
      />

      {reportTarget && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setReportTarget(null);
          }}
        >
          <DialogContent className="max-w-sm">
            <DialogTitle>Report {reportTarget.message ? "message" : "person"}</DialogTitle>
            <DialogDescription>
              Choose a reason. Reports go to a moderator — the person won&apos;t know you reported
              them.
            </DialogDescription>
            <div className="mt-4 space-y-1" role="radiogroup" aria-label="Report reason">
              {CHAT_REPORT_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-surface-2"
                >
                  <input
                    type="radio"
                    name="report-reason"
                    checked={reportReason === reason}
                    onChange={() => setReportReason(reason)}
                    className="size-5 shrink-0 accent-primary"
                  />
                  {reason}
                </label>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setReportTarget(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void handleConfirmReport(reportReason)}>
                Report
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
