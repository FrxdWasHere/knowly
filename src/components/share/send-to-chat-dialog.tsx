/**
 * Send to chat — thread picker dialog + button.
 *
 * The button sits next to `ShareButton` wherever content can be shared;
 * the dialog lists the user's DMs and groups (same `listThreads()` +
 * `getProfilesByIds()` load as the chat page), with search, a "New DM"
 * flow (pick a friend → `createDM`) and a "New group" flow (pick
 * friends + a title → `createGroup`). Picking a thread sends the
 * resource through `sendContentToChat` — the dialog never builds the
 * message body itself.
 *
 * Empty / disabled states: when neither Supabase is configured nor the
 * offline demo profile is active, chat is off entirely; when signed
 * out, the dialog asks for sign-in instead of failing on send.
 */
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SocialAvatar } from "@/components/social/social-avatar";
import { groupTileColor } from "@/components/social/chat-view";
import { describeSocialError } from "@/lib/friends-ui";
import { sendContentToChat } from "@/lib/send-to-chat";
import type { ShareResourceType, ShareSnapshot } from "@/lib/share-content";
import { createDM, createGroup, listThreads } from "@/lib/social/chat";
import { dmOtherMemberId, threadDisplayName } from "@/lib/social/chat-logic";
import { isDemoSocialActive } from "@/lib/social/demo-social";
import { getFriendIds } from "@/lib/social/friendships";
import { getProfilesByIds } from "@/lib/social/profiles";
import { isSocialConfigured } from "@/lib/social/social-client";
import type {
  ChatMessage,
  ChatThreadSummary,
  PublicProfileSummary,
  SocialProfile,
} from "@/lib/social/types";
import { useAuth } from "@/store/auth-context";
import { cn } from "@/lib/utils";

export interface SendToChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceType: ShareResourceType;
  resourceId: string;
  title: string;
  payload: ShareSnapshot;
  shareUrl?: string;
  messagePrefix?: string;
  onSent?: (message: ChatMessage) => void;
}

export interface SendToChatButtonProps {
  resourceType: ShareResourceType;
  resourceId: string;
  title: string;
  payload: ShareSnapshot;
  messagePrefix?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
}

type ProfileMap = Map<string, SocialProfile | PublicProfileSummary>;

export function SendToChatButton({
  resourceType,
  resourceId,
  title,
  payload,
  messagePrefix,
  variant = "outline",
  size = "sm",
  className,
}: SendToChatButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={() => setOpen(true)}
      >
        <MessageCircle className="size-4" />
        Send to chat
      </Button>
      <SendToChatDialog
        open={open}
        onOpenChange={setOpen}
        resourceType={resourceType}
        resourceId={resourceId}
        title={title}
        payload={payload}
        messagePrefix={messagePrefix}
      />
    </>
  );
}

/** DMs and groups, in list order — the picker's two sections. */
export function splitThreadsByKind(summaries: ChatThreadSummary[]): {
  dms: ChatThreadSummary[];
  groups: ChatThreadSummary[];
} {
  return {
    dms: summaries.filter((summary) => summary.thread.kind === "dm"),
    groups: summaries.filter((summary) => summary.thread.kind === "group"),
  };
}

/** Case-insensitive name filter for the picker search box. */
export function filterThreadSummaries(
  summaries: ChatThreadSummary[],
  query: string,
  myId: string,
  profilesById: Map<string, { display_name: string }>,
): ChatThreadSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return summaries;
  return summaries.filter((summary) =>
    threadDisplayName(summary, myId, profilesById).toLowerCase().includes(needle),
  );
}

type DialogPhase = "loading" | "off" | "signed-out" | "pick" | "new-dm" | "new-group";

export function SendToChatDialog({
  open,
  onOpenChange,
  resourceType,
  resourceId,
  title,
  payload,
  shareUrl,
  messagePrefix,
  onSent,
}: SendToChatDialogProps) {
  const { user, demoProfile } = useAuth();
  const myId = user?.id ?? demoProfile?.id ?? "";
  const [phase, setPhase] = useState<DialogPhase>("loading");
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sendingThreadId, setSendingThreadId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [groupPicks, setGroupPicks] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    let active = true;
    setPhase("loading");
    setError(null);
    setQuery("");
    setGroupTitle("");
    setGroupPicks(new Set());
    void (async () => {
      const demoActive = await isDemoSocialActive();
      if (!active) return;
      if (!isSocialConfigured() && !demoActive) {
        setPhase("off");
        return;
      }
      const [threadsResult, idsResult] = await Promise.all([listThreads(), getFriendIds()]);
      if (!active) return;
      if (!threadsResult.ok) {
        if (threadsResult.error === "signed-out") {
          setPhase("signed-out");
        } else {
          setError(describeSocialError(threadsResult.error, threadsResult.message));
          setPhase("pick");
        }
        return;
      }
      const list = threadsResult.data;
      const ids = idsResult.ok ? idsResult.data : [];
      setThreads(list);
      setFriendIds(ids);
      const profileIds = new Set<string>(ids);
      for (const summary of list) {
        for (const id of summary.member_ids) profileIds.add(id);
      }
      const fetched = await getProfilesByIds([...profileIds]);
      if (!active) return;
      if (fetched.ok) {
        setProfiles(new Map(fetched.data.map((profile) => [profile.id, profile])));
      }
      setPhase("pick");
    })();
    return () => {
      active = false;
    };
  }, [open]);

  const filtered = useMemo(
    () => filterThreadSummaries(threads, query, myId, profiles),
    [threads, query, myId, profiles],
  );
  const { dms, groups } = useMemo(() => splitThreadsByKind(filtered), [filtered]);
  const busy = sendingThreadId !== null || creating;

  const sendToThread = async (threadId: string) => {
    setSendingThreadId(threadId);
    setError(null);
    const result = await sendContentToChat({
      resourceType,
      resourceId,
      title,
      payload,
      threadId,
      ownerId: user?.id,
      shareUrl,
      messagePrefix,
    });
    setSendingThreadId(null);
    if (!result.ok) {
      const message = describeSocialError(result.error, result.message);
      setError(message);
      toast.error("Couldn't send to chat", { description: message });
      return;
    }
    toast.success("Sent to chat");
    onSent?.(result.data);
    onOpenChange(false);
  };

  const startNewDM = async (friendId: string) => {
    setCreating(true);
    setError(null);
    const result = await createDM(friendId);
    setCreating(false);
    if (!result.ok) {
      const message = describeSocialError(result.error, result.message);
      setError(message);
      toast.error("Couldn't open that chat", { description: message });
      return;
    }
    await sendToThread(result.data.id);
  };

  const startNewGroup = async () => {
    if (groupPicks.size === 0) {
      setError("Pick at least one friend for the group.");
      return;
    }
    setCreating(true);
    setError(null);
    const result = await createGroup(groupTitle, [...groupPicks]);
    setCreating(false);
    if (!result.ok) {
      const message = describeSocialError(result.error, result.message);
      setError(message);
      toast.error("Couldn't create the group", { description: message });
      return;
    }
    await sendToThread(result.data.id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="size-4 text-primary" />
            Send to chat
          </DialogTitle>
          <DialogDescription className="break-words">{title}</DialogDescription>
        </DialogHeader>

        {phase === "loading" ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading your chats…
          </div>
        ) : phase === "off" ? (
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <p className="text-sm font-medium">Chat is off</p>
            <p className="text-xs leading-5 text-muted-foreground">
              Sending to chat needs friends — either sign in to a Supabase-backed Knowly account,
              or use the offline demo profile. Local-only accounts can&apos;t chat yet.
            </p>
          </div>
        ) : phase === "signed-out" ? (
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <p className="text-sm font-medium">Sign in to send to chat</p>
            <p className="text-xs leading-5 text-muted-foreground">
              Your chats live on your Knowly account. Sign in, then send this again.
            </p>
            <Button asChild size="sm">
              <Link to="/login">Sign in to Knowly</Link>
            </Button>
          </div>
        ) : phase === "new-dm" ? (
          <div className="space-y-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPhase("pick")}
              disabled={busy}
            >
              <ArrowLeft className="size-4" /> Back to chats
            </Button>
            <p className="text-sm text-muted-foreground">
              Pick a friend — a DM opens and this goes straight there.
            </p>
            {friendIds.length === 0 ? (
              <p className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                No friends yet — add a friend first, then send this to them.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {friendIds.map((friendId) => {
                  const profile = profiles.get(friendId);
                  const name = profile?.display_name ?? "Someone";
                  return (
                    <li key={friendId}>
                      <button
                        type="button"
                        onClick={() => void startNewDM(friendId)}
                        disabled={busy}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-60"
                      >
                        {profile ? (
                          <SocialAvatar
                            avatarEmoji={profile.avatar_emoji}
                            avatarImage={profile.avatar_image}
                            displayName={profile.display_name}
                            size="sm"
                            className="rounded-full"
                          />
                        ) : (
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold">
                            {name.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{name}</span>
                          {profile?.username && (
                            <span className="block truncate text-xs text-muted-foreground">
                              @{profile.username}
                            </span>
                          )}
                        </span>
                        {creating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : phase === "new-group" ? (
          <div className="space-y-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPhase("pick")}
              disabled={busy}
            >
              <ArrowLeft className="size-4" /> Back to chats
            </Button>
            <div className="space-y-2">
              <label className="text-xs font-semibold" htmlFor="send-to-chat-group-title">
                Group name
              </label>
              <Input
                id="send-to-chat-group-title"
                value={groupTitle}
                maxLength={100}
                placeholder="e.g. Bio study group"
                onChange={(event) => setGroupTitle(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold">Pick friends</p>
              {friendIds.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                  No friends yet — add a friend first, then start a group.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {friendIds.map((friendId) => {
                    const profile = profiles.get(friendId);
                    const name = profile?.display_name ?? "Someone";
                    const picked = groupPicks.has(friendId);
                    return (
                      <li key={friendId}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={picked}
                          onClick={() =>
                            setGroupPicks((current) => {
                              const next = new Set(current);
                              if (picked) next.delete(friendId);
                              else next.add(friendId);
                              return next;
                            })
                          }
                          className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2"
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "grid size-5 shrink-0 place-items-center rounded border text-[11px] font-bold",
                              picked
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-surface text-transparent",
                            )}
                          >
                            ✓
                          </span>
                          {profile ? (
                            <SocialAvatar
                              avatarEmoji={profile.avatar_emoji}
                              avatarImage={profile.avatar_image}
                              displayName={profile.display_name}
                              size="sm"
                              className="rounded-full"
                            />
                          ) : (
                            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold">
                              {name.charAt(0).toUpperCase()}
                            </span>
                          )}
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                            {name}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="text-[11px] text-muted-foreground">
                {groupPicks.size === 0
                  ? "Groups hold at most 20 people, including you."
                  : `${groupPicks.size} picked — groups hold at most 20 people, including you.`}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => void startNewGroup()}
              disabled={busy || groupPicks.size === 0}
            >
              {creating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Users className="size-4" />
              )}
              {creating ? "Creating…" : "Create group & send"}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative">
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search chats"
                aria-label="Search chats"
                className="pr-8"
              />
              <span
                className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground"
                aria-hidden
              >
                <Search className="size-4" />
              </span>
            </div>

            {threads.length === 0 ? (
              <p className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                No chats yet — start a new DM or group below and this goes straight there.
              </p>
            ) : (
              <>
                {dms.length > 0 && (
                  <section aria-label="Direct messages">
                    <h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                      Direct messages
                    </h3>
                    <ul className="space-y-0.5">
                      {dms.map((summary) => (
                        <ThreadRow
                          key={summary.thread.id}
                          summary={summary}
                          myId={myId}
                          profiles={profiles}
                          busy={busy}
                          sending={sendingThreadId === summary.thread.id}
                          onPick={() => void sendToThread(summary.thread.id)}
                        />
                      ))}
                    </ul>
                  </section>
                )}
                {groups.length > 0 && (
                  <section aria-label="Group chats">
                    <h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                      Groups
                    </h3>
                    <ul className="space-y-0.5">
                      {groups.map((summary) => (
                        <ThreadRow
                          key={summary.thread.id}
                          summary={summary}
                          myId={myId}
                          profiles={profiles}
                          busy={busy}
                          sending={sendingThreadId === summary.thread.id}
                          onPick={() => void sendToThread(summary.thread.id)}
                        />
                      ))}
                    </ul>
                  </section>
                )}
                {dms.length === 0 && groups.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    No chats match “{query}”.
                  </p>
                )}
              </>
            )}

            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPhase("new-dm")}
                disabled={busy}
              >
                <UserPlus className="size-4" /> New DM
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPhase("new-group")}
                disabled={busy}
              >
                <Plus className="size-4" /> New group
              </Button>
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
          >
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ThreadRow({
  summary,
  myId,
  profiles,
  busy,
  sending,
  onPick,
}: {
  summary: ChatThreadSummary;
  myId: string;
  profiles: ProfileMap;
  busy: boolean;
  sending: boolean;
  onPick: () => void;
}) {
  const name = threadDisplayName(summary, myId, profiles);
  const otherId = dmOtherMemberId(summary, myId);
  const other = otherId ? profiles.get(otherId) : null;
  const preview = summary.latest_message?.body ?? "No messages yet — say hi.";
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        disabled={busy}
        aria-label={`Send to ${name}`}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-60"
      >
        {other ? (
          <SocialAvatar
            avatarEmoji={other.avatar_emoji}
            avatarImage={other.avatar_image}
            displayName={other.display_name}
            size="sm"
            className="rounded-full"
          />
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
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{name}</span>
          <span className="block truncate text-[13px] text-muted-foreground">{preview}</span>
        </span>
        {sending && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
      </button>
    </li>
  );
}
