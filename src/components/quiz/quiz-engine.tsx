import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  Play,
  Timer,
  Zap,
  Flame,
  Target,
  SkipForward,
  ArrowRight,
  Settings2,
  Trash2,
  Check,
  X,
  Bookmark,
  Eye,
  GraduationCap,
  Heart,
  Lightbulb,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { QuizReport } from "@/components/quiz/quiz-report";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { QuestionRationales } from "@/components/questions/question-rationales";
import { QuestionTutorPanel } from "@/components/questions/question-tutor-panel";
import { MathKeypad, MathText } from "@/components/math/math-text";
import { useKnowly } from "@/store/knowly";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { useCoarsePointer } from "@/hooks/use-mobile";
import { checkAnswer, questionFeedbackExplanation, shuffleArray, TYPE_LABELS } from "@/lib/answers";
import { displayAnswer, displayResponse, isInteractive } from "@/lib/interactive";
import { shuffleQuestionChoices } from "@/lib/question-display";
import {
  xpForAnswer,
  comboMultiplier,
  overrideQuizAnswer,
  mergeRetryAnswers,
  bestComboOfAnswers,
  completeTimedOutAttempt,
  quizScorePercentage,
} from "@/lib/gamification";
import { gradeFromOutcome, isCardActive, type SrsCard, type SrsGrade } from "@/lib/srs";
import { questionTypes } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { createId } from "@/lib/id";
import { deckToolReturnDestination, quizSaveExitDestination } from "@/lib/deck-tool-navigation";
import { openImportPanel } from "@/lib/import-panel";
import {
  groupQuestionsBySubtopic,
  HEART_COST_XP,
  MAX_HEARTS,
  questionSubtopicKey,
  questionSubtopicTitle,
} from "@/lib/rounds";

import type {
  AnswerRecord,
  Deck,
  Difficulty,
  Question,
  QuestionType,
  QuizConfig,
  QuizResult,
  SavedQuizSession,
  QuizWidgets,
  Settings,
} from "@/lib/types";

type Phase = "setup" | "running" | "report";

/**
 * Duel attempt result, posted to the duel by the duel play route.
 * `hintsUsed` is the total across the whole attempt (the engine's
 * per-question hint counter resets on advance, so the run tracks its own
 * cumulative total — see `totalHintsRef` in QuizRun).
 */
export interface DuelAttemptResult {
  score: number;
  total: number;
  timeMs: number;
  hintsUsed: number;
  xpEarned: number;
  percentage: number;
}

/**
 * Duel mode for QuizEngine (Knowly 5.1 async duels). When present the
 * engine skips setup and runs the given questions — pre-selected in seeded
 * order by the duel play route, so both sides face the same set — with
 * shuffle, timers and round pauses forced off so the two attempts are
 * comparable. Quitting or saving-and-exiting abandons the attempt and
 * returns to the duel; finishing records the normal quiz session AND calls
 * `onDuelFinish` so the route can submit the result. Nothing else about
 * the engine changes: no `duel` prop, no duel behaviour.
 */
export interface DuelPlayConfig {
  duelId: string;
  deckId: string;
  questions: Question[];
  onDuelFinish: (result: DuelAttemptResult) => void;
}

/**
 * Mixed-mock mode: a seeded draw from the question bank, run through the
 * quiz engine exactly like a duel's fixed question list — no setup
 * screen, no shuffling, deferred feedback (exam-style), one minute per
 * question on the clock. The draw itself lives in `question-bank.ts`;
 * the engine only runs it, so the mock is reproducible from its seed
 * and its result lands in history/results like any other quiz.
 */
export interface MockPlayConfig {
  label: string;
  seed: string;
  questions: Question[];
  deckIds: string[];
}

type QuizFeedback = {
  question: Question;
  correct: boolean;
  skipped: boolean;
  given?: string;
};

/**
 * Drops self-marked (rubric) questions from a saved session being resumed
 * into this binary-scored engine, remapping pool, cursor and saved answers
 * together: filtering the pool alone would leave `currentIndex` pointing
 * past the end (saved [A, essay, B] at index 2 → pool [A, B], index 2) and
 * keep an essay's answer in the binary tally. The cursor lands on the
 * first eligible question at or after the saved position — which, when
 * only self-marked questions trailed the answered ones (saved [A, essay]
 * at index 1), is one past the last eligible question: that session is
 * complete (see `savedQuizSessionComplete`), not stranded. With no
 * exclusions the session is returned unchanged.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, exported for its regression test
export function remapSavedQuizSession(session: SavedQuizSession): SavedQuizSession {
  const pool = session.pool.filter((q) => !isSelfMarkedQuestionType(q.type));
  if (pool.length === session.pool.length) return session;
  const cursor = Number.isFinite(session.currentIndex)
    ? Math.min(Math.max(0, session.currentIndex), session.pool.length)
    : 0;
  return {
    ...session,
    pool,
    answers: session.answers.filter((a) => !isSelfMarkedQuestionType(a.type)),
    currentIndex: session.pool.slice(0, cursor).filter((q) => !isSelfMarkedQuestionType(q.type))
      .length,
  };
}

/**
 * A remapped saved session whose cursor sits past the last eligible
 * question: every question this engine can score was already answered
 * before saving (the rest were self-marked and dropped), so resuming
 * finishes the quiz with the saved tally instead of dead-ending on the
 * empty-pool message. An all-self-marked pool is not complete — there
 * is no binary tally to record.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, exported for its regression test
export function savedQuizSessionComplete(session: SavedQuizSession): boolean {
  return session.pool.length > 0 && session.currentIndex >= session.pool.length;
}

/**
 * Whether the total-time limit may finish the attempt. An empty pool —
 * a saved all-self-marked quiz remapped to nothing — has no binary
 * tally to record, so its timer must never finish it into an empty 0%
 * result that deletes the saved quiz (CodeRabbit PR #94 round 3).
 * Nonempty pools keep timeout completion.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, exported for its regression test
export function totalTimeoutMayFinish(poolLength: number): boolean {
  return poolLength > 0;
}

export function QuizEngine({
  exam = false,
  initialDeckId,
  lockedDeckId,
  initialBookmarkedOnly,
  duel,
  mock,
}: {
  exam?: boolean;
  initialDeckId?: string;
  lockedDeckId?: string;
  /** Start with the starred-only filter on (Bookmarks deep link). */
  initialBookmarkedOnly?: boolean;
  duel?: DuelPlayConfig;
  mock?: MockPlayConfig;
} = {}) {
  const {
    state,
    setState,
    updateDeck,
    updateSettings,
    recordSession,
    amendQuizSession,
    reviewQuestion,
    amendReviewQuestion,
    restoreSrsCard,
    clearSrsLapse,
    saveQuizSession,
    deleteSavedQuizSession,
    spendXp,
  } = useKnowly();
  const navigate = useNavigate();
  const returnHome = () => {
    if (duel) {
      void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
      return;
    }
    if (mock) {
      void navigate({ to: "/question-bank" });
      return;
    }
    // Any locked deck returns to its deck page — a library copy from a
    // share link (`shared-<token>`) is just a deck in the library, so
    // there is no prefix check here. A general quiz returns home.
    const dest = deckToolReturnDestination(lockedDeckId);
    if (dest.to === "/decks/$deckId") {
      void navigate({ to: "/decks/$deckId", params: { deckId: dest.deckId } });
      return;
    }
    void navigate({ to: "/dashboard" });
  };
  const visibleSavedSessions = lockedDeckId
    ? state.savedQuizSessions.filter((session) => session.deckIds.includes(lockedDeckId))
    : state.savedQuizSessions;
  const [phase, setPhase] = useState<Phase>(duel || mock ? "running" : "setup");
  const [config, setConfig] = useState<QuizConfig>(() => {
    const base: QuizConfig = exam
      ? {
          ...state.settings.defaultQuizConfig,
          deckIds: initialDeckId ? [initialDeckId] : [],
          types: [...questionTypes] as QuestionType[],
          difficulties: ["easy", "medium", "hard"],
          shuffle: true,
          perQuestionSeconds: null,
          totalMinutes: 20,
          unlimited: false,
          questionCount: 30,
          passingScore: 60,
          xpEnabled: true,
          instantFeedback: false,
          feedbackOnNextQuestion: false,
          bookmarkedOnly: false,
          roundPauses: false,
          questionsPerRound: 10,
          pauseAutoAdvanceSeconds: null,
          pauseAfterSubtopic: false,
        }
      : {
          ...state.settings.defaultQuizConfig,
          ...(initialDeckId ? { deckIds: [initialDeckId] } : {}),
          ...(initialBookmarkedOnly ? { bookmarkedOnly: true } : {}),
        };
    // Duel mode: fixed deck, fixed seeded question list, no shuffling,
    // timers or pauses — both sides play the same attempt shape.
    // Mock mode: same idea, but the fixed list is a seeded bank draw and
    // the clock runs at one minute per question (min 10) for exam feel.
    return duel
      ? {
          ...base,
          deckIds: [duel.deckId],
          shuffle: false,
          questionCount: duel.questions.length,
          unlimited: false,
          instantFeedback: false,
          feedbackOnNextQuestion: false,
          perQuestionSeconds: null,
          totalMinutes: null,
          roundPauses: false,
          pauseAfterSubtopic: false,
        }
      : mock
        ? {
            ...base,
            deckIds: mock.deckIds,
            shuffle: false,
            questionCount: mock.questions.length,
            unlimited: false,
            instantFeedback: false,
            feedbackOnNextQuestion: false,
            perQuestionSeconds: null,
            totalMinutes: Math.max(10, mock.questions.length),
            roundPauses: false,
            pauseAfterSubtopic: false,
          }
        : base;
  });

  // Self-marked (rubric) types never enter this binary-scored engine,
  // whatever pool a duel/mock/resume hands it (CodeRabbit PR #94, A4).
  const binaryPool = (questions: Question[]) =>
    questions.filter((q) => !isSelfMarkedQuestionType(q.type));
  const [pool, setPool] = useState<Question[]>(() =>
    binaryPool(duel?.questions ?? mock?.questions ?? []),
  );
  const [result, setResult] = useState<QuizResult | null>(null);
  const [resumeSession, setResumeSession] = useState<SavedQuizSession | null>(null);
  // Feature 125 — retry-incorrect context: the original result the retry
  // run folds back into, and the "again" grade each retried question
  // already carries from its original miss. Cleared when the retry run
  // finishes (or when a fresh quiz starts).
  const retryOriginalRef = useRef<QuizResult | null>(null);
  const [retryGrades, setRetryGrades] = useState<Map<string, SrsGrade> | undefined>(undefined);
  // What onFinish recorded for the result currently on screen, so an
  // "I was actually right" override can amend the stored session by the
  // exact delta instead of re-recording the whole quiz (which would
  // double-count answers, XP and time). Updated after every override.
  const recordedRef = useRef<{
    resultId: string;
    correct: number;
    xpEarned: number;
    percentage: number;
  } | null>(null);
  // Each card's SRS entry as it was before the quiz graded it, keyed by
  // deck + question (#39). The override restores this snapshot and grades
  // the corrected outcome from it, instead of stacking a second grade on
  // top of the "again" the miss earned. Absent means the snapshot was
  // never captured (a resumed session predates this mount).
  const preAnswerSrsRef = useRef(new Map<string, SrsCard | undefined>());
  const handlePreAnswerCard = useCallback(
    (deckId: string, questionId: string, card: SrsCard | undefined) => {
      preAnswerSrsRef.current.set(`${deckId}:${questionId}`, card);
    },
    [],
  );

  const decks = state.decks;
  const widgets = state.settings.quizWidgets;
  const deckSubjects = useMemo(
    () => new Map(decks.map((deck) => [deck.id, deck.subject])),
    [decks],
  );

  const availableQuestions = useMemo(() => {
    const selected = config.deckIds.length
      ? decks.filter((d) => config.deckIds.includes(d.id))
      : decks;
    return selected.flatMap((d) =>
      d.questions
        .filter((q) => isCardActive(d, q.id))
        .filter((q) => config.types.includes(q.type) && !isSelfMarkedQuestionType(q.type))
        .filter((q) => config.difficulties.includes(q.difficulty))
        .filter((q) => !config.bookmarkedOnly || d.bookmarks.includes(q.id))
        .map((q) => ({ ...q, deckId: d.id })),
    );
  }, [config.bookmarkedOnly, config.deckIds, config.difficulties, config.types, decks]);

  const start = (questions?: Question[]) => {
    const base = binaryPool(questions ?? availableQuestions);
    const ordered = config.pauseAfterSubtopic
      ? groupQuestionsBySubtopic(base, deckSubjects, config.shuffle)
      : config.shuffle
        ? shuffleArray(base)
        : base;
    setResumeSession(null);
    setPool(config.unlimited ? ordered : ordered.slice(0, config.questionCount));
    setPhase("running");
  };

  const resume = (session: SavedQuizSession) => {
    // Pool, cursor and saved answers are remapped together so dropping
    // self-marked questions cannot strand the cursor out of range.
    const remapped = remapSavedQuizSession(session);
    setConfig(remapped.config);
    setResumeSession(remapped);
    setPool(remapped.pool);
    setPhase("running");
  };

  if (!decks.length && !state.savedQuizSessions.length) {
    return (
      <div className="empty-state mx-auto max-w-xl p-12!">
        <p className="font-medium">No decks yet</p>
        <p className="mt-1 text-sm text-muted-foreground">Import a deck to start quizzing.</p>
        <Button className="mt-5" onClick={() => openImportPanel()}>
          Bring in a deck
        </Button>
      </div>
    );
  }

  if (phase === "report" && result) {
    return (
      <QuizReport
        result={result}
        questions={pool}
        exam={exam}
        onOverride={(index) => {
          // Persist the override: recompute the result from the corrected
          // answers, then amend the stored session by the exact delta so
          // the report, history/journal, saved result, XP, totals and
          // mastered card all agree. Re-running recordSession would
          // double-count the whole quiz, so it is deliberately not used.
          const corrected = overrideQuizAnswer(
            result,
            index,
            config.xpEnabled && state.settings.xpEnabled,
          );
          if (!corrected) return;
          const prev = recordedRef.current;
          setResult(corrected);
          if (!prev || prev.resultId !== result.id) return;
          const answer = corrected.answers[index];
          // Amend the original grade instead of stacking a second one
          // (#39): the card was graded "again" when it was first answered
          // wrong, so restore its pre-answer schedule and grade the
          // corrected outcome from there — one rep, no phantom lapse.
          // Without a snapshot (resumed session), at least clear the lapse
          // the overridden miss added before grading on top.
          // The override happens after the fact, so no hint was involved
          // in the correction itself; the question type still decides
          // whether a fast answer may count as "easy" (#28).
          const grade = gradeFromOutcome("correct", answer.timeMs, { type: answer.type });
          if (grade && answer.deckId) {
            const snapshotKey = `${answer.deckId}:${answer.questionId}`;
            if (preAnswerSrsRef.current.has(snapshotKey)) {
              restoreSrsCard(
                answer.deckId,
                answer.questionId,
                preAnswerSrsRef.current.get(snapshotKey),
              );
            } else {
              clearSrsLapse(answer.deckId, answer.questionId);
            }
            reviewQuestion(answer.deckId, answer.questionId, grade);
          }
          const correctDelta = corrected.score - prev.correct;
          const xpDelta = corrected.xpEarned - prev.xpEarned;
          const answered = result.answers.filter((a) => !a.skipped).length;
          setState((s) => {
            // The history summary for this session: the most recent quiz
            // entry with the same duration, answered count and decks.
            // durationMs is millisecond-precise, so a false match would
            // need an identical quiz finished in the same millisecond.
            const historyIndex = s.history.findIndex(
              (h) =>
                h.mode === "quiz" &&
                h.durationMs === result.durationMs &&
                h.answered === answered &&
                h.deckTitles.join(" · ") === result.deckTitles.join(" · "),
            );
            const conceptStats = { ...s.progress.conceptStats };
            if (answer.concept) {
              const cs = conceptStats[answer.concept] ?? { correct: 0, total: 0 };
              conceptStats[answer.concept] = { correct: cs.correct + 1, total: cs.total };
            }
            return {
              ...s,
              progress: {
                ...s.progress,
                xp: s.progress.xp + xpDelta,
                lifetimeXp: s.progress.lifetimeXp + xpDelta,
                totalCorrect: s.progress.totalCorrect + correctDelta,
                totalIncorrect: s.progress.totalIncorrect - correctDelta,
                perfectQuizzes:
                  s.progress.perfectQuizzes +
                  (corrected.percentage === 100 && prev.percentage < 100 ? 1 : 0),
                bestAccuracy: Math.max(s.progress.bestAccuracy, corrected.percentage),
                bestCombo: Math.max(s.progress.bestCombo, bestComboOfAnswers(corrected.answers)),
                conceptStats,
              },
              decks: s.decks.map((d) =>
                d.id === answer.deckId && !d.masteredIds.includes(answer.questionId)
                  ? { ...d, masteredIds: [...d.masteredIds, answer.questionId] }
                  : d,
              ),
              history:
                historyIndex === -1
                  ? s.history
                  : s.history.map((h, i) =>
                      i === historyIndex
                        ? {
                            ...h,
                            correct: corrected.score,
                            xpEarned: corrected.xpEarned,
                            percentage: corrected.percentage,
                          }
                        : h,
                    ),
              results: s.results.map((r) => (r.id === result.id ? corrected : r)),
            };
          });
          recordedRef.current = {
            resultId: result.id,
            correct: corrected.score,
            xpEarned: corrected.xpEarned,
            percentage: corrected.percentage,
          };
        }}
        onRetry={() => {
          // Duel mode: no in-engine retry — the attempt is already recorded
          // (or the submit failed and the duel stays playable from its page).
          if (duel) {
            void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
            return;
          }
          // Mock mode: no in-engine retry either — re-run the same seeded
          // draw from the question bank (same seed = same questions).
          if (mock) {
            void navigate({ to: "/question-bank" });
            return;
          }
          retryOriginalRef.current = null;
          setRetryGrades(undefined);
          setResult(null);
          start();
        }}
        onRetryIncorrect={() => {
          // Duel mode: no in-engine retry — see onRetry above.
          if (duel) {
            void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
            return;
          }
          const wrongIds = result.answers.filter((a) => !a.correct).map((a) => a.questionId);
          const questions = decks
            .filter((deck) => !lockedDeckId || deck.id === lockedDeckId)
            .flatMap((d) => d.questions.map((q) => ({ ...q, deckId: d.id })))
            .filter((q) => wrongIds.includes(q.id));
          if (!questions.length) return;
          // Feature 125: remember the original result and the "again" each
          // missed question already carries, so the retry run can amend the
          // original grade and session record instead of stacking a second
          // grade and a second session on top of the miss.
          retryOriginalRef.current = result;
          setRetryGrades(new Map(wrongIds.map((id) => [id, "again" as SrsGrade])));
          setResult(null);
          start(questions);
        }}
        onHome={returnHome}
        onBackToSetup={() => {
          if (duel) {
            void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
            return;
          }
          if (mock) {
            void navigate({ to: "/question-bank" });
            return;
          }
          setResult(null);
          setPhase("setup");
        }}
      />
    );
  }

  if (phase === "running") {
    return (
      <QuizRun
        pool={pool}
        decks={decks}
        updateDeck={updateDeck}
        reviewQuestion={reviewQuestion}
        onPreAnswerCard={handlePreAnswerCard}
        amendReviewQuestion={amendReviewQuestion}
        retryGrades={retryGrades}
        config={config}
        initialSession={resumeSession}
        widgets={widgets}
        settings={state.settings}
        xpBalance={state.progress.xp}
        spendXp={spendXp}
        exam={exam}
        mathMode={(() => {
          const selected = config.deckIds.length
            ? decks.filter((d) => config.deckIds.includes(d.id))
            : decks;
          const poolIds = new Set(pool.map((q) => (q as { deckId?: string }).deckId));
          return selected.some(
            (d) => (d.isSTEM || d.needsEquations) && (!poolIds.size || poolIds.has(d.id)),
          );
        })()}
        onQuit={() => {
          // Duel mode: quitting abandons the attempt and returns to the duel.
          if (duel) {
            void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
            return;
          }
          // Mock mode: quitting abandons the attempt and returns to the bank.
          if (mock) {
            void navigate({ to: "/question-bank" });
            return;
          }
          setPhase("setup");
        }}
        onSaveAndExit={(session) => {
          // Duel mode: no saved mid-duel sessions — abandon and return.
          if (duel) {
            void navigate({ to: "/duels/$duelId", params: { duelId: duel.duelId } });
            return;
          }
          const deckIds = Array.from(
            new Set(
              session.pool
                .map((q) => (q as Question & { deckId?: string }).deckId)
                .filter((id): id is string => Boolean(id)),
            ),
          );
          const deckTitles = decks.filter((d) => deckIds.includes(d.id)).map((d) => d.title);
          saveQuizSession({
            ...session,
            id: resumeSession?.id ?? createId(),
            savedAt: Date.now(),
            deckIds,
            deckTitles,
          });
          setResumeSession(null);
          if (mock) {
            navigate({ to: "/question-bank" });
          } else {
            // Any locked deck returns to its deck page — no prefix check.
            const dest = quizSaveExitDestination(lockedDeckId);
            if (dest.to === "/decks/$deckId") {
              navigate({ to: "/decks/$deckId", params: { deckId: dest.deckId } });
            } else {
              navigate({ to: "/decks" });
            }
          }
        }}
        onFinish={(answers, durationMs, bestCombo, xpEarned, hintsUsed = 0) => {
          // Feature 125 — a retry-incorrect run folds back into the
          // original result instead of recording a second session: merge
          // the retried answers, amend the stored session by the exact
          // delta, and show the corrected full result. When nothing
          // changed correctness, the original result stands as-is.
          const retryOriginal = retryOriginalRef.current;
          if (retryOriginal) {
            retryOriginalRef.current = null;
            setRetryGrades(undefined);
            const corrected = mergeRetryAnswers(
              retryOriginal,
              answers,
              config.xpEnabled && state.settings.xpEnabled,
            );
            const shown = corrected ?? retryOriginal;
            if (corrected) amendQuizSession(retryOriginal.id, corrected);
            recordedRef.current = {
              resultId: shown.id,
              correct: shown.score,
              xpEarned: shown.xpEarned,
              percentage: shown.percentage,
            };
            setResumeSession(null);
            setResult(shown);
            setPhase("report");
            return;
          }
          const answered = answers.filter((a) => !a.skipped).length;
          const correct = answers.filter((a) => a.correct).length;
          // Phase 11: skips are blanks — the score divides by every
          // question asked, matching timeout blanks, course quizzes and
          // Proper Exams. (Accuracy among answered stays a live stat.)
          const percentage = quizScorePercentage(correct, answers.length);
          const deckIds = Array.from(new Set(answers.map((a) => a.deckId)));
          const deckTitles = decks.filter((d) => deckIds.includes(d.id)).map((d) => d.title);
          const conceptStats: Record<string, { correct: number; total: number }> = {};
          answers.forEach((a) => {
            if (!a.concept || a.skipped) return;
            const prev = conceptStats[a.concept] ?? { correct: 0, total: 0 };
            conceptStats[a.concept] = {
              correct: prev.correct + (a.correct ? 1 : 0),
              total: prev.total + 1,
            };
          });
          const quizResult: QuizResult = {
            id: createId(),
            createdAt: Date.now(),
            deckIds,
            deckTitles,
            config,
            answers,
            durationMs,
            xpEarned: config.xpEnabled && state.settings.xpEnabled ? xpEarned : 0,
            score: correct,
            total: answers.length,
            percentage,
            passed: percentage >= config.passingScore,
          };
          recordSession({
            mode: "quiz",
            deckIds,
            deckTitles,
            answered,
            correct,
            skipped: answers.filter((a) => a.skipped).length,
            durationMs,
            xpEarned: quizResult.xpEarned,
            bestCombo,
            masteredIds: answers
              .filter((a) => a.correct)
              .reduce<Record<string, string[]>>((acc, a) => {
                acc[a.deckId] = [...(acc[a.deckId] ?? []), a.questionId];
                return acc;
              }, {}),
            conceptStats,
            result: quizResult,
          });
          recordedRef.current = {
            resultId: quizResult.id,
            correct,
            xpEarned: quizResult.xpEarned,
            percentage,
          };
          if (resumeSession) deleteSavedQuizSession(resumeSession.id);
          setResumeSession(null);
          setResult(quizResult);
          setPhase("report");
          // Duel mode: hand the attempt to the duel play route, which
          // submits it via submitDuelResult and navigates to the duel.
          if (duel) {
            duel.onDuelFinish({
              score: correct,
              total: answers.length,
              timeMs: durationMs,
              hintsUsed,
              xpEarned: quizResult.xpEarned,
              percentage,
            });
          }
        }}
      />
    );
  }

  const toggle = <K extends keyof QuizConfig>(key: K, value: QuizConfig[K]) =>
    setConfig((c) => ({ ...c, [key]: value }));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={exam ? "Exam Simulator" : "Practice Quiz"}
        description={
          exam
            ? `${availableQuestions.length} question${availableQuestions.length === 1 ? "" : "s"} across your decks. One clock, no feedback until the end, then a graded report.`
            : `${availableQuestions.length} question${availableQuestions.length === 1 ? "" : "s"} match your current filters.`
        }
        action={
          <>
            <Button
              size="lg"
              className="min-h-[44px]"
              disabled={!availableQuestions.length}
              onClick={() => start()}
            >
              <Play /> {exam ? "Start exam" : "Start quiz"}
            </Button>
            <PopoutButton />
          </>
        }
      />

      {!exam && visibleSavedSessions.length > 0 && (
        <section className="panel mb-6 space-y-3 p-6 sm:p-7">
          <h2 className="font-display text-base font-semibold tracking-tight">Saved quizzes</h2>
          {visibleSavedSessions.map((session) => (
            <div
              key={session.id}
              className="panel-quiet flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div>
                <p className="text-sm font-medium">
                  {session.deckTitles.join(" · ") || "Mixed decks"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {session.answers.length} of {session.pool.length} questions · Saved{" "}
                  {new Date(session.savedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => resume(session)}>
                  <Play /> Resume
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete saved quiz"
                  onClick={() => deleteSavedQuizSession(session.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="panel space-y-6 p-6 sm:p-7">
          <h2 className="font-display text-base font-semibold tracking-tight">Decks</h2>
          {lockedDeckId ? (
            <p className="panel-quiet px-4 py-3 text-sm leading-6">
              This session is limited to{" "}
              <span className="font-semibold">
                {decks.find((deck) => deck.id === lockedDeckId)?.title ?? "this deck"}
              </span>
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                aria-pressed={!config.deckIds.length}
                onClick={() => toggle("deckIds", [])}
                className={cn(
                  "press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium transition-paper hover:border-primary/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  !config.deckIds.length &&
                    "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet",
                )}
              >
                All decks (mixed)
              </button>
              {decks.map((d) => (
                <button
                  key={d.id}
                  aria-pressed={config.deckIds.includes(d.id)}
                  onClick={() =>
                    toggle(
                      "deckIds",
                      config.deckIds.includes(d.id)
                        ? config.deckIds.filter((x) => x !== d.id)
                        : [...config.deckIds, d.id],
                    )
                  }
                  className={cn(
                    "press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium transition-paper hover:border-primary/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                    config.deckIds.includes(d.id) &&
                      "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet",
                  )}
                >
                  {d.title}
                </button>
              ))}
            </div>
          )}

          <div>
            <h2 className="mb-3 font-display text-base font-semibold tracking-tight">
              Question types
            </h2>
            <div className="flex flex-wrap gap-2">
              {questionTypes
                .filter((t) => !isSelfMarkedQuestionType(t as QuestionType))
                .map((t) => (
                  <button
                    key={t}
                    aria-pressed={config.types.includes(t)}
                    onClick={() =>
                      toggle(
                        "types",
                        config.types.includes(t)
                          ? config.types.filter((x) => x !== t)
                          : [...config.types, t as QuestionType],
                      )
                    }
                    className={cn(
                      "press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium transition-paper hover:border-primary/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      config.types.includes(t) &&
                        "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet",
                    )}
                  >
                    {TYPE_LABELS[t]}
                  </button>
                ))}
            </div>
          </div>

          <div>
            <h2 className="mb-3 font-display text-base font-semibold tracking-tight">Difficulty</h2>
            <div className="flex flex-wrap gap-2">
              {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  aria-pressed={config.difficulties.includes(d)}
                  onClick={() =>
                    toggle(
                      "difficulties",
                      config.difficulties.includes(d)
                        ? config.difficulties.filter((x) => x !== d)
                        : [...config.difficulties, d],
                    )
                  }
                  className={cn(
                    "press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium capitalize transition-paper hover:border-primary/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                    config.difficulties.includes(d) &&
                      "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet",
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="panel space-y-6 p-6 sm:p-7">
          <h2 className="flex items-center gap-2.5 font-display text-base font-semibold tracking-tight">
            <Settings2 className="size-4 text-primary" /> Session rules
          </h2>

          <div className="space-y-2">
            <Label>Question count</Label>
            <Input
              disabled={config.unlimited}
              type="number"
              min={1}
              max={1000}
              value={config.questionCount}
              onChange={(e) => {
                const val = e.target.value ? Math.max(1, parseInt(e.target.value, 10)) : 1;
                toggle("questionCount", val);
              }}
            />
          </div>

          {[
            { key: "unlimited", label: "Unlimited mode", hint: "Use every matching question" },
            { key: "shuffle", label: "Shuffle questions", hint: "Randomize order" },
            {
              key: "instantFeedback",
              label: "Instant feedback",
              hint: "Pause briefly to reveal each answer",
            },
            {
              key: "feedbackOnNextQuestion",
              label: "Feedback on next question",
              hint: "Advance immediately; show the result while answering the next question",
            },
            {
              key: "bookmarkedOnly",
              label: "Bookmarked only",
              hint: "Quiz just the questions you starred",
            },
            { key: "xpEnabled", label: "Award XP", hint: "Earn XP and combos" },
          ]
            .filter(
              (row) =>
                !exam || (row.key !== "instantFeedback" && row.key !== "feedbackOnNextQuestion"),
            )
            .map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm">{row.label}</Label>
                  <p className="text-[11px] text-muted-foreground">{row.hint}</p>
                </div>
                <Switch
                  aria-label={row.label}
                  checked={config[row.key as keyof QuizConfig] as boolean}
                  onCheckedChange={(v) => {
                    if (v && row.key === "instantFeedback") {
                      setConfig((current) => ({
                        ...current,
                        instantFeedback: true,
                        feedbackOnNextQuestion: false,
                      }));
                    } else if (v && row.key === "feedbackOnNextQuestion") {
                      setConfig((current) => ({
                        ...current,
                        instantFeedback: false,
                        feedbackOnNextQuestion: true,
                      }));
                    } else {
                      toggle(row.key as keyof QuizConfig, v as never);
                    }
                  }}
                />
              </div>
            ))}

          <div className="grid grid-cols-2 gap-3">
            {!exam && (
              <div className="space-y-1.5">
                <Label className="text-xs">Seconds per question</Label>
                <Input
                  type="number"
                  min={0}
                  placeholder="off"
                  value={config.perQuestionSeconds ?? ""}
                  onChange={(e) =>
                    toggle("perQuestionSeconds", e.target.value ? Number(e.target.value) : null)
                  }
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Total minutes</Label>
              <Input
                type="number"
                min={0}
                placeholder="off"
                value={config.totalMinutes ?? ""}
                onChange={(e) =>
                  toggle("totalMinutes", e.target.value ? Number(e.target.value) : null)
                }
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <Label>Passing score</Label>
              <Badge variant="secondary">{config.passingScore}%</Badge>
            </div>
            <Slider
              aria-label="Passing score"
              value={[config.passingScore]}
              min={40}
              max={100}
              step={5}
              onValueChange={([v]) => toggle("passingScore", v)}
            />
          </div>

          {!exam && (
            <div className="panel-quiet space-y-4 p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm">Round pauses</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Take a break every N questions
                  </p>
                </div>
                <Switch
                  aria-label="Round pauses"
                  checked={config.roundPauses}
                  onCheckedChange={(v) => toggle("roundPauses", v)}
                />
              </div>

              {config.roundPauses && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Questions per round</Label>
                    <Input
                      type="number"
                      min={2}
                      max={100}
                      value={config.questionsPerRound}
                      onChange={(e) => {
                        const val = e.target.value ? Math.max(2, parseInt(e.target.value, 10)) : 10;
                        toggle("questionsPerRound", val);
                      }}
                    />
                  </div>
                </div>
              )}

              {(config.roundPauses || config.pauseAfterSubtopic) && (
                <div className="space-y-1.5 border-t border-border pt-3">
                  <Label className="text-xs">
                    Auto-advance after (seconds, leave empty for manual)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    placeholder="off"
                    value={config.pauseAutoAdvanceSeconds ?? ""}
                    onChange={(e) =>
                      toggle(
                        "pauseAutoAdvanceSeconds",
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
                <div>
                  <Label className="text-sm">Pause after each subtopic</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Finish each concept or tag before pausing. Shuffle stays within each group.
                  </p>
                </div>
                <Switch
                  aria-label="Pause after each subtopic"
                  checked={config.pauseAfterSubtopic}
                  onCheckedChange={(value) => toggle("pauseAfterSubtopic", value)}
                />
              </div>
            </div>
          )}

          {!exam && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => updateSettings({ defaultQuizConfig: config })}
            >
              Save as my default
            </Button>
          )}
        </section>

        <section className="panel p-6 sm:p-7 lg:col-span-2">
          <h2 className="font-display text-base font-semibold tracking-tight">
            Visible widgets during the quiz
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(widgets).map(([key, value]) => (
              <button
                key={key}
                aria-pressed={value}
                onClick={() => updateSettings({ quizWidgets: { ...widgets, [key]: !value } })}
                className={cn(
                  "press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium capitalize transition-paper hover:border-primary/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  value &&
                    "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet",
                )}
              >
                {key.replace(/([A-Z])/g, " $1")}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function QuizFeedbackPanel({
  feedback,
  previousQuestion = false,
  showExplanation = true,
}: {
  feedback: QuizFeedback;
  previousQuestion?: boolean;
  showExplanation?: boolean;
}) {
  const status = feedback.correct ? "Correct" : feedback.skipped ? "Skipped" : "Not quite";
  const explanation = questionFeedbackExplanation(
    feedback.question,
    feedback.given,
    feedback.correct,
  );
  const explanationLabel = feedback.skipped
    ? "Answer explanation"
    : feedback.question.type === "multiple-select"
      ? feedback.correct
        ? "Why these options are correct"
        : "Why this selection is incorrect"
      : feedback.question.type === "multiple-choice" || feedback.question.type === "true-false"
        ? feedback.correct
          ? "Why this option is correct"
          : "Why this option is incorrect"
        : feedback.correct
          ? "Why this answer is correct"
          : "Common misconception";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        previousQuestion ? "mb-6 anim-fade-up" : "mt-6",
        "overflow-hidden rounded-2xl border shadow-sheet",
        feedback.correct
          ? "border-success/30 bg-success/5"
          : "border-destructive/30 bg-destructive/5",
      )}
    >
      <div className="flex gap-3.5 p-5 sm:gap-4 sm:p-6">
        <div
          className={cn(
            "icon-tile size-10 shrink-0",
            feedback.correct ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
          )}
        >
          {feedback.correct ? (
            <Check aria-hidden="true" className="size-4" />
          ) : feedback.skipped ? (
            <SkipForward aria-hidden="true" className="size-4" />
          ) : (
            <X aria-hidden="true" className="size-4" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {previousQuestion && (
              <span className="text-xs font-semibold text-muted-foreground">Previous question</span>
            )}
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                feedback.correct
                  ? "bg-success/10 text-success"
                  : "bg-destructive/10 text-destructive",
              )}
            >
              {status}
            </span>
          </div>

          {previousQuestion && (
            <p className="mt-1.5 break-words text-sm font-medium leading-relaxed">
              <MathText text={feedback.question.question} />
            </p>
          )}

          {!feedback.correct && (
            <div
              className={cn(
                "flex flex-wrap gap-x-4 gap-y-1 text-xs",
                previousQuestion ? "mt-2" : "mt-1",
              )}
            >
              <p>
                Correct answer:{" "}
                <span className="font-semibold text-foreground">
                  <MathText text={displayAnswer(feedback.question)} />
                </span>
              </p>
              {!feedback.skipped && feedback.given && (
                <p className="text-muted-foreground">
                  Your answer:{" "}
                  <MathText
                    text={displayResponse(
                      feedback.question.type,
                      feedback.given,
                      feedback.question,
                    )}
                  />
                </p>
              )}
            </div>
          )}

          {showExplanation && explanation && (
            <div className="mt-3 border-t border-border/70 pt-3">
              <p className="eyebrow">{explanationLabel}</p>
              <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                <MathText text={explanation} />
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function QuizRun({
  pool,
  decks,
  updateDeck,
  reviewQuestion,
  onPreAnswerCard,
  amendReviewQuestion,
  retryGrades,
  config,
  initialSession,
  widgets,
  settings,
  xpBalance,
  spendXp,
  exam = false,
  mathMode = false,
  onFinish,
  onQuit,
  onSaveAndExit,
}: {
  pool: Question[];
  decks: Deck[];
  updateDeck: (id: string, patch: Partial<Deck>) => void;
  /** grade one question's spaced-repetition card (same as study does) */
  reviewQuestion: (deckId: string, questionId: string, grade: SrsGrade) => void;
  /** snapshot a card's SRS entry before it is graded, so an "I was
      actually right" override can amend the grade instead of stacking a
      second one on top (#39) */
  onPreAnswerCard?: (deckId: string, questionId: string, card: SrsCard | undefined) => void;
  /**
   * Feature 125 — retry-incorrect runs amend instead of stacking: when a
   * question is in `retryGrades`, a non-"again" grade amends the "again"
   * from the original miss (via `amendReviewQuestion`) instead of adding a
   * second rep on top of it. A second miss still grades "again" normally.
   */
  amendReviewQuestion?: (
    deckId: string,
    questionId: string,
    previousGrade: SrsGrade,
    grade: SrsGrade,
  ) => void;
  retryGrades?: Map<string, SrsGrade>;
  config: QuizConfig;
  initialSession: SavedQuizSession | null;
  widgets: QuizWidgets;
  settings: Settings;
  xpBalance: number;
  spendXp: (amount: number) => boolean;
  /** exam mode: no hints, exam-styled quit prompt */
  exam?: boolean;
  /** the quiz covers a math/science deck: show the symbol keypad */
  mathMode?: boolean;
  onFinish: (
    answers: AnswerRecord[],
    durationMs: number,
    bestCombo: number,
    xpEarned: number,
    /** Total hints used across the whole attempt (duel scoring tie-break). */
    hintsUsed?: number,
  ) => void;
  onQuit: () => void;
  onSaveAndExit: (
    session: Omit<SavedQuizSession, "id" | "savedAt" | "deckIds" | "deckTitles">,
  ) => void;
}) {
  const [index, setIndex] = useState(initialSession?.currentIndex ?? 0);
  const [answers, setAnswers] = useState<AnswerRecord[]>(initialSession?.answers ?? []);
  const [input, setInput] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<QuizFeedback | null>(null);
  const [thinkFirst, setThinkFirst] = useState(true);
  const [optionsShown, setOptionsShown] = useState(false);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [showHintText, setShowHintText] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  // Cumulative hints across the whole attempt. The `hintsUsed` state above
  // resets on every advance (it is per-question), so duel scoring — which
  // tie-breaks on total hints — needs its own counter.
  const totalHintsRef = useRef(0);
  const [previousFeedback, setPreviousFeedback] = useState<QuizFeedback | null>(() => {
    if (!initialSession?.config.feedbackOnNextQuestion || initialSession.currentIndex < 1) {
      return null;
    }
    const previousAnswer = initialSession.answers[initialSession.answers.length - 1];
    const previousQuestion = initialSession.pool[initialSession.currentIndex - 1];
    if (!previousAnswer || !previousQuestion) return null;
    return {
      question: previousQuestion,
      correct: previousAnswer.correct,
      skipped: previousAnswer.skipped,
      given: previousAnswer.given,
    };
  });
  const [combo, setCombo] = useState(initialSession?.combo ?? 0);
  const [bestCombo, setBestCombo] = useState(initialSession?.bestCombo ?? 0);
  const [xp, setXp] = useState(initialSession?.xp ?? 0);
  const initialHearts = Math.max(
    0,
    Math.min(MAX_HEARTS, Math.floor(initialSession?.hearts ?? MAX_HEARTS)),
  );
  const [hearts, setHearts] = useState(initialHearts);
  const [outOfHearts, setOutOfHearts] = useState(initialHearts === 0);
  const [elapsed, setElapsed] = useState(initialSession?.totalElapsedMs ?? 0);
  const [questionElapsed, setQuestionElapsed] = useState(0);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [pauseScreenVisible, setPauseScreenVisible] = useState(false);
  const [pauseCountdown, setPauseCountdown] = useState<number | null>(null);
  const [completedSubtopic, setCompletedSubtopic] = useState<string | null>(null);
  const deckSubjects = useMemo(
    () => new Map(decks.map((deck) => [deck.id, deck.subject])),
    [decks],
  );
  const coarsePointer = useCoarsePointer();
  const started = useRef(Date.now() - (initialSession?.totalElapsedMs ?? 0));
  const questionStart = useRef(Date.now());
  const advanceTimer = useRef<number | null>(null);
  // Leaving during instant feedback must not record the session after
  // navigation: cancel the pending advance on unmount.
  useEffect(
    () => () => {
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    },
    [],
  );
  const answerInput = useRef<HTMLInputElement>(null);
  const committedIndex = useRef<number | null>(null);
  // Always-current decks for the commit closure below, which is recreated
  // only when its deps change — the pre-answer snapshot must come from the
  // deck state at answer time, not a stale render (#39).
  const decksRef = useRef(decks);
  decksRef.current = decks;

  const question = pool[index];
  // One shuffled display copy per question per attempt: multiple-choice
  // options render from this, and multiple-select gets the same order via
  // InteractiveQuestion. Keyed on the question object and index — the pool
  // entry is stable while a question is on screen, so hints, timers and
  // feedback re-renders do not reshuffle; advancing (or resuming at a new
  // index) reshuffles. Grading stays by option text (checkAnswer in
  // commit), so the display copy grades identically.
  const displayQuestion = useMemo(
    () => (question ? shuffleQuestionChoices(question) : question),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question, index],
  );
  const questionDeckId = (question as (Question & { deckId?: string }) | undefined)?.deckId;
  const questionDeck = decks.find((deck) => deck.id === questionDeckId);
  const bookmarked =
    question && questionDeck ? questionDeck.bookmarks.includes(question.id) : false;
  const total = pool.length;
  const multiplier = settings.timerMultiplier || 1;
  const perQuestionSeconds = config.perQuestionSeconds
    ? Math.round(config.perQuestionSeconds * multiplier)
    : null;
  const totalMinutes = config.totalMinutes ? config.totalMinutes * multiplier : null;

  const showHint = useCallback(() => {
    if (!question || exam || !settings.showHints) return;
    setShowHintText(true);
    // 50/50 works on option TEXT against the display copy, so an
    // eliminated option stays eliminated in the order on screen.
    if (displayQuestion?.type !== "multiple-choice" || !displayQuestion?.options) return;
    const remainingWrong = displayQuestion.options.filter(
      (option) => option !== displayQuestion.answer && !eliminated.includes(option),
    );
    if (remainingWrong.length <= 1) return;
    const eliminatedOption = remainingWrong[Math.floor(Math.random() * remainingWrong.length)];
    setEliminated((current) => [...current, eliminatedOption]);
    setHintsUsed((current) => current + 1);
    // Same event as the per-question counter above, but cumulative across
    // the whole attempt — duel scoring tie-breaks on total hints used.
    totalHintsRef.current += 1;
  }, [displayQuestion, eliminated, exam, question, settings.showHints]);

  const toggleBookmark = useCallback(() => {
    if (!question || !questionDeck) return;
    updateDeck(questionDeck.id, {
      bookmarks: bookmarked
        ? questionDeck.bookmarks.filter((id) => id !== question.id)
        : [...questionDeck.bookmarks, question.id],
    });
  }, [bookmarked, question, questionDeck, updateDeck]);

  const commit = useCallback(
    (given: string | null, skipped: boolean, selfGradedCorrect?: boolean) => {
      if (!question || committedIndex.current === index) return;
      committedIndex.current = index;
      // Flashcards are self-graded ("Got it / Missed it") and never routed
      // through checkAnswer, which must never auto-pass them.
      // Self-marked rubric types are excluded from every pool above;
      // if one still arrives (a stale saved session), it is recorded
      // ungraded — no heart, no SRS lapse, no XP — never as a wrong
      // answer checkAnswer was guaranteed to produce.
      const ungraded = isSelfMarkedQuestionType(question.type);
      const effectiveSkipped = skipped || ungraded;
      const correct =
        !effectiveSkipped &&
        (question.type === "flashcard"
          ? selfGradedCorrect === true
          : given !== null && checkAnswer(question, given));
      const nextHearts = !exam && !correct && !ungraded ? Math.max(0, hearts - 1) : hearts;
      const record: AnswerRecord = {
        questionId: question.id,
        deckId: (question as Question & { deckId?: string }).deckId ?? "",
        type: question.type,
        difficulty: question.difficulty,
        concept: question.concept,
        correct,
        skipped: effectiveSkipped,
        timeMs: Date.now() - questionStart.current,
        given: given ?? undefined,
      };
      // Grade the answer into SRS, as study does, so a due card answered in
      // a quiz/exam stops being due. Skips leave the card untouched.
      // Speed only counts as "easy" for recall types without a hint (#28).
      const grade = gradeFromOutcome(
        effectiveSkipped ? "skip" : correct ? "correct" : "incorrect",
        record.timeMs,
        { type: question.type, hintUsed: eliminated.length > 0 || showHintText },
      );
      if (grade && record.deckId) {
        // Snapshot the card before grading, so an "I was actually right"
        // override can restore it and grade the corrected outcome from
        // there instead of stacking a second grade (#39).
        onPreAnswerCard?.(
          record.deckId,
          question.id,
          decksRef.current.find((d) => d.id === record.deckId)?.srs?.[question.id],
        );
        // Feature 125: in a retry-incorrect run, a correct answer amends
        // the "again" from the original miss instead of stacking a second
        // grade on top of it — the lapse clears and no extra rep is added.
        const previousGrade = retryGrades?.get(question.id);
        if (previousGrade && grade !== "again" && amendReviewQuestion) {
          amendReviewQuestion(record.deckId, question.id, previousGrade, grade);
        } else {
          reviewQuestion(record.deckId, question.id, grade);
        }
      }
      const gained = config.xpEnabled ? xpForAnswer(record, combo) : 0;
      const nextCombo = ungraded ? combo : correct ? combo + 1 : 0;
      const nextAnswers = [...answers, record];
      const questionFeedback: QuizFeedback = {
        question,
        correct,
        skipped: effectiveSkipped,
        given: given ?? undefined,
      };
      setAnswers(nextAnswers);
      setCombo(nextCombo);
      setBestCombo((b) => Math.max(b, nextCombo));
      setXp((x) => x + gained);
      if (!exam && !correct && !ungraded) setHearts(nextHearts);

      const advance = () => {
        if (config.feedbackOnNextQuestion) setPreviousFeedback(questionFeedback);
        if (!exam && nextHearts === 0 && index + 1 < total) {
          setFeedback(questionFeedback);
          setOutOfHearts(true);
          setIndex((current) => current + 1);
          return;
        }
        setFeedback(null);
        setInput("");
        setSelected(null);
        setOptionsShown(false);
        setEliminated([]);
        setShowHintText(false);
        setHintsUsed(0);
        setTutorOpen(false);
        setNoteOpen(false);
        setExplainOpen(false);
        questionStart.current = Date.now();
        setQuestionElapsed(0);

        // Check if we should show a round pause
        const nextQuestion = pool[index + 1];
        const subtopicFinished =
          config.pauseAfterSubtopic &&
          nextQuestion !== undefined &&
          questionSubtopicKey(question, deckSubjects) !==
            questionSubtopicKey(nextQuestion, deckSubjects);
        const roundFinished =
          config.roundPauses && nextAnswers.length % config.questionsPerRound === 0;
        if ((subtopicFinished || roundFinished) && nextAnswers.length < total) {
          setCompletedSubtopic(
            subtopicFinished ? questionSubtopicTitle(question, deckSubjects) : null,
          );
          setPauseScreenVisible(true);
          if (config.pauseAutoAdvanceSeconds !== null && config.pauseAutoAdvanceSeconds > 0) {
            setPauseCountdown(config.pauseAutoAdvanceSeconds);
          }
          return;
        }

        if (index + 1 >= total) {
          onFinish(
            nextAnswers,
            Date.now() - started.current,
            Math.max(bestCombo, nextCombo),
            xp + gained,
            totalHintsRef.current,
          );
        } else {
          setIndex((i) => i + 1);
        }
      };

      if (config.feedbackOnNextQuestion) {
        advance();
      } else if (config.instantFeedback && !effectiveSkipped) {
        setFeedback(questionFeedback);
        if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
        advanceTimer.current = window.setTimeout(advance, 1400);
      } else {
        advance();
      }
    },
    [
      answers,
      bestCombo,
      combo,
      config.feedbackOnNextQuestion,
      config.instantFeedback,
      config.pauseAutoAdvanceSeconds,
      config.pauseAfterSubtopic,
      config.questionsPerRound,
      config.roundPauses,
      deckSubjects,
      config.xpEnabled,
      eliminated,
      exam,
      hearts,
      index,
      onFinish,
      onPreAnswerCard,
      pool,
      question,
      reviewQuestion,
      showHintText,
      total,
      xp,
    ],
  );

  // timers
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsed(Date.now() - started.current);
      setQuestionElapsed(Date.now() - questionStart.current);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  // Pause auto-advance countdown
  useEffect(() => {
    if (!pauseCountdown || pauseCountdown <= 0) return;
    const timer = window.setTimeout(() => {
      setPauseCountdown((c) => (c ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [pauseCountdown]);

  // Auto-advance pause when countdown reaches 0
  useEffect(() => {
    if (pauseCountdown === 0) {
      setPauseScreenVisible(false);
      setPauseCountdown(null);
      setCompletedSubtopic(null);
      setIndex((i) => i + 1);
    }
  }, [pauseCountdown]);

  // Focus the answer box as soon as a question that has one appears, and again
  // after instant feedback re-enables it. Touch devices are skipped so the
  // on-screen keyboard doesn't pop up over every card.
  useEffect(() => {
    if (coarsePointer || feedback) return;
    const el = answerInput.current;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
  }, [coarsePointer, feedback, index]);

  useEffect(() => {
    committedIndex.current = null;
  }, [index]);

  useEffect(() => {
    if (!perQuestionSeconds || feedback || outOfHearts) return;
    if (questionElapsed / 1000 >= perQuestionSeconds) commit(null, true);
  }, [commit, perQuestionSeconds, feedback, outOfHearts, questionElapsed]);

  // Resumed a session whose eligible questions were all answered before
  // saving (only self-marked ones trailed them and dropped out on
  // remap): finish with the saved tally rather than showing the
  // empty-pool message for a quiz that is already done.
  const resumedComplete = initialSession ? savedQuizSessionComplete(initialSession) : false;
  const resumedFinishRef = useRef(false);
  useEffect(() => {
    if (!resumedComplete || !initialSession || resumedFinishRef.current) return;
    resumedFinishRef.current = true;
    onFinish(
      initialSession.answers,
      initialSession.totalElapsedMs,
      initialSession.bestCombo,
      initialSession.xp,
      0,
    );
  }, [initialSession, onFinish, resumedComplete]);

  useEffect(() => {
    // A completed resume already finished above; do not record it twice.
    // An empty remapped pool is never finished by the timer either.
    if (!totalMinutes || resumedComplete || !totalTimeoutMayFinish(pool.length)) return;
    if (elapsed / 60000 >= totalMinutes) {
      // Timeout completes the attempt over the whole pool: the unanswered
      // remainder counts as incorrect, so a 2-of-30-answered timeout
      // scores 2/30 instead of 100%. (The course quiz autoFinish does
      // the same for its remaining questions.)
      onFinish(
        completeTimedOutAttempt(pool, answers),
        Date.now() - started.current,
        bestCombo,
        xp,
        totalHintsRef.current,
      );
    }
  }, [answers, bestCombo, totalMinutes, elapsed, onFinish, pool, resumedComplete, xp]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (exam || feedback || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.closest("button, a, [role='button']")
      ) {
        return;
      }

      switch (event.key.toLowerCase()) {
        case "h":
          showHint();
          break;
        case "e":
          setExplainOpen((open) => !open);
          break;
        case "t":
          setTutorOpen((open) => !open);
          break;
        case "b":
          toggleBookmark();
          break;
        case " ":
          if (
            thinkFirst &&
            !optionsShown &&
            (question?.type === "multiple-choice" || question?.type === "true-false")
          ) {
            event.preventDefault();
            setOptionsShown(true);
          }
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exam, feedback, optionsShown, question, showHint, thinkFirst, toggleBookmark]);

  const saveAndExit = (currentIndex = index) => {
    onSaveAndExit({
      pool,
      config,
      answers,
      currentIndex,
      hearts,
      totalElapsedMs: Date.now() - started.current,
      combo,
      bestCombo,
      xp,
    });
  };

  const purchaseHeart = () => {
    if (exam || hearts >= MAX_HEARTS || !spendXp(HEART_COST_XP)) return;
    setHearts((current) => Math.min(MAX_HEARTS, current + 1));
    if (outOfHearts) {
      setOutOfHearts(false);
      setFeedback(null);
      setInput("");
      setSelected(null);
      setOptionsShown(false);
      setEliminated([]);
      setShowHintText(false);
      setHintsUsed(0);
      setTutorOpen(false);
      setNoteOpen(false);
      setExplainOpen(false);
      questionStart.current = Date.now();
      setQuestionElapsed(0);
    }
  };

  if (!question) {
    // A completed resume finishes via the effect above; this only covers
    // the paint before it fires. An empty pool from a saved session means
    // every saved question was self-marked — say so, not "filters".
    if (resumedComplete) {
      return (
        <div className="empty-state mx-auto max-w-xl p-12!">
          <p>All done — finishing your quiz…</p>
        </div>
      );
    }
    return (
      <div className="empty-state mx-auto max-w-xl p-12!">
        <p>
          {initialSession
            ? "This saved quiz only had self-marked questions (short response, essay or practical task), which are marked against their rubric in a proper exam — there is nothing for this quiz to score."
            : "No questions matched your filters."}
        </p>
        <Button className="mt-4" onClick={onQuit}>
          Back to setup
        </Button>
      </div>
    );
  }

  if (outOfHearts) {
    const correctCount = answers.filter((answer) => answer.correct).length;
    return (
      <div className="mx-auto max-w-xl">
        <div className="panel anim-fade-up space-y-5 p-8 text-center sm:p-10">
          <span className="icon-tile mx-auto size-14 rounded-full! bg-destructive/10 text-destructive">
            <Heart className="size-6 fill-current" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Out of hearts</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              You got {correctCount} right. Buy a heart to continue, or save your progress and come
              back later.
            </p>
          </div>
          {feedback ? (
            <QuizFeedbackPanel feedback={feedback} showExplanation={settings.showExplanations} />
          ) : previousFeedback ? (
            <QuizFeedbackPanel
              feedback={previousFeedback}
              showExplanation={settings.showExplanations}
            />
          ) : null}
          <Button
            className="w-full"
            onClick={purchaseHeart}
            disabled={xpBalance < HEART_COST_XP || hearts >= MAX_HEARTS}
          >
            <Heart className="size-4" /> Buy a heart · {HEART_COST_XP} XP
          </Button>
          <p className="text-xs text-muted-foreground">
            Your balance: {xpBalance} XP. Hearts are restored to {MAX_HEARTS} at the start of a new
            quiz.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => saveAndExit()}>
              Save & Exit
            </Button>
            <Button variant="ghost" onClick={onQuit}>
              End quiz
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Show round pause screen
  if (pauseScreenVisible) {
    const answered = answers.filter((a) => !a.skipped).length;
    const correctCount = answers.filter((a) => a.correct).length;
    const accuracy = answered ? Math.round((correctCount / answered) * 100) : 0;

    return (
      <div className="mx-auto max-w-3xl">
        <div className="panel anim-fade-up grid place-items-center gap-7 p-6 text-center sm:p-12">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight">
              {completedSubtopic ? "Subtopic complete" : "Round complete"}
            </h2>
            {completedSubtopic && (
              <p className="mt-1 font-medium text-primary">{completedSubtopic}</p>
            )}
            <p className="mt-2 text-muted-foreground">
              You've completed {answers.length} questions
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-4 w-full">
            <div className="panel-quiet p-3 sm:p-5">
              <p className="text-xs font-semibold text-muted-foreground">Correct</p>
              <p className="mt-2 font-display text-2xl font-bold tracking-tight text-success">
                {correctCount}
              </p>
            </div>
            <div className="panel-quiet p-3 sm:p-5">
              <p className="text-xs font-semibold text-muted-foreground">Accuracy</p>
              <p className="mt-2 font-display text-2xl font-bold tracking-tight text-primary">
                {accuracy}%
              </p>
            </div>
            <div className="panel-quiet p-3 sm:p-5">
              <p className="text-xs font-semibold text-muted-foreground">Remaining</p>
              <p className="mt-2 font-display text-2xl font-bold tracking-tight">
                {total - answers.length}
              </p>
            </div>
          </div>

          <div className="w-full space-y-3">
            <Button
              className="w-full"
              onClick={() => {
                setPauseScreenVisible(false);
                setPauseCountdown(null);
                setCompletedSubtopic(null);
                setIndex((i) => i + 1);
              }}
            >
              Continue Quiz
              {pauseCountdown ? ` (${pauseCountdown}s)` : ""}
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setPauseCountdown(null);
                saveAndExit(index + 1);
              }}
            >
              Save & Exit
            </Button>
          </div>

          {config.pauseAutoAdvanceSeconds && pauseCountdown ? (
            <p className="text-xs text-muted-foreground">
              Auto-advancing in {pauseCountdown} second{pauseCountdown === 1 ? "" : "s"}...
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const isChoice = question.type === "multiple-choice";
  const isTrueFalse = question.type === "true-false";
  const showOptions = exam || !thinkFirst || optionsShown || !!feedback;
  const answered = answers.filter((a) => !a.skipped).length;
  const correctCount = answers.filter((a) => a.correct).length;
  const accuracy = answered ? Math.round((correctCount / answered) * 100) : 0;

  const stats = [
    widgets.questionNumber && { icon: Target, label: "Question", value: `${index + 1}/${total}` },
    widgets.timer && {
      icon: Timer,
      label: perQuestionSeconds ? "Question timer" : "Elapsed",
      value: perQuestionSeconds
        ? `${Math.max(0, perQuestionSeconds - Math.floor(questionElapsed / 1000))}s`
        : `${Math.floor(elapsed / 60000)}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, "0")}`,
    },
    widgets.accuracy && { icon: Target, label: "Accuracy", value: `${accuracy}%` },
    widgets.score && { icon: Target, label: "Score", value: `${correctCount}` },
    widgets.xp && { icon: Zap, label: "XP", value: `+${xp}` },
    widgets.combo && {
      icon: Flame,
      label: "Combo",
      value: `${combo}x (${comboMultiplier(combo)}×)`,
    },
    widgets.remaining && { icon: ArrowRight, label: "Remaining", value: `${total - index - 1}` },
  ].filter(Boolean) as { icon: React.ElementType; label: string; value: string }[];

  return (
    <div className="mx-auto max-w-3xl">
      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 px-3 py-2 sm:px-4">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (settings.confirmBeforeExit && answers.length > 0) {
                setConfirmQuit(true);
                return;
              }
              onQuit();
            }}
          >
            Quit quiz
          </Button>
          <Button variant="outline" size="sm" disabled={!!feedback} onClick={() => saveAndExit()}>
            Save & Exit
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 text-[11px]">
          {!exam && (
            <div
              className="flex items-center gap-2"
              role="group"
              aria-label={`${hearts} of ${MAX_HEARTS} hearts remaining`}
            >
              <span className="flex items-center gap-0.5" aria-hidden="true">
                {Array.from({ length: MAX_HEARTS }, (_, heartIndex) => (
                  <Heart
                    key={heartIndex}
                    className={cn(
                      "size-4",
                      heartIndex < hearts
                        ? "fill-destructive text-destructive"
                        : "text-muted-foreground/30",
                    )}
                  />
                ))}
              </span>
              {hearts < MAX_HEARTS && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={purchaseHeart}
                  disabled={!!feedback || xpBalance < HEART_COST_XP}
                  title={`Buy one heart for ${HEART_COST_XP} XP; you have ${xpBalance} XP`}
                >
                  <Heart className="size-3.5" /> {HEART_COST_XP} XP
                </Button>
              )}
            </div>
          )}
          {widgets.difficulty && (
            <Badge variant="outline" className="capitalize">
              {question.difficulty}
            </Badge>
          )}
          {widgets.concept && question.concept && (
            <Badge variant="secondary">
              <MathText text={question.concept} />
            </Badge>
          )}
        </div>
      </div>

      {widgets.progress && settings.showProgressBars && (
        <div
          className="mx-1 mb-5 h-1.5 overflow-hidden rounded-full bg-surface-hover"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={index}
          aria-label="Quiz progress"
        >
          <div
            className="h-full rounded-full bg-primary transition-paper"
            style={{ width: `${(index / total) * 100}%` }}
          />
        </div>
      )}

      {stats.length > 0 && (
        <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="panel-quiet px-4 py-3">
              <p className="kpi-label">{s.label}</p>
              <p className="mt-1 font-display text-base font-bold tabular-nums tracking-tight">
                {s.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <article className="panel anim-fade-up p-4 sm:p-10">
        {previousFeedback && config.feedbackOnNextQuestion && (
          <QuizFeedbackPanel
            feedback={previousFeedback}
            previousQuestion
            showExplanation={settings.showExplanations}
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-[11px]">
            {TYPE_LABELS[question.type]}
          </Badge>
          {!exam && (isChoice || isTrueFalse) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px]"
              aria-pressed={thinkFirst}
              onClick={() => {
                setThinkFirst((current) => !current);
                setOptionsShown(false);
              }}
            >
              <Eye /> Think first {thinkFirst ? "on" : "off"}
            </Button>
          )}
          {questionDeck && !exam && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="press ml-auto size-11 rounded-full transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark question"}
              aria-pressed={bookmarked}
              onClick={toggleBookmark}
            >
              <Bookmark className={cn("size-4", bookmarked && "fill-primary text-primary")} />
            </Button>
          )}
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

        {!exam && thinkFirst && !showOptions && (isChoice || isTrueFalse) && (
          <div className="empty-state mt-6 p-6!">
            <p className="text-sm text-muted-foreground">
              Think of your answer first, then reveal the choices.
            </p>
            <Button
              type="button"
              className="mt-4 min-h-[44px]"
              onClick={() => setOptionsShown(true)}
            >
              Show options
            </Button>
          </div>
        )}

        {isChoice && displayQuestion?.options && showOptions && (
          <ul className="mt-7 grid gap-2.5">
            {displayQuestion.options.map((o, optionIndex) => (
              <li key={`${o}-${optionIndex}`}>
                <button
                  disabled={!!feedback || eliminated.includes(o)}
                  onClick={() => {
                    setSelected(o);
                    commit(o, false);
                  }}
                  className={cn(
                    "answer-card press flex min-h-[52px] w-full items-center gap-3 break-words bg-surface px-4 py-3.5 text-left text-[15px] leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:hover:translate-y-0",
                    selected === o && "is-selected bg-primary/10 font-medium",
                    eliminated.includes(o) && "opacity-40 line-through",
                    feedback &&
                      o === displayQuestion.answer &&
                      "is-correct bg-success/10 font-medium text-success",
                    feedback &&
                      selected === o &&
                      o !== displayQuestion.answer &&
                      "is-wrong bg-destructive/10 font-medium text-destructive",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-7 shrink-0 place-items-center rounded-md border-[1.5px] border-current font-mono text-xs font-bold"
                  >
                    {String.fromCharCode(65 + optionIndex)}
                  </span>
                  <MathText text={o} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {isTrueFalse && showOptions && (
          <div className="mt-6 grid grid-cols-2 gap-3">
            {["true", "false"].map((o) => (
              <button
                key={o}
                disabled={!!feedback}
                onClick={() => {
                  setSelected(o);
                  commit(o, false);
                }}
                className={cn(
                  "answer-card press min-h-[52px] bg-surface px-4 py-4 font-display text-base font-bold capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  feedback &&
                    o === question.answer.toLowerCase() &&
                    "is-correct bg-success/10 font-medium text-success",
                  feedback &&
                    selected === o &&
                    o !== question.answer.toLowerCase() &&
                    "is-wrong bg-destructive/10 font-medium text-destructive",
                )}
              >
                {o}
              </button>
            ))}
          </div>
        )}

        {["fill-blank", "short-answer"].includes(question.type) && (
          <div className="mt-6 space-y-3">
            <Input
              aria-label="Your answer"
              ref={answerInput}
              enterKeyHint="go"
              value={input}
              disabled={!!feedback}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && input.trim()) commit(input, false);
              }}
              placeholder="Type your answer and press Enter…"
            />
            {mathMode && !feedback && <MathKeypad target={answerInput} onValue={setInput} />}
            <Button
              className="min-h-[44px]"
              disabled={!input.trim() || !!feedback}
              onClick={() => commit(input, false)}
            >
              Submit answer
            </Button>
          </div>
        )}

        {question.type === "flashcard" && (
          <div className="mt-6 space-y-3">
            <div className="panel-quiet p-5">
              <p className="text-xs font-semibold text-muted-foreground">Answer</p>
              <p className="mt-2 text-sm leading-6">
                <MathText text={displayAnswer(question)} />
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="min-h-[44px]"
                disabled={!!feedback}
                onClick={() => commit(null, false, false)}
              >
                <X className="size-4" /> Missed it
              </Button>
              <Button
                className="min-h-[44px]"
                disabled={!!feedback}
                onClick={() => commit(null, false, true)}
              >
                <Check className="size-4" /> Got it
              </Button>
            </div>
          </div>
        )}

        {isInteractive(question.type) && (
          <div className="space-y-3">
            <InteractiveQuestion
              question={displayQuestion ?? question}
              value={input}
              onChange={setInput}
              disabled={!!feedback}
              revealed={!!feedback}
            />
            <Button
              className="min-h-[44px]"
              disabled={!!feedback || !isInteractiveComplete(displayQuestion ?? question, input)}
              onClick={() => commit(input, false)}
            >
              Submit answer
            </Button>
          </div>
        )}

        {!exam && (
          <>
            <div className="mt-6 flex flex-wrap gap-2 border-t border-border/60 pt-4">
              {settings.showHints && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  disabled={!!feedback || (!question.hint && !displayQuestion?.options?.length)}
                  onClick={showHint}
                >
                  <Lightbulb /> Hint
                  {eliminated.length > 0 && (
                    <span className="text-[10px] text-muted-foreground">−1 option</span>
                  )}
                </Button>
              )}
              {isChoice ||
              question.type === "multiple-select" ||
              isTrueFalse ||
              question.explanation ||
              question.incorrectExplanation ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => setExplainOpen((open) => !open)}
                  aria-expanded={explainOpen}
                >
                  <BookOpen /> {explainOpen ? "Hide explanation" : "Explain"}
                </Button>
              ) : null}
              <Button
                type="button"
                variant={question.tutor ? "secondary" : "outline"}
                size="sm"
                className="min-h-[44px]"
                onClick={() => setTutorOpen((open) => !open)}
                aria-expanded={tutorOpen}
              >
                <GraduationCap /> Tutor
              </Button>
              {questionDeck && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto min-h-[44px]"
                  onClick={() => setNoteOpen((open) => !open)}
                  aria-expanded={noteOpen}
                >
                  <StickyNote /> Note
                </Button>
              )}
            </div>

            {hintsUsed > 0 && !feedback && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {hintsUsed} hint{hintsUsed === 1 ? "" : "s"} used on this question.
              </p>
            )}

            {explainOpen && (
              <div className="panel-quiet mt-4 p-5">
                <QuestionRationales question={displayQuestion ?? question} />
                {!question.explanation &&
                  !question.incorrectExplanation &&
                  !question.tutor?.whyCorrect &&
                  !question.tutor?.whyWrong?.length && (
                    <p className="text-sm text-muted-foreground">
                      No explanation is saved for this question yet.
                    </p>
                  )}
              </div>
            )}

            {tutorOpen && (
              <QuestionTutorPanel
                question={displayQuestion ?? question}
                onClose={() => setTutorOpen(false)}
              />
            )}

            {noteOpen && questionDeck && (
              <Textarea
                className="mt-3"
                placeholder="Write a personal note for this question…"
                value={questionDeck.notes?.[question.id] ?? ""}
                onChange={(event) =>
                  updateDeck(questionDeck.id, {
                    notes: { ...(questionDeck.notes ?? {}), [question.id]: event.target.value },
                  })
                }
              />
            )}
          </>
        )}

        {feedback && (
          <QuizFeedbackPanel feedback={feedback} showExplanation={settings.showExplanations} />
        )}

        <div className="mt-8 flex gap-2">
          <Button
            variant="outline"
            className="min-h-[44px]"
            disabled={!!feedback}
            onClick={() => commit(null, true)}
          >
            <SkipForward /> Skip
          </Button>
        </div>
      </article>

      {!exam && (
        <p className="mt-4 hidden text-center font-mono text-[11px] tracking-wide text-muted-foreground sm:block">
          Space show choices · H hint · E explain · T tutor · B bookmark
        </p>
      )}

      <ConfirmDialog
        open={confirmQuit}
        onOpenChange={setConfirmQuit}
        title="Quit this quiz?"
        description="Your progress in this session will be lost."
        confirmLabel="Quit quiz"
        cancelLabel="Keep going"
        destructive
        onConfirm={onQuit}
      />
    </div>
  );
}
