import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { SocialAvatar } from "@/components/social/social-avatar";
import { VerifiedBadge } from "@/components/social/profile-chip";
import {
  ChatComposer,
  ChatHeaderBar,
  ChatMemberList,
  ChatMessageList,
  ChatRail,
  ChatThreadList,
  formatMessageTime,
  groupTileColor,
  type ProfileMap,
} from "@/components/social/chat-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { describeSocialError, displayHandle } from "@/lib/friends-ui";
import {
  addGroupMember,
  createDM,
  createGroup,
  deleteBulletinPost,
  deleteMessage,
  getFriendIds,
  getProfilesByIds,
  getThreadMessages,
  isSocialConfigured,
  isThreadUnread,
  listBulletin,
  listOpenRooms,
  listThreadMembers,
  listThreads,
  markThreadRead,
  postBulletin,
  readLastReadAt,
  sendMessage,
  subscribeToThread,
  threadDisplayName,
  threadPreview,
  validateGroupMemberIds,
  type BulletinPost,
  type ChatMessage,
  type ChatThreadSummary,
  type PublicProfileSummary,
  type SocialProfile,
  type StudyRoom,
} from "@/lib/social";
import { useAuth } from "@/store/auth-context";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/chat")({
  head: () => ({
    meta: [
      { title: "Chat — Knowly" },
      {
        name: "description",
        content:
          "Text-only messages with your friends: one-to-one DMs, groups of up to 20, and a friends-only bulletin board.",
      },
      { property: "og:title", content: "Chat — Knowly" },
      {
        name: "og:description",
        content:
          "Message your friends, plan a study session in a group, or pin a note to the bulletin board.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <ChatPage />
    </AppPage>
  ),
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-display text-base font-bold">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function ChatPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const configured = isSocialConfigured();
  const myId = user?.id ?? null;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<string[]>([]);
  const [threadBusy, setThreadBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [studyRooms, setStudyRooms] = useState<StudyRoom[]>([]);

  // Discord-shell UI state (presentation only, no data-layer effect).
  const [membersOpen, setMembersOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  const [threadQuery, setThreadQuery] = useState("");
  const [messageQuery, setMessageQuery] = useState("");
  const [showGroupForm, setShowGroupForm] = useState(false);

  // New group form.
  const [groupTitle, setGroupTitle] = useState("");
  const [groupPicks, setGroupPicks] = useState<string[]>([]);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  // Add-to-group picker (inside the member sidebar of a group thread).
  const [addPick, setAddPick] = useState("");
  const [addBusy, setAddBusy] = useState(false);

  // Bulletin board.
  const [posts, setPosts] = useState<BulletinPost[]>([]);
  const [bulletinDraft, setBulletinDraft] = useState("");
  const [bulletinBusy, setBulletinBusy] = useState(false);
  const [bulletinError, setBulletinError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => threads.find((t) => t.thread.id === selectedId) ?? null,
    [threads, selectedId],
  );

  const loadAll = useCallback(async () => {
    if (!configured || !myId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const [threadsResult, idsResult, bulletinResult, roomsResult] = await Promise.all([
      listThreads(),
      getFriendIds(),
      listBulletin(),
      listOpenRooms(),
    ]);
    const failed = [threadsResult, idsResult, bulletinResult].find((r) => !r.ok);
    if (failed && !failed.ok) {
      setLoadError(describeSocialError(failed.error, failed.message));
      setLoading(false);
      return;
    }
    const threadList = threadsResult.ok ? threadsResult.data : [];
    const ids = idsResult.ok ? idsResult.data : [];
    setThreads(threadList);
    setFriendIds(ids);
    if (bulletinResult.ok) setPosts(bulletinResult.data);
    // Rail shortcut: study rooms I host. A rooms failure just leaves the
    // rail without room icons — chat itself never depends on it.
    if (roomsResult.ok) {
      setStudyRooms(roomsResult.data.filter((r) => r.host_id === myId).slice(0, 8));
    }
    const profileIds = new Set<string>(ids);
    for (const summary of threadList) {
      for (const id of summary.member_ids) profileIds.add(id);
    }
    if (bulletinResult.ok) {
      for (const post of bulletinResult.data) profileIds.add(post.author_id);
    }
    const fetched = await getProfilesByIds([...profileIds]);
    if (fetched.ok) {
      setProfiles(new Map(fetched.data.map((p) => [p.id, p])));
    }
    setLoading(false);
  }, [configured, myId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Refresh just the thread list (latest message / ordering) after a send
  // or a Realtime event, without touching the selected thread's messages.
  const refreshThreads = useCallback(async () => {
    const result = await listThreads();
    if (result.ok) {
      setThreads(result.data);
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
  }, []);

  const openThread = useCallback(async (threadId: string) => {
    setSelectedId(threadId);
    setThreadError(null);
    setMessageQuery("");
    setMessages([]);
    setMembers([]);
    setThreadBusy(true);
    markThreadRead(threadId);
    const [messagesResult, membersResult] = await Promise.all([
      getThreadMessages(threadId),
      listThreadMembers(threadId),
    ]);
    setThreadBusy(false);
    if (!messagesResult.ok) {
      setThreadError(describeSocialError(messagesResult.error, messagesResult.message));
      return;
    }
    setMessages(messagesResult.data);
    if (membersResult.ok) {
      setMembers(membersResult.data.map((m) => m.user_id));
    }
  }, []);

  // Realtime: one channel per open thread; refetch on any message change.
  useEffect(() => {
    if (!selectedId) return;
    const unsubscribe = subscribeToThread(selectedId, {
      onMessagesChange: (next) => {
        setMessages(next);
        void refreshThreads();
      },
    });
    return unsubscribe;
  }, [selectedId, refreshThreads]);

  // Keep the message list pinned to the latest message.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, selectedId]);

  const handleSend = async () => {
    if (!selectedId || !draft.trim() || sendBusy) return;
    setSendBusy(true);
    setThreadError(null);
    const result = await sendMessage(selectedId, draft);
    setSendBusy(false);
    if (!result.ok) {
      setThreadError(describeSocialError(result.error, result.message));
      return;
    }
    setDraft("");
    setMessages((prev) =>
      prev.some((m) => m.id === result.data.id) ? prev : [...prev, result.data],
    );
    void refreshThreads();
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

  const handleCreateDM = async (friendId: string) => {
    setThreadError(null);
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

  const handlePostBulletin = async () => {
    setBulletinError(null);
    setBulletinBusy(true);
    const result = await postBulletin(bulletinDraft);
    setBulletinBusy(false);
    if (!result.ok) {
      setBulletinError(describeSocialError(result.error, result.message));
      return;
    }
    setBulletinDraft("");
    setPosts((prev) => [result.data, ...prev].slice(0, 50));
  };

  const handleDeleteBulletin = async (postId: string) => {
    const result = await deleteBulletinPost(postId);
    if (!result.ok) {
      setBulletinError(describeSocialError(result.error, result.message));
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  const friendProfiles = friendIds
    .map((id) => profiles.get(id))
    .filter((p): p is PublicProfileSummary | SocialProfile => Boolean(p));
  const addableFriends = friendProfiles.filter((p) => !members.includes(p.id));
  const selectedName = selected && myId ? threadDisplayName(selected, myId, profiles) : "";
  const selectedIsGroup = selected?.thread.kind === "group";
  const selectedOtherId =
    selected?.thread.kind === "dm" && myId
      ? selected.member_ids.find((id) => id !== myId)
      : undefined;
  const selectedOther = selectedOtherId ? (profiles.get(selectedOtherId) ?? null) : null;
  const myProfile = myId ? profiles.get(myId) : undefined;

  const isUnread = useCallback(
    (summary: ChatThreadSummary) =>
      myId != null && isThreadUnread(summary, myId, readLastReadAt(summary.thread.id)),
    [myId],
  );

  // Conversation-list search (Discord's "Find or start a conversation").
  const visibleThreads = useMemo(() => {
    const query = threadQuery.trim().toLowerCase();
    if (!query || !myId) return threads;
    return threads.filter((summary) =>
      threadDisplayName(summary, myId, profiles).toLowerCase().includes(query),
    );
  }, [threads, threadQuery, myId, profiles]);

  // Header search: filters the loaded messages of the open thread.
  const visibleMessages = useMemo(() => {
    const query = messageQuery.trim().toLowerCase();
    if (!query) return messages;
    return messages.filter((m) => m.body.toLowerCase().includes(query));
  }, [messages, messageQuery]);
  const searchResultCount =
    messageQuery.trim() && messages.length > 0
      ? `${visibleMessages.length} of ${messages.length}`
      : null;

  const headerAvatar = selected ? (
    selectedOther ? (
      <SocialAvatar
        avatarEmoji={selectedOther.avatar_emoji}
        avatarImage={selectedOther.avatar_image}
        displayName={selectedOther.display_name}
        size="sm"
        className="rounded-full"
      />
    ) : (
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold text-ink",
          groupTileColor(selected.thread.id),
        )}
        aria-hidden
      >
        {selectedName.charAt(0).toUpperCase()}
      </span>
    )
  ) : null;

  return (
    <div>
      <PageHeader
        title="Chat"
        description="Text-only messages with your friends — one-to-one DMs, groups of up to 20, and a bulletin board only your friends can see."
      />

      {!configured && (
        <p className="mb-6 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          Chat is off in this build — Supabase isn&apos;t configured, so there&apos;s no account to
          message from. Solo study still works as normal.
        </p>
      )}

      {loadError && (
        <p className="mb-6 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {loadError}
        </p>
      )}

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading your chats…</p>
      ) : (
        <div className="flex h-[36rem] overflow-hidden rounded-2xl border border-border bg-card/80 sm:h-[42rem] lg:h-[calc(100dvh-12rem)] lg:min-h-[34rem]">
          {/* Far-left rail: DM home, conversations, study rooms, create. */}
          <ChatRail
            threads={threads}
            myId={myId ?? ""}
            profiles={profiles}
            selectedId={selectedId}
            isUnread={isUnread}
            onSelectThread={(threadId) => void openThread(threadId)}
            onHome={() => setSelectedId(null)}
            onCreateGroup={() => setShowGroupForm((v) => !v)}
            studyRooms={studyRooms}
            onOpenStudyRoom={(room) =>
              void navigate({ to: "/study-rooms/$code", params: { code: room.code } })
            }
          />

          {/* Second column: conversation list + friends + new group. */}
          <div
            className={cn(
              "flex w-full min-w-0 flex-col border-r border-border bg-surface-2/60 lg:w-60 lg:shrink-0",
              selectedId && "hidden lg:flex",
            )}
          >
            <div className="shrink-0 px-3 pb-2 pt-3">
              <div className="relative">
                <Input
                  type="search"
                  value={threadQuery}
                  onChange={(event) => setThreadQuery(event.target.value)}
                  placeholder="Find or start a conversation"
                  aria-label="Find a conversation"
                  className="pr-8"
                />
                <span
                  className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
                  aria-hidden
                >
                  <Search className="size-4" aria-hidden />
                </span>
              </div>
            </div>

            <div className="shrink-0 space-y-0.5 px-2 pb-2">
              <Link
                to="/friends"
                className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium transition-colors hover:bg-surface-2"
              >
                <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                Friends
              </Link>
              <Link
                to="/study-rooms"
                className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium transition-colors hover:bg-surface-2"
              >
                <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                Study Rooms
              </Link>
            </div>

            <div className="flex shrink-0 items-center justify-between px-4 pb-1">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                Direct Messages
              </h2>
              <button
                type="button"
                onClick={() => setShowGroupForm((v) => !v)}
                aria-label={showGroupForm ? "Hide new group form" : "Create a group chat"}
                aria-expanded={showGroupForm}
                className="grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <Plus className="size-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-3">
              {visibleThreads.length === 0 && threadQuery.trim() ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">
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
                />
              )}

              <div className="mt-3 px-2">
                <h3 className="px-2 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                  Message a friend
                </h3>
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
                        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-2"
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
                          className="h-8 shrink-0 px-2"
                        >
                          <MessageCircle className="size-4" aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 px-2">
                {showGroupForm ? (
                  <div>
                    <div className="flex items-center justify-between px-2 pb-1">
                      <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                        New group (up to 20 people)
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowGroupForm(false)}
                        aria-label="Hide new group form"
                        className="grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </div>
                    <div className="space-y-3 px-2 py-2">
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
                                    "flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2",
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
                                    className="size-4 accent-primary"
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
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium transition-colors hover:bg-surface-2"
                  >
                    <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    New group chat
                  </button>
                )}
              </div>
            </div>

            {/* Bottom user panel (Discord's bottom-left user card). */}
            <div className="flex shrink-0 items-center gap-2.5 border-t border-border px-3 py-2.5">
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
                  className="grid size-9 shrink-0 place-items-center rounded-full border-[3px] border-border bg-block-lemon text-ink"
                  aria-hidden
                >
                  <Users className="size-4" aria-hidden />
                </span>
              )}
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
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <Settings className="size-4" aria-hidden />
              </Link>
            </div>
          </div>

          {/* Main center area: header bar, messages, composer. */}
          <div className={cn("flex min-w-0 flex-1 flex-col", !selectedId && "hidden lg:flex")}>
            {!selected ? (
              <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
                <MessageCircle className="size-8 text-muted-foreground" aria-hidden />
                <p className="mt-3 text-sm font-medium">Pick a chat to read it</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Or message a friend to start a new one.
                </p>
              </div>
            ) : (
              <>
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
                      ? `${members.length} member${members.length === 1 ? "" : "s"} · text only`
                      : "Direct message · text only"
                  }
                  onBack={() => setSelectedId(null)}
                  searchQuery={messageQuery}
                  onSearchQuery={setMessageQuery}
                  searchResultCount={searchResultCount}
                  membersOpen={membersOpen}
                  onToggleMembers={() => setMembersOpen((v) => !v)}
                />

                {threadBusy ? (
                  <p className="flex-1 py-6 text-center text-sm text-muted-foreground">
                    Loading messages…
                  </p>
                ) : (
                  <ChatMessageList
                    messages={visibleMessages}
                    myId={myId ?? ""}
                    profiles={profiles}
                    onDeleteMessage={(messageId) => void handleDeleteMessage(messageId)}
                    endRef={messagesEndRef}
                  />
                )}

                {threadError && (
                  <p className="shrink-0 border-t border-border px-4 py-2 text-sm text-destructive">
                    {threadError}
                  </p>
                )}

                <ChatComposer
                  value={draft}
                  onChange={setDraft}
                  onSend={() => void handleSend()}
                  disabled={!configured}
                  sending={sendBusy}
                />
              </>
            )}
          </div>

          {/* Right sidebar: member list for the active conversation. */}
          {selected && membersOpen && (
            <aside className="hidden w-60 shrink-0 flex-col border-l border-border bg-surface-2/60 lg:flex">
              <ChatMemberList
                memberIds={members}
                myId={myId ?? ""}
                profiles={profiles}
                isGroup={selectedIsGroup ?? false}
                onMessage={(userId) => void handleCreateDM(userId)}
                addMember={
                  selectedIsGroup && addableFriends.length > 0 ? (
                    <div className="mb-3 space-y-2 border-b border-border pb-3">
                      <Label
                        htmlFor="add-member"
                        className="block text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground"
                      >
                        Add a friend
                      </Label>
                      <select
                        id="add-member"
                        value={addPick}
                        onChange={(event) => setAddPick(event.target.value)}
                        disabled={!configured || addBusy}
                        aria-label="Add a friend to this group"
                        className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm"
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
            </aside>
          )}
        </div>
      )}

      {/* Bulletin board. */}
      <div className="mt-6">
        <Section title="Bulletin board — friends only (latest 50)">
          <div className="space-y-4 px-4 py-4">
            <div className="flex items-end gap-2">
              <Textarea
                value={bulletinDraft}
                onChange={(event) => setBulletinDraft(event.target.value)}
                placeholder="Pin a note for your friends — e.g. “Science mock on Friday, bring your notes”"
                rows={2}
                maxLength={1000}
                disabled={!configured || bulletinBusy}
                className="resize-none"
                aria-label="Bulletin post"
              />
              <Button
                onClick={() => void handlePostBulletin()}
                disabled={!configured || bulletinBusy || !bulletinDraft.trim()}
              >
                <Megaphone className="size-4" aria-hidden />
                Post
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Only your friends can see these. No replies in this version — post a fresh note
              instead. {bulletinDraft.length}/1000
            </p>
            {bulletinError && <p className="text-sm text-destructive">{bulletinError}</p>}
            {posts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing pinned yet — be the first to post.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {posts.map((post) => {
                  const author = profiles.get(post.author_id);
                  const mine = post.author_id === myId;
                  return (
                    <li key={post.id} className="flex items-start gap-3 py-3">
                      {author ? (
                        <SocialAvatar
                          avatarEmoji={author.avatar_emoji}
                          avatarImage={author.avatar_image}
                          displayName={author.display_name}
                          size="sm"
                        />
                      ) : (
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg border-[3px] border-border bg-block-lemon text-ink">
                          <Megaphone className="size-4" aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm">
                          <span className="font-semibold">{author?.display_name ?? "Friend"}</span>
                          {author?.is_verified ? <VerifiedBadge /> : null}
                          <span className="text-xs text-muted-foreground">
                            {formatMessageTime(post.created_at)}
                          </span>
                        </p>
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">
                          {post.body}
                        </p>
                      </div>
                      {mine && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleDeleteBulletin(post.id)}
                          aria-label="Delete my post"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}
