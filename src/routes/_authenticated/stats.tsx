import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { MathText } from "@/components/math/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";
import { formatDuration } from "@/lib/answers";
import { accuracyPercent, conceptMastery, recentDayKeys, safeCount } from "@/lib/progress-report";
import { currentStreak, levelFromXp } from "@/lib/gamification";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/stats")({
  head: () => ({
    meta: [
      { title: "Statistics — Study Analytics & Heatmap | Knowly" },
      {
        name: "description",
        content:
          "Track accuracy, study time, streaks, XP growth, weak concepts and a 12-week activity heatmap from every study and quiz session on this device.",
      },
      { property: "og:title", content: "Statistics — Knowly" },
      {
        property: "og:description",
        content: "Deep analytics on accuracy, streaks, concepts and session history.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <StatsPage />
    </AppPage>
  ),
});

function StatsPage() {
  const { state } = useKnowly();
  const p = state.progress;
  const { level, pct, intoLevel, needed } = levelFromXp(p.lifetimeXp);
  const accuracy = accuracyPercent(p.totalCorrect, p.totalAnswered);

  // Calendar-day stepping: fixed 24h steps duplicate a day when clocks go
  // back and skip one when they go forward.
  const heatmap = useMemo(
    () => recentDayKeys(84).map((key) => ({ key, count: safeCount(p.studyDays[key]) })),
    [p.studyDays],
  );

  const concepts = useMemo(() => conceptMastery(p.conceptStats), [p.conceptStats]);

  const maxCount = Math.max(1, ...heatmap.map((d) => d.count));

  const cards = [
    { label: "Questions answered", value: safeCount(p.totalAnswered).toLocaleString() },
    { label: "Overall accuracy", value: accuracy === null ? "—" : `${accuracy}%` },
    { label: "Study time", value: formatDuration(p.studyTimeMs) },
    { label: "Current streak", value: `${currentStreak(p)}d` },
    { label: "Longest streak", value: `${p.longestStreak}d` },
    { label: "Quizzes completed", value: `${p.quizzesCompleted}` },
    { label: "Perfect quizzes", value: `${p.perfectQuizzes}` },
    { label: "Best combo", value: `${p.bestCombo}x` },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Progress"
        title="Statistics"
        description="Every number below is computed from sessions stored locally on this device."
        action={
          <>
            <Button asChild>
              <Link to="/quiz">Start a quiz</Link>
            </Button>
            <PopoutButton />
          </>
        }
      />

      <section className="panel mb-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Level {level}</p>
            <p className="kpi-value mt-2 text-4xl">{p.lifetimeXp.toLocaleString()} XP</p>
          </div>
          <Badge variant="secondary">
            {intoLevel}/{needed} XP to level {level + 1}
          </Badge>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-primary transition-paper"
            style={{ width: `${Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0))}%` }}
          />
        </div>
      </section>

      <section className="bento-grid mb-5 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="bento-cell">
            <p className="kpi-label">{c.label}</p>
            <p className="kpi-value mt-2">{c.value}</p>
          </div>
        ))}
      </section>

      <section className="panel mb-5 p-4 sm:p-5">
        <p className="eyebrow">Activity</p>
        <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">
          Last 12 weeks
        </h2>
        <p className="sr-only">
          Activity heatmap, last 12 weeks: {heatmap.filter((d) => d.count > 0).length} active days,{" "}
          {heatmap.reduce((sum, d) => sum + d.count, 0)} answers in total. Busiest day:{" "}
          {maxCount === 1 && heatmap.every((d) => d.count === 0)
            ? "none yet"
            : `${heatmap.reduce((best, d) => (d.count > best.count ? d : best), heatmap[0]).key} with ${Math.max(...heatmap.map((d) => d.count))} answers`}
          .
        </p>
        <div
          className="mt-4 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          tabIndex={0}
          role="region"
          aria-label="Activity heatmap, last 12 weeks"
        >
          <div className="grid min-w-max grid-flow-col grid-rows-7 gap-1" aria-hidden="true">
            {heatmap.map((d) => {
              const intensity = d.count === 0 ? 0 : Math.ceil((d.count / maxCount) * 4);
              return (
                <div
                  key={d.key}
                  title={`${d.key}: ${d.count} answered`}
                  className={cn(
                    "size-3.5 rounded-[3px]",
                    intensity === 0 && "bg-secondary",
                    intensity === 1 && "bg-primary/25 dark:bg-primary/40",
                    intensity === 2 && "bg-primary/50",
                    intensity === 3 && "bg-primary/75",
                    intensity >= 4 && "bg-primary",
                  )}
                />
              );
            })}
          </div>
        </div>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="panel p-4 sm:p-5">
          <p className="eyebrow">Mastery</p>
          <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">
            Concepts ranked by mastery
          </h2>
          {concepts.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Answer some questions tagged with concepts to see the breakdown.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {concepts.map((c) => (
                <div key={c.name}>
                  <div className="flex justify-between text-xs">
                    <span>
                      <MathText text={c.name} />
                    </span>
                    <span className="text-muted-foreground">
                      {c.correct}/{c.total} · {c.pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        c.pct >= 80 ? "bg-success" : c.pct >= 50 ? "bg-primary" : "bg-destructive",
                      )}
                      style={{ width: `${c.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel p-4 sm:p-5">
          <p className="eyebrow">History</p>
          <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">
            Recent sessions
          </h2>
          {state.history.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No sessions recorded yet.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {state.history.slice(0, 12).map((h) => (
                <li
                  key={h.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2/50 px-4 py-3.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{h.deckTitles.join(", ") || "Mixed"}</p>
                    <p className="text-muted-foreground">
                      {new Date(h.date).toLocaleString()} · {formatDuration(h.durationMs)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {/* Session score, not answered-only accuracy: the
                        recorded percentage counts skips in the denominator
                        (blanks), so 1 correct + 9 skips is 10%, not 100%
                        (CodeRabbit PR #127). safeCount guards legacy rows
                        missing `skipped`; no questions at all stays "—". */}
                    <p className="font-display text-sm font-bold">
                      {accuracyPercent(h.correct, safeCount(h.answered) + safeCount(h.skipped)) ??
                        "—"}
                      {accuracyPercent(h.correct, safeCount(h.answered) + safeCount(h.skipped)) ===
                      null
                        ? ""
                        : "%"}
                    </p>
                    <p className="text-muted-foreground capitalize">{h.mode}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
