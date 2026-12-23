import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarCheck,
  Check,
  Flame,
  Minus,
  Plus,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";
import { dayKey } from "@/lib/answers";
import { currentStreak } from "@/lib/gamification";
import { DAY_MS } from "@/lib/srs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/goals")({
  head: () => ({
    meta: [
      { title: "Goals & Streaks — Keep the Flame Alive | Knowly" },
      {
        name: "description",
        content:
          "Track your daily question goal, study streak and milestone progress on a full activity calendar — all computed offline from your own history.",
      },
      { property: "og:title", content: "Goals & Streaks — Knowly" },
      {
        property: "og:description",
        content: "Daily goal tracker, streak calendar and milestone rewards.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <GoalsPage />
    </AppPage>
  ),
});

const GOAL_PRESETS = [5, 10, 20, 30, 50, 100];

const STREAK_MILESTONES = [
  { days: 7, label: "Week Warrior" },
  { days: 14, label: "Fortnight Fire" },
  { days: 30, label: "Month Master" },
  { days: 60, label: "Unstoppable" },
  { days: 100, label: "Centurion" },
  { days: 365, label: "Year Round" },
];

const LIFETIME_MILESTONES = [
  { n: 100, label: "First hundred" },
  { n: 500, label: "Five hundred" },
  { n: 1_000, label: "Kilo-answer" },
  { n: 5_000, label: "Answer machine" },
  { n: 10_000, label: "Ten thousand" },
];

function heatLevel(count: number, goal: number): number {
  if (count <= 0) return 0;
  if (count >= goal * 2) return 4;
  if (count >= goal) return 3;
  if (count >= goal * 0.5) return 2;
  return 1;
}

const HEAT_STYLE: Record<number, string> = {
  0: "bg-secondary",
  // L1 at /25 is 1.48:1 against the dark surface — barely above the empty
  // cell (1.16:1). /40 (1.96:1) restores a visible first step in dark mode.
  1: "bg-primary/25 dark:bg-primary/40",
  2: "bg-primary/50",
  3: "bg-primary/75",
  4: "bg-primary",
};

function GoalsPage() {
  const { state, updateSettings } = useKnowly();
  const { progress, settings } = state;
  const [draftGoal, setDraftGoal] = useState<number | null>(null);
  const goal = draftGoal ?? settings.dailyGoal;

  const todayCount = progress.studyDays[dayKey()] ?? 0;
  const goalPct = Math.min(100, (todayCount / Math.max(1, goal)) * 100);
  const goalMet = todayCount >= goal;

  const stats = useMemo(() => {
    const now = Date.now();
    const days = Object.entries(progress.studyDays);
    const totalActive = days.filter(([, c]) => c > 0);
    const bestDay = totalActive.reduce(
      (best, [k, c]) => (c > (best?.c ?? 0) ? { k, c } : best),
      null as { k: string; c: number } | null,
    );
    const last7 = Array.from(
      { length: 7 },
      (_, i) => progress.studyDays[dayKey(now - i * DAY_MS)] ?? 0,
    );
    const last30 = Array.from(
      { length: 30 },
      (_, i) => progress.studyDays[dayKey(now - i * DAY_MS)] ?? 0,
    );
    return {
      totalActiveDays: totalActive.length,
      bestDay,
      last7Total: last7.reduce((a, b) => a + b, 0),
      last30Active: last30.filter((c) => c > 0).length,
      avgActive:
        totalActive.length === 0
          ? 0
          : Math.round(totalActive.reduce((acc, [, c]) => acc + c, 0) / totalActive.length),
    };
  }, [progress.studyDays]);

  const heat = useMemo(() => {
    const weeks = 18;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = dayKey(today);

    // End on the Saturday of the current week; walk whole local calendar days
    // (setDate) so DST transitions never shift a cell into the wrong column.
    const end = new Date(today);
    end.setDate(end.getDate() + (6 - end.getDay()));
    const cursor = new Date(end);
    cursor.setDate(cursor.getDate() - (weeks * 7 - 1));

    const columns: { key: string; count: number; isFuture: boolean; isToday: boolean }[][] = [];
    for (let w = 0; w < weeks; w++) {
      const col: { key: string; count: number; isFuture: boolean; isToday: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const key = dayKey(cursor);
        col.push({
          key,
          count: progress.studyDays[key] ?? 0,
          isFuture: cursor.getTime() > today.getTime(),
          isToday: key === todayKey,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      columns.push(col);
    }
    return columns;
  }, [progress.studyDays]);

  const R = 54;
  const CIRC = 2 * Math.PI * R;

  return (
    <div>
      <PageHeader
        eyebrow="Progress"
        title="Goals & Streaks"
        description="Set the bar for each day, watch your streak grow, and see every study day of the last four months at a glance — all from data kept in this browser."
        action={
          <Button asChild variant="outline">
            <Link to="/review">
              <CalendarCheck /> Daily Review
            </Link>
          </Button>
        }
      />

      {/* Hero: today's ring + streak numbers */}
      <section className="mb-5 grid gap-5 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
        <div className="panel flex items-center gap-6 p-6 sm:p-7">
          <div className="relative size-32 shrink-0">
            <svg viewBox="0 0 128 128" className="size-full -rotate-90">
              <circle
                cx="64"
                cy="64"
                r={R}
                fill="none"
                strokeWidth="10"
                className="stroke-secondary"
              />
              <circle
                cx="64"
                cy="64"
                r={R}
                fill="none"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - goalPct / 100)}
                className={cn(
                  "transition-[stroke-dashoffset] duration-[calc(700ms/var(--speed,1))] ease-(--ease-out-paper)",
                  goalMet ? "stroke-success" : "stroke-primary",
                )}
              />
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">
              <p className="kpi-value leading-none">{todayCount}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">/ {goal} today</p>
            </div>
          </div>
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">Today</p>
            <p className="font-display text-xl font-semibold tracking-[-0.01em]">
              {goalMet ? "Goal smashed" : "Today's goal"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {goalMet
                ? `${todayCount - goal} question${todayCount - goal === 1 ? "" : "s"} beyond target — streak safe.`
                : `${Math.max(0, goal - todayCount)} more question${goal - todayCount === 1 ? "" : "s"} to keep today on plan.`}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {GOAL_PRESETS.map((g) => (
                <button
                  key={g}
                  onClick={() => {
                    setDraftGoal(null);
                    updateSettings({ dailyGoal: g });
                  }}
                  className={cn(
                    "press min-h-11 rounded-full border px-4 py-1 text-[13px] font-semibold transition-paper",
                    settings.dailyGoal === g
                      ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                      : "border-border bg-surface text-muted-foreground hover:border-primary/50 hover:text-foreground",
                  )}
                >
                  {g}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Lower daily goal"
                onClick={() => {
                  setDraftGoal(null);
                  updateSettings({ dailyGoal: Math.max(1, settings.dailyGoal - 5) });
                }}
              >
                <Minus /> 5
              </Button>
              <input
                type="number"
                min={1}
                max={999}
                value={goal}
                onChange={(e) =>
                  setDraftGoal(Math.max(1, Math.min(999, Number(e.target.value) || 1)))
                }
                onBlur={() => {
                  if (draftGoal != null) updateSettings({ dailyGoal: draftGoal });
                  setDraftGoal(null);
                }}
                aria-label="Daily goal in questions"
                className="min-h-11 w-20 rounded-full border border-input bg-surface px-2 py-1 text-center text-sm tabular-nums"
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label="Raise daily goal"
                onClick={() => {
                  setDraftGoal(null);
                  updateSettings({ dailyGoal: settings.dailyGoal + 5 });
                }}
              >
                <Plus /> 5
              </Button>
            </div>
          </div>
        </div>

        <div className="bento-grid grid-cols-2 md:grid-cols-4 xl:grid-rows-2">
          <div className="panel p-6">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <Flame className="size-4" />
            </span>
            <p className="kpi-value mt-3">{currentStreak(progress)}</p>
            <p className="kpi-label mt-2">Current streak (days)</p>
          </div>
          <div className="panel p-6">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <Trophy className="size-4" />
            </span>
            <p className="kpi-value mt-3">{progress.longestStreak}</p>
            <p className="kpi-label mt-2">Longest streak (days)</p>
          </div>
          <div className="panel p-6">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <Target className="size-4" />
            </span>
            <p className="kpi-value mt-3">{stats.bestDay ? stats.bestDay.c : 0}</p>
            <p className="kpi-label mt-2 truncate">
              Best day{stats.bestDay ? ` · ${stats.bestDay.k}` : ""}
            </p>
          </div>
          <div className="panel p-6">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <TrendingUp className="size-4" />
            </span>
            <p className="kpi-value mt-3">{stats.avgActive}</p>
            <p className="kpi-label mt-2">Avg / active day</p>
          </div>
          <div className="panel col-span-2 p-6 md:col-span-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                Last 7 days: <strong className="text-foreground">{stats.last7Total}</strong>{" "}
                questions
              </span>
              <span>
                Active days in last 30:{" "}
                <strong className="text-foreground">{stats.last30Active}</strong>
              </span>
              <span>
                Total study days:{" "}
                <strong className="text-foreground">{stats.totalActiveDays}</strong>
              </span>
              <span>
                Lifetime answers:{" "}
                <strong className="text-foreground">
                  {progress.totalAnswered.toLocaleString()}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Heatmap */}
      <section className="panel mb-5 p-6 sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Activity</p>
            <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">Calendar</h2>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            less
            {[0, 1, 2, 3, 4].map((lvl) => (
              <span key={lvl} className={cn("size-3 rounded-sm", HEAT_STYLE[lvl])} />
            ))}
            more
          </div>
        </div>
        <p className="sr-only">
          Activity calendar: {heat.flat().filter((cell) => !cell.isFuture && cell.count > 0).length}{" "}
          active days,{" "}
          {heat.flat().reduce((sum, cell) => sum + (cell.isFuture ? 0 : cell.count), 0)} questions
          in total.
        </p>
        <div
          className="overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          tabIndex={0}
          role="region"
          aria-label="Activity calendar"
        >
          <div className="flex gap-1" aria-hidden="true">
            {heat.map((col, i) => (
              <div key={i} className="flex flex-col gap-1">
                {col.map((cell) => (
                  <span
                    key={cell.key}
                    title={`${cell.key}: ${cell.count} question${cell.count === 1 ? "" : "s"}`}
                    className={cn(
                      "size-3.5 rounded-sm transition-colors",
                      cell.isFuture
                        ? "bg-transparent"
                        : HEAT_STYLE[heatLevel(cell.count, settings.dailyGoal)],
                      cell.isToday && "ring-1 ring-primary ring-offset-1 ring-offset-background",
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Shades scale with your daily goal — the strongest square means at least one full target
          met.
        </p>
      </section>

      {/* Milestones */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="panel p-6">
          <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-[-0.01em]">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <Flame className="size-4" />
            </span>{" "}
            Streak milestones
          </h2>
          <ul className="mt-4 space-y-3">
            {STREAK_MILESTONES.map((m) => {
              const achieved = progress.longestStreak >= m.days;
              const pct = Math.min(100, (currentStreak(progress) / m.days) * 100);
              return (
                <li
                  key={m.days}
                  className="rounded-2xl border border-border bg-surface-2/50 px-4 py-3.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{m.label}</p>
                      <p className="text-[11px] text-muted-foreground">{m.days} day streak</p>
                    </div>
                    {achieved ? (
                      <Badge className="gap-1 bg-success/15 text-success hover:bg-success/15">
                        <Check className="size-3" /> Earned
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {currentStreak(progress)}/{m.days}
                      </span>
                    )}
                  </div>
                  {!achieved && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-[calc(700ms/var(--speed,1))] ease-(--ease-out-paper)"
                        style={{
                          transform: `scaleX(${pct === 0 ? 0 : Math.max(0.03, pct / 100)})`,
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel p-6">
          <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-[-0.01em]">
            <span className="icon-tile size-9 rounded-xl bg-primary/10 text-primary">
              <Zap className="size-4" />
            </span>{" "}
            Answer milestones
          </h2>
          <ul className="mt-4 space-y-3">
            {LIFETIME_MILESTONES.map((m) => {
              const achieved = progress.totalAnswered >= m.n;
              const pct = (progress.totalAnswered / m.n) * 100;
              return (
                <li
                  key={m.n}
                  className="rounded-2xl border border-border bg-surface-2/50 px-4 py-3.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{m.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {m.n.toLocaleString()} answers
                      </p>
                    </div>
                    {achieved ? (
                      <Badge className="gap-1 bg-success/15 text-success hover:bg-success/15">
                        <Check className="size-3" /> Earned
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {progress.totalAnswered.toLocaleString()}/{m.n.toLocaleString()}
                      </span>
                    )}
                  </div>
                  {!achieved && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-[calc(700ms/var(--speed,1))] ease-(--ease-out-paper)"
                        style={{
                          transform: `scaleX(${pct === 0 ? 0 : Math.max(0.03, pct / 100)})`,
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
