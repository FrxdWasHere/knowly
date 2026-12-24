import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Flame,
  Zap,
  Target,
  Library,
  LayoutGrid,
  Trophy,
  Clock,
  TrendingDown,
  Play,
  RotateCcw,
  EyeOff,
  BarChart3,
  BookOpen,
  Brain,
  NotebookPen,
  Pencil,
  GraduationCap,
  FileText,
  CalendarDays,
  Layers,
  GripVertical,
  Settings2,
  Check,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonCard, SkeletonLines } from "@/components/ui/skeleton";
import { Sparkline } from "@/components/ui/sparkline";
import { Tooltip } from "@/components/ui/tooltip";
import { StudyHeatmap, StudyWeekBars } from "@/components/dashboard/study-heatmap";
import { SrsDashboardWidget } from "@/components/srs/srs-dashboard-widget";
import { ExamReadinessPanel } from "@/components/srs/exam-readiness-panel";
import { SrsDueChip } from "@/components/srs/srs-status-badge";
import { LauncherGrid, LauncherHeading } from "@/components/dashboard/launcher";
import { LauncherEditor } from "@/components/dashboard/launcher-editor";
import {
  DEFAULT_LAUNCHER,
  EMPTY_LAUNCHER,
  addLauncherApp,
  hasCustomLauncherApps,
  launcherIconsForSelection,
  moveLauncherApp,
  normalizeLauncherApps,
  rankLauncherIcons,
  removeLauncherApp,
  resolveLauncherIcons,
} from "@/lib/dashboard-launcher";
import { collectDue } from "@/lib/srs";
import { useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";
import { DashboardSections } from "@/components/dashboard/dashboard-sections";
import { useDashboardHeightSteps } from "@/hooks/use-dashboard-height-steps";
import { toast } from "sonner";
import { currentStreak, levelFromXp, ACHIEVEMENTS } from "@/lib/gamification";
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
import {
  DEFAULT_DASHBOARD_LAYOUT,
  hasCustomDashboardLayout,
  movePanel,
  panelSpanClass,
  resetPanelSpan,
  resetPanelHeight,
  resolveDashboardLayout,
  setPanelSpan,
  setPanelHeight,
  spanFromWidth,
  type DashboardLayout,
  type DashboardPanelChrome,
  type DashboardPanelId,
} from "@/lib/dashboard-layout";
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

/** Human-readable names for the dashboard panels (hide toasts, drag/resize labels). */
const PANEL_TITLES: Record<string, string> = {
  launcher: "Launcher",
  srs: "Review schedule",
  continue: "Continue studying",
  goal: "Today's goal",
  subjects: "Your subjects",
  level: "Level & XP",
  streak: "Study streak",
  due: "Cards due",
  "exam-readiness": "Exam readiness",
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

function Widget({
  id,
  title,
  icon: Icon,
  children,
  className,
  onHide,
  chrome,
  actions,
  featured = false,
}: {
  id: string;
  title: string;
  icon: React.ElementType;
  children: ReactNode;
  className?: string;
  onHide: (id: string) => void;
  /** Grid position, width and drag/resize handles from the dashboard layout. */
  chrome: DashboardPanelChrome;
  /** Extra header controls (e.g. the launcher's Customise button). */
  actions?: ReactNode;
  featured?: boolean;
}) {
  const { ref, heightSteps } = useDashboardHeightSteps(chrome.heightSteps, Boolean(chrome.editing));
  const Title = chrome.sectioned ? "h3" : "h2";
  return (
    <section
      ref={ref}
      data-dashboard-panel={id}
      data-dashboard-height-steps={heightSteps}
      style={
        {
          order: chrome.sectioned ? undefined : chrome.order,
          height: chrome.heightSteps === undefined ? undefined : `${chrome.heightSteps * 24}px`,
        } as React.CSSProperties
      }
      className={cn(
        "dashboard-widget group relative min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5",
        featured && chrome.sectioned && "dashboard-featured",
        chrome.spanClass,
        chrome.heightSteps !== undefined && "dashboard-widget-resizable",
        // While dragging, the panel lets the pointer see through it so
        // elementFromPoint finds the panel underneath (the grip itself
        // keeps pointer capture, so the drag keeps flowing).
        chrome.dragging && "pointer-events-none z-20 opacity-60 shadow-float",
        className,
      )}
    >
      <div className="dashboard-widget-header mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {chrome.editing && (
            <button
              type="button"
              {...chrome.gripProps}
              className={cn(
                "hit-44-sm -ml-1.5 grid size-6 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground active:cursor-grabbing ",
              )}
            >
              <GripVertical className="size-4" />
            </button>
          )}
          <Title className="flex min-w-0 items-center gap-2 font-display text-base font-semibold tracking-tight text-foreground">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="leading-tight">{title}</span>
          </Title>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {chrome.editing && chrome.manualSize && (
            <Tooltip label="Reset to auto size">
              <button
                type="button"
                aria-label={`Reset ${title} to auto size`}
                onClick={chrome.onResetSize}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground ",
                )}
              >
                <RotateCcw className="size-3.5" />
              </button>
            </Tooltip>
          )}
          {chrome.editing && (
            <Tooltip label={`Hide ${title}`}>
              <button
                aria-label={`Hide ${title} widget`}
                onClick={() => onHide(id)}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground opacity-100 transition-colors hover:bg-surface-2 hover:text-foreground ",
                )}
              >
                <EyeOff className="size-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <section className="dashboard-widget-body">{children}</section>
      {chrome.editing && chrome.resizeProps && (
        <button
          type="button"
          {...chrome.resizeProps}
          className="hit-44-sm absolute bottom-1.5 right-1.5 hidden size-6 cursor-nwse-resize touch-none place-items-center rounded-full text-muted-foreground hover:bg-surface-2 xl:grid"
        >
          <span className="block size-2.5 border-b-2 border-r-2 border-current" aria-hidden />
        </button>
      )}
    </section>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * Tremor-style progress circle, reimplemented in plain SVG on the
 * existing tokens (Tremor blocks are Apache-2.0/MIT; vocabulary only,
 * no code or dependency taken). Static by design — the arc is a
 * figure, not an animation — so Potato Mode and reduced motion need
 * no special case, and Chromium 109 paints token strokes as-is.
 * The centre carries the real number; the arc never stands alone.
 */

function Dashboard() {
  const { state, updateSettings } = useKnowly();
  const { user } = useAuth();
  const {
    decks,
    courses,
    modules,
    courseProgress,
    moduleProgress,
    papers,
    cheatSheets,
    timetable,
    journal,
    results,
    templates,
    progress,
    history,
    settings,
  } = state;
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
  // The user's pinned launcher selection (empty = rank by usage).
  const customLauncherApps = settings.launcherApps;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const hide = (id: string) => {
    updateSettings({ hiddenWidgets: [...hidden, id] });
    // The eye icon gives no feedback on its own; say what happened and
    // offer a way back, since "Reset layout" at the foot of the page is
    // easy to miss.
    const title = PANEL_TITLES[id] ?? "Widget";
    toast.success(`${title} widget hidden`, {
      action: {
        label: "Undo",
        onClick: () => updateSettings({ hiddenWidgets: hiddenRef.current.filter((w) => w !== id) }),
      },
    });
  };
  const show = (id: string) => !hidden.includes(id);

  // ---- Dashboard layout: order + manual sizes, persisted in settings ----
  // The saved layout is minimal (only moved panels and manual spans);
  // resolve fills in unplaced panels and default spans, so a user with no
  // saved layout sees exactly the dashboard as shipped. Default spans make
  // the visible widgets line up in tile bands; a manual resize overrides
  // one panel's width and height, and clearing it restores the defaults.
  const savedLayout: DashboardLayout = settings.dashboardLayout;
  const resolved = resolveDashboardLayout(savedLayout);
  const gridRef = useRef<HTMLDivElement>(null);
  // Live drag/resize previews: applied on top of the saved layout while
  // the pointer is down, committed to settings on pointer-up.
  const [previewOrder, setPreviewOrder] = useState<DashboardPanelId[] | null>(null);
  // Ref mirror of previewOrder: the pointer-up handler can fire before the
  // last pointer-move's setState has re-rendered, so the commit reads the
  // ref, not the (possibly stale) state closure.
  const previewOrderRef = useRef<DashboardPanelId[] | null>(null);
  const applyPreviewOrder = (next: DashboardPanelId[] | null) => {
    previewOrderRef.current = next;
    setPreviewOrder(next);
  };
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [dragId, setDragId] = useState<DashboardPanelId | null>(null);
  const [previewSpans, setPreviewSpans] = useState<Partial<
    Record<DashboardPanelId, number>
  > | null>(null);
  const [previewHeights, setPreviewHeights] = useState<Partial<
    Record<DashboardPanelId, number>
  > | null>(null);
  const dragRef = useRef<DashboardPanelId | null>(null);
  const resizeRef = useRef<{
    id: DashboardPanelId;
    startX: number;
    startSpan: number;
    startY: number;
    startHeight: number;
    colWidth: number;
    latestSpan: number;
    latestHeight: number;
  } | null>(null);
  const displayOrder = previewOrder ?? resolved.order;

  const commitOrder = (order: DashboardPanelId[]) => {
    if (order.join("|") === resolved.order.join("|")) return;
    updateSettings({
      dashboardLayout: { order, spans: savedLayout.spans, heights: savedLayout.heights ?? {} },
    });
  };
  const commitSpan = (id: DashboardPanelId, span: number) => {
    updateSettings({ dashboardLayout: setPanelSpan(savedLayout, id, span) });
  };
  const commitHeight = (id: DashboardPanelId, height: number) => {
    updateSettings({ dashboardLayout: setPanelHeight(savedLayout, id, height) });
  };

  const beginDrag = (id: DashboardPanelId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = id;
    setDragId(id);
  };
  const moveDrag = (id: DashboardPanelId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current !== id) return;
    const target = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-dashboard-panel]");
    const targetId = target?.getAttribute("data-dashboard-panel") as DashboardPanelId | null;
    // Read the order from the ref: rapid pointermoves can arrive before
    // the last preview's re-render, and the render closure would be stale.
    const base = previewOrderRef.current ?? resolved.order;
    if (!target || !targetId || targetId === id || !base.includes(targetId)) return;
    const rect = target.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    const from = base.indexOf(id);
    let to = base.indexOf(targetId) + (after ? 1 : 0);
    if (from < to) to -= 1;
    const next = movePanel(base, id, to);
    if (next.join("|") !== base.join("|")) applyPreviewOrder(next);
  };
  const endDrag = (id: DashboardPanelId) => () => {
    if (dragRef.current !== id) return;
    dragRef.current = null;
    setDragId(null);
    const preview = previewOrderRef.current;
    if (preview) {
      commitOrder(preview);
      applyPreviewOrder(null);
    }
  };
  const cancelDrag = (id: DashboardPanelId) => () => {
    if (dragRef.current !== id) return;
    dragRef.current = null;
    setDragId(null);
    applyPreviewOrder(null);
  };
  const moveWithKeyboard =
    (id: DashboardPanelId) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      const index = resolved.order.indexOf(id);
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        if (index <= 0) return;
        e.preventDefault();
        commitOrder(movePanel(resolved.order, id, index - 1));
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        if (index >= resolved.order.length - 1) return;
        e.preventDefault();
        commitOrder(movePanel(resolved.order, id, index + 1));
      }
    };

  // Resizing maps a dragged width onto the 12-column grid, so it only
  // applies at the xl breakpoint; below that the handle is hidden and
  // beginResize refuses to start.
  const beginResize = (id: DashboardPanelId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!window.matchMedia("(min-width: 1280px)").matches) return;
    const grid = gridRef.current;
    if (!grid) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const gridWidth = grid.getBoundingClientRect().width;
    const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 12;
    const colWidth = (gridWidth + gap) / 12;
    const startSpan = previewSpans?.[id] ?? resolved.spans[id];
    const panel = e.currentTarget.closest<HTMLElement>("[data-dashboard-panel]");
    const naturalHeight = Number(panel?.dataset.dashboardHeightSteps) || 5;
    const startHeight = previewHeights?.[id] ?? resolved.heights[id] ?? naturalHeight;
    resizeRef.current = {
      id,
      startX: e.clientX,
      startSpan,
      startY: e.clientY,
      startHeight,
      colWidth,
      latestSpan: startSpan,
      latestHeight: startHeight,
    };
  };
  const moveResize = (id: DashboardPanelId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.id !== id) return;
    const span = spanFromWidth(
      resize.startSpan * resize.colWidth + (e.clientX - resize.startX),
      resize.colWidth * 12,
    );
    resize.latestSpan = span;
    const height = Math.min(
      48,
      Math.max(5, Math.round(resize.startHeight + (e.clientY - resize.startY) / 24)),
    );
    resize.latestHeight = height;
    setPreviewSpans((prev) => ({ ...(prev ?? {}), [id]: span }));
    setPreviewHeights((prev) => ({ ...(prev ?? {}), [id]: height }));
  };
  const clearPreviewSpan = (id: DashboardPanelId) => {
    setPreviewSpans((prev) => {
      if (!prev || !(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return Object.keys(next).length ? next : null;
    });
  };
  const clearPreviewHeight = (id: DashboardPanelId) => {
    setPreviewHeights((prev) => {
      if (!prev || !(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return Object.keys(next).length ? next : null;
    });
  };
  const endResize = (id: DashboardPanelId) => () => {
    const resize = resizeRef.current;
    if (!resize || resize.id !== id) return;
    resizeRef.current = null;
    clearPreviewSpan(id);
    clearPreviewHeight(id);
    let nextLayout = savedLayout;
    let changed = false;
    if (resize.latestSpan !== resolved.spans[id]) {
      nextLayout = setPanelSpan(nextLayout, id, resize.latestSpan);
      changed = true;
    }
    if (resize.latestHeight !== resize.startHeight) {
      nextLayout = setPanelHeight(nextLayout, id, resize.latestHeight);
      changed = true;
    }
    if (changed) updateSettings({ dashboardLayout: nextLayout });
  };
  const cancelResize = (id: DashboardPanelId) => () => {
    if (!resizeRef.current || resizeRef.current.id !== id) return;
    resizeRef.current = null;
    clearPreviewSpan(id);
    clearPreviewHeight(id);
  };
  const resizeWithKeyboard =
    (id: DashboardPanelId) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        commitSpan(id, resolved.spans[id] - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        commitSpan(id, resolved.spans[id] + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const naturalHeight =
          Number(
            e.currentTarget.closest<HTMLElement>("[data-dashboard-panel]")?.dataset
              .dashboardHeightSteps,
          ) || 5;
        commitHeight(id, Math.max(5, (resolved.heights[id] ?? naturalHeight) - 1));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const naturalHeight =
          Number(
            e.currentTarget.closest<HTMLElement>("[data-dashboard-panel]")?.dataset
              .dashboardHeightSteps,
          ) || 5;
        commitHeight(id, (resolved.heights[id] ?? naturalHeight) + 1);
      }
    };

  const chromeFor = (id: DashboardPanelId): DashboardPanelChrome => {
    const span = previewSpans?.[id] ?? resolved.spans[id];
    const height = previewHeights?.[id] ?? resolved.heights[id];
    const manualWidth = resolved.manualSpans.has(id) || previewSpans?.[id] !== undefined;
    const manualSize =
      manualWidth || resolved.manualHeights.has(id) || previewHeights?.[id] !== undefined;
    return {
      order: displayOrder.indexOf(id),
      editing: isEditingLayout,
      sectioned: !isEditingLayout && !hasCustomLayout,
      spanClass: panelSpanClass(id, span, manualWidth),
      heightSteps: height,
      dragging: dragId === id,
      manualSize,
      onResetSize: () => {
        updateSettings({
          dashboardLayout: resetPanelHeight(resetPanelSpan(savedLayout, id), id),
        });
      },
      gripProps: {
        "aria-label": `Drag to move ${PANEL_TITLES[id] ?? "widget"} widget`,
        onPointerDown: beginDrag(id),
        onPointerMove: moveDrag(id),
        onPointerUp: endDrag(id),
        onPointerCancel: cancelDrag(id),
        onKeyDown: moveWithKeyboard(id),
      },
      resizeProps: {
        "aria-label": `Resize ${PANEL_TITLES[id] ?? "widget"} tile width and height; arrow keys resize`,
        onPointerDown: beginResize(id),
        onPointerMove: moveResize(id),
        onPointerUp: endResize(id),
        onPointerCancel: cancelResize(id),
        onKeyDown: resizeWithKeyboard(id),
      },
    };
  };

  const hasCustomLayout = hasCustomDashboardLayout(savedLayout);
  const hasCustomLauncher = hasCustomLauncherApps(customLauncherApps);
  const resetLayout = () => {
    updateSettings({
      hiddenWidgets: [],
      dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
      launcherApps: [],
    });
  };

  // ---- Launcher customisation: the user's own app pick + order ----
  // The draft is the selection being edited (null = not editing). It
  // starts from the icons the user currently sees — the ranked set when
  // there is no saved selection — and is only persisted on Done, so
  // Cancel discards it. Reset clears the saved selection entirely,
  // which hands the launcher back to the most-used ranking.
  const [launcherDraft, setLauncherDraft] = useState<string[] | null>(null);
  const openLauncherEditor = () => setLauncherDraft(launcherIcons.map((i) => i.id));
  const saveLauncherEditor = () => {
    if (launcherDraft !== null) {
      updateSettings({ launcherApps: normalizeLauncherApps(launcherDraft) });
    }
    setLauncherDraft(null);
  };
  const resetLauncherApps = () => {
    updateSettings({ launcherApps: [] });
    setLauncherDraft(null);
  };

  const todayCount = progress.studyDays[dayKey()] ?? 0;
  const goalPct = Math.min(100, (todayCount / Math.max(1, settings.dailyGoal)) * 100);
  const target = continueTarget(state);
  const dueNow = collectDue(decks).length;
  const unmastered = decks.reduce((n, d) => n + (d.questions.length - d.masteredIds.length), 0);
  const totalCards = decks.reduce((n, d) => n + d.questions.length, 0);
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
  const todayTitle = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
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
  // The launcher ranks itself from local usage every render, so the icons
  // move as the user's habits change — no snapshot, no extra tracking.
  // Unless the user pinned their own selection: that replaces the ranking
  // wholesale (see resolveLauncherIcons), so a custom launcher never
  // reorders itself behind the user's back.
  const rankedLauncherIcons = rankLauncherIcons({
    history,
    results,
    decks,
    courseProgress,
    moduleProgress,
    papers,
    cheatSheets,
    timetable,
    journal,
    templates,
    notebooks: notebooks ?? [],
  });
  const launcherIcons = resolveLauncherIcons(customLauncherApps, rankedLauncherIcons);

  if (!hasContent && ((!state.onboardingComplete && !user) || notesLoading)) {
    if (notesLoading) {
      return (
        <div className="mx-auto max-w-3xl" aria-busy="true">
          <PageHeader eyebrow="Dashboard" title={todayTitle} description="Loading your library…" />
          <p className="sr-only" role="status">
            Checking what you have so far…
          </p>
          <div className="grid gap-4 sm:grid-cols-2" aria-hidden="true">
            <SkeletonCard />
            <SkeletonCard className="hidden sm:block" />
          </div>
          <SkeletonLines lines={2} className="mt-5 max-w-md" />
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader
          eyebrow="Dashboard"
          title={todayTitle}
          description={
            settings.focusSubjects.length
              ? `Nothing here yet. Start with ${settings.focusSubjects.slice(0, 3).join(", ")} — copy Knowly's instructions into the AI you already use, then bring the finished content back here.`
              : "Nothing here yet. Knowly writes the instructions for you — copy them into any AI you use, then bring the finished content back here."
          }
        />
        <LauncherHeading>Start here</LauncherHeading>
        <LauncherGrid icons={EMPTY_LAUNCHER} />
      </div>
    );
  }

  return (
    <div className="dashboard-root">
      <header className="dashboard-hero anim-fade-up">
        <section className="min-w-0 flex-1 basis-80">
          <h1 className="break-words font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Dashboard
          </h1>
          <p className="mt-1 text-base text-muted-foreground">
            {[hello, contextLine].filter(Boolean).join(" · ")}
          </p>
        </section>
        <section
          aria-label="Dashboard actions"
          className="flex min-w-0 flex-wrap items-center gap-3"
        >
          <time className="text-sm text-muted-foreground">{todayTitle}</time>
          {isEditingLayout ? (
            <>
              <Button variant="outline" size="sm" onClick={resetLayout}>
                <RotateCcw /> Reset layout
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setIsEditingLayout(false);
                  setLauncherDraft(null);
                }}
              >
                <Check /> Done
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setIsEditingLayout(true)}>
                <Settings2 /> Customize
              </Button>
              {dueNow > 0 && !show("due") ? (
                <Button asChild>
                  <Link to="/review">
                    <Brain /> Review {dueNow} due
                  </Link>
                </Button>
              ) : !show("continue") && target?.kind === "deck" ? (
                <Button asChild>
                  <Link
                    to="/study/$deckId"
                    params={{ deckId: target.deckId }}
                    search={{ part: undefined, stageId: target.stageId, activityId: undefined }}
                  >
                    <Play /> Study
                  </Link>
                </Button>
              ) : !show("continue") && target?.kind === "course" ? (
                <Button asChild>
                  <Link to="/courses/$courseId" params={{ courseId: target.courseId }}>
                    <GraduationCap /> Open course
                  </Link>
                </Button>
              ) : !show("continue") && target?.kind === "module" ? (
                <Button asChild>
                  <Link to="/modules/$moduleId" params={{ moduleId: target.moduleId }}>
                    <Layers /> Open module
                  </Link>
                </Button>
              ) : null}
            </>
          )}
        </section>
      </header>
      {isEditingLayout && (
        <p className="mb-4 text-sm text-muted-foreground">
          Drag widgets to reorder them or hide them with the eye control. On wider screens, use the
          corner handle to resize them.
        </p>
      )}

      <div
        ref={gridRef}
        data-layout={!isEditingLayout && !hasCustomLayout ? "sectioned" : "custom"}
        className={
          !isEditingLayout && !hasCustomLayout
            ? "dashboard-sections"
            : "bento-grid md:grid-cols-2 xl:grid-cols-12"
        }
      >
        <DashboardSections
          isCustom={isEditingLayout || hasCustomLayout}
          featuredId={dueNow > 0 && show("due") ? "due" : "continue"}
          community={<DashboardSocialCards show={show} hide={hide} chromeFor={chromeFor} />}
        >
          {show("launcher") && (
            <Widget
              id="launcher"
              title="Quick launch"
              icon={LayoutGrid}
              onHide={hide}
              chrome={chromeFor("launcher")}

              actions={
                isEditingLayout && launcherDraft === null ? (
                  <button
                    type="button"
                    aria-label="Customise launcher apps"
                    title="Customise launcher apps"
                    onClick={openLauncherEditor}
                    className="press inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground "
                  >
                    <Pencil className="size-3.5" aria-hidden /> Customise
                  </button>
                ) : undefined
              }
            >
              {launcherDraft === null ? (
                <LauncherGrid icons={launcherIcons} dueCount={dueNow} />
              ) : (
                <LauncherEditor
                  selected={launcherIconsForSelection(launcherDraft)}
                  available={DEFAULT_LAUNCHER.filter((d) => !launcherDraft.includes(d.id))}
                  onMove={(id, direction) =>
                    setLauncherDraft((prev) => (prev ? moveLauncherApp(prev, id, direction) : prev))
                  }
                  onRemove={(id) =>
                    setLauncherDraft((prev) => (prev ? removeLauncherApp(prev, id) : prev))
                  }
                  onAdd={(id) =>
                    setLauncherDraft((prev) => (prev ? addLauncherApp(prev, id) : prev))
                  }
                  onDone={saveLauncherEditor}
                  onReset={resetLauncherApps}
                  onCancel={() => setLauncherDraft(null)}
                />
              )}
            </Widget>
          )}

          {show("srs") && decks.length > 0 && (
            <Widget
              id="srs"
              title="Review schedule"
              icon={Brain}
              onHide={hide}
              chrome={chromeFor("srs")}
            >
              <SrsDashboardWidget
                decks={decks}
                dailyNewCardCap={state.settings.srs.dailyNewCardCap}
                compact
              />
            </Widget>
          )}

          {show("exam-readiness") && decks.length > 0 && (
            <Widget
              id="exam-readiness"
              title="Exam readiness"
              icon={CalendarDays}
              onHide={hide}
              chrome={chromeFor("exam-readiness")}
            >
              <ExamReadinessPanel decks={decks} />
            </Widget>
          )}

          {show("continue") && target && (
            <Widget
              id="continue"
              featured={dueNow === 0 || !show("due")}
              title="Continue studying"
              icon={Play}
              onHide={hide}
              chrome={chromeFor("continue")}
            >
              <div className="flex flex-col items-start gap-4">
                <div className="min-w-0">
                  <p className="break-words font-display text-2xl font-semibold tracking-tight text-foreground">
                    {target.title}
                  </p>
                  <p className="mt-1 truncate text-sm text-muted-foreground">{target.subtitle}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {target.kind === "deck" ? (
                    <>
                      <Button
                        asChild
                        variant={dueNow > 0 && show("due") ? "secondary" : "default"}
                        className="min-h-11"
                      >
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
                      <Button variant="outline" asChild className="min-h-[44px] press">
                        <Link to="/quiz">Quiz</Link>
                      </Button>
                    </>
                  ) : target.kind === "course" ? (
                    <Button
                      asChild
                      variant={dueNow > 0 && show("due") ? "secondary" : "default"}
                      className="min-h-11"
                    >
                      <Link to="/courses/$courseId" params={{ courseId: target.courseId }}>
                        Open course
                      </Link>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      variant={dueNow > 0 && show("due") ? "secondary" : "default"}
                      className="min-h-11"
                    >
                      <Link to="/modules/$moduleId" params={{ moduleId: target.moduleId }}>
                        Open module
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
              {target.progress && settings.showProgressBars && (
                <Progress
                  className="mt-4"
                  value={target.progress.done}
                  max={Math.max(1, target.progress.total)}
                  aria-label="Target progress"
                />
              )}
            </Widget>
          )}

          {show("goal") && (
            <Widget
              id="goal"
              title="Today's goal"
              icon={Target}
              onHide={hide}
              chrome={chromeFor("goal")}
            >
              <div>
                <div className="min-w-0">
                  <p className="kpi-value whitespace-nowrap text-3xl">
                    {todayCount}
                    <span className="text-base font-semibold text-muted-foreground">
                      {" "}
                      / {settings.dailyGoal}
                    </span>
                  </p>
                  <p className="mt-1 text-sm font-medium text-muted-foreground">
                    {Math.round(goalPct)}% of today's goal
                  </p>
                  {settings.showProgressBars && (
                    <Progress
                      className="mt-2"
                      value={todayCount}
                      max={Math.max(1, settings.dailyGoal)}
                      aria-label={`Today's goal: ${todayCount} of ${settings.dailyGoal} questions answered`}
                    />
                  )}
                  <p
                    className={cn(
                      "mt-1.5 text-sm",
                      goalMet ? "text-success" : "text-muted-foreground",
                    )}
                  >
                    {goalMet
                      ? "Goal reached today"
                      : `${settings.dailyGoal - todayCount} more question${settings.dailyGoal - todayCount === 1 ? "" : "s"} to go`}
                  </p>
                </div>
              </div>
            </Widget>
          )}

          {show("subjects") && rows.length > 0 && (
            <Widget
              id="subjects"
              title="Your subjects"
              icon={BookOpen}
              onHide={hide}
              chrome={chromeFor("subjects")}
            >
              <div className="grid gap-2">
                {rows.map((s) => {
                  const bar = subjectRowProgress(s);
                  return (
                    <Link
                      key={s.subject}
                      to="/decks"
                      search={{ q: s.subject }}
                      className="border-b border-border py-3 transition-colors last:border-b-0 hover:text-primary"
                    >
                      <p className="font-display text-base font-semibold">{s.subject}</p>
                      <p className="mt-1 text-xs font-medium text-muted-foreground">
                        {subjectRowLabel(s)}
                      </p>
                      {settings.showProgressBars && bar && (
                        <Progress
                          className="mt-3"
                          value={bar.done}
                          max={bar.total}
                          aria-label={`${s.subject} progress`}
                        />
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
              chrome={chromeFor("level")}
            >
              <div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="kpi-value whitespace-nowrap text-3xl">Lv {level}</span>
                    <span className="chip tabular-nums">
                      {intoLevel}/{needed} XP
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {progress.lifetimeXp.toLocaleString()} lifetime XP
                  </p>
                </div>
              </div>
            </Widget>
          )}

          {show("streak") && (
            <Widget
              id="streak"
              title="Study streak"
              icon={Flame}
              onHide={hide}
              chrome={chromeFor("streak")}
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className="kpi-value text-3xl">
                  {currentStreak(progress)}
                  <span className="text-base font-semibold text-muted-foreground"> days</span>
                </p>
                <span className="chip tabular-nums">Longest {progress.longestStreak}</span>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {formatDuration(progress.studyTimeMs)} studied in total
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-primary">
                  Study history
                </summary>
                <StudyWeekBars dayCounts={progress.studyDays} className="mt-3" />
                <StudyHeatmap dayCounts={progress.studyDays} weeks={16} className="mt-3" />
              </details>
            </Widget>
          )}

          {show("due") && decks.length > 0 && (
            <Widget
              id="due"
              title="Cards due"
              icon={Clock}
              onHide={hide}
              chrome={chromeFor("due")}
              featured={dueNow > 0}
            >
              <div>
                <div className="min-w-0">
                  <p className="kpi-value whitespace-nowrap text-3xl text-foreground">
                    {dueNow} <span className="text-base font-semibold">due</span>
                  </p>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {unmastered} still unmastered · {accuracy}% lifetime accuracy
                  </p>
                </div>
              </div>
              {dueNow > 0 && (
                <Button asChild size="sm" className="mt-3">
                  <Link to="/review">
                    <Brain /> Start review
                  </Link>
                </Button>
              )}
            </Widget>
          )}

          {show("activity") && (
            <Widget
              id="activity"
              title="Recent activity"
              icon={BarChart3}
              onHide={hide}
              chrome={chromeFor("activity")}
            >
              {history.length ? (
                <>
                  {history.filter((h) => h.answered > 0).length >= 2 && (
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-xs font-medium text-muted-foreground">
                        Accuracy, last {Math.min(12, history.filter((h) => h.answered > 0).length)}{" "}
                        sessions
                      </p>
                      <Sparkline
                        label={`Session accuracy trend across your last ${Math.min(12, history.filter((h) => h.answered > 0).length)} sessions`}
                        values={history
                          .filter((h) => h.answered > 0)
                          .slice(0, 12)
                          .reverse()
                          .map((h) => Math.round((h.correct / h.answered) * 100))}
                      />
                    </div>
                  )}
                  <ul className="space-y-2">
                    {history.slice(0, 5).map((h) => (
                      <li
                        key={h.id}
                        className="flex min-h-11 items-center justify-between gap-3 border-b border-border py-2.5 text-sm transition-colors last:border-b-0 hover:text-primary"
                      >
                        <span className="truncate">
                          <span className="font-semibold capitalize">{h.mode}</span> ·{" "}
                          {h.deckTitles.join(", ") || "Mixed"}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {h.correct}/{h.answered} · +{h.xpEarned} XP
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <EmptyState
                  compact
                  icon={BarChart3}
                  title="No sessions yet"
                  description="Finish a study session or quiz and it will show up here."
                />
              )}
            </Widget>
          )}

          {show("weak") && (
            <Widget
              id="weak"
              title="Weak topics"
              icon={TrendingDown}
              onHide={hide}
              chrome={chromeFor("weak")}
            >
              {weak.length ? (
                <ul className="space-y-2 text-sm">
                  {weak.map((w) => (
                    <li
                      key={w.concept}
                      className="panel-quiet flex min-h-11 items-center justify-between gap-2 px-3.5 py-2"
                    >
                      <span className="min-w-0 break-words">
                        <MathText text={w.concept} />
                      </span>
                      <span className="chip shrink-0 border-destructive/30 bg-destructive/10 font-mono text-destructive">
                        {Math.round(w.acc * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  compact
                  icon={TrendingDown}
                  title="No weak topics yet"
                  description="Answer more questions and the concepts that need work will surface here."
                />
              )}
            </Widget>
          )}

          {show("decks") && decks.length > 0 && (
            <Widget
              id="decks"
              title="Recent decks"
              icon={Library}
              onHide={hide}
              chrome={chromeFor("decks")}
            >
              <div className="grid gap-2">
                {[...decks]
                  .sort(
                    (a, b) => (b.lastStudiedAt ?? b.createdAt) - (a.lastStudiedAt ?? a.createdAt),
                  )
                  .slice(0, 4)
                  .map((d) => (
                    <Link
                      key={d.id}
                      to="/decks/$deckId"
                      params={{ deckId: d.id }}
                      className="flex min-w-0 items-center gap-3 border-b border-border py-3 transition-colors last:border-b-0 hover:text-primary"
                    >
                      <span
                        className="icon-tile size-10 shrink-0 border border-border"
                        style={{ background: d.color }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold" title={d.title}>
                          {d.title}
                        </span>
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
              chrome={chromeFor("courses")}
            >
              <div className="grid gap-2">
                {courseList.map((c) => {
                  const stats = courseStats(c, courseProgress[c.id]);
                  return (
                    <Link
                      key={c.id}
                      to="/courses/$courseId"
                      params={{ courseId: c.id }}
                      className="flex min-w-0 items-center gap-3 border-b border-border py-3 transition-colors last:border-b-0 hover:text-primary"
                    >
                      <span className="icon-tile size-10 shrink-0 border border-border text-lg">
                        {c.emoji || "📘"}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold" title={c.title}>
                          {c.title}
                        </span>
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
                    className="flex min-w-0 items-center gap-3 border-b border-border py-3 transition-colors last:border-b-0 hover:text-primary"
                  >
                    <span className="icon-tile size-10 shrink-0 border border-border text-lg">
                      {m.emoji || "📦"}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold" title={m.title}>
                        {m.title}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {m.questions.length} questions · {m.subject}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
              <Link
                to="/courses"
                className="press mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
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
              chrome={chromeFor("papers")}
            >
              <ul className="space-y-2">
                {paperList.map((p) => {
                  const best = bestSitting(p);
                  return (
                    <li key={p.id}>
                      <Link
                        to="/papers"
                        className="flex min-h-11 items-center justify-between gap-3 border-b border-border py-2.5 text-sm transition-colors last:border-b-0 hover:text-primary"
                      >
                        <span className="truncate font-semibold" title={p.title}>
                          {p.title}
                        </span>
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
              chrome={chromeFor("achievements")}
            >
              <p className="kpi-value">
                {unlocked.length}
                <span className="text-base text-muted-foreground"> / {ACHIEVEMENTS.length}</span>
              </p>
              <Link
                to="/achievements"
                className="press mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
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
              chrome={chromeFor("stats")}
            >
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <div>
                  <dt className="kpi-label">Answered</dt>
                  <dd className="kpi-value mt-1 text-xl">{progress.totalAnswered}</dd>
                </div>
                <div>
                  <dt className="kpi-label">Correct</dt>
                  <dd className="kpi-value mt-1 text-xl text-success">{progress.totalCorrect}</dd>
                </div>
                <div>
                  <dt className="kpi-label">Quizzes</dt>
                  <dd className="kpi-value mt-1 text-xl">{progress.quizzesCompleted}</dd>
                </div>
                <div>
                  <dt className="kpi-label">Best combo</dt>
                  <dd className="kpi-value mt-1 text-xl">{progress.bestCombo}</dd>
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
              chrome={chromeFor("schedule")}
            >
              {todayList.length ? (
                <ul className="space-y-2">
                  {todayList.map((s) => {
                    const mark =
                      current?.slot.id === s.id ? (current.kind === "now" ? "Now" : "Next") : null;
                    return (
                      <li
                        key={s.id}
                        className="panel-quiet flex min-h-11 items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                      >
                        <span className="truncate">
                          <span className="font-semibold">{s.title}</span>
                          {s.subject ? ` · ${s.subject}` : ""}
                          {s.room ? ` · ${s.room}` : ""}
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                          {mark && (
                            <span className="chip border-primary/25 bg-primary/10 text-primary">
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
                <EmptyState
                  compact
                  icon={CalendarDays}
                  title="Nothing scheduled today"
                  description="Your timetable has no classes for today."
                  action={
                    <Button variant="outline" size="sm" asChild className="min-h-11">
                      <Link to="/timetable">Plan your week</Link>
                    </Button>
                  }
                />
              )}
            </Widget>
          )}

          {show("notebooks") && notebookList.length > 0 && (
            <Widget
              id="notebooks"
              title="Notebooks"
              icon={NotebookPen}
              onHide={hide}
              chrome={chromeFor("notebooks")}
            >
              <div className="grid gap-2">
                {notebookList.map((n) => (
                  <Link
                    key={n.id}
                    to="/notes/$notebookId"
                    params={{ notebookId: n.id }}
                    className="flex min-w-0 items-center gap-3 border-b border-border py-3 transition-colors last:border-b-0 hover:text-primary"
                  >
                    <span className="icon-tile size-10 shrink-0 border border-border text-lg">
                      {n.emoji || "📓"}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold" title={n.title}>
                        {n.title}
                      </span>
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
                className="press mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
              >
                View all notebooks →
              </Link>
            </Widget>
          )}
        </DashboardSections>
      </div>

      {(hidden.length > 0 || hasCustomLayout || hasCustomLauncher) && (
        <p className="mt-6 text-xs text-muted-foreground">
          {hidden.length > 0
            ? `${hidden.length} widget${hidden.length === 1 ? "" : "s"} hidden · `
            : ""}
          <button
            className="press min-h-11 font-semibold text-primary hover:underline"
            onClick={resetLayout}
          >
            reset layout
          </button>
        </p>
      )}
    </div>
  );
}
