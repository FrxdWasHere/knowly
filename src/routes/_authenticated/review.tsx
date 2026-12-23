import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Brain, CheckCircle2, Eye, Layers, RotateCcw } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { GradeButtons } from "@/components/srs/grade-buttons";
import { InteractiveQuestion } from "@/components/questions/interactive-question";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { MathKeypad, MathText } from "@/components/math/math-text";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleQuestionChoices } from "@/lib/question-display";
import {
  isUnknownReviewDeck,
  reviewEmptyStateMessage,
  reviewReturnDestination,
  reviewReturnLabel,
} from "@/lib/review-navigation";
import { TYPE_LABELS, formatDuration } from "@/lib/answers";
import { isInsideDialog } from "@/lib/keyboard-ownership";
import { xpForReviewGrade } from "@/lib/gamification";
import {
  buildDailyReviewQueue,
  capRetryGrade,
  collectWeak,
  formatInterval,
  leechDrill,
  type DueItem,
  type SrsGrade,
} from "@/lib/srs";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { AnswerRecord } from "@/lib/types";
import { FlipReveal, KeyHint, ScaleProgress, StageFrame } from "./library-study-ui";

export const Route = createFileRoute("/_authenticated/review")({
  validateSearch: (search: Record<string, unknown>): { deck?: string; mode?: "weak" } => ({
    ...(typeof search["deck"] === "string" ? { deck: search["deck"] as string } : {}),
    ...(search["mode"] === "weak" ? { mode: "weak" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Daily Review — Spaced Repetition | Knowly" },
      {
        name: "description",
        content:
          "Review only the cards your spaced repetition schedule says are due today, grading each one Again, Hard, Good or Easy.",
      },
      { property: "og:title", content: "Daily Review — Knowly" },
      {
        property: "og:description",
        content: "Work through today's due cards with an SM-2 style spaced repetition scheduler.",
      },
    ],
  }),
  component: ReviewRoute,
});

// Keyed by the deck filter/mode: changing ?deck= or ?mode= on the same
// route must start a fresh session — without the remount the old
// index/answers/done state survived over a rebuilt queue.
function ReviewRoute() {
  const { deck, mode } = Route.useSearch();
  return (
    <AppPage>
      <ReviewSession key={`${deck ?? "all"}:${mode ?? "due"}`} />
    </AppPage>
  );
}

function ReviewSession() {
  const { deck: deckFilter, mode } = Route.useSearch();
  const weakMode = mode === "weak";
  const { state, reviewQuestion, recordSession } = useKnowly();
  const navigate = useNavigate();
  const returnToDeck = useCallback(() => {
    const dest = reviewReturnDestination(deckFilter);
    if (dest.to === "/decks/$deckId") {
      void navigate({ to: "/decks/$deckId", params: { deckId: dest.deckId } });
      return;
    }
    void navigate({ to: "/dashboard" });
  }, [deckFilter, navigate]);
  const settings = state.settings;

  // frozen at mount so grading doesn't reshuffle the queue underfoot
  const [queue, setQueue] = useState<DueItem[]>(() => []);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [input, setInput] = useState("");
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  // Grades parallel to `answers`: `finish` needs the grade per card, not
  // just correct/incorrect, because "hard" counts as answered-correct for
  // accuracy but must NOT count as mastered (#29).
  const [answerGrades, setAnswerGrades] = useState<SrsGrade[]>([]);
  const [xp, setXp] = useState(0);
  const [gradeCounts, setGradeCounts] = useState<Record<SrsGrade, number>>({
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  });
  const [done, setDone] = useState(false);
  // Feature 121 — new cards held back by the daily cap, for the "N new
  // cards wait for tomorrow" note.
  const [deferredNew, setDeferredNew] = useState(0);
  // Feature 122 — relearning tray: cards graded "again" come back once at
  // the end of the session for a second, deliberate encounter. `inTray`
  // marks the tray phase, where grades must not touch SRS again (the card
  // was already graded "again" this session — see capRetryGrade).
  const [tray, setTray] = useState<DueItem[]>([]);
  const [inTray, setInTray] = useState(false);
  // Feature 122 — a card that just hit 3 lapses becomes a leech: offer a
  // 5-card drill drawn from the weakest cards.
  const [leechOffer, setLeechOffer] = useState(false);
  // Bumped on "Review again" so a restarted run reshuffles even if the
  // first due card is the same question.
  const [round, setRound] = useState(0);
  const started = useRef(Date.now());
  const questionStart = useRef(Date.now());
  // Synchronous double-fire guard: two grade() calls in the same tick
  // (double-click before re-render, click + key) share this closure, so
  // state alone cannot stop the second — it graded the same card twice,
  // advanced the index twice (skipping a card) and could record the
  // session twice on the last card. Cleared when the next card shows.
  const gradedCardRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const mathInput = useRef<HTMLInputElement>(null);

  // Feature 121 — due-first queue with a new-card cap: overdue reviews
  // first (never capped), then new cards up to the cap. Weak mode keeps
  // its own weakest-first order.
  const buildQueue = useCallback(() => {
    const decks = deckFilter
      ? stateRef.current.decks.filter((d) => d.id === deckFilter)
      : stateRef.current.decks;
    if (weakMode) {
      setDeferredNew(0);
      return collectWeak(decks);
    }
    const built = buildDailyReviewQueue(
      decks,
      Date.now(),
      stateRef.current.settings.srs.dailyNewCardCap ?? 20,
    );
    setDeferredNew(built.deferredNew);
    return built.queue;
  }, [deckFilter, weakMode]);

  useEffect(() => {
    setQueue(buildQueue());
    setReady(true);
    started.current = Date.now();
    questionStart.current = Date.now();
  }, [deckFilter, weakMode, buildQueue]);

  const item = queue[index];
  const total = queue.length;
  // One shuffled display copy per card: multiple-choice options render
  // from this, and multiple-select gets the same order via
  // InteractiveQuestion. Keyed on the card id, position and run — grading
  // here is self-graded (Again/Hard/Good/Easy), so nothing grades off the
  // option order; the reveal highlight compares option text.
  const displayQuestion = useMemo(
    () => (item?.question ? shuffleQuestionChoices(item.question) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item?.question?.id, index, round],
  );

  // symbol keypad for typed answers on math/science decks
  const mathInputMode = useMemo(() => {
    if (!item) return false;
    const deck = state.decks.find((d) => d.id === item.deckId);
    return Boolean(deck?.isSTEM || deck?.needsEquations);
  }, [item, state.decks]);

  // live card (post-grade) for interval previews
  const liveCard = useMemo(() => {
    if (!item) return undefined;
    return state.decks.find((d) => d.id === item.deckId)?.srs?.[item.question.id];
  }, [item, state.decks]);

  const finish = useCallback(
    (final: AnswerRecord[], finalXp: number, grades: SrsGrade[] = []) => {
      const deckIds = Array.from(new Set(final.map((a) => a.deckId)));
      const deckTitles = deckIds.map(
        (id) => stateRef.current.decks.find((d) => d.id === id)?.title ?? "Deck",
      );
      const conceptStats: Record<string, { correct: number; total: number }> = {};
      final.forEach((a) => {
        if (!a.concept) return;
        const prev = conceptStats[a.concept] ?? { correct: 0, total: 0 };
        conceptStats[a.concept] = {
          correct: prev.correct + (a.correct ? 1 : 0),
          total: prev.total + 1,
        };
      });
      const masteredIds: Record<string, string[]> = {};
      // Only "good" and "easy" count as mastered (#29). A "hard" card was
      // barely recalled: it still counts as answered-correct above, but it
      // must keep coming back as unmastered instead of vanishing.
      final
        .filter((a, i) => a.correct && (grades[i] === "good" || grades[i] === "easy"))
        .forEach((a) => {
          masteredIds[a.deckId] = [...(masteredIds[a.deckId] ?? []), a.questionId];
        });
      recordSession({
        mode: "study",
        deckIds,
        deckTitles,
        answered: final.length,
        correct: final.filter((a) => a.correct).length,
        skipped: 0,
        durationMs: Date.now() - started.current,
        xpEarned: settings.xpEnabled ? finalXp : 0,
        bestCombo: 0,
        masteredIds,
        conceptStats,
      });
      setDone(true);
    },
    [recordSession, settings.xpEnabled],
  );

  // Re-collect what's due now and start over in place (same as a reload
  // would, without dropping the SPA state or scrolling to the top).
  const restart = useCallback(() => {
    setQueue(buildQueue());
    setIndex(0);
    setAnswers([]);
    setAnswerGrades([]);
    setXp(0);
    setGradeCounts({ again: 0, hard: 0, good: 0, easy: 0 });
    setRevealed(false);
    setInput("");
    setDone(false);
    setTray([]);
    setInTray(false);
    setLeechOffer(false);
    setRound((r) => r + 1);
    started.current = Date.now();
    questionStart.current = Date.now();
  }, [buildQueue]);

  // Feature 122 — start the 5-card leech drill from the done screen.
  const startLeechDrill = useCallback(() => {
    const decks = deckFilter
      ? stateRef.current.decks.filter((d) => d.id === deckFilter)
      : stateRef.current.decks;
    const drill = leechDrill(decks, 5);
    if (!drill.length) return;
    setQueue(drill);
    setIndex(0);
    setAnswers([]);
    setAnswerGrades([]);
    setXp(0);
    setGradeCounts({ again: 0, hard: 0, good: 0, easy: 0 });
    setRevealed(false);
    setInput("");
    setDone(false);
    setTray([]);
    setInTray(false);
    setLeechOffer(false);
    setRound((r) => r + 1);
    started.current = Date.now();
    questionStart.current = Date.now();
  }, [deckFilter]);

  const grade = useCallback(
    (g: SrsGrade) => {
      if (!item || gradedCardRef.current === item.question.id) return;
      gradedCardRef.current = item.question.id;
      // Feature 122 — the relearning tray: a card graded "again" was
      // already scheduled this session, so a tray re-grade must not stack
      // (capRetryGrade returns null for it) — the retry counts for the
      // session record but leaves the SRS card alone.
      const capped = inTray ? capRetryGrade(g, true) : g;
      if (capped) reviewQuestion(item.deckId, item.question.id, capped);
      // Feature 122 — missed cards go into the visible relearning tray
      // and come back at the end of the session; a card that just hit its
      // third lapse earns a leech-drill offer on the done screen.
      let nextTray = tray;
      if (!inTray && g === "again") {
        nextTray = tray.some((x) => x.question.id === item.question.id) ? tray : [...tray, item];
        setTray(nextTray);
        if ((item.card?.lapses ?? 0) >= 2) setLeechOffer(true);
      }
      const record: AnswerRecord = {
        questionId: item.question.id,
        deckId: item.deckId,
        type: item.question.type,
        difficulty: item.question.difficulty,
        concept: item.question.concept,
        correct: g !== "again",
        skipped: false,
        timeMs: Date.now() - questionStart.current,
      };
      const nextAnswers = [...answers, record];
      const nextGrades = [...answerGrades, g];
      const nextXp = xp + xpForReviewGrade(g, record);
      setAnswers(nextAnswers);
      setAnswerGrades(nextGrades);
      setXp(nextXp);
      setGradeCounts((c) => ({ ...c, [g]: c[g] + 1 }));
      setRevealed(false);
      setInput("");
      questionStart.current = Date.now();
      if (index + 1 >= total) {
        if (!inTray && nextTray.length > 0) {
          // Main queue done — re-present the missed cards once, as their
          // own relearning round, before the session closes.
          setQueue(nextTray);
          setTray([]);
          setIndex(0);
          setInTray(true);
          setRound((r) => r + 1);
        } else {
          finish(nextAnswers, nextXp, nextGrades);
        }
      } else setIndex((i) => i + 1);
    },
    [answerGrades, answers, finish, index, inTray, item, reviewQuestion, total, tray, xp],
  );

  useEffect(() => {
    if (settings.autoReveal) setRevealed(true);
  }, [index, settings.autoReveal]);

  // A new card position (advance, tray round, restart) re-arms grading —
  // the tray deliberately re-presents a card graded moments ago.
  useEffect(() => {
    gradedCardRef.current = null;
  }, [index, round, inTray]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done || e.repeat) return;
      // Dialogs above the route (e.g. the command palette) own the
      // keyboard while focus is inside them; no grade commits
      // behind one.
      if (isInsideDialog(e.target)) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (
        e.key === " " ||
        (e.key === "Enter" && !revealed && tag !== "BUTTON" && tag !== "A" && tag !== "SELECT")
      ) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (!revealed) return;
      const map: Record<string, SrsGrade> = { "1": "again", "2": "hard", "3": "good", "4": "easy" };
      const g = map[e.key];
      if (g) grade(g);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, grade, revealed]);

  if (!ready) return null;

  if (
    isUnknownReviewDeck(
      deckFilter,
      state.decks.map((d) => d.id),
    )
  ) {
    return (
      <div className="panel anim-fade-up mx-auto max-w-xl p-8 text-center sm:p-12">
        <h1 className="font-display text-2xl font-bold tracking-tight">Deck not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          That deck isn&apos;t in your library anymore — it may have been deleted or never finished
          importing.
        </p>
        <div className="mt-7 flex justify-center gap-2">
          <Button asChild>
            <Link to="/decks">Back to library</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/dashboard">Dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!total) {
    const noDecks = !deckFilter && state.decks.length === 0;
    return (
      <div>
        <PageHeader
          eyebrow="Study"
          title={weakMode ? "Weak Spots" : "Daily Review"}
          description={
            weakMode
              ? "Focus on the cards you find hardest across your library."
              : "Review only the cards your spaced repetition schedule says are due today."
          }
        />
        <div className="panel anim-fade-up mx-auto max-w-xl p-8 text-center sm:p-12">
          <span
            className={cn(
              "icon-tile mx-auto size-14 rounded-full!",
              noDecks ? "bg-primary/10 text-primary" : "bg-success/10 text-success",
            )}
          >
            {noDecks ? <Layers className="size-7" /> : <CheckCircle2 className="size-7" />}
          </span>
          <h2 className="mt-5 font-display text-2xl font-bold tracking-tight">
            {noDecks
              ? "No decks yet"
              : weakMode
                ? "No weak spots found"
                : "Nothing due right now"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {noDecks
              ? "Add or import a deck first, and Knowly will schedule your daily reviews automatically."
              : reviewEmptyStateMessage(deckFilter, weakMode)}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2">
            {deckFilter ? (
              <>
                <Button
                  onClick={() =>
                    void navigate({
                      to: "/study/$deckId",
                      params: { deckId: deckFilter },
                      search: { part: undefined, stageId: undefined, activityId: undefined },
                    })
                  }
                >
                  Study this deck
                </Button>
                <Button variant="outline" onClick={returnToDeck}>
                  Back to deck
                </Button>
              </>
            ) : noDecks ? (
              <>
                <Button asChild>
                  <Link to="/decks">Go to Deck Library</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to="/generate">Open Prompt Studio</Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild>
                  <Link to="/decks">Browse decks</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to="/dashboard">Dashboard</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="desk-grid anim-fade-up mx-auto max-w-xl rounded-[1.5rem] border-[1.5px] border-border bg-surface p-8 text-center shadow-sheet sm:p-10">
        <span className="icon-tile mx-auto size-14 rotate-[-3deg] border-[1.5px] border-foreground bg-primary/10 text-primary shadow-[3px_3px_0_var(--shadow-ink)]">
          <CheckCircle2 className="size-7" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight">
          {weakMode ? "Drill complete" : "Review complete"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {answers.length} card{answers.length === 1 ? "" : "s"} rescheduled
        </p>
        <div className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
          {(["again", "hard", "good", "easy"] as SrsGrade[]).map((g) => (
            <div key={g} className="kpi-tile panel-quiet p-3 sm:p-5">
              <p className="font-display text-xl font-bold tabular-nums tracking-tight">
                {gradeCounts[g]}
              </p>
              <p className="text-[11px] capitalize text-muted-foreground">{g}</p>
            </div>
          ))}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2 sm:gap-4">
          <div className="kpi-tile panel-quiet p-3 sm:p-5">
            <p className="font-display text-xl font-bold tabular-nums tracking-tight">
              +{settings.xpEnabled ? xp : 0}
            </p>
            <p className="text-[11px] text-muted-foreground">XP earned</p>
          </div>
          <div className="kpi-tile panel-quiet p-3 sm:p-5">
            <p className="font-display text-xl font-bold tabular-nums tracking-tight">
              {formatDuration(Date.now() - started.current)}
            </p>
            <p className="text-[11px] text-muted-foreground">Time</p>
          </div>
        </div>
        <div className="mt-8 flex justify-center gap-2">
          <Button onClick={restart}>
            <RotateCcw /> Review again
          </Button>
          <Button variant="outline" onClick={returnToDeck}>
            {reviewReturnLabel(deckFilter)}
          </Button>
        </div>
        {leechOffer && (
          <div className="mt-6 rounded-2xl border border-warning/30 bg-warning/10 p-5 text-left">
            <p className="text-sm font-semibold">A card just became a leech</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              One of the cards you missed has now lapsed 3 times. Drill the 5 weakest cards right
              now instead of letting it keep coming back.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={startLeechDrill}>
                Start 5-card leech drill
              </Button>
              <Button size="sm" variant="outline" onClick={() => setLeechOffer(false)}>
                Not now
              </Button>
            </div>
          </div>
        )}
        {deferredNew > 0 && (
          <p className="mt-4 text-xs text-muted-foreground">
            {deferredNew} new card{deferredNew === 1 ? "" : "s"} held back by your daily new-card
            cap — {deferredNew === 1 ? "it" : "they"} wait for tomorrow&apos;s review.
          </p>
        )}
      </div>
    );
  }

  if (!item) return null;
  const question = item.question;
  const progress = (index / total) * 100;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[1.25rem] border-[1.5px] border-border bg-surface px-3 py-2 shadow-sheet sm:px-4">
        <Button variant="ghost" size="sm" onClick={returnToDeck}>
          <ArrowLeft />
          {deckFilter ? "Back to deck" : weakMode ? "Weak spots drill" : "Daily review"}
        </Button>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <PopoutButton />
          <span className="inline-flex items-center gap-1.5 text-primary">
            <Brain className="size-3.5" /> {total - index} left
          </span>
          {inTray && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-2 py-0.5 font-medium text-warning">
              Relearning · {total - index} to retry
            </span>
          )}
          {!inTray && tray.length > 0 && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5"
              title="Cards you missed this session — they come back at the end for a second try"
            >
              Tray · {tray.length} to relearn
            </span>
          )}
          <span className="sticker-chip bg-surface-2 font-mono tabular-nums text-foreground">
            {index + 1} / {total}
          </span>
          {settings.xpEnabled && <span className="text-primary">+{xp} XP</span>}
        </div>
      </div>

      <ScaleProgress value={progress} label="Review progress" className="mx-1 mb-5" />

      <StageFrame tapeLabel={item.deckTitle}>
        <article className="anim-fade-up rounded-[1.25rem] border-[1.5px] border-border bg-surface p-6 shadow-sheet sm:p-10">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 font-medium"
              title={item.deckTitle}
            >
              <span className="size-2 rounded-full" style={{ background: item.deckColor }} />
              {item.deckTitle}
            </span>
            <Badge variant="outline">{TYPE_LABELS[question.type]}</Badge>
            <Badge variant="outline" className="capitalize">
              {question.difficulty}
            </Badge>
            {question.concept && (
              <Badge variant="secondary">
                <MathText text={question.concept} />
              </Badge>
            )}
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {item.card && item.card.reps > 0
                ? `Seen ${item.card.reps}× · difficulty ${item.card.ease} · was ${formatInterval(item.card.interval)}`
                : "new card"}
            </span>
          </div>

          <h1 className="mt-6 break-words font-display text-2xl font-semibold leading-snug tracking-tight sm:text-[1.75rem]">
            <MathText text={question.question} />
          </h1>

          {question.hint && settings.showHints && !revealed && (
            <p className="mt-4 rounded-xl bg-surface-2/70 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
              Hint: <MathText text={question.hint} />
            </p>
          )}

          {question.type === "multiple-choice" && displayQuestion?.options && (
            <ul className="mt-7 grid gap-2.5">
              {displayQuestion.options.map((o, optionIndex) => (
                <li
                  key={`${o}-${optionIndex}`}
                  className={cn(
                    "flex min-h-[44px] items-start gap-3 break-words rounded-2xl border-[1.5px] border-border bg-surface-2/40 px-4 py-3.5 text-sm leading-6",
                    revealed &&
                      o === displayQuestion.answer &&
                      "border-success/60 bg-success/10 font-medium text-success",
                  )}
                >
                  <span
                    aria-hidden
                    className="sticker-chip shrink-0 bg-surface font-mono tabular-nums text-muted-foreground"
                  >
                    {String.fromCharCode(65 + optionIndex)}
                  </span>
                  <span className="min-w-0">
                    <MathText text={o} />
                  </span>
                </li>
              ))}
            </ul>
          )}

          {(question.type === "fill-blank" || question.type === "short-answer") && (
            <>
              <Input
                aria-label="Your answer"
                className="mt-6"
                ref={mathInput}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type your answer…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") setRevealed(true);
                }}
              />
              {mathInputMode && !revealed && (
                <MathKeypad className="mt-2" target={mathInput} onValue={setInput} />
              )}
            </>
          )}

          {isInteractive(question.type) && (
            <InteractiveQuestion
              question={displayQuestion ?? question}
              value={input}
              onChange={setInput}
              disabled={revealed}
              revealed={revealed}
            />
          )}

          {revealed ? (
            <>
              <FlipReveal className="mt-6" coverLabel="Answer">
                <div className="rounded-2xl border-[1.5px] border-success/40 bg-success/10 p-5 shadow-[3px_3px_0_var(--shadow-ink)] sm:p-6">
                  <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-success">
                    Answer
                  </p>
                  <p className="mt-2 font-display text-lg font-semibold leading-snug">
                    <MathText text={displayAnswer(question)} />
                  </p>
                  {settings.showExplanations && (
                    <QuestionRationales question={displayQuestion ?? question} />
                  )}
                </div>
              </FlipReveal>
              <p className="eyebrow mt-7">
                How well did you recall it? Your answer sets the next review date.
              </p>
              <GradeButtons
                card={liveCard ?? item.card}
                onGrade={grade}
                config={state.settings.srs}
                className="mt-2"
              />
            </>
          ) : (
            <Button
              className="mt-6 min-h-[44px]"
              variant="secondary"
              onClick={() => setRevealed(true)}
            >
              <Eye /> Reveal answer <KeyHint>Space</KeyHint>
            </Button>
          )}
        </article>
      </StageFrame>

      <p className="mt-4 hidden text-center font-mono text-[11px] tracking-wide text-muted-foreground sm:block">
        Space or Enter reveals · 1 Again ({state.settings.srs.learningStepMinutes}m) · 2 Hard · 3
        Good · 4 Easy
      </p>
    </div>
  );
}
