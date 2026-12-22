import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Printer, RotateCcw, Send } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { ExamPaper } from "@/components/exam/exam-paper";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { gradeQuestionFraction } from "@/lib/answers";
import { EXAM_THEMES, type ExamTheme } from "@/lib/exam-print";
import {
  examAttemptMatchesStored,
  examPaperFingerprint,
  examQuestions,
  examTotalPoints,
  type ExamAttempt,
  type ExamAttemptItem,
} from "@/lib/exams";
import { createId } from "@/lib/id";
import { useKnowly } from "@/store/knowly";

/** Own-property read (finding 24): ids like "toString"/"__proto__" must not
 *  resolve through Object.prototype — answers["toString"] is a function and
 *  .trim() on it throws. State records are also null-prototype. */
const own = <T,>(record: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
const emptyRecord = <T,>(): Record<string, T> => Object.create(null) as Record<string, T>;
/** Preserve fractional marks exactly (finding 26), trimming float dust. */
const exactMarks = (value: number): number => Math.round(value * 1e6) / 1e6;
const formatMarks = (value: number): string => String(exactMarks(value));

export const Route = createFileRoute("/_authenticated/exams/$examId")({
  head: () => ({ meta: [{ title: "Exam | Knowly" }] }),
  component: ExamRoute,
});

// Keyed by exam id: /exams/A -> /exams/B must not show B's paper with
// A's answers, self-marks and submitted attempt still attached.
function ExamRoute() {
  const { examId } = Route.useParams();
  return <ExamSitting key={examId} />;
}

function ExamSitting() {
  const { examId } = Route.useParams();
  const { state, updateExam, recordExamAttempt, updateExamAttempt } = useKnowly();
  const exam = state.exams.find((e) => e.id === examId);
  const [answers, setAnswers] = useState<Record<string, string>>(emptyRecord);
  const [selfMarks, setSelfMarks] = useState<Record<string, number>>(emptyRecord);
  const [submitted, setSubmitted] = useState<ExamAttempt | null>(null);
  const [seed, setSeed] = useState(() => createId("sitting"));
  const startedAt = useRef(Date.now());
  const sittingExamId = useRef<string | null>(null);
  // Synchronous submit guard: `submitted` is state, so a double-click
  // (or timer expiry racing a click) recorded two attempts.
  const submitGuardRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [reviewClosed, setReviewClosed] = useState(false);
  const reviewClosedRef = useRef<HTMLDivElement>(null);

  const questions = useMemo(() => (exam ? examQuestions(exam) : []), [exam]);
  const answered = questions.filter((q) => (own(answers, q.id) ?? "").trim()).length;

  // The review holds its submitted attempt in component state and
  // writes rubric marks back by id. If the library was replaced
  // underneath it (Cloud Sync restore, import, other-tab reload) with
  // a copy that predates the attempt or holds an earlier version,
  // those writes would silently no-op or overwrite from stale state
  // while the screen showed the adjusted score as saved (round 4).
  // Invalidate the review instead: answers stay on screen and can be
  // submitted again as a new attempt.
  const storedAttempt = submitted
    ? state.examAttempts.find((a) => a.id === submitted.id)
    : undefined;
  // The paper itself must also still be the revision that was graded
  // (round 5): a restore can swap the definition under the same exam
  // id while leaving the attempt untouched, and the next rubric edit
  // would regrade against the adopted questions while dividing by the
  // original total.
  const currentPaperFingerprint = useMemo(
    () => (exam && submitted?.paperFingerprint ? examPaperFingerprint(exam) : null),
    [exam, submitted?.paperFingerprint],
  );
  const paperChanged =
    !!submitted?.paperFingerprint &&
    currentPaperFingerprint !== null &&
    currentPaperFingerprint !== submitted.paperFingerprint;
  const reviewStale =
    !!submitted && (!examAttemptMatchesStored(submitted, storedAttempt) || paperChanged);
  useEffect(() => {
    if (!reviewStale) return;
    setSubmitted(null);
    submitGuardRef.current = false;
    setSelfMarks(emptyRecord());
    // Fresh sitting clock (specialist hire): without this, clearing
    // `submitted` re-arms the deadline timer against the original
    // start, and a timed exam whose limit passed during review
    // auto-resubmits immediately — without the rubric marks just
    // cleared and without the user choosing to submit.
    startedAt.current = Date.now();
    // Persistent inline notice, not toast-only (accessibility hire):
    // a transient toast is not re-readable, and the control the user
    // was focused on may unmount or change meaning under them.
    setReviewClosed(true);
  }, [reviewStale]);
  useEffect(() => {
    if (reviewClosed) reviewClosedRef.current?.focus();
  }, [reviewClosed]);

  // Deadline-based timer (finding 25): remaining time is always derived
  // from startedAt + limit, so sleep / tab throttling / a paused interval
  // cannot stretch the sitting — on wake the next tick (or the visibility
  // listener) recomputes from the wall clock and submits if past due.
  useEffect(() => {
    const minutes = exam?.timeLimitMinutes;
    if (!minutes || minutes <= 0 || submitted) {
      setSecondsLeft(null);
      return;
    }
    if (sittingExamId.current !== exam?.id) {
      sittingExamId.current = exam?.id ?? null;
      startedAt.current = Date.now();
    }
    const deadline = startedAt.current + minutes * 60_000;
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [exam?.id, exam?.timeLimitMinutes, submitted, seed]);

  useEffect(() => {
    if (secondsLeft === 0 && !submitted) submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  if (!exam) {
    return (
      <AppPage>
        <PageHeader title="Exam not found" description="It may have been deleted." />
        <Button asChild>
          <Link to="/exams">Back to Exams</Link>
        </Button>
      </AppPage>
    );
  }

  function grade(): ExamAttemptItem[] {
    return questions.map((q) => {
      const possible = q.points ?? 1;
      const fraction = gradeQuestionFraction(q, own(answers, q.id) ?? "", own(selfMarks, q.id));
      return {
        questionId: q.id,
        given: own(answers, q.id) ?? "",
        earned: exactMarks(fraction * possible),
        possible,
        correct: fraction >= 0.999,
        selfMarked: own(selfMarks, q.id) !== undefined,
      };
    });
  }

  function submit() {
    if (!exam || submitted || submitGuardRef.current) return;
    submitGuardRef.current = true;
    const items = grade();
    const total = examTotalPoints(exam);
    const score = exactMarks(items.reduce((s, i) => s + i.earned, 0));
    const percentage = total ? (score / total) * 100 : 0;
    const attempt: ExamAttempt = {
      id: createId("exa"),
      examId: exam.id,
      paperFingerprint: examPaperFingerprint(exam),
      startedAt: startedAt.current,
      submittedAt: Date.now(),
      durationMs: Date.now() - startedAt.current,
      items,
      score,
      total,
      percentage,
      passed: percentage >= exam.passingScore,
    };
    recordExamAttempt(attempt);
    setSubmitted(attempt);
    setReviewClosed(false);
    toast.success(attempt.passed ? "Passed" : "Submitted", {
      description: `${formatMarks(score)} / ${formatMarks(total)} (${Math.round(percentage)}%)`,
    });
  }

  function retake() {
    submitGuardRef.current = false;
    setReviewClosed(false);
    setAnswers(emptyRecord());
    setSelfMarks(emptyRecord());
    setSubmitted(null);
    setSeed(createId("sitting"));
    startedAt.current = Date.now();
  }

  // Self-mark adjustments after submit re-grade the sitting live AND persist
  // to the stored attempt, so score/best-% include rubric marks.
  const liveItems = submitted ? grade() : undefined;
  const liveScore =
    liveItems === undefined ? undefined : exactMarks(liveItems.reduce((s, i) => s + i.earned, 0));
  const livePercentage =
    submitted && submitted.total ? ((liveScore ?? 0) / submitted.total) * 100 : 0;
  function handleSelfMark(id: string, fraction: number) {
    // Never present a mark as saved when the stored attempt is gone
    // or no longer the version this review is holding.
    if (submitted && reviewStale) return;
    const next: Record<string, number> = Object.assign(emptyRecord(), selfMarks, {
      [id]: fraction,
    });
    setSelfMarks(next);
    if (!submitted || !exam) return;
    const items = questions.map((q) => {
      const possible = q.points ?? 1;
      const f = gradeQuestionFraction(q, own(answers, q.id) ?? "", own(next, q.id));
      return {
        questionId: q.id,
        given: own(answers, q.id) ?? "",
        earned: exactMarks(f * possible),
        possible,
        correct: f >= 0.999,
        selfMarked: own(next, q.id) !== undefined,
      };
    });
    const score = exactMarks(items.reduce((s, i) => s + i.earned, 0));
    const percentage = submitted.total ? (score / submitted.total) * 100 : 0;
    const updated: ExamAttempt = {
      ...submitted,
      items,
      score,
      percentage,
      passed: percentage >= exam.passingScore,
    };
    setSubmitted(updated);
    updateExamAttempt(updated, submitted);
  }

  return (
    <AppPage>
      <div className="print:hidden">
        <PageHeader
          eyebrow={exam.subject}
          title={exam.title}
          description={
            submitted
              ? `${formatMarks(liveScore ?? 0)} / ${formatMarks(submitted.total)} (${Math.round(livePercentage)}%) — ${livePercentage >= exam.passingScore ? "passed" : "below the pass mark"}. Review the key below, self-mark long answers, or retake.`
              : `${answered} of ${questions.length} answered${secondsLeft !== null ? ` · ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")} left` : ""}`
          }
        />
        {reviewClosed && (
          <div
            ref={reviewClosedRef}
            tabIndex={-1}
            role="alert"
            className="mb-4 rounded-lg border border-amber-600/50 bg-amber-500/10 px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <p className="font-semibold">Library changed — review closed.</p>
            <p className="mt-1">
              The exam or this attempt changed in your library since you submitted, so rubric marks
              can't be saved to it. Your answers are still here and the clock has restarted; check
              them against the paper, then submit again when ready to record a new attempt.
            </p>
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
          <Button asChild variant="ghost" className="min-h-11">
            <Link to="/exams">
              <ArrowLeft className="size-4" /> Exams
            </Link>
          </Button>
          <div>
            <Label htmlFor="exam-theme">Doc theme</Label>
            <Select
              value={exam.theme ?? "classic"}
              onValueChange={(v) => updateExam(exam.id, { theme: v as ExamTheme })}
            >
              <SelectTrigger id="exam-theme" className="min-h-11 w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXAM_THEMES.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/print" search={{ type: "proper-exam", id: exam.id }}>
              <Printer className="size-4" /> Print
            </Link>
          </Button>
          {submitted ? (
            <Button onClick={retake} className="min-h-11">
              <RotateCcw className="size-4" /> Retake
            </Button>
          ) : (
            <Button onClick={submit} className="min-h-11">
              <Send className="size-4" /> Submit paper
            </Button>
          )}
        </div>
      </div>
      <div className="print:hidden">
        <ExamPaper
          exam={exam}
          answers={answers}
          onAnswer={(id, v) =>
            setAnswers((a) => Object.assign(emptyRecord<string>(), a, { [id]: v }))
          }
          submitted={!!submitted}
          items={liveItems}
          selfMarks={selfMarks}
          onSelfMark={handleSelfMark}
          studentName={state.settings.displayName || undefined}
          seed={seed}
        />
      </div>
      {/* Ctrl+P from the sitting page prints light paper, never dark chrome. */}
      <div className="hidden print:block">
        <ExamPaper
          exam={exam}
          answers={emptyRecord()}
          mode="paper"
          studentName={state.settings.displayName || undefined}
          seed={`print-${exam.id}`}
        />
      </div>
    </AppPage>
  );
}
