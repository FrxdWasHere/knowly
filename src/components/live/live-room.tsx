/**
 * Live-room orchestrator (Knowly 5.1, worker 3).
 *
 * One component for the whole room lifecycle — lobby → live quiz →
 * results — driven by the backend state machine (`room-logic.ts`) and
 * the Realtime subscription (`subscribeToRoom`). The room row is the
 * source of truth: status and `current_question_index` come from
 * `onRoomChange`, player scores from `onPlayersChange`, and presence
 * from `onPresenceSync`. The host's broadcast is only a nudge — a
 * player who misses it still moves when the postgres_changes refetch
 * lands.
 *
 * Timer honesty: each client starts its own 30-second countdown when it
 * first sees a question index. Clocks are not synced across phones, so a
 * player whose update lands late gets a slightly shorter-feeling window;
 * the speed bonus is computed from their own elapsed time, which is the
 * fairest available reading without a server clock.
 *
 * A player who disconnects mid-question simply never submits — they show
 * as "Away" on the leaderboard and are not scored for that question.
 * A player who is still connected but runs the timer out is auto-submitted
 * as wrong (they were there and did not answer).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Flag, LogOut, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app-shell";
import { checkAnswer } from "@/lib/answers";
import { shuffleQuestionChoices } from "@/lib/question-display";
import { createId } from "@/lib/id";
import { logActivityEvent } from "@/lib/social/activity";
import { useKnowlyActions } from "@/store/knowly";
import {
  advanceRoomQuestion,
  broadcastQuestion,
  createRoom,
  finishRoom,
  heartbeatRoom,
  leaveRoom,
  listRoomPlayers,
  startRoom,
  submitRoomAnswer,
  subscribeToRoom,
  type LiveRoom,
  type LiveRoomPlayer,
} from "@/lib/social";
import type { Question } from "@/lib/types";
import { LiveLeaderboard } from "./live-leaderboard";
import { LiveLobby } from "./live-lobby";
import { useProfiles, VerifiedBadge } from "@/components/social/profile-chip";
import { LiveQuestion, type LiveQuestionAnswer } from "./live-question";
import { loadRoomQuestions } from "./live-snapshot";
import {
  buildLeaderboard,
  computeRoomResults,
  formatLiveDuration,
  hasAnsweredQuestion,
  liveRoomXp,
  liveRoomXpAwardKey,
  LIVE_HEARTBEAT_INTERVAL_MS,
  LIVE_QUESTION_TIME_LIMIT_MS,
} from "./live-room-logic";
import { cn } from "@/lib/utils";

export function LiveRoom({
  initialRoom,
  userId,
  displayName,
  onExit,
  onRematch,
}: {
  initialRoom: LiveRoom;
  userId: string;
  displayName: string;
  /** The player left (or the room is over and they walked away). */
  onExit: () => void;
  /** A rematch room was created — the route navigates to it. */
  onRematch: (room: LiveRoom) => void;
}) {
  const [room, setRoom] = useState<LiveRoom>(initialRoom);
  const [players, setPlayers] = useState<LiveRoomPlayer[]>([]);
  const [presentUserIds, setPresentUserIds] = useState<ReadonlySet<string>>(new Set());
  const { recordSession } = useKnowlyActions();

  // Verified badges for the roster. Profiles are visible for self + friends
  // only (RLS), so a stranger in the room simply shows no badge.
  const { profiles } = useProfiles(players.map((p) => p.user_id));
  const verifiedUserIds = useMemo(
    () => new Set([...profiles.values()].filter((p) => p.is_verified).map((p) => p.id)),
    [profiles],
  );
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [mySubmitted, setMySubmitted] = useState<Record<number, LiveQuestionAnswer>>({});
  const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [rematching, setRematching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const autoSubmittedIndex = useRef(-1);

  const isHost = room.host_id === userId;
  const currentIndex = room.current_question_index;
  const currentQuestion =
    room.status === "active" ? (questions?.[currentIndex] ?? undefined) : undefined;
  const myAnswer = mySubmitted[currentIndex] ?? null;
  const myPlayer = players.find((p) => p.user_id === userId);
  const timeLeftMs = deadlineMs === null ? LIVE_QUESTION_TIME_LIMIT_MS : deadlineMs - nowMs;
  const answeredCount = players.filter((p) => hasAnsweredQuestion(p, currentIndex)).length;

  // Per-player choice shuffle, once per question (PR #7 rule: choices
  // shuffle per player; grading is by option text so order never matters).
  const displayQuestion = useMemo(
    () => (currentQuestion ? shuffleQuestionChoices(currentQuestion) : undefined),
    [currentQuestion],
  );

  // Load the room's questions from its snapshot, subscribe to Realtime,
  // and keep the heartbeat going while inside the room.
  useEffect(() => {
    let cancelled = false;
    void loadRoomQuestions(room.deck_snapshot_id, room.seed, room.question_count).then((result) => {
      if (cancelled) return;
      if (result.ok) setQuestions(result.questions);
      else setQuestionsError(result.error);
    });
    void listRoomPlayers(room.id).then((result) => {
      if (!cancelled && result.ok) setPlayers(result.data);
    });
    const unsubscribe = subscribeToRoom(room.id, userId, displayName, {
      onRoomChange: (next) => {
        if (!cancelled) setRoom(next);
      },
      onPlayersChange: (next) => {
        if (!cancelled) setPlayers(next);
      },
      onPresenceSync: (ids) => {
        if (!cancelled) setPresentUserIds(new Set(ids));
      },
    });
    const heartbeat = window.setInterval(() => {
      void heartbeatRoom(room.id);
    }, LIVE_HEARTBEAT_INTERVAL_MS);
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(heartbeat);
    };
    // Subscribe once per room id; room.status/index flow through callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id, userId, displayName]);

  // Item 13: mySubmitted is page-local state, so a refresh mid-question
  // would forget I already answered and let me answer again. Rebuild it
  // from my stored player row whenever the player list loads — the
  // server row is the record, and the server also rejects a second
  // answer for the same question. A stored answer carries no `given`
  // text, so a restored answer locks the question and shows
  // correct/incorrect without highlighting a chosen option — and it
  // never overwrites an answer submitted in this page load.
  useEffect(() => {
    if (!myPlayer) return;
    setMySubmitted((prev) => {
      let next = prev;
      for (const a of myPlayer.answers ?? []) {
        if (!(a.questionIndex in next)) {
          next = { ...next, [a.questionIndex]: { given: "", correct: a.correct } };
        }
      }
      return next;
    });
  }, [myPlayer]);

  // A new question starts a fresh 30-second window on this client.
  useEffect(() => {
    if (room.status === "active" && currentQuestion) {
      autoSubmittedIndex.current = -1;
      setDeadlineMs(Date.now() + LIVE_QUESTION_TIME_LIMIT_MS);
      setNowMs(Date.now());
    } else {
      setDeadlineMs(null);
    }
  }, [room.status, currentIndex, currentQuestion]);

  // Tick the countdown while the current question is unanswered.
  useEffect(() => {
    if (room.status !== "active" || !currentQuestion || myAnswer) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [room.status, currentQuestion, myAnswer]);

  const submitAnswer = useCallback(
    async (given: string, timedOut = false) => {
      const question = questions?.[currentIndex];
      if (!question || mySubmitted[currentIndex] || submitting) return;
      setSubmitting(true);
      const correct = timedOut ? false : checkAnswer(question, given);
      // Elapsed time on this client: limit minus time left, clamped.
      // On a timeout the full limit is recorded (the slowest possible).
      const elapsedMs = timedOut
        ? LIVE_QUESTION_TIME_LIMIT_MS
        : Math.min(
            LIVE_QUESTION_TIME_LIMIT_MS,
            Math.max(
              0,
              LIVE_QUESTION_TIME_LIMIT_MS -
                Math.max(0, deadlineMs !== null ? deadlineMs - Date.now() : 0),
            ),
          );
      const result = await submitRoomAnswer({
        roomId: room.id,
        answer: { questionIndex: currentIndex, correct, timeMs: elapsedMs },
        questionTimeLimitMs: LIVE_QUESTION_TIME_LIMIT_MS,
      });
      setSubmitting(false);
      if (result.ok) {
        setPlayers((prev) => prev.map((p) => (p.user_id === userId ? result.data : p)));
        setMySubmitted((prev) => ({ ...prev, [currentIndex]: { given, correct } }));
      } else {
        setError(result.message);
      }
    },
    [questions, currentIndex, mySubmitted, submitting, deadlineMs, room.id, userId],
  );

  // Timer ran out while connected: auto-submit as wrong.
  useEffect(() => {
    if (
      room.status === "active" &&
      currentQuestion &&
      !myAnswer &&
      deadlineMs !== null &&
      nowMs >= deadlineMs &&
      autoSubmittedIndex.current !== currentIndex
    ) {
      autoSubmittedIndex.current = currentIndex;
      void submitAnswer("", true);
    }
  }, [room.status, currentQuestion, myAnswer, deadlineMs, nowMs, currentIndex, submitAnswer]);

  const handleStart = async () => {
    setStarting(true);
    setError(null);
    const result = await startRoom(room.id);
    setStarting(false);
    if (result.ok) {
      setRoom(result.data);
    } else {
      setError(result.message);
    }
  };

  const handleAdvance = async () => {
    setAdvancing(true);
    setError(null);
    const result = await advanceRoomQuestion(room.id);
    setAdvancing(false);
    if (result.ok) {
      setRoom(result.data);
      void broadcastQuestion(room.id, result.data.current_question_index);
    } else {
      setError(result.message);
    }
  };

  const handleFinishEarly = async () => {
    setError(null);
    const result = await finishRoom(room.id);
    if (result.ok) setRoom(result.data);
    else setError(result.message);
  };

  const handleLeave = async () => {
    setLeaving(true);
    await leaveRoom(room.id);
    onExit();
  };

  const handleRematch = async () => {
    setRematching(true);
    setError(null);
    const result = await createRoom({
      deck_snapshot_id: room.deck_snapshot_id,
      deck_title: room.deck_title,
      question_count: room.question_count,
      seed: createId(),
      display_name: displayName,
    });
    setRematching(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    void leaveRoom(room.id);
    onRematch(result.data);
  };

  const leaderboardRows = buildLeaderboard(players, presentUserIds);
  const results = room.status === "finished" ? computeRoomResults(players) : [];
  const myResult = results.find((r) => r.userId === userId);
  const myRoomXp = myResult ? liveRoomXp(myResult.correctCount) : 0;

  // Item 65: a finished room pays XP like every other study mode.
  // Each client awards its OWN player once (guarded by a per-room
  // localStorage key, same pattern as the duel win bonus): a real
  // quiz session, so it lands in history and the league, plus one
  // `live_room` feed event. The sync layer skips the generic
  // quiz-completed entry for live-room sessions, so the feed gets
  // exactly one event. Players who answered nothing earn nothing
  // and record nothing.
  const roomXpAwardedRef = useRef<string | null>(null);
  useEffect(() => {
    if (room.status !== "finished" || !myResult || myResult.answeredCount <= 0) return;
    const key = liveRoomXpAwardKey(room.id, userId);
    if (roomXpAwardedRef.current === key) return;
    roomXpAwardedRef.current = key;
    let alreadyAwarded = false;
    try {
      alreadyAwarded = globalThis.localStorage?.getItem(key) !== null;
    } catch {
      return;
    }
    if (alreadyAwarded) return;
    try {
      globalThis.localStorage?.setItem(key, "awarded");
    } catch {
      // If the guard cannot be stored, do not award — never pay twice.
      return;
    }
    const xp = liveRoomXp(myResult.correctCount);
    recordSession({
      mode: "quiz",
      deckIds: [],
      deckTitles: [room.deck_title],
      answered: myResult.answeredCount,
      correct: myResult.correctCount,
      skipped: Math.max(0, room.question_count - myResult.answeredCount),
      durationMs: myResult.totalTimeMs,
      xpEarned: xp,
      bestCombo: 0,
      masteredIds: {},
      conceptStats: {},
      isLiveRoom: true,
    });
    void logActivityEvent({
      action_type: "live_room",
      deck_title: room.deck_title,
      score: myResult.score,
      percentage:
        myResult.answeredCount > 0
          ? Math.round((myResult.correctCount / myResult.answeredCount) * 100)
          : 0,
      xp_earned: xp,
    }).catch(() => {
      // Feed logging must never break the room — the XP is already recorded.
    });
    // Runs once per finished room; myResult is re-derived from the
    // player list, which only changes on finish.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.status, room.id, myResult?.userId, myResult?.answeredCount]);

  return (
    <div>
      <PageHeader
        eyebrow="Social · Live room"
        title={room.deck_title}
        description={
          room.status === "lobby"
            ? `Live room · ${room.question_count} questions · code ${room.code}`
            : room.status === "active"
              ? `Live room · question ${Math.min(currentIndex + 1, room.question_count)} of ${room.question_count}`
              : "Live room · finished"
        }
        action={
          <Button variant="outline" onClick={() => void handleLeave()} disabled={leaving}>
            <LogOut className="size-4" />
            {leaving ? "Leaving…" : "Leave room"}
          </Button>
        }
      />

      {error && (
        <p className="mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm text-destructive">
          {error}
        </p>
      )}

      {room.status === "lobby" && (
        <LiveLobby
          room={room}
          players={players}
          presentUserIds={presentUserIds}
          verifiedUserIds={verifiedUserIds}
          currentUserId={userId}
          isHost={isHost}
          starting={starting}
          startError={null}
          onStart={() => void handleStart()}
          onLeave={() => void handleLeave()}
        />
      )}

      {room.status === "active" && (
        <div>
          {questionsError ? (
            <p className="rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm text-destructive">
              {questionsError}
            </p>
          ) : !currentQuestion ? (
            <div className="panel space-y-3 p-6" role="status">
              <div className="skeleton h-4 w-2/5" aria-hidden />
              <p className="text-sm text-muted-foreground">Loading the next question…</p>
            </div>
          ) : (
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="panel p-6 sm:p-7">
                <LiveQuestion
                  key={`${room.id}:${currentIndex}`}
                  question={currentQuestion}
                  displayQuestion={displayQuestion ?? currentQuestion}
                  timeLeftMs={Math.max(0, timeLeftMs)}
                  timeLimitMs={LIVE_QUESTION_TIME_LIMIT_MS}
                  submitted={myAnswer}
                  onSubmit={(given) => void submitAnswer(given)}
                />
                <div className="mt-8 flex flex-wrap items-center gap-2.5 border-t border-border pt-5">
                  <span className="text-sm text-muted-foreground">
                    {answeredCount} of {players.filter((p) => p.left_at === null).length} answered
                  </span>
                  <span className="flex-1" />
                  {isHost ? (
                    <>
                      <Button variant="outline" onClick={() => void handleFinishEarly()}>
                        <Flag className="size-4" />
                        End room
                      </Button>
                      <Button onClick={() => void handleAdvance()} disabled={advancing}>
                        {currentIndex + 1 >= room.question_count ? "See results" : "Next question"}
                        <ArrowRight className="size-4" />
                      </Button>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {myAnswer
                        ? "Waiting for the host to move on…"
                        : "Answer before the timer runs out."}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <h2 className="eyebrow">Live leaderboard</h2>
                <div className="mt-4">
                  <LiveLeaderboard
                    rows={leaderboardRows}
                    currentUserId={userId}
                    hostId={room.host_id}
                    verifiedUserIds={verifiedUserIds}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {room.status === "finished" && (
        <div className="space-y-8">
          <div className="panel p-6 sm:p-7">
            <h2 className="font-display text-xl font-semibold tracking-tight">Final standings</h2>
            {myResult && (
              <p className="mt-1 text-sm text-muted-foreground">
                You placed #{myResult.rank} with {myResult.score} points · {myResult.correctCount}{" "}
                correct in {formatLiveDuration(myResult.totalTimeMs)}.
                {myResult.answeredCount > 0 && (
                  <>
                    {" "}
                    Room XP: <span className="font-semibold text-foreground">+{myRoomXp} XP</span>
                  </>
                )}
              </p>
            )}
            <ol className="mt-5 space-y-2.5">
              {results.map((row) => (
                <li
                  key={row.userId}
                  className={cn(
                    "relative flex items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3",
                    row.userId === userId
                      ? "border-primary/40 bg-primary/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
                      : "border-border bg-surface",
                  )}
                >
                  <span
                    className={cn(
                      "w-7 shrink-0 text-center font-display text-sm font-bold tabular-nums",
                      row.rank === 1 ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {row.rank}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="truncate">{row.displayName}</span>
                      {verifiedUserIds.has(row.userId) ? <VerifiedBadge /> : null}
                      {row.userId === userId && (
                        <span className="shrink-0 text-xs text-muted-foreground">(you)</span>
                      )}
                      {row.left && (
                        <span className="shrink-0 text-xs text-muted-foreground">· left early</span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {row.correctCount} correct · answered {row.answeredCount} of{" "}
                      {room.question_count} · {formatLiveDuration(row.totalTimeMs)}
                    </span>
                  </span>
                  <span className="w-16 shrink-0 text-right font-display text-[15px] font-bold tabular-nums">
                    {row.score} pts
                  </span>
                </li>
              ))}
            </ol>
            {results.length === 0 && (
              <p className="panel-quiet mt-4 px-5 py-6 text-center text-sm text-muted-foreground">
                No results yet.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void handleRematch()} disabled={rematching}>
              <RotateCcw className="size-4" />
              {rematching ? "Creating rematch…" : "Rematch — same deck"}
            </Button>
            <Button variant="outline" onClick={onExit}>
              Back to Live rooms
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
