import { createFileRoute, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Plus, Users } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createId } from "@/lib/id";
import {
  createRoom,
  getCurrentUserId,
  isSocialConfigured,
  joinRoomByCode,
  validateInviteCode,
} from "@/lib/social";
import { useKnowly } from "@/store/knowly";
import { liveRoomSessionKey, selectRoomQuestions } from "@/components/live/live-room-logic";
import { createRoomSnapshot } from "@/components/live/live-snapshot";

export const Route = createFileRoute("/_authenticated/live")({
  head: () => ({
    meta: [
      { title: "Live Rooms — Race Your Friends | Knowly" },
      {
        name: "description",
        content:
          "Pick a deck, share a 6-letter code, and race your friends through the same questions live — points for correct answers, bonus points for speed.",
      },
      { property: "og:title", content: "Live Rooms — Knowly" },
      {
        property: "og:description",
        content: "A whole class racing one reviewer, live, from a single code.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RouteComponent,
});

const QUESTION_COUNT_OPTIONS = [
  { value: "5", label: "5 questions" },
  { value: "10", label: "10 questions" },
  { value: "15", label: "15 questions" },
  { value: "20", label: "20 questions" },
  { value: "all", label: "Whole deck" },
] as const;

function RouteComponent() {
  const matches = useMatches();
  // R-1: the room (/live/$code) is a child route — hand over to it via
  // <Outlet /> (see duels.tsx); otherwise rooms never mount.
  const childActive = matches.some((match) => match.routeId.startsWith("/_authenticated/live/"));
  if (childActive) return <Outlet />;
  return (
    <AppPage>
      <LiveHub />
    </AppPage>
  );
}

function LiveHub() {
  const { state } = useKnowly();
  const navigate = useNavigate();
  const [deckId, setDeckId] = useState<string>("");
  const [questionCount, setQuestionCount] = useState<string>("10");
  const [code, setCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decks = state.decks;
  const selectedDeck = decks.find((d) => d.id === deckId);
  const configured = isSocialConfigured();
  const displayName = state.settings.displayName?.trim() || "Player";

  const enterRoom = (roomCode: string, roomId: string) => {
    try {
      sessionStorage.setItem(liveRoomSessionKey(roomCode), roomId);
    } catch {
      // Private mode / storage blocked: the room page falls back to
      // joining by code, so this is best-effort only.
    }
    void navigate({ to: "/live/$code", params: { code: roomCode } });
  };

  const handleCreate = async () => {
    if (!selectedDeck) {
      setError("Pick a deck first.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const userId = await getCurrentUserId();
      if (!userId) {
        setError("Sign in to create a live room — rooms need an online account.");
        return;
      }
      const requested = questionCount === "all" ? Number.MAX_SAFE_INTEGER : Number(questionCount);
      const selected = selectRoomQuestions(selectedDeck.questions, createId(), requested);
      if (selected.questions.length === 0) {
        setError(
          "That deck has no questions that can be raced (flashcards and exam-only types can't be raced).",
        );
        return;
      }
      let snapshotId: string;
      try {
        snapshotId = await createRoomSnapshot(selectedDeck, userId);
      } catch (snapshotError) {
        setError(
          snapshotError instanceof Error
            ? snapshotError.message
            : "Could not prepare this deck for a live room.",
        );
        return;
      }
      const result = await createRoom({
        deck_snapshot_id: snapshotId,
        deck_title: selectedDeck.title,
        question_count: selected.questions.length,
        seed: createId(),
        display_name: displayName,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      enterRoom(result.data.code, result.data.id);
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    const validated = validateInviteCode(code);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setJoining(true);
    setError(null);
    const result = await joinRoomByCode(validated.normalized, displayName);
    setJoining(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    enterRoom(result.data.code, result.data.id);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Live Rooms"
        description="Pick a deck, share a 6-letter code, and race your friends through the same questions — 10 points per correct answer, plus up to 5 for speed."
      />

      {!configured && (
        <p className="mb-6 rounded-2xl border border-warning/50 bg-warning/10 px-5 py-4 text-sm text-foreground">
          Live rooms are off in this build — Supabase isn&apos;t configured, so there&apos;s no
          account to host or join with. Solo study still works as normal.
        </p>
      )}

      {error && (
        <p className="mb-6 rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2 xl:gap-8">
        <section className="panel p-6 sm:p-7">
          <h2 className="flex items-center gap-3 font-display text-xl font-semibold tracking-tight">
            <span className="icon-tile size-10 bg-primary/10 text-primary">
              <Plus className="size-5" />
            </span>
            Create a room
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            You&apos;re the host: you start the quiz and move the questions along.
          </p>
          <label className="mt-6 block text-sm font-semibold" htmlFor="live-deck">
            Deck
          </label>
          <Select value={deckId} onValueChange={setDeckId} disabled={!configured}>
            <SelectTrigger id="live-deck" className="mt-1">
              <SelectValue placeholder={decks.length ? "Choose a deck" : "No decks yet"} />
            </SelectTrigger>
            <SelectContent>
              {decks.map((deck) => (
                <SelectItem key={deck.id} value={deck.id}>
                  {deck.title} · {deck.questions.length} questions
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="mt-5 block text-sm font-semibold" htmlFor="live-count">
            How many questions?
          </label>
          <Select value={questionCount} onValueChange={setQuestionCount} disabled={!configured}>
            <SelectTrigger id="live-count" className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_COUNT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-2 text-xs text-muted-foreground">
            Flashcards and exam-only types are skipped — they can&apos;t be raced fairly.
          </p>
          <Button
            className="mt-7 w-full"
            size="lg"
            onClick={() => void handleCreate()}
            loading={creating}
            disabled={!configured || !selectedDeck}
          >
            {creating ? "Creating room…" : "Create room"}
          </Button>
        </section>

        <section className="panel p-6 sm:p-7">
          <h2 className="flex items-center gap-3 font-display text-xl font-semibold tracking-tight">
            <span className="icon-tile size-10 bg-primary/10 text-primary">
              <Users className="size-5" />
            </span>
            Join a room
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Got a code from a friend? Type it in — no late join once the quiz has started.
          </p>
          <label className="mt-6 block text-sm font-semibold" htmlFor="live-code">
            Room code
          </label>
          <Input
            id="live-code"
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
            className="mt-1.5 text-center font-mono text-xl font-semibold uppercase tracking-[0.25em]"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            6 characters, letters A–Z and digits 2–9 — codes never use 0, 1, I or L.
          </p>
          <Button
            className="mt-7 w-full"
            size="lg"
            variant="secondary"
            onClick={() => void handleJoin()}
            disabled={!configured || joining}
          >
            {joining ? "Joining…" : "Join room"}
          </Button>
        </section>
      </div>
    </div>
  );
}
