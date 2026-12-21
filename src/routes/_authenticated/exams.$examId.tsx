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
  examQuestions,
  examTotalPoints,
  type ExamAttempt,
  type ExamAttemptItem,
} from "@/lib/exams";
import { createId } from "@/lib/id";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/exams/$examId")({
  head: () => ({ meta: [{ title: "Exam | Knowly" }] }),
  component: ExamPage,
});

function ExamPage() {
  const { examId } = Route.useParams();
  const { state, updateExam, recordExamAttempt, updateExamAttempt } = useKnowly();
  const exam = state.exams.find((e) => e.id === examId);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selfMarks, setSelfMarks] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState<ExamAttempt | null>(null);
  const [seed, setSeed] = useState(() => createId("sitting"));
  const startedAt = useRef(Date.now());
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const questions = useMemo(() => (exam ? examQuestions(exam) : []), [exam]);
  const answered = questions.filter((q) => (answers[q.id] ?? "").trim()).length;

  useEffect(() => {
    if (!exam?.timeLimitMinutes || submitted) return;
    setSecondsLeft(exam.timeLimitMinutes * 60);
    const timer = setInterval(
      () => setSecondsLeft((s) => (s === null ? s : Math.max(0, s - 1))),
      1000,
    );
    return () => clearInterval(timer);
  }, [exam?.id, exam?.timeLimitMinutes, submitted]);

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
      const fraction = gradeQuestionFraction(q, answers[q.id] ?? "", selfMarks[q.id]);
      return {
        questionId: q.id,
        given: answers[q.id] ?? "",
        earned: Math.round(fraction * possible * 10) / 10,
        possible,
        correct: fraction >= 0.999,
        selfMarked: selfMarks[q.id] !== undefined,
      };
    });
  }

  function submit() {
    if (!exam || submitted) return;
    const items = grade();
    const total = examTotalPoints(exam);
    const score = items.reduce((s, i) => s + i.earned, 0);
    const percentage = total ? (score / total) * 100 : 0;
    const attempt: ExamAttempt = {
      id: createId("exa"),
      examId: exam.id,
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
    toast.success(attempt.passed ? "Passed" : "Submitted", {
      description: `${score} / ${total} (${Math.round(percentage)}%)`,
    });
  }

  function retake() {
    setAnswers({});
    setSelfMarks({});
    setSubmitted(null);
    setSeed(createId("sitting"));
    startedAt.current = Date.now();
  }

  // Self-mark adjustments after submit re-grade the sitting live AND persist
  // to the stored attempt, so score/best-% include rubric marks.
  const liveItems = submitted ? grade() : undefined;
  const liveScore = liveItems?.reduce((s, i) => s + i.earned, 0);
  const livePercentage =
    submitted && submitted.total ? ((liveScore ?? 0) / submitted.total) * 100 : 0;
  function handleSelfMark(id: string, fraction: number) {
    const next = { ...selfMarks, [id]: fraction };
    setSelfMarks(next);
    if (!submitted || !exam) return;
    const items = questions.map((q) => {
      const possible = q.points ?? 1;
      const f = gradeQuestionFraction(q, answers[q.id] ?? "", next[q.id]);
      return {
        questionId: q.id,
        given: answers[q.id] ?? "",
        earned: Math.round(f * possible * 10) / 10,
        possible,
        correct: f >= 0.999,
        selfMarked: next[q.id] !== undefined,
      };
    });
    const score = items.reduce((s, i) => s + i.earned, 0);
    const percentage = submitted.total ? (score / submitted.total) * 100 : 0;
    const updated: ExamAttempt = {
      ...submitted,
      items,
      score,
      percentage,
      passed: percentage >= exam.passingScore,
    };
    setSubmitted(updated);
    updateExamAttempt(updated);
  }

  return (
    <AppPage>
      <div className="print:hidden">
        <PageHeader
          eyebrow={exam.subject}
          title={exam.title}
          description={
            submitted
              ? `${liveScore} / ${submitted.total} (${Math.round(livePercentage)}%) — ${livePercentage >= exam.passingScore ? "passed" : "below the pass mark"}. Review the key below, self-mark long answers, or retake.`
              : `${answered} of ${questions.length} answered${secondsLeft !== null ? ` · ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")} left` : ""}`
          }
        />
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
          onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))}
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
          answers={{}}
          mode="paper"
          studentName={state.settings.displayName || undefined}
          seed={`print-${exam.id}`}
        />
      </div>
    </AppPage>
  );
}
