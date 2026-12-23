import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Ban,
  Check,
  Copy,
  Flame,
  QrCode,
  Search,
  UserPlus,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { IconSwap } from "@/components/ui/icon-swap";
import { InviteCodeQr } from "@/components/social/invite-code-qr";
import { NotificationBadge } from "@/components/social/notification-badge";
import { VerifiedBadge } from "@/components/social/profile-chip";
import { SocialAvatar } from "@/components/social/social-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  addFriendBlockReason,
  describeSocialError,
  displayHandle,
  fallbackProfileForId,
  isOfflineSocialError,
  otherUserId,
  parseInviteCodeInput,
  parseUsernameInput,
  suggestInviteCode,
  suggestUsername,
} from "@/lib/friends-ui";
import { formatInviteCode, generateInviteCode } from "@/lib/social/invite-codes";
import { rovingIndex } from "@/hooks/use-overlay-focus";
import {
  acceptFriendRequest,
  blockUser,
  declineFriendRequest,
  ensureInviteCode,
  ensureMyProfileRow,
  getDemoMyId,
  getMyProfile,
  getProfilesByIds,
  listBlocked,
  listFriends,
  listIncomingRequests,
  listOutgoingRequests,
  lookupByInviteCode,
  lookupByUsername,
  removeFriendship,
  sendFriendRequest,
  getFriendshipWith,
  hasDemoSocial,
  isSocialConfigured,
  subscribeToFriendshipChanges,
  unblockUser,
} from "@/lib/social";
import type { Friendship, PublicProfileSummary, SocialProfile } from "@/lib/social/types";
import { useAuth } from "@/store/auth-context";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/friends")({
  validateSearch: (search: Record<string, unknown>): { invite?: string } => ({
    invite: typeof search.invite === "string" ? search.invite : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Friends — Knowly" },
      {
        name: "description",
        content:
          "Add friends by username or invite code, answer friend requests, and see your friends' streaks and XP.",
      },
      { property: "og:title", content: "Friends — Knowly" },
      {
        property: "og:description",
        content: "Study with people you know — add friends by username or invite code.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <FriendsPage />
    </AppPage>
  ),
});

type ProfileMap = Map<string, PublicProfileSummary | SocialProfile>;

function profileById(map: ProfileMap, id: string): PublicProfileSummary | null {
  return map.get(id) ?? null;
}

function Stat({
  icon: Icon,
  value,
  label,
}: {
  icon: typeof Zap;
  // Profile rows can carry null stats (older rows, partial syncs);
  // a null here must render as 0, never crash the whole page.
  value: number | null | undefined;
  label: string;
}) {
  const safe = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
      <Icon className="size-3.5 text-primary" aria-hidden />
      <span className="font-mono font-semibold tabular-nums text-foreground">
        {safe.toLocaleString()}
      </span>
      {label}
    </span>
  );
}

function PersonRow({
  profile,
  subtitle,
  children,
}: {
  profile: PublicProfileSummary;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  const displayName = profile.display_name?.trim() || "Someone";
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3 px-5 py-4 transition-colors hover:bg-surface-2/60 sm:px-6">
      <SocialAvatar
        avatarEmoji={profile.avatar_emoji || ""}
        avatarImage={profile.avatar_image}
        displayName={displayName}
      />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold">
          <span className="truncate">{displayName}</span>
          {profile.is_verified ? <VerifiedBadge /> : null}
        </p>
        <p className="truncate font-mono text-xs text-muted-foreground">
          {displayHandle(profile)}
          {subtitle ? ` · ${subtitle}` : ""}
        </p>
        {/* Item 80: a fallback profile's stats are unknown, not zero —
            hide the line instead of showing "0 XP · 0 day streak". */}
        {profile.statsUnknown ? null : (
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <Stat icon={Zap} value={profile.total_xp} label="XP" />
            <Stat icon={Flame} value={profile.current_streak} label="day streak" />
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function Section({
  title,
  count,
  badge,
  children,
  empty,
  isEmpty,
}: {
  title: string;
  count?: number;
  /** Extra element next to the title — the pending-request badge. */
  badge?: React.ReactNode;
  children?: React.ReactNode;
  empty?: string;
  isEmpty?: boolean;
}) {
  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-border px-5 py-4 sm:px-6">
        <h2 className="font-display text-base font-semibold tracking-tight">{title}</h2>
        {typeof count === "number" && (
          <span className="chip font-mono tabular-nums" aria-label={`${count} total`}>
            {count}
          </span>
        )}
        {badge}
      </div>
      {isEmpty && empty ? (
        <div className="p-5 sm:p-6">
          <p className="empty-state text-sm leading-6 text-muted-foreground">
            <Users className="size-6 text-primary" aria-hidden />
            <span className="max-w-md">{empty}</span>
          </p>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

function FriendsPage() {
  const { user, isDemoSession } = useAuth();
  const { state } = useKnowly();
  const { invite: inviteParam } = Route.useSearch();
  // Demo profile (offline): a stored demo dataset stands in for a signed-in user.
  const configured = isSocialConfigured() || hasDemoSocial();
  const myId = user?.id ?? getDemoMyId();

  const [loading, setLoading] = useState(true);
  const [myProfile, setMyProfile] = useState<SocialProfile | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [friendRows, setFriendRows] = useState<Friendship[]>([]);
  const [incomingRows, setIncomingRows] = useState<Friendship[]>([]);
  const [outgoingRows, setOutgoingRows] = useState<Friendship[]>([]);
  const [blockedRows, setBlockedRows] = useState<Friendship[]>([]);
  const [profiles, setProfiles] = useState<ProfileMap>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  // Offline, not failed: the backend is unreachable (local build offline,
  // Supabase down), so the page renders its empty sections with a notice
  // instead of a hard "failed to load" panel. Kept separate from
  // loadError — a real failure (signed out, forbidden) still shows that.
  const [offline, setOffline] = useState(false);

  // Add-friend form state.
  const [addTab, setAddTab] = useState<"username" | "code">("username");
  const [usernameInput, setUsernameInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [lookupResult, setLookupResult] = useState<PublicProfileSummary | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);

  // Confirm dialogs: which friendship the pending action targets.
  const [removeTarget, setRemoveTarget] = useState<{ row: Friendship; name: string } | null>(null);
  const [blockTarget, setBlockTarget] = useState<{ id: string; name: string } | null>(null);
  const [unblockTarget, setUnblockTarget] = useState<{ id: string; name: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [codeCopied, setCodeCopied] = useState(false);
  const invitePrefilled = useRef(false);
  const ensuredProfileRef = useRef(false);

  // Quiet reloads (live subscription, post-ensure refresh) must not
  // flash the page's "Loading…" state — only the first load does.
  const loadAll = useCallback(
    async (quiet = false) => {
      try {
        await loadAllInner(quiet);
      } catch (error) {
        // Social calls promise SocialResults, but a thrown call (stale
        // demo blob, unexpected client failure) must degrade to the
        // error panel with empty sections — never crash the page or
        // strand it on "Loading…" (Fred, 15 Dec 2026).
        console.error(error);
        setLoadError("Couldn't load your friends just now — try again in a moment.");
        setLoading(false);
      }
    },
    [configured, myId],
  );

  async function loadAllInner(quiet = false) {
    if (!configured || !myId) {
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    setLoadError(null);
    setOffline(false);
    const me = await getMyProfile();
    if (!me.ok) {
      // A network failure means the backend is unreachable, not that the
      // page failed: render the offline state (empty lists + notice) and
      // keep any previously loaded data, instead of a hard error panel.
      // Anything else is a real failure — keep the error panel.
      if (isOfflineSocialError(me.error)) {
        setOffline(true);
        setLoading(false);
        return;
      }
      setLoadError(describeSocialError(me.error, me.message));
      setLoading(false);
      return;
    }
    setMyProfile(me.data);
    const [friends, incoming, outgoing, blocked] = await Promise.all([
      listFriends(),
      listIncomingRequests(),
      listOutgoingRequests(),
      listBlocked(),
    ]);
    const failed = [friends, incoming, outgoing, blocked].find((r) => !r.ok);
    if (failed && !failed.ok) {
      // Same as above: an unreachable backend degrades to the offline
      // state with whatever already loaded, never a hard failure.
      if (isOfflineSocialError(failed.error)) {
        setOffline(true);
        setLoading(false);
        return;
      }
      setLoadError(describeSocialError(failed.error, failed.message));
      setLoading(false);
      return;
    }
    const friendList = friends.ok ? friends.data : [];
    const incomingList = incoming.ok ? incoming.data : [];
    const outgoingList = outgoing.ok ? outgoing.data : [];
    const blockedList = blocked.ok ? blocked.data : [];
    setFriendRows(friendList);
    setIncomingRows(incomingList);
    setOutgoingRows(outgoingList);
    setBlockedRows(blockedList);
    const ids = new Set<string>();
    for (const row of [...friendList, ...incomingList, ...outgoingList, ...blockedList]) {
      const other = otherUserId(row, myId);
      if (other) ids.add(other);
    }
    const fetched = await getProfilesByIds([...ids]);
    if (fetched.ok) {
      setProfiles(new Map(fetched.data.map((p) => [p.id, p])));
    }
    // My invite code: only once my profile row exists.
    if (me.data) {
      const code = await ensureInviteCode(() => generateInviteCode());
      if (code.ok) setInviteCode(code.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Backfill (5.2.3 hardening, same as chat): rows are created in
  // onboarding and the social-profile editor only, so anyone who
  // skipped those has no profile row. Create it from local Settings
  // the first time a social surface loads; never overwrites an
  // existing row. Then reload quietly so the new row shows up without
  // a manual refresh.
  useEffect(() => {
    if (!configured || !myId || ensuredProfileRef.current) return;
    ensuredProfileRef.current = true;
    const settings = state.settings;
    void ensureMyProfileRow({
      display_name: settings.displayName?.trim() || "Scholar",
      avatar_emoji: settings.avatarEmoji,
      avatar_image: settings.avatarImage,
      grade_level: settings.gradeLevel,
      school: settings.school,
      study_reason: settings.studyReason,
      focus_subjects: settings.focusSubjects,
      daily_goal: settings.dailyGoal,
    })
      .then((result) => {
        if (result.ok && result.data) void loadAll(true);
      })
      .catch(() => {
        // Backfill is hardening only; a failure leaves the
        // set-up-your-profile panel, never a crashed page.
      });
    // Runs once per mount; settings are read at that moment only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, myId]);

  // Live friend-request badge (5.2.3): a new incoming request bumps
  // the red badge without a reload; accept/decline/cancel clears it.
  // The badge count is always the real incoming-list length, re-read
  // here — never a guessed increment.
  useEffect(() => {
    if (!configured || !myId) return;
    return subscribeToFriendshipChanges(() => void loadAll(true));
  }, [configured, myId, loadAll]);

  // A shared link can prefill the invite-code box: /friends?invite=ABC123
  useEffect(() => {
    if (invitePrefilled.current || !inviteParam) return;
    invitePrefilled.current = true;
    setAddTab("code");
    setCodeInput(suggestInviteCode(inviteParam));
  }, [inviteParam]);

  const friends = friendRows;
  const incoming = incomingRows;
  const outgoing = outgoingRows;

  const runLookup = async () => {
    setLookupResult(null);
    setLookupError(null);
    if (addTab === "username") {
      const parsed = parseUsernameInput(usernameInput);
      if (!parsed.ok) {
        setLookupError(parsed.error);
        return;
      }
      setLookupBusy(true);
      const result = await lookupByUsername(parsed.normalized);
      setLookupBusy(false);
      if (!result.ok) {
        setLookupError(describeSocialError(result.error, result.message));
        return;
      }
      if (!result.data) {
        setLookupError(`No one has the username @${parsed.normalized} yet.`);
        return;
      }
      setLookupResult(result.data);
    } else {
      const parsed = parseInviteCodeInput(codeInput);
      if (!parsed.ok) {
        setLookupError(parsed.error);
        return;
      }
      setLookupBusy(true);
      const result = await lookupByInviteCode(parsed.normalized);
      setLookupBusy(false);
      if (!result.ok) {
        setLookupError(describeSocialError(result.error, result.message));
        return;
      }
      if (!result.data) {
        setLookupError(`No one has the invite code ${formatInviteCode(parsed.normalized)}.`);
        return;
      }
      setLookupResult(result.data);
    }
  };

  const sendRequest = async () => {
    if (!lookupResult || !myId) return;
    const existing = await getFriendshipWith(lookupResult.id);
    const blockReason = addFriendBlockReason(
      lookupResult,
      myId,
      existing.ok ? existing.data : null,
    );
    if (blockReason) {
      setLookupError(blockReason);
      return;
    }
    setSendBusy(true);
    const sent = await sendFriendRequest(lookupResult.id);
    setSendBusy(false);
    if (!sent.ok) {
      setLookupError(describeSocialError(sent.error, sent.message));
      return;
    }
    toast.success(`Friend request sent to ${lookupResult.display_name}`);
    setLookupResult(null);
    setUsernameInput("");
    setCodeInput("");
    void loadAll();
  };

  const actOnRequest = async (row: Friendship, action: "accept" | "decline" | "cancel") => {
    setActionBusy(true);
    const result =
      action === "accept"
        ? await acceptFriendRequest(row.id)
        : action === "decline"
          ? await declineFriendRequest(row.id)
          : await removeFriendship(row.id);
    setActionBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(
      action === "accept"
        ? "Friend request accepted"
        : action === "decline"
          ? "Friend request declined"
          : "Friend request withdrawn",
    );
    void loadAll();
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setActionBusy(true);
    const result = await removeFriendship(removeTarget.row.id);
    setActionBusy(false);
    setRemoveTarget(null);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(`Removed ${removeTarget.name} from your friends`);
    void loadAll();
  };

  const confirmBlock = async () => {
    if (!blockTarget) return;
    setActionBusy(true);
    const result = await blockUser(blockTarget.id);
    setActionBusy(false);
    setBlockTarget(null);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(`Blocked ${blockTarget.name}`);
    void loadAll();
  };

  const confirmUnblock = async () => {
    if (!unblockTarget) return;
    setActionBusy(true);
    const result = await unblockUser(unblockTarget.id);
    setActionBusy(false);
    setUnblockTarget(null);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(`Unblocked ${unblockTarget.name} — you can add them again`);
    void loadAll();
  };

  const copyInviteCode = async () => {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — long-press the code to copy it instead.");
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Social"
        title="Friends"
        description="Study with people you know. Add friends by username or invite code — there's no public directory, so nobody can browse strangers."
        action={
          <Link to="/social-profile">
            <Button variant="outline" size="sm">
              <UserRound /> My social profile
            </Button>
          </Link>
        }
      />

      {!configured ? (
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Friends aren't set up here yet
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Friends need Supabase configured on this device — the online account that syncs your
            library. Until then, everything below stays offline and your solo study works exactly as
            before.
          </p>
        </div>
      ) : !user && !isDemoSession ? (
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Sign in to add friends
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Friends live on your Knowly account, so your friends list follows you between devices.
            Sign in from the account page, then come back here.
          </p>
          <Link to="/account" className="mt-4 inline-block">
            <Button size="sm">Go to account &amp; sign in</Button>
          </Link>
        </div>
      ) : loading ? (
        <div className="panel space-y-4 p-6" role="status">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3.5" aria-hidden>
              <div className="skeleton size-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="skeleton h-4 w-2/5" />
                <div className="skeleton h-3 w-3/5" />
              </div>
              <div className="skeleton h-9 w-20 shrink-0 rounded-full" />
            </div>
          ))}
          <p className="text-sm text-muted-foreground">Loading your friends…</p>
        </div>
      ) : (
        <div className="space-y-6">
          {loadError && (
            <div className="panel p-5 sm:p-6">
              <p className="text-sm leading-6 text-muted-foreground">{loadError}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadAll()}>
                Try again
              </Button>
            </div>
          )}

          {offline && (
            <div className="panel p-5 sm:p-6">
              <p className="text-sm leading-6 text-muted-foreground">
                You&apos;re offline — friends need a connection to load. Your friends, requests and
                invite code will show up when you&apos;re back online; everything else in the app
                still works.
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadAll()}>
                Try again
              </Button>
            </div>
          )}

          {!myProfile && !loadError && !offline && (
            <div className="panel p-6">
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Set up your social profile first
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Pick a display name, username and avatar so your friends recognise you — and so you
                get an invite code to share.
              </p>
              <Link to="/social-profile" className="mt-4 inline-block">
                <Button size="sm">Set up my profile</Button>
              </Link>
            </div>
          )}

          {myProfile && inviteCode && (
            <section className="panel dot-grid-soft p-6 sm:p-7">
              <div className="flex flex-wrap items-start gap-6">
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">Invite</p>
                  <h2 className="mt-1.5 font-display text-base font-semibold tracking-tight">
                    My invite code
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Share this code — or let a friend scan the QR — and they can add you. Anyone
                    with the code can find your profile, so only share it with people you know.
                  </p>
                  <p className="mt-4 inline-block rounded-2xl border border-border bg-surface px-5 py-3.5 font-mono text-2xl font-bold tracking-[0.2em] shadow-sheet">
                    {formatInviteCode(inviteCode)}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className={codeCopied ? "mt-3 anim-confirm" : "mt-3"}
                    onClick={() => void copyInviteCode()}
                  >
                    <IconSwap active={codeCopied} on={<Check />} off={<Copy />} />{" "}
                    {codeCopied ? "Copied" : "Copy code"}
                  </Button>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <InviteCodeQr code={inviteCode} />
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <QrCode className="size-3.5" aria-hidden /> Scan to see the code
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="panel overflow-hidden">
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <p className="eyebrow">Find someone you know</p>
              <h2 className="mt-1.5 flex items-center gap-2 font-display text-base font-semibold tracking-tight">
                <span className="icon-tile size-8 bg-primary/10 text-primary">
                  <UserPlus className="size-4" aria-hidden />
                </span>
                Add a friend
              </h2>
              <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                Exact match only — type the username or code your friend shared with you. There is
                no search or browse.
              </p>
            </div>
            <div className="space-y-5 px-5 py-5 sm:px-6">
              <div
                className="inline-flex max-w-full gap-1 rounded-full border border-border bg-surface-2 p-1"
                role="tablist"
                aria-label="Add friend by"
                onKeyDown={(event) => {
                  const tabs = ["username", "code"] as const;
                  const next = rovingIndex(
                    event.key,
                    tabs.indexOf(addTab),
                    tabs.length,
                    "horizontal",
                  );
                  if (next === null) return;
                  event.preventDefault();
                  setAddTab(tabs[next]);
                  setLookupResult(null);
                  setLookupError(null);
                  document
                    .getElementById(`add-friend-tab-${tabs[next]}`)
                    ?.focus({ preventScroll: true });
                }}
              >
                <Button
                  variant={addTab === "username" ? "default" : "ghost"}
                  size="sm"
                  className="min-h-11"
                  role="tab"
                  id="add-friend-tab-username"
                  aria-controls="add-friend-panel"
                  aria-selected={addTab === "username"}
                  tabIndex={addTab === "username" ? 0 : -1}
                  onClick={() => {
                    setAddTab("username");
                    setLookupResult(null);
                    setLookupError(null);
                  }}
                >
                  By username
                </Button>
                <Button
                  variant={addTab === "code" ? "default" : "ghost"}
                  size="sm"
                  className="min-h-11"
                  role="tab"
                  id="add-friend-tab-code"
                  aria-controls="add-friend-panel"
                  aria-selected={addTab === "code"}
                  tabIndex={addTab === "code" ? 0 : -1}
                  onClick={() => {
                    setAddTab("code");
                    setLookupResult(null);
                    setLookupError(null);
                  }}
                >
                  By invite code
                </Button>
              </div>

              <div
                role="tabpanel"
                id="add-friend-panel"
                aria-labelledby={`add-friend-tab-${addTab}`}
              >
                {addTab === "username" ? (
                  <div>
                    <Label htmlFor="add-username">Username</Label>
                    <div className="mt-1.5 flex gap-2">
                      <Input
                        id="add-username"
                        value={usernameInput}
                        maxLength={20}
                        autoCapitalize="none"
                        autoCorrect="off"
                        placeholder="e.g. jade_10"
                        onChange={(e) => {
                          setUsernameInput(suggestUsername(e.target.value));
                          setLookupResult(null);
                          setLookupError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runLookup();
                        }}
                      />
                      <Button onClick={() => void runLookup()} disabled={lookupBusy}>
                        <Search /> {lookupBusy ? "Looking…" : "Look up"}
                      </Button>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Usernames are 3–20 characters, start with a letter, and use only letters,
                      numbers and underscores.
                    </p>
                  </div>
                ) : (
                  <div>
                    <Label htmlFor="add-code">Invite code</Label>
                    <div className="mt-1.5 flex gap-2">
                      <Input
                        id="add-code"
                        value={codeInput}
                        maxLength={7}
                        autoCapitalize="characters"
                        autoCorrect="off"
                        placeholder="e.g. ABC-DEF"
                        onChange={(e) => {
                          setCodeInput(suggestInviteCode(e.target.value));
                          setLookupResult(null);
                          setLookupError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runLookup();
                        }}
                      />
                      <Button onClick={() => void runLookup()} disabled={lookupBusy}>
                        <Search /> {lookupBusy ? "Looking…" : "Look up"}
                      </Button>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      6 characters, no 0, 1, I or L — so a code read off a whiteboard can&apos;t be
                      mis-copied.
                    </p>
                  </div>
                )}
              </div>

              {lookupError && (
                <p role="alert" className="text-sm leading-6 text-destructive">
                  {lookupError}
                </p>
              )}

              {lookupResult && (
                <div className="panel-quiet anim-fade-up overflow-hidden">
                  <p className="eyebrow border-b border-border px-5 py-2.5 sm:px-6">
                    Found — send them a request?
                  </p>
                  <PersonRow profile={lookupResult}>
                    <Button
                      size="sm"
                      className="min-h-11 shadow-sheet"
                      onClick={() => void sendRequest()}
                      disabled={sendBusy}
                    >
                      <UserPlus /> {sendBusy ? "Sending…" : "Send request"}
                    </Button>
                  </PersonRow>
                </div>
              )}
            </div>
          </section>

          <Section
            title="Friend requests"
            count={incoming.length + outgoing.length}
            badge={
              <NotificationBadge
                count={incoming.length}
                label={`${incoming.length} pending friend request${incoming.length === 1 ? "" : "s"}`}
              />
            }
            isEmpty={incoming.length + outgoing.length === 0}
            empty="No pending requests. When someone adds you, their request shows up here — accept it to become friends."
          >
            {incoming.map((row) => {
              const otherId = otherUserId(row, myId ?? "") ?? "";
              // Fall back to a stand-in profile when the requester's row
              // did not load: the request must still render with its
              // Accept button even if their profile is hidden or missing.
              const p = profileById(profiles, otherId) ?? fallbackProfileForId(otherId);
              return (
                <div key={row.id} className="border-t border-border first:border-t-0">
                  <PersonRow profile={p} subtitle="wants to be friends">
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => void actOnRequest(row, "accept")}
                      >
                        <Check /> Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionBusy}
                        onClick={() => void actOnRequest(row, "decline")}
                      >
                        <X /> Decline
                      </Button>
                    </div>
                  </PersonRow>
                </div>
              );
            })}
            {outgoing.map((row) => {
              const otherId = otherUserId(row, myId ?? "") ?? "";
              const p = profileById(profiles, otherId) ?? fallbackProfileForId(otherId);
              return (
                <div key={row.id} className="border-t border-border first:border-t-0">
                  <PersonRow profile={p} subtitle="request sent — waiting for them">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionBusy}
                      onClick={() => void actOnRequest(row, "cancel")}
                    >
                      Cancel
                    </Button>
                  </PersonRow>
                </div>
              );
            })}
          </Section>

          <Section
            title="Friends"
            count={friends.length}
            isEmpty={friends.length === 0}
            empty="No friends yet. Ask someone you know for their username or invite code — friends can see your display name, avatar, XP and streak, and you'll be able to challenge each other to decks."
          >
            {friends.map((row) => {
              const otherId = otherUserId(row, myId ?? "");
              const p = otherId
                ? (profileById(profiles, otherId) ?? fallbackProfileForId(otherId))
                : null;
              if (!p) return null;
              return (
                <div key={row.id} className="border-t border-border first:border-t-0">
                  <PersonRow profile={p}>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionBusy}
                        onClick={() => setRemoveTarget({ row, name: p.display_name })}
                      >
                        Remove
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionBusy}
                        onClick={() => setBlockTarget({ id: p.id, name: p.display_name })}
                      >
                        <Ban /> Block
                      </Button>
                    </div>
                  </PersonRow>
                </div>
              );
            })}
          </Section>

          <Section
            title="Blocked"
            count={blockedRows.length}
            isEmpty={blockedRows.length === 0}
            empty="Nobody blocked. Blocking someone removes them from your friends and stops any future requests between you — and you can undo it here any time."
          >
            {blockedRows.map((row) => {
              const otherId = otherUserId(row, myId ?? "");
              const p = otherId
                ? (profileById(profiles, otherId) ?? fallbackProfileForId(otherId))
                : null;
              if (!p) return null;
              return (
                <div key={row.id} className="border-t border-border first:border-t-0">
                  <PersonRow profile={p} subtitle="blocked">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionBusy}
                      onClick={() => setUnblockTarget({ id: p.id, name: p.display_name })}
                    >
                      Unblock
                    </Button>
                  </PersonRow>
                </div>
              );
            })}
          </Section>

          <p className="panel-quiet flex items-start gap-2.5 px-5 py-4 text-xs leading-5 text-muted-foreground">
            <Users className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Only you and your friends can see each other&apos;s profiles. Blocking someone removes
            them from your friends and stops any future requests between you — you can unblock them
            from the Blocked section above if you change your mind.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={`Remove ${removeTarget?.name ?? "this friend"}?`}
        description="They'll be removed from your friends list. You can add them again later with a new friend request."
        confirmLabel="Remove friend"
        destructive
        onConfirm={() => confirmRemove()}
      />
      <ConfirmDialog
        open={blockTarget !== null}
        onOpenChange={(open) => {
          if (!open) setBlockTarget(null);
        }}
        title={`Block ${blockTarget?.name ?? "this person"}?`}
        description="They won't be able to send you friend requests or see your profile, and they'll disappear from your friends list. You can unblock them later from the Blocked section."
        confirmLabel="Block"
        destructive
        onConfirm={() => confirmBlock()}
      />
      <ConfirmDialog
        open={unblockTarget !== null}
        onOpenChange={(open) => {
          if (!open) setUnblockTarget(null);
        }}
        title={`Unblock ${unblockTarget?.name ?? "this person"}?`}
        description="They'll be able to send you a friend request again, and you'll be able to send them one."
        confirmLabel="Unblock"
        onConfirm={() => confirmUnblock()}
      />
    </div>
  );
}
