import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ChevronRight,
  Crown,
  Eye,
  Flame,
  GraduationCap,
  Heart,
  Lightbulb,
  Play,
  RotateCcw,
  SkipForward,
  Skull,
  StickyNote,
  Timer,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { AppPage } from "@/components/app-page";
import { PopoutButton } from "@/components/popout-button";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { QuestionTutorPanel } from "@/components/questions/question-tutor-panel";
import { PauseCardButton } from "@/components/srs/pause-card-button";
import { MathKeypad, MathText } from "@/components/math/math-text";
import { checkAnswer, formatDuration, TYPE_LABELS } from "@/lib/answers";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleInteractiveDisplay, hintEliminableOptions } from "@/lib/question-display";
import { firstAttemptPerQuestion, xpForAnswer } from "@/lib/gamification";
import { gradeFromOutcome, capRetryGrade, capRevealedGrade } from "@/lib/srs";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { isInsideDialog } from "@/lib/keyboard-ownership";
import {
  activityRoundEligibility,
  isStageUnlocked,
  purposeLabel,
  roundEligibleQuestionIds,
  stageRoundEligibility,
} from "@/lib/learning-paths";
import {
  bossHealth,
  buildRounds,
  fragmentDeck,
  hardestQuestions,
  HEART_COST_XP,
  MAX_HEARTS,
  nextPart,
  partCleared,
  ROUND_MODE_META,
  ROUND_SIZE,
  SPEED_SECONDS,
  type DeckPart,
  type RoundMode,
} from "@/lib/rounds";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { AnswerRecord, Question } from "@/lib/types";
import { FlipReveal, KeyHint, ScaleProgress, StageFrame } from "./library-study-ui";

export const Route = createFileRoute("/_authenticated/study/$deckId")({
  validateSearch: (search: Record<string, unknown>) => ({
    part: typeof search.part === "string" ? search.part : undefined,
    stageId: typeof search.stageId === "string" ? search.stageId : undefined,
    activityId: typeof search.activityId === "string" ? search.activityId : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Rounds — Deck Study Session | Knowly" },
      {
        name: "description",
        content:
          "Study a deck in short rounds: hearts, hints, explanations, speed runs and a boss round built from the cards you keep missing.",
      },
      { property: "og:title", content: "Rounds — Knowly" },
      {
        property: "og:description",
        content: "A deck split into parts and short rounds, with hearts and boss fights.",
      },
    ],
  }),
  component: StudyRoute,
});

// Keyed by deck + requested part/stage/activity: navigating to another
// deck (or target) on the same route starts a fresh session instead of
// carrying phase/queue/hearts/XP over from the previous deck.
function StudyRoute() {
  const { deckId } = Route.useParams();
  const { part, stageId, activityId } = Route.useSearch();
  return (
    <AppPage>
      <RoundsSession key={`${deckId}:${part ?? ""}:${stageId ?? ""}:${activityId ?? ""}`} />
    </AppPage>
  );
}

type Phase = "plan" | "run" | "recap" | "failed" | "done";

function RoundsSession() {
  const { deckId } = Route.useParams();
  const {
    part: requestedPart,
    stageId: requestedStageId,
    activityId: requestedActivityId,
  } = Route.useSearch();
  const {
    state,
    updateDeck,
    recordSession,
    reviewQuestion,
    spendXp,
    markStageStarted,
    updateStageProgress,
  } = useKnowly();
  const navigate = useNavigate();
  const deck = state.decks.find((d) => d.id === deckId);
  const settings = state.settings;

  const parts = useMemo(() => (deck ? fragmentDeck(deck) : []), [deck]);
  const [partId, setPartId] = useState<string | null>(requestedPart ?? null);

  const legacyPart = parts.find((p) => p.id === partId) ?? (deck ? nextPart(parts) : undefined);
  const selectedStage = deck?.learningPath?.stages.find((stage) => stage.id === requestedStageId);
  const selectedActivity = selectedStage?.activities.find(
    (activity) => activity.id === requestedActivityId,
  );
  const pathQuestions = useMemo(() => {
    if (!deck || !selectedStage) return [];
    const references = selectedActivity
      ? selectedActivity.questions
      : selectedStage.activities.flatMap((activity) => activity.questions);
    const seen = new Set<string>();
    return references
      .filter((reference) => {
        if (seen.has(reference.questionId)) return false;
        seen.add(reference.questionId);
        return true;
      })
      .map((reference) => deck.questions.find((question) => question.id === reference.questionId))
      .filter((question): question is Question => Boolean(question));
  }, [deck, selectedActivity, selectedStage]);
  // The exact set rounds can serve: active and not self-marked.
  // Header counts, mastered/due and roundCount all describe this set,
  // never total references — an activity of three essays has zero
  // rounds, and nine paused cards plus one active card is one round,
  // not two.
  const eligibleQuestionIds = useMemo(
    () => (deck ? roundEligibleQuestionIds(deck) : new Set<string>()),
    [deck],
  );
  const pathPart =
    selectedStage && pathQuestions.length
      ? (() => {
          const eligibleQuestions = pathQuestions.filter((question) =>
            eligibleQuestionIds.has(question.id),
          );
          return {
            id: selectedActivity?.id ?? selectedStage.id,
            title: selectedActivity?.title ?? selectedStage.title,
            questions: pathQuestions,
            eligibleCount: eligibleQuestions.length,
            mastered: eligibleQuestions.filter((question) =>
              deck?.masteredIds.includes(question.id),
            ).length,
            due: eligibleQuestions.filter((question) => {
              const card = deck?.srs?.[question.id];
              return !card || card.due <= Date.now();
            }).length,
            masteryPct: selectedActivity?.masteryPct ?? selectedStage.masteryPct,
            roundCount: Math.ceil(eligibleQuestions.length / ROUND_SIZE),
          };
        })()
      : undefined;
  const part = pathPart ?? legacyPart;

  const [phase, setPhase] = useState<Phase>("plan");
  const [mode, setMode] = useState<RoundMode>("normal");
  const [rounds, setRounds] = useState<Question[][]>([]);
  const [roundIndex, setRoundIndex] = useState(0);
  const [queue, setQueue] = useState<Question[]>([]);
  const [qi, setQi] = useState(0);

  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [xp, setXp] = useState(0);
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [roundStartXp, setRoundStartXp] = useState(0);
  const [roundAnswers, setRoundAnswers] = useState<AnswerRecord[]>([]);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [bossHp, setBossHp] = useState(0);
  const [bossMax, setBossMax] = useState(0);

  const [input, setInput] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<null | {
    correct: boolean;
    ungraded?: boolean;
    revealed?: boolean;
  }>(null);
  const [revealed, setRevealed] = useState(false);
  // Reveal HISTORY, separate from visibility: Space toggles `revealed`
  // back off, but an answer once seen stays seen for grading — without
  // this, reveal -> Space -> pick the known option earned full grade/XP
  // (CodeRabbit PR #127). Cleared only when the question resets.
  const [everRevealed, setEverRevealed] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [optionsShown, setOptionsShown] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [showHintText, setShowHintText] = useState(false);
  const [thinkFirst, setThinkFirst] = useState(true);
  const [noteOpen, setNoteOpen] = useState(false);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(SPEED_SECONDS);

  const startedAt = useRef(Date.now());
  const questionStart = useRef(Date.now());
  const answering = useRef(false);
  const answerInput = useRef<HTMLInputElement>(null);
  const retried = useRef(new Set<string>());
  const againGraded = useRef(new Set<string>());
  const bossHits = useRef(new Set<string>());
  const saved = useRef(false);

  const question = queue[qi];
  // One shuffled display copy per question: multiple-choice options render
  // from this, and multiple-select gets the same order via
  // InteractiveQuestion. Keyed on the question id and queue position — the
  // speed-round timer re-renders every 200ms without reshuffling, while
  // advancing (or a missed card coming back at a new position) reshuffles.
  // Grading stays by option text (checkAnswer in commit), so the display
  // copy grades identically.
  const displayQuestion = useMemo(
    () => (question ? shuffleInteractiveDisplay(question) : question),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question?.id, qi],
  );
  const modeMeta = ROUND_MODE_META[mode];
  const isBoss = mode === "boss";

  const resetQuestionUi = useCallback(() => {
    setInput("");
    setSelected(null);
    setFeedback(null);
    setRevealed(false);
    setEverRevealed(false);
    setExplainOpen(false);
    setEliminated([]);
    setOptionsShown(false);
    setShowHintText(false);
    setNoteOpen(false);
    setTutorOpen(false);
    setSecondsLeft(SPEED_SECONDS);
    questionStart.current = Date.now();
    answering.current = false;
  }, []);

  const finishSession = useCallback(
    (finalAnswers: AnswerRecord[], finalXp: number) => {
      if (!deck || saved.current || !finalAnswers.length) return;
      saved.current = true;
      // A retried card appears twice in the session (miss, then correct
      // on the retry). Count each question once, decided by its first
      // attempt, so one card can't count as 2 answered / 1 correct /
      // 1 wrong. The recap list still shows both attempts.
      const counted = firstAttemptPerQuestion(finalAnswers);
      const conceptStats: Record<string, { correct: number; total: number }> = {};
      counted.forEach((a) => {
        if (!a.concept || a.skipped) return;
        const prev = conceptStats[a.concept] ?? { correct: 0, total: 0 };
        conceptStats[a.concept] = {
          correct: prev.correct + (a.correct ? 1 : 0),
          total: prev.total + 1,
        };
      });
      recordSession({
        mode: "study",
        deckIds: [deck.id],
        deckTitles: [deck.title],
        answered: counted.filter((a) => !a.skipped).length,
        correct: counted.filter((a) => a.correct).length,
        skipped: counted.filter((a) => a.skipped).length,
        durationMs: Date.now() - startedAt.current,
        xpEarned: settings.xpEnabled ? finalXp : 0,
        bestCombo,
        masteredIds: { [deck.id]: counted.filter((a) => a.correct).map((a) => a.questionId) },
        conceptStats,
      });
    },
    [bestCombo, deck, recordSession, settings.xpEnabled],
  );

  /** Begins a round (or the whole part) in the requested mode. */
  const startRound = useCallback(
    (nextMode: RoundMode) => {
      if (!deck || !part) return;
      const built = buildRounds(deck, part.questions, nextMode);
      if (!built.length) return;
      const planned = nextMode === "normal" ? built : built.slice(0, 1);
      setMode(nextMode);
      setRounds(planned);
      setRoundIndex(0);
      setQueue(planned[0]);
      setQi(0);
      setRoundAnswers([]);
      setRoundStartXp(xp);
      againGraded.current.clear();
      if (nextMode === "boss") {
        const hp = bossHealth(planned[0].length);
        setBossHp(hp);
        setBossMax(hp);
        bossHits.current = new Set();
      }
      if (selectedStage && selectedActivity) {
        markStageStarted(deck.id, selectedStage.id);
      }
      startedAt.current = Date.now();
      resetQuestionUi();
      setPhase("run");
    },
    [deck, markStageStarted, part, resetQuestionUi, selectedActivity, selectedStage, xp],
  );

  const commit = useCallback(
    (rawOutcome: "correct" | "incorrect" | "skip", given?: string) => {
      if (!question || !deck || answering.current) return;
      answering.current = true;
      // Self-marked types are excluded from rounds (buildRounds); if one
      // still arrives it is recorded ungraded — skip outcome, so no heart,
      // no SRS grade, no XP, no path progress — never as the wrong answer
      // binary grading was guaranteed to produce (quiz-engine treatment).
      const ungraded = isSelfMarkedQuestionType(question.type);
      const outcome = ungraded ? "skip" : rawOutcome;
      const record: AnswerRecord = {
        questionId: question.id,
        deckId: deck.id,
        type: question.type,
        difficulty: question.difficulty,
        concept: question.concept,
        correct: outcome === "correct",
        skipped: outcome === "skip",
        timeMs: Date.now() - questionStart.current,
        given,
      };
      // A retry of a card already graded "again" this round: the SRS grade
      // is capped (bug bash 2 #6), and the same cap applies to the learning
      // path and XP. A miss-then-correct retry must not flip the card to
      // mastered seconds after the miss, and the card counts once in the
      // session, decided by its first attempt. The retry still appears in
      // the recap list, but it earns no XP and records no path progress.
      const isRetry = againGraded.current.has(question.id);
      // Reveal-before-submit: the answer was seen before grading, so the
      // SRS grade is capped at "hard" and no XP is earned (flashcards
      // exempt — reveal-then-self-mark is their flow). Keyed on reveal
      // history, not current visibility: Space can hide the answer
      // again, but it cannot un-see it.
      const revealedBeforeSubmit = (revealed || everRevealed) && question.type !== "flashcard";
      const grade = gradeFromOutcome(outcome, record.timeMs, {
        type: question.type,
        // A hint (or an explanation, which reveals the answer) means the
        // answer was given away — never an "easy" grade (#28).
        hintUsed: eliminated.length > 0 || showHintText || revealedBeforeSubmit,
      });
      const cappedGrade = grade
        ? capRetryGrade(capRevealedGrade(grade, revealedBeforeSubmit, question.type), isRetry)
        : null;
      if (grade === "again") againGraded.current.add(question.id);
      if (cappedGrade) reviewQuestion(deck.id, question.id, cappedGrade);
      // A skip is "not now", not a wrong answer (#23): it must not clear
      // mastery or queue the card for reinforcement, so the path is only
      // updated for answers actually given. The skip is still recorded in
      // the session answers below.
      if (outcome !== "skip" && selectedStage && selectedActivity && !isRetry) {
        updateStageProgress(
          deck.id,
          selectedStage.id,
          question.id,
          outcome === "correct",
          selectedActivity.id,
        );
      }

      const nextCombo = ungraded ? combo : outcome === "correct" ? combo + 1 : 0;
      const gained =
        isRetry || outcome === "skip" || revealedBeforeSubmit
          ? 0
          : Math.round(xpForAnswer(record, combo) * modeMeta.xpMultiplier);

      setAnswers((a) => [...a, record]);
      setRoundAnswers((a) => [...a, record]);
      setCombo(nextCombo);
      setBestCombo((b) => Math.max(b, nextCombo));
      setXp((x) => x + gained);
      setFeedback({ correct: outcome === "correct", ungraded, revealed: revealedBeforeSubmit });

      if (outcome === "incorrect") {
        setHearts((h) => Math.max(0, h - 1));
        // A missed card comes back once at the end of this round.
        if (!retried.current.has(question.id)) {
          retried.current.add(question.id);
          setQueue((q) => [...q, question]);
        }
      }

      if (isBoss && outcome === "correct" && !bossHits.current.has(question.id)) {
        bossHits.current.add(question.id);
        setBossHp((hp) => Math.max(0, hp - 1));
      }
    },
    [
      combo,
      deck,
      eliminated,
      everRevealed,
      isBoss,
      modeMeta.xpMultiplier,
      question,
      revealed,
      reviewQuestion,
      selectedActivity,
      selectedStage,
      showHintText,
      updateStageProgress,
    ],
  );

  const advance = useCallback(() => {
    if (hearts <= 0) {
      setPhase("failed");
      return;
    }
    if (qi + 1 >= queue.length) {
      setPhase("recap");
      return;
    }
    setQi((i) => i + 1);
    resetQuestionUi();
  }, [hearts, qi, queue.length, resetQuestionUi]);

  const nextRound = useCallback(() => {
    const next = roundIndex + 1;
    if (next >= rounds.length) return;
    setRoundIndex(next);
    setQueue(rounds[next]);
    setQi(0);
    setRoundAnswers([]);
    setRoundStartXp(xp);
    againGraded.current.clear();
    resetQuestionUi();
    setPhase("run");
  }, [resetQuestionUi, roundIndex, rounds, xp]);

  const endSession = useCallback(() => {
    finishSession(answers, xp);
    setPhase("done");
  }, [answers, finishSession, xp]);

  /** Clears the running totals after they have been recorded. */
  const resetSession = useCallback(() => {
    setAnswers([]);
    setXp(0);
    setCombo(0);
    setBestCombo(0);
    setHearts(MAX_HEARTS);
    setRounds([]);
    setRoundIndex(0);
    setQueue([]);
    setQi(0);
    setBossHp(0);
    setBossMax(0);
    retried.current.clear();
    againGraded.current.clear();
    bossHits.current.clear();
    saved.current = false;
    startedAt.current = Date.now();
    // Bug bash 2 #8: resetting must also leave the "done" screen behind —
    // the done-screen "Back to activities" button calls resetSession and
    // then navigates, and without this the phase stays "done".
    setPhase("plan");
  }, []);

  /** Saves the current session, then lands on the part picker. */
  const leaveSession = useCallback(
    (nextPartId: string | null) => {
      finishSession(answers, xp);
      resetSession();
      setPartId(nextPartId);
      setPhase("plan");
    },
    [answers, finishSession, resetSession, xp],
  );

  // Bug bash 2 #8: recap buttons call endSession() (phase "done") and then
  // navigate to the next activity/stage, and the done-screen button calls
  // resetSession() and navigates. Landing on a different stage/activity must
  // return to the plan phase for that target instead of staying stuck on
  // "Session complete". (resetSession itself also sets phase "plan".)
  useEffect(() => {
    resetSession();
  }, [requestedStageId, requestedActivityId, resetSession]);

  // Speed runs: one clock per card.
  useEffect(() => {
    if (phase !== "run" || mode !== "speed" || feedback) return;
    const id = window.setInterval(() => {
      const left = SPEED_SECONDS - (Date.now() - questionStart.current) / 1000;
      setSecondsLeft(Math.max(0, left));
      if (left <= 0) commit("incorrect", undefined);
    }, 200);
    return () => window.clearInterval(id);
  }, [commit, feedback, mode, phase, qi]);

  const reveal = () => {
    setRevealed(true);
    setEverRevealed(true);
    if (!optionsShown) setOptionsShown(true);
  };

  const explain = () => {
    setRevealed(true);
    setEverRevealed(true);
    setOptionsShown(true);
    setExplainOpen(true);
    setShowHintText(true);
  };

  const hint = () => {
    if (!displayQuestion?.options?.length) {
      setShowHintText(true);
      return;
    }
    setOptionsShown(true);
    // Elimination is multiple-choice only (#21): for multiple-select the
    // stored `answer` is the JSON of `correctOptions`, never a single
    // option, so filtering against it used to mark correct options as
    // "wrong". Other types get the text hint only, like the quiz engine.
    const wrong = hintEliminableOptions(displayQuestion, eliminated);
    if (wrong.length <= 1) {
      setShowHintText(true);
      return;
    }
    const cut = wrong[Math.floor(Math.random() * wrong.length)];
    setEliminated((e) => [...e, cut]);
    setHintsUsed((n) => n + 1);
    setShowHintText(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase !== "run") return;
      // The leave-session dialog owns the keyboard while it is open:
      // no flip/grade/hint shortcuts commit behind it.
      if (confirmLeave) return;
      // A dialog above the route (e.g. the AppShell command palette)
      // owns the keyboard while focus is inside it — including its
      // Close button, which is not a text input. No flip/grade/hint
      // shortcut commits behind it.
      if (isInsideDialog(e.target)) return;
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";
      if (typing) return;
      if (e.key === " " && !feedback) {
        e.preventDefault();
        if (revealed) setRevealed(false);
        else reveal();
      }
      if (e.key === "Enter" && feedback) {
        e.preventDefault();
        advance();
      }
      // Enter flips the card over too, unless focus is on a control that
      // Enter already activates (button/link/select keep native behaviour).
      if (
        e.key === "Enter" &&
        !feedback &&
        !revealed &&
        tag !== "BUTTON" &&
        tag !== "A" &&
        tag !== "SELECT"
      ) {
        e.preventDefault();
        reveal();
      }
      // 1-4 grading: multiple-choice options in their shuffled display
      // order (grading is by option text, so shuffle is preserved),
      // 1/2 for true-false, and 1 missed / 2 knew-it once revealed
      // (flashcard, multiple-choice, true-false — the types showing the
      // self-grading buttons) — the same left-is-miss order Cram uses.
      // Revealed self-grading is dispatched first so 1/2 can never be
      // read as option shortcuts after a reveal (CodeRabbit PR #127).
      if (!feedback && !e.metaKey && !e.ctrlKey && !e.altKey && question) {
        const digit = ["1", "2", "3", "4"].indexOf(e.key);
        if (digit >= 0) {
          const optionsVisible = !thinkFirst || optionsShown || revealed;
          if (
            revealed &&
            digit < 2 &&
            (question.type === "flashcard" ||
              question.type === "multiple-choice" ||
              question.type === "true-false")
          ) {
            commit(digit === 0 ? "incorrect" : "correct");
          } else if (question.type === "multiple-choice" && optionsVisible && !revealed) {
            const option = displayQuestion?.options?.[digit];
            if (option && !eliminated.includes(option)) {
              setSelected(option);
              commit(checkAnswer(question, option) ? "correct" : "incorrect", option);
            }
          } else if (question.type === "true-false" && optionsVisible && !revealed && digit < 2) {
            const option = digit === 0 ? "true" : "false";
            setSelected(option);
            commit(checkAnswer(question, option) ? "correct" : "incorrect", option);
          }
        }
      }
      if (e.key.toLowerCase() === "h") hint();
      if (e.key.toLowerCase() === "e") explain();
      if (e.key.toLowerCase() === "t") setTutorOpen((open) => !open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!deck) {
    return (
      <div className="empty-state mx-auto max-w-xl p-12!">
        <p>Deck not found.</p>
        <Button className="mt-4" asChild>
          <Link to="/decks">Back to library</Link>
        </Button>
      </div>
    );
  }

  if (!deck.questions.length) {
    return (
      <div className="empty-state mx-auto max-w-xl p-12!">
        <p className="font-medium">This deck has no cards yet</p>
        <Button className="mt-4" asChild>
          <Link to="/decks/$deckId" params={{ deckId: deck.id }}>
            Back to the deck
          </Link>
        </Button>
      </div>
    );
  }

  if (!part) {
    // The deck has cards but no part to study: every card is self-marked
    // (marked against its rubric in a proper exam, never binary-graded in
    // rounds) or paused. Say which, instead of a blank screen or a plan
    // whose Start button does nothing.
    const selfMarkedCount = deck.questions.filter((q) => isSelfMarkedQuestionType(q.type)).length;
    const selfMarkedOnly = selfMarkedCount === deck.questions.length;
    // Mixed deck: the self-marked cards are not paused, they sit rounds
    // out — "every card is paused" would be wrong. Same wording as the
    // roundsAvailable explanation below.
    const mixed = selfMarkedCount > 0 && !selfMarkedOnly;
    return (
      <div className="empty-state mx-auto max-w-xl p-12!">
        <h1 className="font-medium">
          {selfMarkedOnly || mixed
            ? "Nothing here for study rounds"
            : "Every card in this deck is paused"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {selfMarkedOnly
            ? "Every card in this deck is self-marked (short response, essay or practical task). Those are marked against their rubric in a proper exam, not binary-graded in study rounds."
            : mixed
              ? "Every card in this deck is self-marked or paused, so there is nothing a round can serve. Self-marked cards belong in a proper exam; paused cards can be unpaused from the deck page."
              : "Unpause some cards from the deck page and they will be ready to study here."}
        </p>
        <Button className="mt-4" asChild>
          <Link to="/decks/$deckId" params={{ deckId: deck.id }}>
            Back to the deck
          </Link>
        </Button>
      </div>
    );
  }

  const shell = (children: React.ReactNode) => (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[1.25rem] border-[1.5px] border-border bg-surface px-3 py-2 shadow-sheet sm:px-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (settings.confirmBeforeExit && answers.length && phase !== "done") {
              setConfirmLeave(true);
              return;
            }
            navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });
          }}
        >
          <ArrowLeft /> {deck.title}
        </Button>
        <HeartBar hearts={hearts} />
      </div>
      {children}
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title="Leave this session?"
        description="Your progress so far won't be saved."
        confirmLabel="Leave"
        cancelLabel="Keep studying"
        destructive
        onConfirm={() => navigate({ to: "/decks/$deckId", params: { deckId: deck.id } })}
      />
    </div>
  );

  if (selectedStage && deck.learningPath && !isStageUnlocked(deck.learningPath, selectedStage.id)) {
    return shell(
      <div className="desk-grid anim-fade-up rounded-[1.5rem] border-[1.5px] border-border bg-surface p-8 text-center shadow-sheet sm:p-10">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          This stage is still locked
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Complete the previous stage or reach 60% mastery to continue.
        </p>
        <Button
          className="mt-5"
          onClick={() => navigate({ to: "/decks/$deckId", params: { deckId: deck.id } })}
        >
          View Learning Path
        </Button>
      </div>,
    );
  }

  /* ---------------------------------------------------------------- */
  /* Plan                                                             */
  /* ---------------------------------------------------------------- */

  if (phase === "plan") {
    if (selectedStage && !selectedActivity) {
      const stageEligibility = stageRoundEligibility(selectedStage, eligibleQuestionIds);
      return shell(
        <div>
          <PageHeader
            title={selectedStage.title}
            description={`${purposeLabel(selectedStage.purpose)} · ${
              stageEligibility.vacuous
                ? "no round-eligible cards"
                : `${selectedStage.masteryPct}% mastered`
            } · ${selectedStage.estimatedMinutes} min`}
            action={<PopoutButton />}
          />
          {selectedStage.description && (
            <p className="panel mb-4 p-5 text-sm leading-6 text-muted-foreground sm:p-6">
              {selectedStage.description}
            </p>
          )}
          {selectedStage.objectives.length > 0 && (
            <section className="panel mb-4 p-6 sm:p-7">
              <h2 className="font-display text-base font-semibold tracking-tight">
                By the end of this stage, you can…
              </h2>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {selectedStage.objectives.map((objective) => (
                  <li key={objective}>{objective}</li>
                ))}
              </ul>
              {selectedStage.prerequisiteConcepts?.length ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Builds on: {selectedStage.prerequisiteConcepts.join(", ")}
                </p>
              ) : null}
            </section>
          )}
          <section className="panel p-6 sm:p-7">
            <h2 className="font-display text-base font-semibold tracking-tight">
              Choose a learning activity
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Work through these activities to build toward stage mastery.
            </p>
            <ul className="mt-4 space-y-2">
              {selectedStage.activities.map((activity, index) => {
                const questions = activity.questions
                  .map((reference) =>
                    deck.questions.find((candidate) => candidate.id === reference.questionId),
                  )
                  .filter((question): question is Question => Boolean(question));
                const eligibility = activityRoundEligibility(activity, eligibleQuestionIds);
                // Vacuous completion is an unlock mechanism, not earned
                // mastery: no check, no "Complete" badge for it.
                const earnedComplete = activity.completed && !eligibility.vacuous;
                return (
                  <li key={activity.id}>
                    <Link
                      to="/study/$deckId"
                      params={{ deckId: deck.id }}
                      search={{
                        part: undefined,
                        stageId: selectedStage.id,
                        activityId: activity.id,
                      }}
                      className="press flex min-h-[44px] items-center gap-3 rounded-2xl border border-border bg-surface-2/40 p-4 transition-paper hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                    >
                      <span className="icon-tile size-9 rounded-full! bg-primary/10 text-xs font-bold text-primary">
                        {earnedComplete ? <Check className="size-4" /> : index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{activity.title}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {activity.objective ?? activity.description} · {eligibility.eligibleRefs}{" "}
                          round-eligible of {questions.length} questions ·{" "}
                          {activity.estimatedMinutes} min
                        </span>
                      </span>
                      <Badge variant={earnedComplete ? "default" : "outline"}>
                        {eligibility.vacuous
                          ? "No round-eligible cards"
                          : earnedComplete
                            ? "Complete"
                            : `${activity.masteryPct}%`}
                      </Badge>
                      <ArrowRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>,
      );
    }

    // A part can exist with nothing rounds may serve (a learning-path
    // activity of only self-marked or paused cards): every mode draws
    // from the same eligible pool, so one check covers Start and the
    // mode buttons — disabled with an explanation, never dead clicks.
    const roundsAvailable = buildRounds(deck, part.questions).length > 0;
    const selfMarkedCount = (selectedActivity ? part.questions : deck.questions).filter((q) =>
      isSelfMarkedQuestionType(q.type),
    ).length;

    return shell(
      <div>
        <PageHeader
          title={part.title}
          description={
            selectedStage && selectedActivity
              ? `${selectedStage.title} · ${selectedActivity.objective ?? selectedActivity.description ?? "Learning activity"} · ${part.eligibleCount} round-eligible card${part.eligibleCount === 1 ? "" : "s"} · ${part.roundCount} round${part.roundCount === 1 ? "" : "s"}${part.eligibleCount ? ` · ${part.masteryPct}% mastered` : ""}`
              : `${part.eligibleCount} round-eligible cards in this part · ${part.roundCount} round${
                  part.roundCount === 1 ? "" : "s"
                } · ${part.masteryPct}% mastered`
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <PopoutButton />
              <Button
                size="lg"
                className="min-h-[44px]"
                disabled={!roundsAvailable}
                aria-describedby={roundsAvailable ? undefined : "study-rounds-unavailable"}
                onClick={() => startRound("normal")}
              >
                <Play /> {selectedActivity ? "Start activity" : "Start round"}
              </Button>
            </div>
          }
        />

        {selectedStage && selectedActivity && (
          <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-sm">
              Stage {selectedStage.index + 1}:{" "}
              <span className="font-medium">{selectedStage.title}</span>
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                navigate({
                  to: "/study/$deckId",
                  params: { deckId: deck.id },
                  search: {
                    part: undefined,
                    stageId: selectedStage.id,
                    activityId: undefined,
                  },
                })
              }
            >
              All stage activities
            </Button>
          </div>
        )}

        {selfMarkedCount > 0 && (
          <p className="panel mb-4 p-4 text-sm leading-6 text-muted-foreground">
            {selfMarkedCount} self-marked card(s) in this {selectedActivity ? "activity" : "deck"}{" "}
            (short response, essay or practical task) sit out study rounds — they are marked against
            their rubric in a proper exam, not binary-graded here.
          </p>
        )}

        {!roundsAvailable && (
          <div id="study-rounds-unavailable" className="empty-state mb-6 p-8! text-sm">
            <p className="font-medium">No cards here for study rounds</p>
            <p className="mt-1 text-muted-foreground">
              Every card in this {selectedActivity ? "activity" : "part"} is self-marked or paused,
              so there is nothing a round can serve. Self-marked cards belong in a proper exam;
              paused cards can be unpaused from the deck page.
            </p>
          </div>
        )}

        {!selectedActivity && (
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <Button
              variant="outline"
              className="h-auto min-h-[44px] justify-start gap-3 rounded-2xl! px-5 py-4 text-left"
              disabled={!roundsAvailable}
              aria-describedby={roundsAvailable ? undefined : "study-rounds-unavailable"}
              onClick={() => startRound("normal")}
            >
              <Play className="size-4 text-primary" />
              <span>
                <span className="block text-sm font-medium">{ROUND_MODE_META.normal.blurb}</span>
                <span className="block text-xs text-muted-foreground">Rounds of {ROUND_SIZE}</span>
              </span>
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-[44px] justify-start gap-3 rounded-2xl! px-5 py-4 text-left"
              disabled={!roundsAvailable}
              aria-describedby={roundsAvailable ? undefined : "study-rounds-unavailable"}
              onClick={() => startRound("hard")}
            >
              <Flame className="size-4 text-primary" />
              <span>
                <span className="block text-sm font-medium">Hard round</span>
                <span className="block text-xs text-muted-foreground">Only the hard cards</span>
              </span>
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-[44px] justify-start gap-3 rounded-2xl! px-5 py-4 text-left"
              disabled={!roundsAvailable}
              aria-describedby={roundsAvailable ? undefined : "study-rounds-unavailable"}
              onClick={() => startRound("speed")}
            >
              <Timer className="size-4 text-primary" />
              <span>
                <span className="block text-sm font-medium">Speed run</span>
                <span className="block text-xs text-muted-foreground">
                  {SPEED_SECONDS}s per card · 2× XP
                </span>
              </span>
            </Button>
          </div>
        )}

        <div className="panel mb-6 flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
          <div>
            <p className="text-sm font-medium">Think first</p>
            <p className="text-xs text-muted-foreground">
              Multiple-choice cards hide their options until you have an answer in mind.
            </p>
          </div>
          <Button
            variant={thinkFirst ? "default" : "outline"}
            size="sm"
            onClick={() => setThinkFirst((v) => !v)}
          >
            {thinkFirst ? "On" : "Off"}
          </Button>
        </div>

        {!selectedActivity && (
          <section className="panel p-6 sm:p-7">
            <h2 className="font-display text-base font-semibold tracking-tight">
              Parts of this deck
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Quick topic-based practice, separate from the guided Learning Path.
            </p>
            <ul className="mt-4 grid gap-2">
              {parts.map((p) => (
                <li key={p.id}>
                  <button
                    aria-pressed={p.id === part.id}
                    onClick={() => setPartId(p.id)}
                    className={cn(
                      "press min-h-[44px] w-full rounded-2xl border p-4 text-left transition-paper hover:-translate-y-px hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      p.id === part.id
                        ? "border-primary/60 bg-primary/10 font-medium shadow-sheet"
                        : "border-border hover:border-primary/50",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{p.title}</span>
                      {partCleared(p) && (
                        <Badge className="bg-success text-success-foreground">Cleared</Badge>
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {p.questions.length} cards · {p.due} due
                      </span>
                    </div>
                    <ScaleProgress
                      value={p.masteryPct}
                      label={`${p.title} mastery`}
                      className="mt-2"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>,
    );
  }

  /* ---------------------------------------------------------------- */
  /* Recap                                                            */
  /* ---------------------------------------------------------------- */

  if (phase === "recap") {
    const done = roundAnswers.filter((a) => !a.skipped);
    const right = done.filter((a) => a.correct).length;
    const pct = done.length ? Math.round((right / done.length) * 100) : 0;
    const roundXp = xp - roundStartXp;
    const moreRounds = roundIndex + 1 < rounds.length;
    const bossAvailable = !selectedActivity && (mode === "normal" || mode === "hard");
    const bossQuestions = hardestQuestions(deck, 6, part.questions);
    const activityIndex =
      selectedStage?.activities.findIndex((activity) => activity.id === selectedActivity?.id) ?? -1;
    const followingActivity =
      activityIndex >= 0 ? selectedStage?.activities[activityIndex + 1] : undefined;

    return shell(
      <div>
        <div className="desk-grid anim-fade-up rounded-[1.5rem] border-[1.5px] border-border bg-surface p-8 text-center shadow-sheet sm:p-10">
          <p className="eyebrow">
            {isBoss ? "Boss round" : `${modeMeta.label} ${roundIndex + 1} complete`}
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">
            {isBoss ? "Boss defeated" : pct >= 80 ? "Round complete" : "Round done"}
          </h1>
          <div className="mx-auto mt-6 grid max-w-md grid-cols-3 gap-2 sm:gap-4">
            <Stat label="Accuracy" value={`${pct}%`} />
            <Stat label="XP" value={`+${roundXp}`} />
            <Stat label="Hearts" value={`${hearts}/${MAX_HEARTS}`} />
          </div>
          <ScaleProgress value={pct} label="Round accuracy" className="mx-auto mt-6 max-w-md" />
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {moreRounds ? (
              <Button className="min-h-[44px]" onClick={nextRound}>
                Next round <ArrowRight />
              </Button>
            ) : (
              <Button
                className="min-h-[44px]"
                onClick={() => {
                  setRoundAnswers([]);
                  setRoundStartXp(xp);
                  startRound("normal");
                }}
              >
                <RotateCcw /> {selectedActivity ? "Repeat activity" : "Study this part again"}
              </Button>
            )}
            {!moreRounds && !selectedActivity && (
              <Button variant="outline" className="min-h-[44px]" onClick={() => startRound("hard")}>
                <Flame /> Try a hard round
              </Button>
            )}
            {!moreRounds && !selectedActivity && (
              <Button
                variant="outline"
                className="min-h-[44px]"
                onClick={() => startRound("speed")}
              >
                <Timer /> Try a speed run
              </Button>
            )}
            {!moreRounds && (
              <Button variant="secondary" className="min-h-[44px]" onClick={endSession}>
                <Check /> {selectedActivity ? "Finish activity" : "Finish session"}
              </Button>
            )}
            {!moreRounds && followingActivity && selectedStage && (
              <Button
                className="min-h-[44px]"
                onClick={() => {
                  endSession();
                  navigate({
                    to: "/study/$deckId",
                    params: { deckId: deck.id },
                    search: {
                      part: undefined,
                      stageId: selectedStage.id,
                      activityId: followingActivity.id,
                    },
                  });
                }}
              >
                Next activity <ArrowRight />
              </Button>
            )}
            {selectedStage ? (
              <Button
                variant="ghost"
                className="min-h-[44px]"
                onClick={() => {
                  endSession();
                  navigate({
                    to: "/study/$deckId",
                    params: { deckId: deck.id },
                    search: {
                      part: undefined,
                      stageId: selectedStage.id,
                      activityId: undefined,
                    },
                  });
                }}
              >
                Back to stage
              </Button>
            ) : (
              <Button variant="ghost" className="min-h-[44px]" onClick={() => leaveSession(null)}>
                Choose another part
              </Button>
            )}
          </div>
        </div>

        {!moreRounds && bossAvailable && bossQuestions.length > 0 && (
          <div className="panel mt-4 border-warning/30 bg-warning/5 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid size-11 place-items-center rounded-full bg-warning/15 text-warning">
                <Skull className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-bold tracking-tight">
                  The Forgetting Curve
                </p>
                <p className="text-xs text-muted-foreground">
                  {bossQuestions.length} of your hardest cards, back to back. Perfect answers only.
                </p>
              </div>
              <Button className="min-h-[44px]" onClick={() => startRound("boss")}>
                <Crown /> Fight the boss
              </Button>
            </div>
          </div>
        )}

        <RecapList answers={roundAnswers} questions={queue} />
      </div>,
    );
  }

  /* ---------------------------------------------------------------- */
  /* Out of hearts                                                    */
  /* ---------------------------------------------------------------- */

  if (phase === "failed") {
    const canBuy = state.progress.xp >= HEART_COST_XP;
    return shell(
      <div className="desk-grid anim-fade-up rounded-[1.5rem] border-[1.5px] border-border bg-surface p-8 text-center shadow-sheet sm:p-10">
        <span className="icon-tile mx-auto size-14 rounded-full! bg-destructive/10 text-destructive">
          <Heart className="size-7" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">Out of hearts</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You have {state.progress.xp.toLocaleString()} XP banked. A fresh heart costs{" "}
          {HEART_COST_XP.toLocaleString()} XP.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            className="min-h-[44px]"
            disabled={!canBuy}
            onClick={() => {
              if (spendXp(HEART_COST_XP)) {
                setHearts(1);
                setPhase("run");
              }
            }}
          >
            <Heart /> Buy a heart
          </Button>
          <Button variant="outline" className="min-h-[44px]" onClick={endSession}>
            End session
          </Button>
        </div>
      </div>,
    );
  }

  /* ---------------------------------------------------------------- */
  /* Done                                                             */
  /* ---------------------------------------------------------------- */

  if (phase === "done") {
    const answeredNow = answers.filter((a) => !a.skipped).length;
    const correctNow = answers.filter((a) => a.correct).length;
    const pct = answeredNow ? Math.round((correctNow / answeredNow) * 100) : 0;
    return shell(
      <div className="desk-grid anim-fade-up rounded-[1.5rem] border-[1.5px] border-border bg-surface p-8 text-center shadow-sheet sm:p-10">
        <span className="icon-tile mx-auto size-14 rounded-full! bg-primary/10 text-primary">
          <Trophy className="size-7" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight">Session complete</h1>
        <p className="mt-1 text-sm text-muted-foreground">{deck.title}</p>
        <div className="mx-auto mt-6 grid max-w-lg grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
          <Stat label="Accuracy" value={`${pct}%`} />
          <Stat label="XP earned" value={`+${settings.xpEnabled ? xp : 0}`} />
          <Stat label="Best combo" value={`${bestCombo}`} />
          <Stat label="Time" value={formatDuration(Date.now() - startedAt.current)} />
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              resetSession();
              if (selectedStage) {
                navigate({
                  to: "/study/$deckId",
                  params: { deckId: deck.id },
                  search: {
                    part: undefined,
                    stageId: selectedStage.id,
                    activityId: undefined,
                  },
                });
              } else {
                setPartId(null);
                setPhase("plan");
              }
            }}
          >
            <Play /> {selectedStage ? "Back to activities" : "Study another part"}
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate({ to: "/decks/$deckId", params: { deckId: deck.id } })}
          >
            Back to deck
          </Button>
        </div>
      </div>,
    );
  }

  /* ---------------------------------------------------------------- */
  /* Running                                                          */
  /* ---------------------------------------------------------------- */

  if (!question) return null;

  const isChoice = question.type === "multiple-choice";
  const isTrueFalse = question.type === "true-false";
  const showOptions = !thinkFirst || optionsShown || revealed || !!feedback;
  const bookmarked = deck.bookmarks.includes(question.id);
  const roundPct = queue.length ? Math.round((qi / queue.length) * 100) : 0;

  return shell(
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[1.25rem] border-[1.5px] border-border bg-surface px-4 py-3 text-xs text-muted-foreground shadow-sheet">
        <span className="inline-flex items-center gap-1.5">
          <Badge variant="outline" className="capitalize">
            {modeMeta.label}
          </Badge>
          {!isBoss && (
            <span>
              Round {roundIndex + 1}
              {rounds.length > 1 ? ` of ${rounds.length}` : ""} · card {qi + 1}/{queue.length}
            </span>
          )}
          {isBoss && <span>card {qi + 1}</span>}
        </span>
        <span className="inline-flex items-center gap-3">
          {settings.xpEnabled && (
            <span className="inline-flex items-center gap-1 text-primary">
              <Zap className="size-3.5" /> +{xp}
            </span>
          )}
          {combo > 1 && (
            <span className="inline-flex items-center gap-1 text-primary">
              <Flame className="size-3.5" /> {combo}x
            </span>
          )}
          {mode === "speed" && !feedback && (
            <span className="inline-flex items-center gap-1 text-warning">
              <Timer className="size-3.5" /> {Math.ceil(secondsLeft)}s
            </span>
          )}
        </span>
      </div>

      {isBoss && (
        <div className="mb-4 rounded-2xl border border-warning/30 bg-warning/5 p-4">
          <div className="flex items-center justify-between text-[11px] text-warning">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Skull className="size-3.5" /> The Forgetting Curve
            </span>
            <span>
              {bossHp}/{bossMax} HP
            </span>
          </div>
          <ScaleProgress
            value={bossMax ? (bossHp / bossMax) * 100 : 0}
            label="Boss health"
            className="mt-2"
            barClassName="bg-warning"
          />
        </div>
      )}

      {settings.showProgressBars && !isBoss && (
        <ScaleProgress value={roundPct} label="Round progress" className="mx-1 mb-5" />
      )}

      <StageFrame tapeLabel={part.title}>
        <article className="anim-fade-up rounded-[1.25rem] border-[1.5px] border-border bg-surface p-6 shadow-sheet sm:p-10">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Badge variant="outline">{TYPE_LABELS[question.type]}</Badge>
            <Badge variant="outline" className="capitalize">
              {question.difficulty}
            </Badge>
            {question.concept && (
              <Badge variant="secondary">
                <MathText text={question.concept} />
              </Badge>
            )}
            <button
              className="press ml-auto grid min-h-[44px] min-w-[44px] place-items-center rounded-full transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              aria-label="Bookmark question"
              onClick={() =>
                updateDeck(deck.id, {
                  bookmarks: bookmarked
                    ? deck.bookmarks.filter((b) => b !== question.id)
                    : [...deck.bookmarks, question.id],
                })
              }
            >
              <Bookmark className={cn("size-4", bookmarked && "fill-primary text-primary")} />
            </button>
          </div>

          <h1 className="mt-5 break-words font-display text-2xl font-semibold leading-snug tracking-tight sm:text-[1.75rem]">
            <MathText text={question.question} />
          </h1>

          {showHintText && question.hint && (
            <p className="mt-4 rounded-xl bg-surface-2/70 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
              <Lightbulb className="mr-1 inline size-3.5" />
              <MathText text={question.hint} />
            </p>
          )}

          {(isChoice || isTrueFalse) && thinkFirst && !showOptions && (
            <div className="empty-state mt-6 p-6!">
              <p className="text-sm text-muted-foreground">
                Answer it in your head first — that is where the learning happens.
              </p>
              <Button className="mt-4 min-h-[44px]" onClick={() => setOptionsShown(true)}>
                Show options
              </Button>
            </div>
          )}

          {isChoice && displayQuestion?.options && showOptions && (
            <ul className="mt-7 grid gap-2.5">
              {displayQuestion.options.map((option, optionIndex) => {
                const gone = eliminated.includes(option);
                const isAnswer = option === displayQuestion.answer;
                return (
                  <li key={`${option}-${optionIndex}`}>
                    <button
                      disabled={!!feedback || revealed || eliminated.includes(option)}
                      onClick={() => {
                        setSelected(option);
                        commit(checkAnswer(question, option) ? "correct" : "incorrect", option);
                      }}
                      className={cn(
                        "press flex min-h-[44px] w-full items-start gap-3 break-words rounded-2xl border-[1.5px] border-border bg-surface-2/40 px-4 py-3.5 text-left text-sm leading-6 transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                        !feedback &&
                          "hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet",
                        eliminated.includes(option) && "opacity-40 line-through",
                        selected === option &&
                          !feedback &&
                          "border-primary/60 bg-primary/10 font-medium shadow-sheet",
                        (revealed || feedback) &&
                          isAnswer &&
                          "border-success/60 bg-success/10 font-medium text-success",
                        feedback &&
                          selected === option &&
                          !isAnswer &&
                          "border-destructive/60 bg-destructive/10 font-medium text-destructive",
                        !gone && revealed && !isAnswer && "opacity-70",
                      )}
                    >
                      <span
                        aria-hidden
                        className="sticker-chip shrink-0 bg-surface font-mono tabular-nums text-muted-foreground"
                      >
                        {optionIndex + 1}
                      </span>
                      <span className="min-w-0">
                        <MathText text={option} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {isTrueFalse && showOptions && (
            <div className="mt-6 grid grid-cols-2 gap-3">
              {["true", "false"].map((option) => {
                const isAnswer = option === question.answer.toLowerCase();
                return (
                  <button
                    key={option}
                    disabled={!!feedback || revealed}
                    onClick={() => {
                      setSelected(option);
                      commit(checkAnswer(question, option) ? "correct" : "incorrect", option);
                    }}
                    className={cn(
                      "press min-h-[44px] rounded-2xl border border-border bg-surface-2/40 px-4 py-4 text-sm font-semibold capitalize transition-paper hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      selected === option &&
                        !feedback &&
                        "border-primary/60 bg-primary/10 font-medium shadow-sheet",
                      (revealed || feedback) &&
                        isAnswer &&
                        "border-success/60 bg-success/10 font-medium text-success",
                      feedback &&
                        selected === option &&
                        !isAnswer &&
                        "border-destructive/60 bg-destructive/10 font-medium text-destructive",
                    )}
                  >
                    {option} <KeyHint>{option === "true" ? "1" : "2"}</KeyHint>
                  </button>
                );
              })}
            </div>
          )}

          {["fill-blank", "short-answer", "flashcard"].includes(question.type) && (
            <div className="mt-6 space-y-3">
              <Input
                aria-label="Your answer"
                ref={answerInput}
                value={input}
                disabled={!!feedback || revealed}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (feedback) advance();
                    else if (input.trim() && question.type !== "flashcard")
                      commit(checkAnswer(question, input) ? "correct" : "incorrect", input);
                    else if (!revealed) reveal();
                  }
                }}
                placeholder={
                  question.type === "flashcard"
                    ? "Recall it, then reveal to check"
                    : "Type your answer and press Enter…"
                }
              />
              {["fill-blank", "short-answer"].includes(question.type) && !feedback && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-[44px]"
                    onClick={() =>
                      commit(checkAnswer(question, input) ? "correct" : "incorrect", input)
                    }
                    disabled={!input.trim()}
                  >
                    <Check /> Submit
                  </Button>
                  <Button variant="outline" className="min-h-[44px]" onClick={() => commit("skip")}>
                    <SkipForward /> Skip
                  </Button>
                </div>
              )}
            </div>
          )}

          {(deck.isSTEM || deck.needsEquations) &&
            ["fill-blank", "short-answer"].includes(question.type) &&
            !feedback &&
            !revealed && <MathKeypad target={answerInput} onValue={setInput} />}

          {isInteractive(question.type) && !feedback && (
            <div className="mt-6 space-y-3">
              <InteractiveQuestion
                question={displayQuestion ?? question}
                value={input}
                onChange={setInput}
                disabled={revealed}
                revealed={revealed}
              />
              {!revealed ? (
                // Submit BEFORE reveal: with only Reveal here, every
                // interactive answer entered commit as revealed-before-
                // submit — grade capped at "hard", zero XP — even when
                // completed unaided (CodeRabbit PR #127). Reveal stays
                // available; choosing it first keeps the cap/no-XP rule.
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-[44px]"
                    disabled={!isInteractiveComplete(displayQuestion ?? question, input)}
                    onClick={() =>
                      commit(checkAnswer(question, input) ? "correct" : "incorrect", input)
                    }
                  >
                    <Check /> Submit
                  </Button>
                  <Button variant="outline" className="min-h-[44px]" onClick={reveal}>
                    <Eye /> Reveal answer
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-[44px] bg-success text-success-foreground hover:brightness-95"
                    onClick={() =>
                      commit(checkAnswer(question, input) ? "correct" : "incorrect", input)
                    }
                  >
                    <Check /> Check
                  </Button>
                </div>
              )}
            </div>
          )}

          {revealed && !feedback && (
            <FlipReveal className="mt-6" coverLabel="Answer">
              <div className="rounded-2xl border-[1.5px] border-success/40 bg-success/10 p-5 shadow-[3px_3px_0_var(--shadow-ink)] sm:p-6">
                <p className="eyebrow text-success">Answer</p>
                <p className="mt-2 font-display text-lg font-semibold leading-snug">
                  <MathText text={displayAnswer(question)} />
                </p>
                {(question.type === "flashcard" ||
                  question.type === "multiple-choice" ||
                  question.type === "true-false") && (
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <Button
                      variant="destructive"
                      className="min-h-[52px] shadow-[3px_3px_0_var(--shadow-ink)]"
                      onClick={() => commit("incorrect")}
                    >
                      <X /> I missed it <KeyHint>1</KeyHint>
                    </Button>
                    <Button
                      className="min-h-[52px] bg-success text-success-foreground shadow-[3px_3px_0_var(--shadow-ink)] hover:brightness-95"
                      onClick={() => commit("correct")}
                    >
                      <Check /> I knew it <KeyHint>2</KeyHint>
                    </Button>
                  </div>
                )}
                {(question.type === "fill-blank" || question.type === "short-answer") && (
                  // Pointer path to a miss after reveal (CodeRabbit
                  // PR #127 re-review): the answer input is frozen
                  // while revealed and Submit is disabled on an empty
                  // answer, so an empty revealed fill-blank/short-
                  // answer could only Skip — never record the miss.
                  // No "I knew it" twin: a correct typed answer still
                  // goes through Submit/checkAnswer, and commit()
                  // keeps the reveal cap (grade capped, no XP).
                  <Button
                    variant="destructive"
                    className="mt-4 min-h-[52px] w-full shadow-[3px_3px_0_var(--shadow-ink)]"
                    onClick={() => commit("incorrect")}
                  >
                    <X /> I missed it
                  </Button>
                )}
              </div>
            </FlipReveal>
          )}

          {feedback && (
            <Banner
              status={feedback.ungraded ? "warning" : feedback.correct ? "success" : "error"}
              title={
                feedback.ungraded
                  ? "Self-marked — not graded here"
                  : feedback.correct && feedback.revealed
                    ? "Correct — after reveal (grade capped, no XP)"
                    : feedback.correct
                      ? "Correct"
                      : "Not quite"
              }
              description={
                feedback.ungraded ? (
                  <span className="text-sm">
                    This type is marked against its rubric in a proper exam, so it costs no heart,
                    SRS grade or XP here. <span className="text-muted-foreground">Rubric: </span>
                    <MathText text={displayAnswer(question)} />
                  </span>
                ) : !feedback.correct ? (
                  <span className="text-sm">
                    <span className="text-muted-foreground">Answer: </span>
                    <MathText text={displayAnswer(question)} />
                  </span>
                ) : undefined
              }
              collapsible={false}
              className="mt-6"
            >
              <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-3">
                <PauseCardButton deckId={deck.id} questionId={question.id} />
                <span className="text-xs text-muted-foreground">
                  Pause this card or flag it as broken
                </span>
              </div>
              {(explainOpen || (feedback && !feedback.correct)) && (
                <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
                  <QuestionRationales question={displayQuestion ?? question} />
                  {!question.explanation &&
                    !question.incorrectExplanation &&
                    !question.tutor?.whyCorrect &&
                    !question.tutor?.whyWrong?.length && (
                      <p className="text-sm text-muted-foreground">
                        No explanation is saved for this card yet.
                      </p>
                    )}
                </div>
              )}
            </Banner>
          )}

          {/* Hint · Reveal · Explain — the MCQ action bar */}
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border/60 pt-4">
            <Button
              variant="outline"
              size="sm"
              className="min-h-[44px]"
              disabled={!!feedback || revealed}
              onClick={hint}
            >
              <Lightbulb /> Hint
              {eliminated.length > 0 && (
                <span className="text-xs text-muted-foreground">−1 option</span>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-[44px]"
              disabled={!!feedback || revealed}
              onClick={reveal}
            >
              <Eye /> Reveal
            </Button>
            <Button variant="outline" size="sm" className="min-h-[44px]" onClick={explain}>
              <BookOpen /> Explain
            </Button>
            <Button
              variant={question.tutor ? "secondary" : "outline"}
              size="sm"
              className="min-h-[44px]"
              onClick={() => setTutorOpen((open) => !open)}
              aria-expanded={tutorOpen}
            >
              <GraduationCap /> Tutor
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto min-h-[44px]"
              onClick={() => setNoteOpen((n) => !n)}
            >
              <StickyNote /> Note
            </Button>
          </div>

          {tutorOpen && (
            <QuestionTutorPanel
              question={displayQuestion ?? question}
              onClose={() => setTutorOpen(false)}
            />
          )}

          {hintsUsed > 0 && !feedback && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Hints used this round: {hintsUsed}. Hints don't cost a heart.
            </p>
          )}

          {noteOpen && (
            <Textarea
              className="mt-3"
              placeholder="Write a personal note for this card…"
              value={deck.notes[question.id] ?? ""}
              onChange={(e) =>
                updateDeck(deck.id, { notes: { ...deck.notes, [question.id]: e.target.value } })
              }
            />
          )}

          {feedback && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {hearts > 0 ? (
                <Button className="min-h-[44px]" onClick={advance}>
                  {qi + 1 >= queue.length ? "Finish round" : "Next card"} <ArrowRight />
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  className="min-h-[44px]"
                  onClick={() => setPhase("failed")}
                >
                  <Heart /> Out of hearts
                </Button>
              )}
            </div>
          )}

          {!feedback && !revealed && !isChoice && !isTrueFalse && !isInteractive(question.type) && (
            <div className="mt-6 flex flex-wrap gap-2">
              <Button variant="secondary" className="min-h-[44px]" onClick={reveal}>
                Reveal answer
              </Button>
            </div>
          )}
        </article>
      </StageFrame>

      <p className="mt-4 hidden text-center font-mono text-[11px] tracking-wide text-muted-foreground sm:block">
        Space or Enter reveal · 1–4 answer · Enter next · H hint · E explain · T tutor
      </p>
    </div>,
  );
}

function HeartBar({ hearts }: { hearts: number }) {
  return (
    <div className="flex items-center gap-1" aria-label={`${hearts} of ${MAX_HEARTS} hearts left`}>
      {Array.from({ length: MAX_HEARTS }, (_, i) => (
        <Heart
          key={i}
          className={cn(
            "size-4",
            i < hearts ? "fill-destructive text-destructive" : "text-muted-foreground",
          )}
        />
      ))}
      <span className="ml-1 text-[11px] text-muted-foreground">
        {hearts}/{MAX_HEARTS}
      </span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="kpi-tile panel-quiet p-3 sm:p-5">
      <p className="font-display text-lg font-bold leading-tight tabular-nums tracking-tight">
        {value}
      </p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function RecapList({ answers, questions }: { answers: AnswerRecord[]; questions: Question[] }) {
  if (!answers.length) return null;
  const byId = new Map(questions.map((q) => [q.id, q]));
  return (
    <section className="panel mt-5 p-6 sm:p-7">
      <h2 className="font-display text-base font-semibold tracking-tight">This round, in order</h2>
      <ul className="mt-3 grid gap-2">
        {answers.map((a, i) => {
          const q = byId.get(a.questionId);
          return (
            <li
              key={`${a.questionId}-${i}`}
              className="flex items-start gap-2.5 rounded-2xl bg-surface-2/50 px-4 py-3 text-sm leading-6"
            >
              <span
                className={cn(
                  // Solid lightened fills: light text fails AA there
                  // (2.0:1 on success), so the glyph uses each fill's own
                  // *-foreground companion — white on the deep light-mode
                  // fills, near-black on the lightened dark-mode fills.
                  // The skipped dot keeps its grey fill with the page
                  // background as the glyph colour in both themes.
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[10px]",
                  a.skipped
                    ? "bg-muted-foreground text-background"
                    : a.correct
                      ? "bg-success text-success-foreground"
                      : "bg-destructive text-destructive-foreground",
                )}
              >
                {a.skipped ? "–" : a.correct ? "✓" : "✗"}
              </span>
              <span className="min-w-0">
                <span className="block break-words">
                  {q ? <MathText text={q.question} /> : a.questionId}
                </span>
                {!a.correct && q && (
                  <span className="mt-0.5 block text-xs text-success">
                    <MathText text={displayAnswer(q)} />
                  </span>
                )}
              </span>
              <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
