import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, FileQuestion, RotateCcw, Trophy, X } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { MathText } from "@/components/math/math-text";
import { checkAnswer, shuffleArray, TYPE_LABELS } from "@/lib/answers";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleInteractiveDisplay } from "@/lib/question-display";
import { allCourseQuestions, allLessons, validAssessmentAnswers } from "@/lib/courses";
import { xpForAnswer } from "@/lib/gamification";
import { gradeFromOutcome } from "@/lib/srs";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import { createId } from "@/lib/id";
import { useKnowly } from "@/store/knowly";
import type { CourseAssessmentResult, Question } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/courses/$courseId/quiz")({
  validateSearch: (search: Record<string, unknown>): { assessment?: string } => ({
    assessment: typeof search.assessment === "string" ? search.assessment : undefined,
  }),
  head: () => ({ meta: [{ title: "Course Quiz — Checkpoints & Final Exam | Knowly" }] }),
  component: CourseQuizRoute,
});

/**
 * Resolve a frozen shuffled pool-position order against the live pool,
 * so same-ID content corrections replace the displayed/graded object
 * without disturbing the order. Positions (not IDs) are tracked
 * because two pool questions can share an ID: resolving by ID through
 * a Map dropped the first of them and repeated the last. Positions
 * that no longer point inside the pool drop out.
 */
export function orderQuestionsByPositions(
  pool: readonly Question[],
  positions: readonly number[],
): Question[] {
  return positions
    .filter((position) => Number.isInteger(position) && position >= 0 && position < pool.length)
    .map((position) => pool[position]);
}

// Keyed by course + assessment: switching either on the same route
// starts a fresh attempt instead of carrying index/answers/result over.
function CourseQuizRoute() {
  const { courseId } = Route.useParams();
  const { assessment } = Route.useSearch();
  return <CourseQuizPage key={`${courseId}:${assessment ?? "practice"}`} />;
}

function CourseQuizPage() {
  const { courseId } = Route.useParams();
  const { assessment } = Route.useSearch();
  const {
    state,
    recordCourseAssessment,
    recordCourseQuestion,
    recordCourseQuestionStats,
    recordSession,
  } = useKnowly();
  const course = state.courses.find((item) => item.id === courseId);
  const assessmentList = useMemo(
    () =>
      course
        ? [
            ...course.modules.flatMap((module) =>
              module.quiz ? [{ ...module.quiz, moduleTitle: module.title }] : [],
            ),
            ...(course.finalExam ? [{ ...course.finalExam, moduleTitle: "Final exam" }] : []),
          ]
        : [],
    [course],
  );
  const selected = assessment ? assessmentList.find((item) => item.id === assessment) : undefined;
  // An unknown ?assessment= must not silently become full-course practice:
  // the learner would sit (and record) a different assessment than linked.
  const unknownAssessment = Boolean(assessment && course && !selected);
  // Bumped on "Try again" so a retaken assessment reshuffles question and
  // option order even though the pool is the same.
  const [attempt, setAttempt] = useState(0);
  const pool = useMemo(() => {
    if (!course || unknownAssessment) return [];
    const raw = selected ? selected.questions : allCourseQuestions(course);
    // Self-marked types (short-response/essay/practical-task) never enter
    // this binary-scored quiz: checkAnswer would auto-fail an essay and
    // similarity-grade a short response, moving score, SRS and XP on a
    // rubric item. They belong in a proper exam, where self-marking exists
    // (quiz-engine treatment, CodeRabbit PR #94).
    return raw.filter((q) => !isSelfMarkedQuestionType(q.type));
  }, [course, selected, unknownAssessment]);
  const poolSignature = JSON.stringify(pool.map((q) => q.id));
  // Question order shuffles per attempt (answers shuffled everywhere);
  // the shuffled pool-position order is frozen by pool signature +
  // attempt so a store re-render mid-attempt cannot reshuffle under
  // the cursor, while the question objects themselves stay live: a
  // same-ID correction arriving via Reload must display and grade the
  // corrected version, not the object captured at shuffle time.
  // Positions, not IDs, so questions sharing an ID each keep their
  // own slot instead of one dropping out and the other repeating.
  const shuffledPositions = useMemo(
    () => shuffleArray(pool.map((_, position) => position)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [poolSignature, attempt],
  );
  const questions = useMemo(
    () => orderQuestionsByPositions(pool, shuffledPositions),
    [pool, shuffledPositions],
  );

  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [answers, setAnswers] = useState<{ question: Question; given: string; correct: boolean }[]>(
    [],
  );
  const [result, setResult] = useState<CourseAssessmentResult | null>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const autoFinishRef = useRef<() => void>(() => {});
  // Synchronous finish guard: timer expiry racing the last submit (or a
  // double-click) recorded the assessment, XP and stats twice.
  const finishGuardRef = useRef(false);
  // Pool membership changed mid-attempt (another tab edited the
  // course and Reload replaced library state without remounting):
  // the signature change reshuffles the whole pool, so the retained
  // index/value/answers would grade one question's answer against
  // another. Invalidate the in-progress attempt instead. Adjusted
  // during render (React's prop-change pattern) so no paint — and
  // no submit — can observe the reshuffled pool with stale state.
  // A finished attempt keeps its recorded result untouched.
  const [seenPoolSignature, setSeenPoolSignature] = useState(poolSignature);
  if (seenPoolSignature !== poolSignature) {
    setSeenPoolSignature(poolSignature);
    if (!result && (answers.length > 0 || index > 0 || value !== "")) {
      setIndex(0);
      setValue("");
      setAnswers([]);
      setStartedAt(Date.now());
    }
  }
  const timeLimitSeconds = selected?.timeLimitMinutes
    ? Math.max(1, Math.round(selected.timeLimitMinutes * 60))
    : null;
  // The current question may be absent (empty filtered pool, or the pool
  // shrank under the cursor on reload) — every hook must still run in the
  // same order, so this memo lives above the conditional returns below.
  const current = questions[index] as Question | undefined;
  // One shuffled display copy per question per attempt: multiple-choice
  // options render from this, and multiple-select gets the same order via
  // InteractiveQuestion. Grading is by option text (checkAnswer in
  // submit), so the display copy grades identically.
  // `current` (not just its ID) is a dependency so a same-ID content
  // correction refreshes the displayed options too; the object only
  // changes identity when the pool itself is replaced.
  const displayQuestion = useMemo(
    () => (current ? shuffleInteractiveDisplay(current) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, index, attempt],
  );

  useEffect(() => {
    if (!questions.length || !timeLimitSeconds || result) {
      setTimeLeft(null);
      return;
    }
    const deadline = startedAt + timeLimitSeconds * 1000;
    let finished = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(left);
      if (left <= 0 && !finished) {
        finished = true;
        autoFinishRef.current();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [courseId, questions.length, timeLimitSeconds, result, selected?.id, startedAt]);

  useEffect(() => {
    setIndex(0);
    setValue("");
    setAnswers([]);
    setResult(null);
    setStartedAt(Date.now());
  }, [selected?.id, courseId]);

  if (!course) {
    return (
      <AppPage>
        <div className="panel anim-fade-up mx-auto max-w-lg p-8 text-center sm:p-10">
          <FileQuestion className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Course not found</h1>
          <Button asChild className="mt-5">
            <Link to="/courses">Back to courses</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  if (!questions.length) {
    return (
      <AppPage>
        <PageHeader
          title={selected?.title || "Course quiz"}
          description={
            unknownAssessment
              ? "That assessment link doesn't match any assessment in this course — it may have been removed. Head back and pick one from the course page."
              : "No auto-graded questions are available in this assessment yet. Self-marked questions (short response, essay, practical task) are marked in a proper exam instead."
          }
          action={
            <>
              <Button asChild variant="outline">
                <Link to="/courses/$courseId" params={{ courseId: course.id }}>
                  <ArrowLeft className="size-4" /> Back to course
                </Link>
              </Button>
              <PopoutButton />
            </>
          }
        />
        <div className="empty-state p-10! text-sm">
          {unknownAssessment
            ? "No questions were started or recorded for the unknown assessment."
            : "Add checkpoint questions or import an assessment to start practising."}
        </div>
      </AppPage>
    );
  }

  const total = questions.length;
  const interactive = current ? isInteractive(current.type) : false;
  const canSubmit = !current
    ? false
    : interactive
      ? isInteractiveComplete(current, value)
      : ["flashcard"].includes(current.type)
        ? true
        : value.trim().length > 0;

  const finishAssessment = (
    submittedAnswers: { question: Question; given: string; correct: boolean }[],
    timedOut = false,
  ) => {
    if (finishGuardRef.current) return;
    finishGuardRef.current = true;
    // Tally only answers to questions still in the current pool: a
    // same-id pool shrink mid-attempt (e.g. a cloud-sync state
    // replacement) must not record score > total / percentage > 100.
    const finalAnswers = validAssessmentAnswers(submittedAnswers, questions);
    const score = finalAnswers.filter((answer) => answer.correct).length;
    const percentage = Math.round((score / total) * 100);
    const passingScore = selected?.passingScore ?? 80;
    const final: CourseAssessmentResult = {
      id: createId(),
      assessmentId: selected?.id ?? "course-practice",
      createdAt: Date.now(),
      score,
      total,
      percentage,
      passed: percentage >= passingScore,
      durationMs: Date.now() - startedAt,
    };
    setAnswers(finalAnswers);
    setResult(final);
    recordCourseAssessment(course.id, final);
    // Feature 127 — unified course grading: a course quiz feeds the same
    // per-question record as a checkpoint, so weak topics, lesson stats and
    // XP all move together. Lesson questions go through
    // `recordCourseQuestion` (lesson SRS + question stats); module-quiz and
    // final-exam questions belong to no lesson, so they record course-level
    // question stats instead. XP is per answer (like the quiz engine), not
    // the old flat `score * 5` — a hard question pays more than an easy one.
    const lessonByQuestion = new Map<string, string>();
    for (const { lesson } of allLessons(course)) {
      for (const question of lesson.questions) lessonByQuestion.set(question.id, lesson.id);
    }
    const conceptStats: Record<string, { correct: number; total: number }> = {};
    let combo = 0;
    let bestCombo = 0;
    let xpEarned = 0;
    for (const answer of finalAnswers) {
      const grade = gradeFromOutcome(answer.correct ? "correct" : "incorrect");
      const lessonId = lessonByQuestion.get(answer.question.id);
      if (lessonId && grade) {
        recordCourseQuestion(course.id, lessonId, answer.question.id, answer.correct, grade);
      } else {
        recordCourseQuestionStats(course.id, answer.question.id, answer.correct);
      }
      if (answer.question.concept) {
        const prev = conceptStats[answer.question.concept] ?? { correct: 0, total: 0 };
        conceptStats[answer.question.concept] = {
          correct: prev.correct + (answer.correct ? 1 : 0),
          total: prev.total + 1,
        };
      }
      const record = {
        questionId: answer.question.id,
        deckId: course.id,
        type: answer.question.type,
        difficulty: answer.question.difficulty,
        concept: answer.question.concept,
        correct: answer.correct,
        skipped: false,
        timeMs: 0,
      };
      if (state.settings.xpEnabled) xpEarned += xpForAnswer(record, combo);
      combo = answer.correct ? combo + 1 : 0;
      bestCombo = Math.max(bestCombo, combo);
    }
    if (state.settings.xpEnabled) {
      recordSession({
        mode: "quiz",
        deckIds: [],
        deckTitles: [`${course.title} · ${selected?.title ?? "Course quiz"}`],
        answered: total,
        correct: score,
        skipped: 0,
        durationMs: final.durationMs,
        xpEarned,
        bestCombo,
        // Course questions are owned by the course, not by a deck, so no
        // deck card is mastered here — mastery lives in the per-question
        // record above (lesson SRS + question stats).
        masteredIds: {},
        conceptStats,
      });
    }
    toast.success(
      timedOut ? "Time's up" : final.passed ? "Assessment passed" : "Assessment complete",
      {
        description: `${score}/${total} · ${percentage}%`,
      },
    );
  };

  const submit = (forced?: boolean) => {
    if (!current) return;
    const correct = forced ?? checkAnswer(current, value);
    const nextAnswers = [...answers, { question: current, given: value, correct }];
    if (index + 1 < total) {
      setAnswers(nextAnswers);
      setIndex(index + 1);
      setValue("");
      return;
    }
    finishAssessment(nextAnswers);
  };

  autoFinishRef.current = () => {
    const currentCorrect = current && canSubmit ? checkAnswer(current, value) : false;
    const remaining = questions.slice(index).map((question, offset) => ({
      question,
      given: offset === 0 ? value : "",
      correct: offset === 0 && currentCorrect,
    }));
    finishAssessment([...answers, ...remaining], true);
  };

  if (result) {
    return (
      <AppPage>
        <PageHeader
          title={selected?.title || "Course quiz complete"}
          description={`${course.title} · ${result.score}/${result.total} correct`}
          action={
            <Button asChild variant="outline">
              <Link to="/courses/$courseId" params={{ courseId: course.id }}>
                <ArrowLeft className="size-4" /> Back to course
              </Link>
            </Button>
          }
        />
        <div className="panel anim-fade-up mx-auto max-w-2xl p-6 text-center sm:p-10">
          <span
            className={cn(
              "mx-auto grid size-20 place-items-center rounded-full",
              result.passed ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
            )}
          >
            <Trophy className="size-9" />
          </span>
          <p className="mt-5 font-display text-5xl font-bold tabular-nums tracking-tight">
            {result.percentage}%
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            {result.score} of {result.total} correct ·{" "}
            {result.passed ? "passed" : `needed ${selected?.passingScore ?? 80}%`}
          </p>
          <div className="mt-6 grid gap-2 text-left">
            {answers.map((answer, answerIndex) => (
              <div
                key={`${answer.question.id}-${answerIndex}`}
                className={cn(
                  "rounded-2xl border p-4 text-sm leading-6",
                  answer.correct
                    ? "border-success/30 bg-success/8"
                    : "border-destructive/30 bg-destructive/8",
                )}
              >
                <p className="flex items-start gap-2 font-medium">
                  {answer.correct ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                  ) : (
                    <X className="mt-0.5 size-4 shrink-0 text-destructive" />
                  )}
                  <MathText text={answer.question.question} />
                </p>
                {!answer.correct && (
                  <p className="mt-1 pl-6 text-xs text-muted-foreground">
                    Correct answer: <MathText text={displayAnswer(answer.question)} />
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button
              onClick={() => {
                finishGuardRef.current = false;
                setResult(null);
                setAnswers([]);
                setIndex(0);
                setValue("");
                setAttempt((a) => a + 1);
                setStartedAt(Date.now());
              }}
            >
              <RotateCcw className="size-4" /> Try again
            </Button>
            <Button asChild variant="outline">
              <Link to="/courses/$courseId" params={{ courseId: course.id }}>
                Course overview
              </Link>
            </Button>
          </div>
        </div>
      </AppPage>
    );
  }

  if (!current || !displayQuestion) {
    // The pool shrank under the cursor (e.g. questions changed on reload):
    // say so instead of rendering a question that is no longer there.
    return (
      <AppPage>
        <PageHeader
          title={selected?.title || "Course quiz"}
          description="This assessment changed while you were taking it, and the current question is no longer available."
          action={
            <Button asChild variant="outline">
              <Link to="/courses/$courseId" params={{ courseId: course.id }}>
                <ArrowLeft className="size-4" /> Back to course
              </Link>
            </Button>
          }
        />
        <div className="empty-state p-10! text-sm">
          Head back to the course and start the assessment again.
        </div>
      </AppPage>
    );
  }

  return (
    <AppPage>
      <PageHeader
        title={selected?.title || "Course practice"}
        description={`${course.title} · question ${index + 1} of ${total}`}
        action={
          <Button asChild variant="ghost">
            <Link to="/courses/$courseId" params={{ courseId: course.id }}>
              <ArrowLeft className="size-4" /> Exit
            </Link>
          </Button>
        }
      />

      <div className="mx-auto max-w-3xl">
        <div
          className="mx-1 mb-5 h-1.5 overflow-hidden rounded-full bg-surface-hover"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={index + 1}
          aria-label="Quiz progress"
        >
          <div
            className="h-full rounded-full bg-primary transition-paper"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>

        <div className="panel anim-fade-up p-6 sm:p-10">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{TYPE_LABELS[current.type]}</Badge>
            {current.concept && <Badge variant="outline">{current.concept}</Badge>}
            {current.difficulty && <Badge variant="outline">{current.difficulty}</Badge>}
            {timeLeft !== null && (
              <Badge variant={timeLeft <= 30 ? "destructive" : "outline"} className="tabular-nums">
                {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, "0")} left
              </Badge>
            )}
          </div>
          <h1 className="mt-5 break-words font-display text-2xl font-semibold leading-snug tracking-tight sm:text-[1.75rem]">
            <MathText text={current.question} />
          </h1>

          {current.type === "multiple-choice" && (
            <div className="mt-7 grid gap-2.5 sm:grid-cols-2">
              {displayQuestion.options?.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setValue(option)}
                  className={cn(
                    "press min-h-[52px] rounded-2xl border border-border bg-surface-2/40 px-4 py-3.5 text-left text-sm leading-6 transition-paper hover:-translate-y-px hover:border-primary/50 hover:bg-surface-2 hover:shadow-sheet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                    value === option
                      ? "border-primary/60 bg-primary/10 font-medium text-primary shadow-sheet"
                      : "border-border",
                  )}
                >
                  <MathText text={option} />
                </button>
              ))}
            </div>
          )}

          {current.type === "true-false" && (
            <div className="mt-5 flex gap-2">
              {["true", "false"].map((option) => (
                <Button
                  key={option}
                  variant={value === option ? "default" : "outline"}
                  onClick={() => setValue(option)}
                >
                  {option === "true" ? "True" : "False"}
                </Button>
              ))}
            </div>
          )}

          {current.type === "flashcard" && (
            <div className="panel-quiet mt-6 p-5">
              <p className="text-xs font-semibold text-muted-foreground">Answer</p>
              <p className="mt-2 text-sm leading-6">
                <MathText text={current.answer} />
              </p>
              <div className="mt-4 flex gap-2">
                <Button variant="outline" onClick={() => submit(false)}>
                  <X className="size-4" /> Missed it
                </Button>
                <Button onClick={() => submit(true)}>
                  <Check className="size-4" /> Got it
                </Button>
              </div>
            </div>
          )}

          {interactive && (
            <div className="mt-5">
              <InteractiveQuestion
                question={displayQuestion}
                value={value}
                onChange={setValue}
                revealed={false}
              />
            </div>
          )}

          {!interactive &&
            !["multiple-choice", "true-false", "flashcard"].includes(current.type) && (
              <input
                value={value}
                onChange={(event) => setValue(event.target.value)}
                aria-label="Your answer"
                placeholder="Type your answer…"
                className="mt-6 min-h-[52px] w-full rounded-2xl border border-input bg-surface px-4 text-sm outline-none transition-paper placeholder:text-muted-foreground focus:border-primary focus:ring-4 focus:ring-primary/15"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canSubmit) submit();
                }}
              />
            )}

          {current.type !== "flashcard" && (
            <div className="mt-6 flex justify-end">
              <Button onClick={() => submit()} disabled={!canSubmit}>
                {index + 1 === total ? "Finish assessment" : "Next question"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </AppPage>
  );
}
