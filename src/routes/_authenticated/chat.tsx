import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  Megaphone,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { SocialAvatar } from "@/components/social/social-avatar";
import { VerifiedBadge } from "@/components/social/profile-chip";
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

type ProfileMap = Map<string, PublicProfileSummary | SocialProfile>;

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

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

  // New group form.
  const [groupTitle, setGroupTitle] = useState("");
  const [groupPicks, setGroupPicks] = useState<string[]>([]);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  // Add-to-group picker (inside a group thread).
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
    const [threadsResult, idsResult, bulletinResult] = await Promise.all([
      listThreads(),
      getFriendIds(),
      listBulletin(),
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
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* Left: thread list + start a chat. */}
          <div className={cn("space-y-6", selectedId && "hidden lg:block")}>
            <Section title={`Messages (${threads.length})`}>
              {threads.length === 0 ? (
                <p className="px-4 py-4 text-sm leading-6 text-muted-foreground">
                  No chats yet — message a friend below to start one. DMs need an accepted
                  friendship.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {threads.map((summary) => {
                    const name = myId != null ? threadDisplayName(summary, myId, profiles) : "Chat";
                    const unread =
                      myId != null &&
                      isThreadUnread(summary, myId, readLastReadAt(summary.thread.id));
                    const otherId =
                      summary.thread.kind === "dm" && myId
                        ? summary.member_ids.find((id) => id !== myId)
                        : null;
                    const other = otherId ? profiles.get(otherId) : null;
                    return (
                      <li key={summary.thread.id}>
                        <button
                          type="button"
                          onClick={() => void openThread(summary.thread.id)}
                          className={cn(
                            "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2",
                            selectedId === summary.thread.id && "bg-surface-2",
                          )}
                        >
                          {other ? (
                            <SocialAvatar
                              avatarEmoji={other.avatar_emoji}
                              avatarImage={other.avatar_image}
                              displayName={other.display_name}
                              size="sm"
                            />
                          ) : (
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg border-[3px] border-border bg-block-lemon text-ink">
                              <Users className="size-4" aria-hidden />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold">{name}</span>
                              {other?.is_verified ? <VerifiedBadge /> : null}
                              {unread && (
                                <span
                                  className="size-2 shrink-0 rounded-full bg-primary"
                                  aria-label="Unread messages"
                                />
                              )}
                            </span>
                            <span className="block truncate text-[13px] text-muted-foreground">
                              {threadPreview(summary)}
                            </span>
                          </span>
                          {summary.last_message_at && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {formatMessageTime(summary.last_message_at)}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <Section title="Message a friend">
              {friendProfiles.length === 0 ? (
                <p className="px-4 py-4 text-sm leading-6 text-muted-foreground">
                  No friends yet — add friends from the Friends page first, then you can message
                  them here.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {friendProfiles.map((profile) => (
                    <li key={profile.id} className="flex items-center gap-3 px-4 py-3">
                      <SocialAvatar
                        avatarEmoji={profile.avatar_emoji}
                        avatarImage={profile.avatar_image}
                        displayName={profile.display_name}
                        size="sm"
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
                        variant="secondary"
                        onClick={() => void handleCreateDM(profile.id)}
                        disabled={!configured}
                      >
                        <MessageCircle className="size-4" aria-hidden />
                        Message
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="New group (up to 20 people)">
              <div className="space-y-3 px-4 py-4">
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
            </Section>
          </div>

          {/* Right: thread view. */}
          <div className={cn(!selectedId && "hidden lg:block")}>
            {!selected ? (
              <section className="rounded-2xl border border-border bg-card/80 px-4 py-10 text-center">
                <MessageCircle className="mx-auto size-8 text-muted-foreground" aria-hidden />
                <p className="mt-3 text-sm font-medium">Pick a chat to read it</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Or message a friend to start a new one.
                </p>
              </section>
            ) : (
              <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
                <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    onClick={() => setSelectedId(null)}
                  >
                    <ArrowLeft className="size-4" aria-hidden />
                    Back
                  </Button>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-display text-base font-bold">{selectedName}</h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {selectedIsGroup
                        ? `${members.length} member${members.length === 1 ? "" : "s"} · text only`
                        : "Direct message · text only"}
                    </p>
                  </div>
                  {selectedIsGroup && addableFriends.length > 0 && (
                    <div className="flex shrink-0 items-center gap-2">
                      <select
                        value={addPick}
                        onChange={(event) => setAddPick(event.target.value)}
                        disabled={!configured || addBusy}
                        aria-label="Add a friend to this group"
                        className="max-w-40 rounded-lg border border-border bg-surface px-2 py-1.5 text-sm"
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
                        onClick={() => void handleAddMember()}
                        disabled={!addPick || addBusy}
                      >
                        <UserPlus className="size-4" aria-hidden />
                        Add
                      </Button>
                    </div>
                  )}
                </div>

                <div className="max-h-[28rem] space-y-3 overflow-y-auto px-4 py-4">
                  {threadBusy ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      Loading messages…
                    </p>
                  ) : messages.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      No messages yet — say hi.
                    </p>
                  ) : (
                    messages.map((message) => {
                      const mine = message.sender_id === myId;
                      const sender = profiles.get(message.sender_id);
                      return (
                        <div
                          key={message.id}
                          className={cn("flex", mine ? "justify-end" : "justify-start")}
                        >
                          <div
                            className={cn(
                              "group max-w-[80%] rounded-2xl border border-border px-3 py-2",
                              mine ? "bg-primary/15" : "bg-surface",
                            )}
                          >
                            {!mine && (
                              <p className="text-xs font-semibold">
                                {sender?.display_name ?? "Friend"}
                              </p>
                            )}
                            <p className="whitespace-pre-wrap break-words text-sm leading-6">
                              {message.body}
                            </p>
                            <p className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                              {formatMessageTime(message.created_at)}
                              {mine && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMessage(message.id)}
                                  className="inline-flex items-center gap-0.5 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                                >
                                  <Trash2 className="size-3" aria-hidden />
                                  Delete
                                </button>
                              )}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {threadError && (
                  <p className="border-t border-border px-4 py-2 text-sm text-destructive">
                    {threadError}
                  </p>
                )}

                <div className="flex items-end gap-2 border-t border-border px-4 py-3">
                  <Textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder="Write a message… (Enter to send)"
                    rows={2}
                    maxLength={2000}
                    disabled={!configured || sendBusy}
                    className="resize-none"
                    aria-label="Message"
                  />
                  <Button
                    onClick={() => void handleSend()}
                    disabled={!configured || sendBusy || !draft.trim()}
                    aria-label="Send message"
                  >
                    <Send className="size-4" aria-hidden />
                    Send
                  </Button>
                </div>
              </section>
            )}
          </div>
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
