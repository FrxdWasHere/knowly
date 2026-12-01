import { useCallback, useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Clock, Plus, Users, UsersRound } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { describeSocialError } from "@/lib/friends-ui";
import {
  createStudyRoom,
  formatInviteCode,
  isSocialConfigured,
  joinStudyRoomByCode,
  listOpenRooms,
  validateInviteCode,
  type StudyRoom,
} from "@/lib/social";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/study-rooms")({
  head: () => ({
    meta: [
      { title: "Study Rooms — Knowly" },
      {
        name: "description",
        content:
          "Sit in a room with your friends while you study — see what everyone is working on and run a shared focus timer together.",
      },
      { property: "og:title", content: "Study Rooms — Knowly" },
      {
        name: "og:description",
        content: "Co-study presence and a shared Pomodoro timer — no quiz, just a room.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <StudyRoomsHub />
    </AppPage>
  ),
});

const FOCUS_OPTIONS = ["5", "10", "15", "25", "30", "45", "50", "60", "90", "120"];

function StudyRoomsHub() {
  const { state } = useKnowly();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<StudyRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [focusMinutes, setFocusMinutes] = useState("25");
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);

  const configured = isSocialConfigured();
  const displayName = state.settings.displayName?.trim() || "Player";

  const loadRooms = useCallback(async () => {
    if (!configured) {
      setLoading(false);
      return;
    }
    const result = await listOpenRooms();
    setLoading(false);
    if (!result.ok) {
      setError(describeSocialError(result.error, result.message));
      return;
    }
    setRooms(result.data);
  }, [configured]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const enterRoom = (roomCode: string, roomId: string) => {
    try {
      sessionStorage.setItem(`knowly:study-room:${roomCode}`, roomId);
    } catch {
      // Private mode / storage blocked: the room page falls back to
      // joining by code, so this is best-effort only.
    }
    void navigate({ to: "/study-rooms/$code", params: { code: roomCode } });
  };

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    const result = await createStudyRoom({
      title,
      focusMinutes: Number(focusMinutes),
      displayName,
    });
    setCreating(false);
    if (!result.ok) {
      setError(describeSocialError(result.error, result.message));
      return;
    }
    setTitle("");
    enterRoom(result.data.code, result.data.id);
  };

  const handleJoin = async () => {
    const validated = validateInviteCode(code);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setJoining(true);
    setError(null);
    const result = await joinStudyRoomByCode(validated.normalized, displayName);
    setJoining(false);
    if (!result.ok) {
      setError(describeSocialError(result.error, result.message));
      return;
    }
    enterRoom(result.data.code, result.data.id);
  };

  const handleJoinRoomFromList = async (room: StudyRoom) => {
    setJoining(true);
    setError(null);
    const result = await joinStudyRoomByCode(room.code, displayName);
    setJoining(false);
    if (!result.ok) {
      setError(describeSocialError(result.error, result.message));
      return;
    }
    enterRoom(result.data.code, result.data.id);
  };

  return (
    <div>
      <PageHeader
        title="Study Rooms"
        description="A room you and your friends sit in while studying — see who is online and what they are working on, then run a shared focus timer together. When the host leaves, the room closes."
      />

      {!configured && (
        <p className="mb-6 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          Study rooms are off in this build — Supabase isn&apos;t configured, so there&apos;s no
          account to host or join with. Solo study still works as normal.
        </p>
      )}

      {error && (
        <p className="mb-6 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Plus className="size-5" />
            Create a room
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            You&apos;re the host: you start the shared focus timer, and the room closes when you
            leave.
          </p>
          <Label className="mt-4 block text-sm font-medium" htmlFor="study-room-title">
            Room title
          </Label>
          <Input
            id="study-room-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Late-night Science cram"
            maxLength={100}
            disabled={!configured}
            className="mt-1"
          />
          <Label className="mt-4 block text-sm font-medium" htmlFor="study-room-focus">
            Focus block length
          </Label>
          <Select value={focusMinutes} onValueChange={setFocusMinutes} disabled={!configured}>
            <SelectTrigger id="study-room-focus" className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FOCUS_OPTIONS.map((minutes) => (
                <SelectItem key={minutes} value={minutes}>
                  {minutes} minutes
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-2 text-xs text-muted-foreground">
            The timer only runs once you press Start in the room — everyone sees the same countdown.
          </p>
          <Button
            className="mt-5 w-full"
            size="lg"
            onClick={() => void handleCreate()}
            disabled={!configured || creating || !title.trim()}
          >
            {creating ? "Creating room…" : "Create room"}
          </Button>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Users className="size-5" />
            Join a room
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Got a code from a friend? Type it in — rooms hold up to 30 people.
          </p>
          <Label className="mt-4 block text-sm font-medium" htmlFor="study-room-code">
            Room code
          </Label>
          <Input
            id="study-room-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleJoin();
            }}
            placeholder="e.g. K7M2Q9"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={7}
            disabled={!configured}
            className="mt-1 font-mono text-lg uppercase tracking-[0.2em]"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            6 characters, letters A–Z and digits 2–9 — codes never use 0, 1, I or L.
          </p>
          <Button
            className="mt-5 w-full"
            size="lg"
            variant="secondary"
            onClick={() => void handleJoin()}
            disabled={!configured || joining}
          >
            {joining ? "Joining…" : "Join room"}
          </Button>
        </section>
      </div>

      <section className="mt-6 overflow-hidden rounded-2xl border border-border bg-card/80">
        <div className="border-b border-border px-4 py-3">
          <h2 className="flex items-center gap-2 font-display text-base font-bold">
            <UsersRound className="size-5" aria-hidden />
            Open rooms ({rooms.length})
          </h2>
        </div>
        {loading ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">Loading rooms…</p>
        ) : rooms.length === 0 ? (
          <p className="px-4 py-4 text-sm leading-6 text-muted-foreground">
            No open rooms right now — create one and share the code with your friends.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rooms.map((room) => (
              <li key={room.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{room.title}</p>
                  <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    <span className="font-mono">{formatInviteCode(room.code)}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" aria-hidden />
                      {room.focus_minutes} min focus
                    </span>
                    <span>{room.focus_started_at ? "Focus running" : "Focus not started"}</span>
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleJoinRoomFromList(room)}
                  disabled={!configured || joining}
                >
                  Join
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
