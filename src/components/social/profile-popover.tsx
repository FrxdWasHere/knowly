/**
 * Discord-style mini profile popover (Knowly 5.2.3): clicking any
 * avatar in chat opens that person's profile card next to the avatar.
 *
 * Reuses the 5.2.1 `ProfileCard` (banner, avatar, name + @username +
 * verified badge, About Me, member since, XP/streak showcase) — no
 * second profile UI. The card shows the FULL profile whenever a row
 * is visible to the viewer (self, friends, pending counterparts, and
 * group-chat co-members via the 5.2.3 migration's policy exemption).
 * When no row exists yet (the person never opened a social surface),
 * the popover says so plainly and still offers Add Friend — the
 * request needs only their user id, never invented profile data.
 *
 * Actions depend on the real relationship (`getFriendshipWith`):
 * self → Edit profile; no row → Add Friend; I requested → "Request
 * sent"; they requested → Accept / Decline; accepted → Message (opens
 * or creates the DM). Dismiss on backdrop click, Esc, or the X.
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Ban, Flag, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { ProfileCard } from "@/components/social/profile-card";
import { SocialAvatar } from "@/components/social/social-avatar";
import { Button } from "@/components/ui/button";
import { describeSocialError } from "@/lib/friends-ui";
import { createDM } from "@/lib/social/chat";
import { getDemoMyId } from "@/lib/social/demo-social";
import {
  acceptFriendRequest,
  declineFriendRequest,
  getFriendshipWith,
  sendFriendRequest,
} from "@/lib/social/friendships";
import { blockUserFromChat, canMessageUser, unblockUserFromChat } from "@/lib/social/chat-safety";
import { getProfilesByIds } from "@/lib/social/profiles";
import type { Friendship, SocialProfile } from "@/lib/social/types";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { useAuth } from "@/store/auth-context";
import { useOverlayFocus } from "@/hooks/use-overlay-focus";

export interface ProfilePopoverAnchor {
  /** Fixed-position left edge, already clamped to the viewport. */
  left: number;
  /** Fixed-position top edge, already clamped to the viewport. */
  top: number;
}

/**
 * Clamp an avatar click point to a popover position (Discord opens the
 * card next to the avatar; the card is ~21rem wide and scrolls inside
 * a viewport-tall box, so it always fits).
 */
export function anchorProfilePopover(clientX: number, clientY: number): ProfilePopoverAnchor {
  if (typeof window === "undefined") return { left: 8, top: 8 };
  const width = 336;
  const left = Math.min(
    Math.max(8, clientX - width / 2),
    Math.max(8, window.innerWidth - width - 8),
  );
  // The card caps at calc(100dvh - 2rem) and scrolls inside, so the
  // top must leave that much room: anchoring near the bottom of a
  // short viewport (landscape phone, 320px wide) used to push the
  // action row past the fold with no way to reach it.
  const top = Math.min(
    Math.max(8, clientY + 8),
    Math.max(8, window.innerHeight - Math.min(560, window.innerHeight - 16)),
  );
  return { left, top };
}

function PopoverCard({
  profile,
  fallbackName,
  isSelf,
}: {
  profile: SocialProfile | null;
  fallbackName: string;
  /** The card belongs to the viewer: they are online by definition. */
  isSelf: boolean;
}) {
  const avatarUrl = useAvatarUrl(profile?.avatar_image);
  if (!profile) {
    return (
      <article className="panel overflow-hidden">
        <div className="relative h-28 bg-surface-2" />
        <div className="px-5 pb-6 sm:px-6">
          <div className="relative -mt-10 mb-3">
            <SocialAvatar
              avatarEmoji=""
              avatarImage={null}
              displayName={fallbackName}
              size="lg"
              className="rounded-full"
            />
          </div>
          <p className="font-display text-2xl font-semibold leading-tight tracking-tight">
            {fallbackName}
          </p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            No profile yet — they haven&apos;t set one up. You can still send a friend request.
          </p>
        </div>
      </article>
    );
  }
  return (
    <ProfileCard profile={profile} avatarUrl={avatarUrl} status={isSelf ? "online" : "offline"} />
  );
}

export function ProfilePopover({
  userId,
  fallbackName,
  anchor,
  onClose,
  onOpenThread,
  onReportUser,
}: {
  userId: string;
  /** Name the chat already knows (thread title / member row) if no profile loads. */
  fallbackName: string;
  anchor: ProfilePopoverAnchor;
  onClose: () => void;
  /** Open a DM thread (used by the Message button). */
  onOpenThread: (threadId: string) => void;
  /** Report this person (opens the route's report dialog). */
  onReportUser?: (userId: string) => void;
}) {
  const { user } = useAuth();
  const myId = user?.id ?? getDemoMyId();
  const [profile, setProfile] = useState<SocialProfile | null>(null);
  const [friendship, setFriendship] = useState<Friendship | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [profilesResult, friendshipResult] = await Promise.all([
        getProfilesByIds([userId]),
        getFriendshipWith(userId),
      ]);
      if (cancelled) return;
      setProfile(profilesResult.ok ? (profilesResult.data[0] ?? null) : null);
      setFriendship(friendshipResult.ok ? (friendshipResult.data ?? null) : null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Modal focus contract: focus moves in on open, Tab stays inside,
  // Escape closes, and focus returns to the avatar that opened it.
  const dialogRef = useOverlayFocus<HTMLDivElement>({ onClose, modal: true });

  const isSelf = myId !== null && myId === userId;
  const status = friendship?.status ?? null;
  const iRequested = status === "pending" && friendship?.requester_id === myId;
  const theyRequested = status === "pending" && friendship?.addressee_id === myId;

  const refreshFriendship = async () => {
    const result = await getFriendshipWith(userId);
    if (result.ok) setFriendship(result.data ?? null);
  };

  const handleAddFriend = async () => {
    setBusy(true);
    const result = await sendFriendRequest(userId);
    setBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(`Friend request sent to ${profile?.display_name ?? fallbackName}`);
    void refreshFriendship();
  };

  const handleAccept = async () => {
    if (!friendship) return;
    setBusy(true);
    const result = await acceptFriendRequest(friendship.id);
    setBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("Friend request accepted");
    void refreshFriendship();
  };

  const handleDecline = async () => {
    if (!friendship) return;
    setBusy(true);
    const result = await declineFriendRequest(friendship.id);
    setBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success("Friend request declined");
    void refreshFriendship();
  };

  const handleMessage = async () => {
    setBusy(true);
    const allowed = await canMessageUser(userId);
    if (!allowed.ok || !allowed.data) {
      setBusy(false);
      toast.error(
        allowed.ok
          ? "You can't message this person — they're blocked."
          : describeSocialError(allowed.error, allowed.message),
      );
      return;
    }
    const result = await createDM(userId);
    setBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    onClose();
    onOpenThread(result.data.id);
  };

  const handleBlockToggle = async () => {
    setBusy(true);
    const result =
      status === "blocked" ? await unblockUserFromChat(userId) : await blockUserFromChat(userId);
    setBusy(false);
    if (!result.ok) {
      toast.error(describeSocialError(result.error, result.message));
      return;
    }
    toast.success(status === "blocked" ? "Unblocked" : "Blocked");
    void refreshFriendship();
  };

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop is a pointer affordance only: the dialog carries the
          semantics and its own labelled Close button, so this layer
          stays out of the tab order and the accessibility tree
          (previously two identical "Close profile" stops). */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Profile: ${fallbackName}`}
        aria-busy={loading || undefined}
        tabIndex={-1}
        className="anim-fade-in absolute max-h-[calc(100dvh-2rem)] w-[min(21rem,calc(100vw-1rem))] overflow-y-auto rounded-[28px] shadow-overlay outline-none"
        style={{ left: anchor.left, top: anchor.top }}
      >
        {loading ? (
          <div className="panel p-6 text-center text-sm text-muted-foreground" role="status">
            Loading profile…
          </div>
        ) : (
          <>
            <PopoverCard profile={profile} fallbackName={fallbackName} isSelf={isSelf} />
            <div className="panel mt-2.5 flex gap-2 p-2.5">
              {isSelf ? (
                <Button asChild className="flex-1">
                  <Link to="/social-profile">Edit profile</Link>
                </Button>
              ) : status === "accepted" ? (
                <Button className="flex-1" onClick={() => void handleMessage()} disabled={busy}>
                  Message
                </Button>
              ) : theyRequested ? (
                <>
                  <Button className="flex-1" onClick={() => void handleAccept()} disabled={busy}>
                    Accept
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => void handleDecline()}
                    disabled={busy}
                  >
                    Decline
                  </Button>
                </>
              ) : iRequested ? (
                <Button className="flex-1" disabled>
                  Request sent
                </Button>
              ) : status === "declined" || status === "blocked" ? (
                <Button className="flex-1" disabled>
                  {status === "blocked" ? "Blocked" : "Request declined"}
                </Button>
              ) : (
                <Button className="flex-1" onClick={() => void handleAddFriend()} loading={busy}>
                  <UserPlus className="size-4" aria-hidden />
                  {busy ? "Sending…" : "Add Friend"}
                </Button>
              )}
              {!isSelf && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => void handleBlockToggle()}
                  disabled={busy}
                  aria-label={status === "blocked" ? "Unblock this person" : "Block this person"}
                  className="text-destructive hover:text-destructive"
                >
                  <Ban className="size-4" aria-hidden />
                </Button>
              )}
              {!isSelf && onReportUser && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => onReportUser(userId)}
                  disabled={busy}
                  aria-label="Report this person"
                >
                  <Flag className="size-4" aria-hidden />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close profile"
              >
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
