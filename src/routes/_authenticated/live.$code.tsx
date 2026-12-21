import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppPage } from "@/components/app-page";
import { Button } from "@/components/ui/button";
import { LiveRoom } from "@/components/live/live-room";
import { liveRoomSessionKey } from "@/components/live/live-room-logic";
import {
  getCurrentUserId,
  getRoom,
  joinRoomByCode,
  validateInviteCode,
  type LiveRoom as LiveRoomType,
} from "@/lib/social";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/live/$code")({
  head: () => ({
    meta: [
      { title: "Live Room — Knowly" },
      {
        name: "description",
        content:
          "A live multiplayer quiz room: same questions, same clock, fastest correct answer wins.",
      },
    ],
  }),
  component: RouteComponent,
});

function RouteComponent() {
  const { code } = Route.useParams();
  return (
    <AppPage>
      <LiveRoomPage key={code} code={code} />
    </AppPage>
  );
}

function LiveRoomPage({ code }: { code: string }) {
  const { state } = useKnowly();
  const navigate = useNavigate();
  const [room, setRoom] = useState<LiveRoomType | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const displayName = state.settings.displayName?.trim() || "Player";

  useEffect(() => {
    let cancelled = false;
    const resolve = async () => {
      const validated = validateInviteCode(code);
      if (!validated.ok) {
        setError("That doesn't look like a room code — codes are 6 characters.");
        return;
      }
      const id = await getCurrentUserId();
      if (cancelled) return;
      if (!id) {
        setError("Sign in to join a live room — rooms need an online account.");
        return;
      }
      setUserId(id);
      // Refresh / re-open: the room id was stored when the player entered.
      // A plain SELECT by code is not possible (RLS hides rooms you are
      // not in), so a fresh tab without a stored id joins by code instead.
      let storedId: string | null = null;
      try {
        storedId = sessionStorage.getItem(liveRoomSessionKey(validated.normalized));
      } catch {
        storedId = null;
      }
      if (storedId) {
        const existing = await getRoom(storedId);
        if (cancelled) return;
        if (existing.ok) {
          setRoom(existing.data);
          return;
        }
      }
      const joined = await joinRoomByCode(validated.normalized, displayName);
      if (cancelled) return;
      if (joined.ok) {
        try {
          sessionStorage.setItem(liveRoomSessionKey(joined.data.code), joined.data.id);
        } catch {
          // Best-effort only; see above.
        }
        setRoom(joined.data);
      } else {
        setError(joined.message);
      }
    };
    void resolve();
    return () => {
      cancelled = true;
    };
    // Resolve once per code; displayName is read at join time only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const exit = () => {
    void navigate({ to: "/live" });
  };

  const rematch = (next: LiveRoomType) => {
    try {
      sessionStorage.setItem(liveRoomSessionKey(next.code), next.id);
    } catch {
      // Best-effort only; the room page falls back to joining by code.
    }
    void navigate({ to: "/live/$code", params: { code: next.code } });
  };

  if (error) {
    return (
      <div className="panel mx-auto max-w-lg space-y-4 p-8 text-center sm:p-10">
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          Couldn&apos;t open this room
        </h1>
        <p className="text-sm leading-6 text-muted-foreground">{error}</p>
        <Button onClick={exit}>Back to Live rooms</Button>
      </div>
    );
  }

  if (!room || !userId) {
    return (
      <div className="panel mx-auto max-w-lg space-y-3 p-8 text-center" role="status">
        <div className="skeleton mx-auto h-4 w-2/5" aria-hidden />
        <p className="text-sm text-muted-foreground">Joining room {code}…</p>
      </div>
    );
  }

  return (
    <LiveRoom
      key={room.id}
      initialRoom={room}
      userId={userId}
      displayName={displayName}
      onExit={exit}
      onRematch={rematch}
    />
  );
}
