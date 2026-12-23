import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardList, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildGradebook } from "@/lib/gradebook";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/gradebook")({
  head: () => ({
    meta: [
      { title: "Gradebook — Every Score, One Place | Knowly" },
      {
        name: "description",
        content:
          "Per-deck and per-course grades, weakest topics, and a plain-language answer to what's dragging you down — computed offline from your quiz and assessment history.",
      },
      { property: "og:title", content: "Gradebook — Knowly" },
      {
        property: "og:description",
        content: "One grades view: every quiz, exam and course score, with trends and weak spots.",
      },
    ],
  }),
  component: GradebookRoute,
});

function GradebookRoute() {
  return (
    <AppPage>
      <GradebookPage />
    </AppPage>
  );
}

function formatDate(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatPct(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

function AccuracyBar({ value }: { value: number | null }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 overflow-hidden rounded-full bg-secondary">
        <div
          className={cn(
            "h-full rounded-full",
            value === null ? "bg-secondary" : value >= 70 ? "bg-primary" : "bg-destructive",
          )}
          style={{ width: `${value ?? 0}%` }}
        />
      </div>
      <span className="w-12 text-right text-sm font-medium tabular-nums">{formatPct(value)}</span>
    </div>
  );
}

function TrendCell({ trend }: { trend: number | null }) {
  if (trend === null) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <Minus className="size-3.5" /> —
      </span>
    );
  }
  if (trend === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <Minus className="size-3.5" /> 0 pts
      </span>
    );
  }
  const Icon = trend > 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-sm font-medium tabular-nums",
        trend > 0 ? "text-primary" : "text-destructive",
      )}
    >
      <Icon className="size-3.5" /> {trend > 0 ? "+" : ""}
      {trend} pts
    </span>
  );
}

function GradebookPage() {
  const { state } = useKnowly();
  const data = useMemo(() => buildGradebook(state), [state]);

  const attemptedDecks = data.decks.filter((d) => d.attempts > 0);
  const attemptedCourses = data.courses.filter((c) => c.attempts > 0);

  return (
    <div>
      <PageHeader
        eyebrow="Progress"
        title="Gradebook"
        description="Every quiz, exam and course score in one place — per deck, per course and per subject, with trends and the topics holding you back. Everything here is computed from results you already have; nothing new is tracked."
        action={
          <>
            <Badge variant="secondary" className="gap-1.5 px-3 py-1.5">
              <ClipboardList className="size-3.5" />
              {data.overall.attempts === 0
                ? "No graded attempts yet"
                : `Overall ${formatPct(data.overall.average)} · ${data.overall.attempts} attempts`}
            </Badge>
            <PopoutButton />
          </>
        }
      />

      <section className="bento-grid mb-5 grid-cols-2 xl:grid-cols-4" aria-label="Grade summary">
        {[
          { label: "Overall average", value: formatPct(data.overall.average) },
          { label: "Graded attempts", value: `${data.overall.attempts}` },
          { label: "Decks attempted", value: `${attemptedDecks.length}` },
          { label: "Courses attempted", value: `${attemptedCourses.length}` },
        ].map((c) => (
          <div key={c.label} className="bento-cell">
            <p className="kpi-label">{c.label}</p>
            <p className="kpi-value mt-2">{c.value}</p>
          </div>
        ))}
      </section>

      {/* What's dragging me down */}
      <section className="panel mb-5 p-6 sm:p-7" aria-label="What's dragging you down">
        <p className="eyebrow">Focus</p>
        <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">
          What&rsquo;s dragging you down
        </h2>
        <ul className="mt-3 space-y-2">
          {data.dragSummary.map((line) => (
            <li key={line} className="flex gap-2 text-sm leading-6">
              <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Subjects */}
      <section className="panel mb-5 overflow-hidden p-0" aria-label="Grades by subject">
        <div className="border-b border-border px-6 py-5">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">By subject</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
            Question-weighted across quiz answers and course assessments, lowest first.
          </p>
        </div>
        {data.subjects.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">
            No decks or courses yet — import one to see grades here.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {data.subjects.map((subject) => (
              <div
                key={subject.subject}
                className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-4 transition-colors hover:bg-surface-2/60"
              >
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{subject.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {subject.deckCount} {subject.deckCount === 1 ? "deck" : "decks"}
                    {subject.courseCount > 0 &&
                      ` · ${subject.courseCount} ${subject.courseCount === 1 ? "course" : "courses"}`}
                    {" · "}
                    {subject.attempts} {subject.attempts === 1 ? "attempt" : "attempts"}
                  </p>
                </div>
                <AccuracyBar value={subject.average} />
                <span className="w-24 text-right text-sm text-muted-foreground">
                  Best {formatPct(subject.best)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Decks */}
      <section className="panel mb-5 overflow-hidden p-0" aria-label="Grades by deck">
        <div className="border-b border-border px-6 py-5">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">By deck</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
            Accuracy is question-weighted across attempts; trend compares your last 3 attempts with
            everything before them.
          </p>
        </div>
        {data.decks.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">No decks yet.</p>
        ) : (
          <div
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            tabIndex={0}
            role="region"
            aria-label="Grades by deck table"
          >
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  <th className="px-6 py-3.5 font-medium">Deck</th>
                  <th className="px-3 py-3 font-medium">Mastery</th>
                  <th className="px-3 py-3 font-medium">Attempts</th>
                  <th className="px-3 py-3 font-medium">Average</th>
                  <th className="px-3 py-3 font-medium">Best</th>
                  <th className="px-3 py-3 font-medium">Last</th>
                  <th className="px-6 py-3.5 font-medium">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.decks.map((deck) => (
                  <tr key={deck.deckId}>
                    <td className="px-6 py-3.5">
                      <Link
                        to="/decks/$deckId"
                        params={{ deckId: deck.deckId }}
                        className="font-medium hover:underline"
                      >
                        {deck.deckTitle}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {deck.subject} · pass mark {deck.passingScore}%
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="tabular-nums">
                        {deck.masteredCount}/{deck.questionCount}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {" "}
                        ({Math.round(deck.mastery * 100)}%)
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums">{deck.attempts}</td>
                    <td className="px-3 py-3">
                      <AccuracyBar value={deck.average} />
                    </td>
                    <td className="px-3 py-3 tabular-nums">{formatPct(deck.best)}</td>
                    <td className="px-3 py-3">
                      {formatDate(deck.lastAttemptAt)}
                      {deck.lastPercentage !== null && (
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          · {deck.lastPercentage}%
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <TrendCell trend={deck.trend} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Courses */}
      <section className="panel mb-5 overflow-hidden p-0" aria-label="Grades by course">
        <div className="border-b border-border px-6 py-5">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">By course</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
            Module quizzes and final exams, from stored assessment attempts.
          </p>
        </div>
        {data.courses.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">No courses yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {data.courses.map((course) => (
              <div key={course.courseId} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div className="min-w-40 flex-1">
                    <Link
                      to="/courses/$courseId"
                      params={{ courseId: course.courseId }}
                      className="font-medium hover:underline"
                    >
                      {course.courseTitle}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {course.subject} · {course.lessonsCompleted}/{course.lessonsTotal} lessons
                      complete · {course.attempts} assessment{" "}
                      {course.attempts === 1 ? "attempt" : "attempts"}
                    </p>
                  </div>
                  <AccuracyBar value={course.average} />
                  <span className="w-24 text-right text-sm text-muted-foreground">
                    Best {formatPct(course.best)}
                  </span>
                </div>
                {course.assessments.length > 0 && (
                  <div
                    className="mt-3 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    tabIndex={0}
                    role="region"
                    aria-label="Course assessments table"
                  >
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-border bg-surface-2/60 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                          <th className="py-2 pr-3 font-medium">Assessment</th>
                          <th className="px-3 py-2 font-medium">Attempts</th>
                          <th className="px-3 py-2 font-medium">Average</th>
                          <th className="px-3 py-2 font-medium">Best</th>
                          <th className="py-2 pl-3 font-medium">Last</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {course.assessments.map((assessment) => (
                          <tr key={assessment.assessmentId}>
                            <td className="py-2 pr-3">{assessment.title}</td>
                            <td className="px-3 py-2 tabular-nums">{assessment.attempts}</td>
                            <td className="px-3 py-2 tabular-nums">
                              {formatPct(assessment.average)}
                            </td>
                            <td className="px-3 py-2 tabular-nums">{formatPct(assessment.best)}</td>
                            <td className="py-2 pl-3">
                              {formatDate(assessment.lastAttemptAt)}
                              {assessment.lastPercentage !== null && (
                                <span className="text-xs text-muted-foreground">
                                  {" "}
                                  · {assessment.lastPercentage}%
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Weakest concepts */}
      <section className="panel mb-5 overflow-hidden p-0" aria-label="Weakest topics">
        <div className="border-b border-border px-6 py-5">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">Weakest topics</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
            Lifetime accuracy per concept — only concepts you&rsquo;ve answered at least 3 times,
            lowest first.
          </p>
        </div>
        {data.weakestConcepts.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">
            {data.overall.attempts === 0
              ? "Sit a quiz first — concepts you answer will rank here."
              : "No concept has 3 attempts yet — keep answering and the weak spots will show up."}
          </p>
        ) : (
          <div className="divide-y divide-border">
            {data.weakestConcepts.map((concept) => (
              <div
                key={concept.concept}
                className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3"
              >
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{concept.concept}</p>
                  <p className="text-xs text-muted-foreground">
                    {concept.correct}/{concept.total} correct
                  </p>
                </div>
                <AccuracyBar value={concept.accuracy} />
              </div>
            ))}
          </div>
        )}
      </section>

      {attemptedDecks.length === 0 && attemptedCourses.length === 0 && (
        <div className="empty-state">
          <p className="font-display text-lg font-semibold text-foreground">No grades yet</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Your grades will appear here after your first quiz or course assessment.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to="/quiz">Take a practice quiz</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/question-bank">Open the question bank</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
