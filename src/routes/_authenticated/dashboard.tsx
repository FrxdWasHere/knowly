import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Flame,
  Zap,
  Target,
  Library,
  Trophy,
  Clock,
  TrendingDown,
  Play,
  Wand2,
  Download,
  RotateCcw,
  EyeOff,
  BarChart3,
  BookOpen,
  Brain,
  BookMarked,
  NotebookPen,
  GraduationCap,
  FileText,
  CalendarDays,
  Layers,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import { SrsDashboardWidget } from "@/components/srs/srs-dashboard-widget";
import { SrsDueChip } from "@/components/srs/srs-status-badge";
import { collectDue } from "@/lib/srs";
import { useKnowly } from "@/store/knowly";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { toast } from "sonner";
import { levelFromXp, ACHIEVEMENTS } from "@/lib/gamification";
import { dayKey, formatDuration } from "@/lib/answers";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  continueTarget,
  hasLibraryContent,
  recentCourses,
  recentModules,
  recentNotebooks,
  recentPapers,
  subjectRowLabel,
  subjectRowProgress,
  subjectRows,
  todaysSlots,
} from "@/lib/dashboard-content";
import { courseStats } from "@/lib/courses";
import { bestSitting } from "@/lib/papers";
import { currentSlot, mondayIndex, prettyTime } from "@/lib/timetable";
import { listNotebooks } from "@/lib/notes/db";
import { DashboardSocialCards } from "@/components/social/dashboard-social";
import type { NotebookMeta } from "@/lib/notes/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Knowly — Local-First Study Dashboard" },
      {
        name: "description",
        content:
          "Track XP, streaks, weak topics and all your study content in Knowly — an offline study platform for AI-generated JSON question banks.",
      },
      { property: "og:title", content: "Knowly — Local-First Study Dashboard" },
      {
        property: "og:description",
        content:
          "Track XP, streaks, weak topics and all your study content in Knowly — an offline study platform for AI-generated JSON question banks.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <Dashboard />
    </AppPage>
  ),
});

/** Brand blocks used for headline numbers. */
const BLOCK_TONES = {
  coral: "bg-block-coral",
  lemon: "bg-block-lemon",
  grape: "bg-block-grape",
  mint: "bg-block-mint",
  sky: "bg-block-sky",
  pink: "bg-block-pink",
} as const;

type BlockTone = keyof typeof BLOCK_TONES;

function Widget({
  id,
  title,
  icon: Icon,
  children,
  className,
  onHide,
  tone,
}: {
  id: string;
  title: string;
  icon: React.ElementType;
  children: ReactNode;
  className?: string;
  onHide: (id: string) => void;
  /** Paint the widget as a brand block instead of a white card. */
  tone?: BlockTone;
}) {
  return (
    <section
      className={cn(
        "group relative min-w-0 rounded-2xl p-4 transition-shadow",
        tone
          ? cn(
              "border-2 border-border text-ink shadow-[3px_3px_0_0_var(--shadow-ink)] dark:text-foreground",
              BLOCK_TONES[tone],
            )
          : "panel border border-border/70 shadow-sm hover:shadow-md",
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2
          className={cn(
            "flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em]",
            tone ? "text-ink/75 dark:text-foreground/75" : "text-muted-foreground",
          )}
        >
          <Icon className={cn("size-4", tone ? "text-ink dark:text-foreground" : "text-primary")} />
          {title}
        </h2>
        <button
          aria-label={`Hide ${title} widget`}
          onClick={() => onHide(id)}
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-lg opacity-100 transition-colors hover:bg-black/5 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 dark:hover:bg-white/10",
            tone
              ? "text-ink/80 hover:text-ink dark:text-foreground/80 dark:hover:text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <EyeOff className="size-3.5" />
        </button>
      </div>
      {children}
    </section>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Dashboard() {
  const { state, updateSettings } = useKnowly();
  const {
    decks,
    courses,
    modules,
    courseProgress,
    moduleProgress,
    papers,
    timetable,
    progress,
    history,
    settings,
  } = state;
  const avatarUrl = useAvatarUrl(settings.avatarImage);
  // Notebooks live in IndexedDB, not AppState, so they load async. Until
  // that load resolves we do not know whether the library is truly empty.
  const [notebooks, setNotebooks] = useState<NotebookMeta[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    listNotebooks()
      .then((found) => {
        if (!cancelled) setNotebooks(found);
      })
      .catch(() => {
        if (!cancelled) setNotebooks([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const notesLoading = notebooks === null;
  const notebookCount = notebooks?.length ?? 0;
  const hasContent = hasLibraryContent(state, notebookCount);
  const { level, pct, intoLevel, needed } = levelFromXp(progress.lifetimeXp);
  const hidden = settings.hiddenWidgets;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const hide = (id: string) => {
    updateSettings({ hiddenWidgets: [...hidden, id] });
    // The eye icon gives no feedback on its own; say what happened and
    // offer a way back, since "Reset layout" at the foot of the page is
    // easy to miss.
    const titles: Record<string, string> = {
      srs: "Review schedule",
      continue: "Continue studying",
      goal: "Today's goal",
      subjects: "Your subjects",
      level: "Level & XP",
      streak: "Study streak",
      due: "Cards due",
      activity: "Recent activity",
      weak: "Weak topics",
      decks: "Recent decks",
      courses: "Courses & modules",
      papers: "Papers",
      schedule: "Today's schedule",
      notebooks: "Notebooks",
      achievements: "Achievements",
      stats: "Lifetime stats",
      league: "Weekly league",
      "social-feed": "Friends activity",
      duels: "Duels",
    };
    const title = titles[id] ?? "Widget";
    toast.success(`${title} widget hidden`, {
      action: {
        label: "Undo",
        onClick: () => updateSettings({ hiddenWidgets: hiddenRef.current.filter((w) => w !== id) }),
      },
    });
  };
  const show = (id: string) => !hidden.includes(id);

  const todayCount = progress.studyDays[dayKey()] ?? 0;
  const goalPct = Math.min(100, (todayCount / Math.max(1, settings.dailyGoal)) * 100);
  const target = continueTarget(state);
  const dueNow = collectDue(decks).length;
  const unmastered = decks.reduce((n, d) => n + (d.questions.length - d.masteredIds.length), 0);
  const accuracy = progress.totalAnswered
    ? Math.round((progress.totalCorrect / progress.totalAnswered) * 100)
    : 0;

  const weak = Object.entries(progress.conceptStats)
    .filter(([, v]) => v.total >= 2)
    .map(([k, v]) => ({ concept: k, acc: v.correct / v.total, total: v.total }))
    .sort((a, b) => a.acc - b.acc)
    .slice(0, 5);

  const unlocked = ACHIEVEMENTS.filter((a) => progress.unlockedAchievements.includes(a.id));

  const hello = `${greeting()}, ${settings.displayName || "there"}`;
  const goalMet = todayCount >= settings.dailyGoal;
  const rows = subjectRows(settings.focusSubjects, decks, courses, courseProgress);
  const contextLine = [settings.gradeLevel, settings.school].filter(Boolean).join(" · ");
  const now = new Date();
  const todayList = todaysSlots(timetable, now);
  const current = currentSlot(timetable, {
    day: mondayIndex(now),
    minutes: now.getHours() * 60 + now.getMinutes(),
  });
  const courseList = recentCourses(courses);
  const moduleList = recentModules(modules);
  const paperList = recentPapers(papers);
  const notebookList = recentNotebooks(notebooks ?? []);

  if (!hasContent) {
    if (notesLoading) {
      return (
        <div className="mx-auto max-w-3xl">
          <PageHeader title={hello} description="Loading your library…" />
          <p className="text-sm text-muted-foreground">Checking what you have so far…</p>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader
          title={hello}
          description={
            settings.focusSubjects.length
              ? `Nothing here yet. Start with ${settings.focusSubjects.slice(0, 3).join(", ")} — copy Knowly's instructions into the AI you already use, then bring the finished content back here.`
              : "Nothing here yet. Knowly writes the instructions for you — copy them into any AI you use, then bring the finished content back here."
          }
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              to: "/generate",
              icon: Wand2,
              title: "Prompt Forge",
              body: "Turn your notes into ready-to-use instructions for an AI.",
            },
            {
              to: "/import",
              icon: Download,
              title: "Bring in content",
              body: "Check what your AI made — a deck, course or module — then add it to your library.",
            },
            {
              to: "/format",
              icon: Library,
              title: "File formats",
              body: "See what finished decks, courses and modules look like.",
            },
            {
              to: "/courses/forge",
              icon: BookMarked,
              title: "Course Forge",
              body: "Build a structured course with lessons and checkpoints.",
            },
            {
              to: "/modules/forge",
              icon: Layers,
              title: "Module Forge",
              body: "Build a single self-contained study module.",
            },
            {
              to: "/notes",
              icon: NotebookPen,
              title: "Notebooks",
              body: "Handwrite notes or annotate a PDF on this device.",
            },
            {
              to: "/timetable",
              icon: CalendarDays,
              title: "Timetable",
              body: "Plan your week of classes and study sessions.",
            },
          ].map((c) => (
            <Link
              key={c.to}
              to={c.to}
              className="rounded-2xl border-[3px] border-border bg-surface p-5 shadow-[3px_3px_0_0_var(--shadow-ink)] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_0_var(--shadow-ink)]"
            >
              <span className="grid size-10 place-items-center rounded-xl border-[2px] border-border bg-block-lemon text-ink">
                <c.icon className="size-5" />
              </span>
              <p className="mt-3 font-display font-bold">{c.title}</p>
              <p className="mt-1 text-xs font-medium text-muted-foreground">{c.body}</p>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="anim-fade-up mb-5 flex flex-col gap-3 rounded-2xl border border-border/70 bg-surface/70 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="shrink-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt="Your avatar"
                className="size-12 rounded-xl border border-border object-cover sm:size-14"
              />
            ) : (
              <span className="grid size-12 place-items-center rounded-xl bg-primary/10 text-2xl text-primary sm:size-14 sm:text-3xl">
                {settings.avatarEmoji || "🌊"}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
              Your learning space
            </p>
            <h1 className="mt-0.5 break-words font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              {hello}
            </h1>
            {(() => {
              const desc = [
                contextLine,
                settings.studyReason ? `Studying for ${settings.studyReason.toLowerCase()}` : "",
                goalMet
                  ? `Daily goal of ${settings.dailyGoal} done — nice work.`
                  : `${Math.max(0, settings.dailyGoal - todayCount)} questions to hit today's goal.`,
              ]
                .filter(Boolean)
                .join(" · ");
              return desc ? (
                <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-sm">
                  {desc}
                </p>
              ) : null;
            })()}
          </div>
        </div>
        {(() => {
          const actionNode = hidden.length ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => updateSettings({ hiddenWidgets: [] })}
            >
              <RotateCcw /> Reset layout
            </Button>
          ) : dueNow ? (
            <Button className="press" asChild>
              <Link to="/review">
                <Brain /> Review {dueNow} due
              </Link>
            </Button>
          ) : target?.kind === "deck" ? (
            <Button className="press" asChild>
              <Link
                to="/study/$deckId"
                params={{ deckId: target.deckId }}
                search={{ part: undefined, stageId: target.stageId, activityId: undefined }}
              >
                <Play /> Study
              </Link>
            </Button>
          ) : target?.kind === "course" ? (
            <Button className="press" asChild>
              <Link to="/courses/$courseId" params={{ courseId: target.courseId }}>
                <GraduationCap /> Open course
              </Link>
            </Button>
          ) : target?.kind === "module" ? (
            <Button className="press" asChild>
              <Link to="/modules/$moduleId" params={{ moduleId: target.moduleId }}>
                <Layers /> Open module
              </Link>
            </Button>
          ) : null;
          return actionNode ? (
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:max-w-[45%] sm:justify-end">
              {actionNode}
            </div>
          ) : null;
        })()}
      </div>

      <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 xl:grid-cols-12 stagger">
        {show("srs") && decks.length > 0 && (
          <Widget
            id="srs"
            title="Review schedule"
            icon={Brain}
            onHide={hide}
            className="md:col-span-2 xl:col-span-12 anim-fade-up"
          >
            <SrsDashboardWidget decks={decks} />
          </Widget>
        )}

        {show("continue") && target && (
          <Widget
            id="continue"
            title="Continue studying"
            icon={Play}
            onHide={hide}
            className="md:col-span-2 xl:col-span-7 anim-fade-up"
          >
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="truncate font-display text-xl font-bold">{target.title}</p>
                <p className="truncate text-xs text-muted-foreground">{target.subtitle}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {target.kind === "deck" ? (
                  <>
                    <Button asChild className="min-h-[44px] anim-fade-up press">
                      <Link
                        to="/study/$deckId"
                        params={{ deckId: target.deckId }}
                        search={{
                          part: undefined,
                          stageId: target.stageId,
                          activityId: undefined,
                        }}
                      >
                        Study
                      </Link>
                    </Button>
                    <Button variant="outline" asChild className="min-h-[44px] anim-fade-up press">
                      <Link to="/quiz">Quiz</Link>
                    </Button>
                  </>
                ) : target.kind === "course" ? (
                  <Button asChild className="min-h-[44px] anim-fade-up press">
                    <Link to="/courses/$courseId" params={{ courseId: target.courseId }}>
                      Open course
                    </Link>
                  </Button>
                ) : (
                  <Button asChild className="min-h-[44px] anim-fade-up press">
                    <Link to="/modules/$moduleId" params={{ moduleId: target.moduleId }}>
                      Open module
                    </Link>
                  </Button>
                )}
              </div>
            </div>
            {target.progress && settings.showProgressBars && (
              <div className="mt-4 h-2.5 overflow-hidden rounded-full border-[2px] border-border bg-surface-2">
                <div
                  className="h-full rounded-full bg-primary anim-fade-up"
                  style={{
                    width: `${(target.progress.done / Math.max(1, target.progress.total)) * 100}%`,
                  }}
                />
              </div>
            )}
          </Widget>
        )}

        {show("goal") && (
          <Widget
            id="goal"
            title="Today's goal"
            icon={Target}
            onHide={hide}
            className="xl:order-[-4] xl:col-span-3 widget-sky anim-fade-up"
            tone="sky"
          >
            <p className="font-display text-3xl font-bold tabular-nums anim-pop">
              {todayCount}
              <span className="text-base text-ink/60 dark:text-foreground/70">
                {" "}
                / {settings.dailyGoal}
              </span>
            </p>
            {settings.showProgressBars && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/15 dark:bg-black/15">
                <div
                  className="h-full rounded-full bg-ink anim-fade-up dark:bg-foreground"
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            )}
            <p
              className={cn(
                "mt-2 text-xs font-bold dark:text-foreground/80",
                goalMet ? "text-ink dark:text-foreground" : "text-ink/70",
              )}
            >
              {goalMet
                ? "Goal reached today 🎉"
                : `${settings.dailyGoal - todayCount} more question${settings.dailyGoal - todayCount === 1 ? "" : "s"} to go`}
            </p>
          </Widget>
        )}

        {show("subjects") && rows.length > 0 && (
          <Widget
            id="subjects"
            title="Your subjects"
            icon={BookOpen}
            onHide={hide}
            className="md:col-span-2 xl:col-span-5 anim-fade-up"
          >
            <div className="grid gap-3 sm:grid-cols-2 stagger">
              {rows.map((s) => {
                const bar = subjectRowProgress(s);
                return (
                  <Link
                    key={s.subject}
                    to="/decks"
                    search={{ q: s.subject }}
                    className="rounded-xl border border-border/70 bg-surface p-2.5 transition-all hover:border-primary/40 hover:bg-surface-hover anim-fade-up press"
                  >
                    <p className="text-sm font-bold">{s.subject}</p>
                    <p className="mt-1 text-xs font-medium text-muted-foreground">
                      {subjectRowLabel(s)}
                    </p>
                    {settings.showProgressBars && bar && (
                      <div className="mt-2 h-2 overflow-hidden rounded-full border-[2px] border-border bg-surface-2">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${(bar.done / bar.total) * 100}%` }}
                        />
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          </Widget>
        )}

        {show("level") && (
          <Widget
            id="level"
            title="Level & XP"
            icon={Zap}
            onHide={hide}
            className="xl:order-[-3] xl:col-span-3 widget-grape anim-fade-up"
            tone="grape"
          >
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
              <span className="font-display text-3xl font-bold tabular-nums anim-pop">
                Lv {level}
              </span>
              <span className="text-xs font-bold text-ink/70 dark:text-foreground/80">
                {intoLevel}/{needed} XP
              </span>
            </div>
            {settings.showProgressBars && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/15 dark:bg-black/15">
                <div
                  className="h-full rounded-full bg-ink dark:bg-foreground"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            <p className="mt-2 text-xs font-bold text-ink/70 dark:text-foreground/80">
              {progress.lifetimeXp.toLocaleString()} lifetime XP
            </p>
          </Widget>
        )}

        {show("streak") && (
          <Widget
            id="streak"
            title="Study streak"
            icon={Flame}
            onHide={hide}
            className="xl:order-[-2] xl:col-span-3 widget-coral anim-fade-up"
            tone="coral"
          >
            <p className="font-display text-3xl font-bold tabular-nums anim-pop">
              {progress.streak} days
            </p>
            <p className="mt-2 text-xs font-bold text-ink/70 dark:text-foreground/80">
              Longest {progress.longestStreak} · {formatDuration(progress.studyTimeMs)} studied
            </p>
          </Widget>
        )}

        {show("due") && decks.length > 0 && (
          <Widget
            id="due"
            title="Cards due"
            icon={Clock}
            onHide={hide}
            className="xl:order-[-1] xl:col-span-3 widget-lemon anim-fade-up"
            tone="lemon"
          >
            <p className="font-display text-3xl font-bold tabular-nums anim-pop">{dueNow}</p>
            <p className="mt-2 text-xs font-bold text-ink/70 dark:text-foreground/80">
              due now · {unmastered} still unmastered · {accuracy}% lifetime accuracy
            </p>
            {dueNow > 0 && (
              <Link
                to="/review"
                className="mt-2 inline-block text-xs font-bold text-ink underline underline-offset-4 anim-fade-up hover:anim-float dark:text-foreground"
              >
                Start review →
              </Link>
            )}
          </Widget>
        )}

        {show("activity") && (
          <Widget
            id="activity"
            title="Recent activity"
            icon={BarChart3}
            onHide={hide}
            className="md:col-span-2 xl:col-span-7 anim-fade-up"
          >
            {history.length ? (
              <ul className="space-y-2 stagger">
                {history.slice(0, 5).map((h) => (
                  <li
                    key={h.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface-2 px-3 py-1.5 text-sm anim-fade-up transition-colors hover:bg-surface-hover press"
                  >
                    <span className="truncate">
                      <span className="font-bold capitalize">{h.mode}</span> ·{" "}
                      {h.deckTitles.join(", ") || "Mixed"}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {h.correct}/{h.answered} · +{h.xpEarned} XP
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No sessions yet.</p>
            )}
          </Widget>
        )}

        {show("weak") && (
          <Widget
            id="weak"
            title="Weak topics"
            icon={TrendingDown}
            onHide={hide}
            className="xl:col-span-5 widget-pink anim-fade-up"
          >
            {weak.length ? (
              <ul className="space-y-2 text-sm stagger">
                {weak.map((w) => (
                  <li
                    key={w.concept}
                    className="flex items-center justify-between gap-2 anim-fade-up"
                  >
                    <span className="truncate">
                      <MathText text={w.concept} />
                    </span>
                    <span className="shrink-0 text-xs text-destructive">
                      {Math.round(w.acc * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Answer more questions to surface trends.
              </p>
            )}
          </Widget>
        )}

        <DashboardSocialCards show={show} hide={hide} />

        {show("decks") && decks.length > 0 && (
          <Widget
            id="decks"
            title="Recent decks"
            icon={Library}
            onHide={hide}
            className="md:col-span-2 xl:col-span-8 anim-fade-up"
          >
            <div className="grid gap-3 sm:grid-cols-2 stagger">
              {[...decks]
                .sort((a, b) => (b.lastStudiedAt ?? b.createdAt) - (a.lastStudiedAt ?? a.createdAt))
                .slice(0, 4)
                .map((d) => (
                  <Link
                    key={d.id}
                    to="/decks/$deckId"
                    params={{ deckId: d.id }}
                    className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-surface p-2.5 transition-all hover:border-primary/40 hover:bg-surface-hover anim-fade-up press"
                  >
                    <span
                      className="size-9 shrink-0 rounded-lg border-[2px] border-border"
                      style={{ background: d.color }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{d.title}</span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        {d.questions.length} questions
                        <SrsDueChip deck={d} />
                      </span>
                    </span>
                  </Link>
                ))}
            </div>
          </Widget>
        )}

        {show("courses") && (courseList.length > 0 || moduleList.length > 0) && (
          <Widget
            id="courses"
            title="Courses & modules"
            icon={GraduationCap}
            onHide={hide}
            className="md:col-span-2 xl:col-span-8 anim-fade-up"
          >
            <div className="grid gap-3 sm:grid-cols-2 stagger">
              {courseList.map((c) => {
                const stats = courseStats(c, courseProgress[c.id]);
                return (
                  <Link
                    key={c.id}
                    to="/courses/$courseId"
                    params={{ courseId: c.id }}
                    className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-surface p-2.5 transition-all hover:border-primary/40 hover:bg-surface-hover anim-fade-up press"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border-[2px] border-border bg-surface-2 text-lg">
                      {c.emoji || "📘"}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{c.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {c.modules.length} modules · {stats.completedLessons}/{stats.lessons}{" "}
                        lessons · {c.subject}
                      </span>
                    </span>
                  </Link>
                );
              })}
              {moduleList.map((m) => (
                <Link
                  key={m.id}
                  to="/modules/$moduleId"
                  params={{ moduleId: m.id }}
                  className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-surface p-2.5 transition-all hover:border-primary/40 hover:bg-surface-hover anim-fade-up press"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border-[2px] border-border bg-surface-2 text-lg">
                    {m.emoji || "📦"}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{m.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {m.questions.length} questions · {m.subject}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            <Link
              to="/courses"
              className="mt-3 inline-block text-xs text-primary hover:underline anim-fade-up"
            >
              View all courses →
            </Link>
          </Widget>
        )}

        {show("papers") && paperList.length > 0 && (
          <Widget
            id="papers"
            title="Papers"
            icon={FileText}
            onHide={hide}
            className="xl:col-span-4 anim-fade-up"
          >
            <ul className="space-y-2 stagger">
              {paperList.map((p) => {
                const best = bestSitting(p);
                return (
                  <li key={p.id} className="anim-fade-up">
                    <Link
                      to="/papers"
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface-2 px-3 py-1.5 text-sm transition-colors hover:bg-surface-hover press"
                    >
                      <span className="truncate font-bold">{p.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {p.questions.length} questions ·{" "}
                        {best ? `best ${best.percentage}%` : "no sittings yet"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Widget>
        )}

        {show("achievements") && (
          <Widget
            id="achievements"
            title="Achievements"
            icon={Trophy}
            onHide={hide}
            className="xl:col-span-4 anim-fade-up"
          >
            <p className="font-display text-2xl font-bold anim-pop">
              {unlocked.length}
              <span className="text-base text-muted-foreground"> / {ACHIEVEMENTS.length}</span>
            </p>
            <Link
              to="/achievements"
              className="mt-2 inline-block text-xs text-primary hover:underline anim-fade-up"
            >
              View all →
            </Link>
          </Widget>
        )}

        {show("stats") && (
          <Widget
            id="stats"
            title="Lifetime stats"
            icon={BarChart3}
            onHide={hide}
            className="md:col-span-2 xl:col-span-4 anim-fade-up"
          >
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm stagger">
              <div className="anim-fade-up">
                <dt className="text-xs text-muted-foreground">Answered</dt>
                <dd className="font-semibold">{progress.totalAnswered}</dd>
              </div>
              <div className="anim-fade-up">
                <dt className="text-xs text-muted-foreground">Correct</dt>
                <dd className="font-semibold text-success">{progress.totalCorrect}</dd>
              </div>
              <div className="anim-fade-up">
                <dt className="text-xs text-muted-foreground">Quizzes</dt>
                <dd className="font-semibold">{progress.quizzesCompleted}</dd>
              </div>
              <div className="anim-fade-up">
                <dt className="text-xs text-muted-foreground">Best combo</dt>
                <dd className="font-semibold">{progress.bestCombo}</dd>
              </div>
            </dl>
          </Widget>
        )}

        {show("schedule") && timetable.length > 0 && (
          <Widget
            id="schedule"
            title="Today's schedule"
            icon={CalendarDays}
            onHide={hide}
            className="md:col-span-2 xl:col-span-7 anim-fade-up"
          >
            {todayList.length ? (
              <ul className="space-y-2 stagger">
                {todayList.map((s) => {
                  const mark =
                    current?.slot.id === s.id ? (current.kind === "now" ? "Now" : "Next") : null;
                  return (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface-2 px-3 py-1.5 text-sm anim-fade-up"
                    >
                      <span className="truncate">
                        <span className="font-bold">{s.title}</span>
                        {s.subject ? ` · ${s.subject}` : ""}
                        {s.room ? ` · ${s.room}` : ""}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        {mark && (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-bold text-primary">
                            {mark}
                          </span>
                        )}
                        {prettyTime(s.start)}–{prettyTime(s.end)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nothing scheduled today.{" "}
                <Link to="/timetable" className="text-primary hover:underline">
                  Plan your week →
                </Link>
              </p>
            )}
          </Widget>
        )}

        {show("notebooks") && notebookList.length > 0 && (
          <Widget
            id="notebooks"
            title="Notebooks"
            icon={NotebookPen}
            onHide={hide}
            className="xl:col-span-5 anim-fade-up"
          >
            <div className="grid gap-3 sm:grid-cols-2 stagger">
              {notebookList.map((n) => (
                <Link
                  key={n.id}
                  to="/notes/$notebookId"
                  params={{ notebookId: n.id }}
                  className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-surface p-2.5 transition-all hover:border-primary/40 hover:bg-surface-hover anim-fade-up press"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border-[2px] border-border bg-surface-2 text-lg">
                    {n.emoji || "📓"}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{n.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {n.pageIds.length} pages
                      {n.subject ? ` · ${n.subject}` : ""}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            <Link
              to="/notes"
              className="mt-3 inline-block text-xs text-primary hover:underline anim-fade-up"
            >
              View all notebooks →
            </Link>
          </Widget>
        )}
      </div>

      {hidden.length > 0 && (
        <p className="mt-6 text-xs text-muted-foreground">
          {hidden.length} widget{hidden.length === 1 ? "" : "s"} hidden ·{" "}
          <button
            className="text-primary hover:underline"
            onClick={() => updateSettings({ hiddenWidgets: [] })}
          >
            reset layout
          </button>
        </p>
      )}
    </div>
  );
}
