/**
 * Live-room lobby (Knowly 5.1, worker 3).
 *
 * The pre-game screen: a big copyable join code, a copyable invite link,
 * the live player list (presence + roster), a host-only Start button and
 * a Leave button for everyone. Starting needs at least 2 players — that
 * is the backend state machine's rule, surfaced here before the button
 * can be pressed.
 *
 * QR note: the app has no QR dependency, so there is no QR code yet —
 * the code + link carry the invite for now. Adding a QR renderer is a
 * one-dependency follow-up, not a second invite format.
 */
import { useState } from "react";
import { Check, Copy, Link2, LogOut, Play, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconSwap } from "@/components/ui/icon-swap";
import type { LiveRoom, LiveRoomPlayer } from "@/lib/social/types";
import { formatInviteCode } from "@/lib/social/invite-codes";
import { LiveLeaderboard } from "./live-leaderboard";
import { buildLeaderboard, liveRoomJoinUrl } from "./live-room-logic";

export function LiveLobby({
  room,
  players,
  presentUserIds,
  verifiedUserIds,
  currentUserId,
  isHost,
  starting,
  startError,
  onStart,
  onLeave,
}: {
  room: LiveRoom;
  players: LiveRoomPlayer[];
  presentUserIds: ReadonlySet<string>;
  /** User ids with a verified badge (from the room's profile rows). */
  verifiedUserIds?: ReadonlySet<string>;
  currentUserId: string;
  isHost: boolean;
  starting: boolean;
  startError: string | null;
  onStart: () => void;
  onLeave: () => void;
}) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const rows = buildLeaderboard(players, presentUserIds);
  const activeCount = players.filter((p) => p.left_at === null).length;
  const joinUrl =
    typeof window !== "undefined" ? liveRoomJoinUrl(window.location.origin, room.code) : "";

  const copy = async (kind: "code" | "link", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      // Clipboard unavailable (non-secure context): the code is still
      // visible and selectable above, so there is nothing else to do.
    }
  };

  return (
    <div className="space-y-8">
      <div className="panel dot-grid-soft p-6 text-center sm:p-8">
        <p className="eyebrow">Room code — friends join at</p>
        <p className="mt-2 break-all text-sm font-medium text-primary">
          {joinUrl.replace(/^https?:\/\//, "")}
        </p>
        <p
          className="mt-5 inline-block max-w-full select-all break-all rounded-[24px] bg-surface-2 px-4 py-4 font-mono text-[clamp(1.75rem,10.5vw,3rem)] font-bold tracking-[0.1em] sm:px-6 sm:text-6xl sm:tracking-[0.18em]"
          aria-label={`Room code ${room.code}`}
        >
          {formatInviteCode(room.code)}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            className={copied === "code" ? "anim-confirm" : undefined}
            onClick={() => void copy("code", room.code)}
          >
            <IconSwap
              active={copied === "code"}
              on={<Check className="size-4" />}
              off={<Copy className="size-4" />}
            />
            Copy code
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={copied === "link" ? "anim-confirm" : undefined}
            onClick={() => void copy("link", joinUrl)}
          >
            <IconSwap
              active={copied === "link"}
              on={<Check className="size-4" />}
              off={<Link2 className="size-4" />}
            />
            Copy invite link
          </Button>
        </div>
      </div>

      <div>
        <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight">
          <span className="icon-tile size-9 text-primary">
            <Users className="size-4" />
          </span>
          Players ({activeCount})
        </h2>
        <div className="mt-4">
          <LiveLeaderboard
            rows={rows}
            currentUserId={currentUserId}
            hostId={room.host_id}
            verifiedUserIds={verifiedUserIds}
            compact
          />
        </div>
      </div>

      {startError && (
        <p className="rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm text-destructive">
          {startError}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {isHost ? (
          <Button onClick={onStart} disabled={starting || activeCount < 2} size="lg">
            <Play className="size-4" />
            {starting ? "Starting…" : "Start quiz"}
          </Button>
        ) : (
          <p className="panel-quiet self-center px-5 py-3.5 text-sm text-muted-foreground">
            Waiting for the host to start the quiz…
          </p>
        )}
        <Button variant="outline" onClick={onLeave} size="lg">
          <LogOut className="size-4" />
          Leave room
        </Button>
      </div>
      {isHost && activeCount < 2 && (
        <p className="text-sm leading-6 text-muted-foreground">
          Need at least 2 players to start — share the code above.
        </p>
      )}
    </div>
  );
}
