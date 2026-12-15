/**
 * Study room, as a pane inside the merged chat view (Knowly 5.2.3).
 *
 * This is the whole study-room experience from the old
 * `study-rooms.$code` page — resolve + idempotent re-join by code,
 * members + Realtime presence, 60s heartbeat, 1s countdown tick,
 * focus timer (host start/restart), "what are you studying", leave
 * (host leaving passes hosting to the longest-present member — Item 75)
 * / close — moved into the chat shell's
 * main pane so selecting a room no longer navigates away. The only
 * differences from the old page: the slim pane header replaces the
 * page header (the pane is narrower than a full page, so the timer and
 * "studying" sections stack instead of sitting side by side), and
 * leaving/closing/errors call `onExit` (back to the chat home) instead
 * of navigating to `/study-rooms`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Clock, LogOut, Play, Timer, UsersRound } from "lucide-react";
import { useProfiles, VerifiedBadge } from "@/components/social/profile-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeSocialError } from "@/lib/friends-ui";
import {
  claimStudyRoomHost,
  closeStudyRoom,
  focusCycleState,
  focusPhase,
  formatFocusRemaining,
  formatInviteCode,
  getCurrentUserId,
  getStudyRoom,
  heartbeatStudyRoom,
  isMemberAway,
  joinStudyRoomByCode,
  leaveStudyRoom,
  listStudyRoomMembers,
  pickNextStudyRoomHost,
  sortRoomMembers,
  startFocus,
  studyingLabel,
  subscribeToStudyRoom,
  updateMyStudying,
  validateInviteCode,
  FOCUS_BREAK_MINUTES,
  STUDY_HEARTBEAT_INTERVAL_MS,
  type StudyRoom,
  type StudyRoomMember,
} from "@/lib/social";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

function studyRoomSessionKey(code: string): string {
  return `knowly:study-room:${code}`;
}

export function StudyRoomPane({ code, onExit }: { code: string; onExit: () => void }) {
  const { state } = useKnowly();
  const [room, setRoom] = useState<StudyRoom | null>(null);
  const [members, setMembers] = useState<StudyRoomMember[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [presenceIds, setPresenceIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [studyingDraft, setStudyingDraft] = useState("");
  const [savingStudying, setSavingStudying] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const joinedRef = useRef(false);

  const displayName = state.settings.displayName?.trim() || "Player";

  // Resolve + join the room (idempotent re-join when the tab refreshes).
  useEffect(() => {
    if (joinedRef.current) return;
    joinedRef.current = true;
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
        setError("Sign in to join a study room — rooms need an online account.");
        return;
      }
      setUserId(id);
      let storedId: string | null = null;
      try {
        storedId = sessionStorage.getItem(studyRoomSessionKey(validated.normalized));
      } catch {
        storedId = null;
      }
      if (storedId) {
        const existing = await getStudyRoom(storedId);
        if (cancelled) return;
        if (existing.ok && existing.data.status === "open") {
          setRoom(existing.data);
          return;
        }
        // Stored room is gone or closed: fall through to joining by code.
      }
      const joined = await joinStudyRoomByCode(validated.normalized, displayName);
      if (cancelled) return;
      if (joined.ok) {
        try {
          sessionStorage.setItem(studyRoomSessionKey(joined.data.code), joined.data.id);
        } catch {
          // Best-effort only; see above.
        }
        setRoom(joined.data);
      } else {
        setError(describeSocialError(joined.error, joined.message));
      }
    };
    void resolve();
    return () => {
      cancelled = true;
    };
    // Resolve once per code; displayName is read at join time only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Load members once the room is known, and keep my "studying" draft in
  // sync with my own row.
  useEffect(() => {
    if (!room) return;
    let cancelled = false;
    void listStudyRoomMembers(room.id).then((result) => {
      if (cancelled || !result.ok) return;
      setMembers(result.data);
      const mine = result.data.find((m) => m.user_id === userId);
      if (mine) setStudyingDraft(mine.studying);
    });
    return () => {
      cancelled = true;
    };
  }, [room, userId]);

  // Realtime: room row + member rows, plus presence for the room page.
  useEffect(() => {
    if (!room || !userId) return;
    const unsubscribe = subscribeToStudyRoom(room.id, userId, displayName, {
      onRoomChange: (next) => setRoom(next),
      onMembersChange: (next) => setMembers(next),
      onPresenceSync: (ids) => setPresenceIds(new Set(ids)),
    });
    return unsubscribe;
    // displayName is captured at subscribe time, like the live rooms.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id, userId]);

  // Heartbeat every 60s while the room pane is open (plus one immediately).
  useEffect(() => {
    if (!room) return;
    void heartbeatStudyRoom(room.id);
    const timer = window.setInterval(() => {
      void heartbeatStudyRoom(room.id);
    }, STUDY_HEARTBEAT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [room]);

  // 1s tick for the shared countdown and away states.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const sortedMembers = useMemo(() => sortRoomMembers(members, nowMs), [members, nowMs]);
  // Verified check marks for members, same pattern as the live rooms:
  // profiles load RLS-gated (self + friends), so a stranger shows no badge.
  const { profiles } = useProfiles(members.map((m) => m.user_id));
  const isHost = room?.host_id === userId;
  // Feature 140: Pomodoro cycles — focus, 5-minute break, focus again —
  // from the same focus_started_at timestamp. `cycle` is null until the
  // host starts the first block.
  const cycle = room ? focusCycleState(room, nowMs) : null;
  const phase = room ? focusPhase(room, nowMs) : "idle";
  const myRow = members.find((m) => m.user_id === userId);
  // Item 75: a crashed host never leaves cleanly, so the room can sit
  // hostless. The host counts as away when their heartbeat is stale (or
  // they have no member row at all); hosting then passes to the
  // longest-present member still here.
  const hostRow = room ? members.find((m) => m.user_id === room.host_id) : undefined;
  const hostAway = room !== null && !isHost && (!hostRow || isMemberAway(hostRow.last_seen, nowMs));
  const nextHostId = room ? pickNextStudyRoomHost(members, room.host_id, nowMs) : null;
  const nextHostName =
    nextHostId === null
      ? null
      : (members.find((m) => m.user_id === nextHostId)?.display_name ??
        (nextHostId === userId ? "you" : "Someone"));

  const handleSaveStudying = async () => {
    if (!room) return;
    setSavingStudying(true);
    setActionError(null);
    const result = await updateMyStudying(room.id, studyingDraft);
    setSavingStudying(false);
    if (!result.ok) {
      setActionError(describeSocialError(result.error, result.message));
      return;
    }
    setMembers((prev) => prev.map((m) => (m.user_id === userId ? result.data : m)));
  };

  const handleStartFocus = async () => {
    if (!room) return;
    setActionBusy(true);
    setActionError(null);
    const result = await startFocus(room.id);
    setActionBusy(false);
    if (!result.ok) {
      setActionError(describeSocialError(result.error, result.message));
      return;
    }
    setRoom(result.data);
  };

  const handleLeave = async () => {
    if (!room) return;
    setActionBusy(true);
    const result = await leaveStudyRoom(room.id);
    setActionBusy(false);
    if (!result.ok) {
      setActionError(describeSocialError(result.error, result.message));
      return;
    }
    onExit();
  };

  // Item 75: take over hosting from an away host.
  const handleClaimHost = async () => {
    if (!room) return;
    setActionBusy(true);
    setActionError(null);
    const result = await claimStudyRoomHost(room.id);
    setActionBusy(false);
    if (!result.ok) {
      setActionError(describeSocialError(result.error, result.message));
      return;
    }
    setRoom(result.data);
  };

  const handleClose = async () => {
    if (!room) return;
    setActionBusy(true);
    const result = await closeStudyRoom(room.id);
    setActionBusy(false);
    if (!result.ok) {
      setActionError(describeSocialError(result.error, result.message));
      return;
    }
    onExit();
  };

  if (error) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="panel flex max-w-md flex-col items-center gap-4 p-8 text-center">
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            Couldn&apos;t open this room
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">{error}</p>
          <Button onClick={onExit}>Back to chat</Button>
        </div>
      </div>
    );
  }

  if (!room || !userId) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6" role="status">
        <div className="panel space-y-3 p-8 text-center">
          <div className="skeleton mx-auto h-4 w-32" aria-hidden />
          <p className="text-sm text-muted-foreground">Joining room {code}…</p>
        </div>
      </div>
    );
  }

  if (room.status === "closed") {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="panel flex max-w-md flex-col items-center gap-4 p-8 text-center">
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            This room is closed
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            {isHost
              ? "You closed this room (or left as its last member)."
              : "The host closed the room."}{" "}
            Create a new one to keep studying together.
          </p>
          <Button onClick={onExit}>Back to chat</Button>
        </div>
      </div>
    );
  }

  const focusTotalMs = room.focus_minutes * 60_000;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Slim pane header (same height as the chat header bar). Actions
          wrap below the title on narrow screens — never collapse it. */}
      <div className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 py-3 sm:px-5">
        <Button variant="ghost" size="sm" className="shrink-0 lg:hidden" onClick={onExit}>
          <ArrowLeft className="size-4" aria-hidden />
          Back
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2.5 truncate font-display text-base font-semibold tracking-tight">
            <span className="icon-tile size-9 shrink-0 bg-primary/10 text-primary">
              <UsersRound className="size-4" aria-hidden />
            </span>
            {room.title}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            Room code {formatInviteCode(room.code)} · {room.focus_minutes}-minute focus blocks ·{" "}
            {FOCUS_BREAK_MINUTES}-minute breaks · up to 30 people ·{" "}
            {isHost
              ? "you're the host — leaving hands the room to the longest-present member"
              : "if the host leaves, the longest-present member takes over"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isHost && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleClose()}
              disabled={actionBusy}
            >
              Close room
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleLeave()}
            disabled={actionBusy}
          >
            <LogOut className="size-4" aria-hidden />
            Leave room
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8">
        {actionError && (
          <p className="mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-sm text-destructive">
            {actionError}
          </p>
        )}

        <div className="mx-auto max-w-3xl space-y-6">
          {/* Item 75: the host is away — say who hosting passes to, and
              let that person claim it so the room never freezes. */}
          {hostAway && nextHostId !== null && (
            <div className="panel-quiet p-5 sm:p-6">
              <p className="text-sm leading-6">
                The host is away — hosting passes to {nextHostName}.
              </p>
              {nextHostId === userId && (
                <Button
                  className="mt-3"
                  size="sm"
                  onClick={() => void handleClaimHost()}
                  disabled={actionBusy}
                >
                  Become host
                </Button>
              )}
            </div>
          )}

          {/* Shared focus timer. */}
          <section className="panel dot-grid-soft p-6 text-center sm:p-8">
            <h3 className="flex items-center justify-center gap-3 font-display text-xl font-semibold tracking-tight">
              <span className="icon-tile size-10 bg-primary/10 text-primary">
                <Timer className="size-5" aria-hidden />
              </span>
              Shared focus timer
            </h3>
            {phase === "idle" && (
              <>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  No focus block running yet. The host starts one and everyone sees the same
                  countdown.
                </p>
                <p className="mt-6 font-display text-6xl font-bold tracking-tight tabular-nums sm:text-7xl">
                  {room.focus_minutes}:00
                </p>
                {isHost && (
                  <Button
                    className="mx-auto mt-7 w-full max-w-md"
                    size="lg"
                    onClick={() => void handleStartFocus()}
                    disabled={actionBusy}
                  >
                    <Play className="size-4" aria-hidden />
                    Start {room.focus_minutes}-minute focus
                  </Button>
                )}
                {!isHost && (
                  <p className="mt-5 text-sm text-muted-foreground">
                    Waiting for the host to start the timer.
                  </p>
                )}
              </>
            )}
            {cycle?.phase === "focus" && (
              <>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Focus block {cycle.cycleIndex + 1} running — everyone finishes together, then a{" "}
                  {FOCUS_BREAK_MINUTES}-minute break.
                </p>
                <p className="mt-6 font-display text-6xl font-bold tracking-tight tabular-nums sm:text-7xl">
                  {formatFocusRemaining(cycle.remainingMs)}
                </p>
                <div
                  className="mx-auto mt-6 h-2 max-w-md overflow-hidden rounded-full bg-surface-hover"
                  role="progressbar"
                  aria-valuenow={Math.round(
                    (1 - cycle.remainingMs / Math.max(1, focusTotalMs)) * 100,
                  )}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full w-full origin-left bg-primary transition-transform duration-[calc(1000ms/var(--speed,1))] ease-linear"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0, 1 - cycle.remainingMs / Math.max(1, focusTotalMs)))})`,
                    }}
                  />
                </div>
                <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="size-3" aria-hidden />
                  {room.focus_minutes}-minute block · ends together
                </p>
                {isHost && (
                  <Button
                    className="mx-auto mt-7 w-full max-w-md"
                    size="lg"
                    variant="secondary"
                    onClick={() => void handleStartFocus()}
                    disabled={actionBusy}
                  >
                    Restart the focus block
                  </Button>
                )}
              </>
            )}
            {cycle?.phase === "break" && (
              <>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Break time — stretch, grab water. Focus block {cycle.cycleIndex + 2} starts on its
                  own when the break ends.
                </p>
                <p className="mt-6 font-display text-6xl font-bold tracking-tight tabular-nums sm:text-7xl">
                  {formatFocusRemaining(cycle.remainingMs)}
                </p>
                <div
                  className="mx-auto mt-6 h-2 max-w-md overflow-hidden rounded-full bg-surface-hover"
                  role="progressbar"
                  aria-valuenow={Math.round(
                    (1 - cycle.remainingMs / Math.max(1, FOCUS_BREAK_MINUTES * 60_000)) * 100,
                  )}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full w-full origin-left bg-primary transition-transform duration-[calc(1000ms/var(--speed,1))] ease-linear"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0, 1 - cycle.remainingMs / Math.max(1, FOCUS_BREAK_MINUTES * 60_000)))})`,
                    }}
                  />
                </div>
                <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="size-3" aria-hidden />
                  {FOCUS_BREAK_MINUTES}-minute break · next focus starts automatically
                </p>
              </>
            )}
            {phase === "done" && !cycle && (
              <>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Focus block done — take a break, stretch, then start another one.
                </p>
                <p className="mt-6 font-display text-6xl font-bold tracking-tight tabular-nums sm:text-7xl">
                  0:00
                </p>
                {isHost && (
                  <Button
                    className="mx-auto mt-7 w-full max-w-md"
                    size="lg"
                    onClick={() => void handleStartFocus()}
                    disabled={actionBusy}
                  >
                    <Play className="size-4" aria-hidden />
                    Start another {room.focus_minutes}-minute focus
                  </Button>
                )}
                {!isHost && (
                  <p className="mt-4 text-sm text-muted-foreground">
                    Waiting for the host to start the next block.
                  </p>
                )}
              </>
            )}
          </section>

          {/* What I'm studying. */}
          <section className="panel p-6 sm:p-7">
            <h3 className="font-display text-xl font-semibold tracking-tight">
              What are you studying?
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Everyone in the room sees this — share a deck or topic name, not your answers.
            </p>
            <Label className="mt-6 block text-sm font-semibold" htmlFor="studying-text">
              I&apos;m studying
            </Label>
            <div className="mt-1.5 flex flex-wrap gap-2.5">
              <Input
                id="studying-text"
                value={studyingDraft}
                onChange={(event) => setStudyingDraft(event.target.value)}
                placeholder="e.g. Science mock, Chapter 4"
                maxLength={200}
                disabled={savingStudying}
              />
              <Button
                onClick={() => void handleSaveStudying()}
                disabled={savingStudying || studyingDraft === (myRow?.studying ?? "")}
              >
                {savingStudying ? "Saving…" : "Save"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {studyingDraft.length}/200 · updates live for everyone in the room.
            </p>
          </section>

          {/* Members + presence. */}
          <section className="panel overflow-hidden">
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <h3 className="flex items-center gap-2 font-display text-base font-semibold tracking-tight">
                <UsersRound className="size-5" aria-hidden />
                In this room ({members.length}/30)
              </h3>
            </div>
            {sortedMembers.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground sm:px-6">
                No one here yet — share the code{" "}
                <span className="font-mono font-semibold text-foreground">
                  {formatInviteCode(room.code)}
                </span>{" "}
                with your friends.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {sortedMembers.map((member) => {
                  const away = isMemberAway(member.last_seen, nowMs);
                  const onlineNow = presenceIds.has(member.user_id);
                  const mine = member.user_id === userId;
                  return (
                    <li
                      key={member.user_id}
                      className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-surface-2/60 sm:px-6"
                    >
                      <span
                        className={cn(
                          "size-2.5 shrink-0 rounded-full",
                          away ? "bg-muted-foreground/50" : "bg-success",
                        )}
                        aria-label={away ? "Away" : "Here"}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {member.display_name}
                          {profiles.get(member.user_id)?.is_verified ? (
                            <VerifiedBadge className="ml-1 size-3.5" />
                          ) : null}
                          {mine ? " (you)" : ""}
                          {member.user_id === room.host_id ? " · host" : ""}
                        </p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {studyingLabel(member)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                          away
                            ? "border-border text-muted-foreground"
                            : "border-primary/30 bg-primary/10 text-primary",
                        )}
                      >
                        {away ? "Away" : onlineNow ? "Online now" : "Here"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
