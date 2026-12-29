import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Library,
  BrainCircuit,
  Brain,
  Flame,
  Zap,
  PanelLeftClose,
  PanelLeft,
  Printer,
  Rocket,
  GraduationCap,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Table2,
  Target,
  Search,
  HardDrive,
  ArrowLeft,
  BookOpenCheck,
  CheckCircle2,
  Circle,
  FileQuestion,
  Pencil,
  Play,
  LogIn,
  LogOut,
  Cloud,
  Download,
  Swords,
} from "lucide-react";
import { useKnowly, useKnowlySelector } from "@/store/knowly";
import { isDeveloperModeUnlocked } from "@/lib/developer-mode";
import { useAuth } from "@/store/auth-context";
import { currentStreak, levelFromXp } from "@/lib/gamification";
import { collectDue } from "@/lib/srs";
import { courseStats, lessonProgress, nextLesson } from "@/lib/courses";
import type { Course } from "@/lib/types";
import { normalizeSidebarGroups } from "@/lib/sidebar-preferences";
import {
  getSharedDeckActiveTool,
  getSharedModuleActiveTool,
  type SharedModuleTool,
} from "@/lib/shared-view-tools";

export type { SharedModuleTool } from "@/lib/shared-view-tools";
import {
  NAV_GROUPS,
  getMobilePrimaryNavItems,
  isNavItemActive,
  type NavGroup,
  type NavItem,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { isFullBleedRoute } from "@/lib/full-bleed";
import { isPopupWindow } from "@/lib/popout";
import { Button } from "@/components/ui/button";
import { useRouteChangeFocus } from "@/hooks/use-route-change-focus";
import { NotificationBadge } from "@/components/social/notification-badge";
import {
  isSocialConfigured,
  listIncomingRequests,
  subscribeToFriendshipChanges,
} from "@/lib/social";
import { useWallpaperUrl } from "@/hooks/use-wallpaper-url";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { FontSizeStepper } from "@/components/font-size-stepper";
import { CopyrightNotice } from "@/components/copyright-notice";
import { BugReportForm } from "@/components/bug-report-form";
import { useImportPanel } from "@/lib/import-panel";

// Heavy, rarely-open surfaces load on first use, not with every route:
// the developer dashboard drags print papers + markdown + JSZip, the
// palette drags cmdk, the import panel drags every import validator.
const CommandPalette = lazy(() =>
  import("@/components/command-palette").then((m) => ({ default: m.CommandPalette })),
);
const ImportPanel = lazy(() =>
  import("@/components/import-panel").then((m) => ({ default: m.ImportPanel })),
);
const DeveloperDashboard = lazy(() =>
  import("@/components/developer-dashboard").then((m) => ({ default: m.DeveloperDashboard })),
);

function useCommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}
import { toast } from "sonner";
import { smoothScrollBehavior } from "@/lib/reduced-motion";

function resolveNavGroups(
  settings: { id: string; label: string; visible: boolean }[] | undefined,
): (NavGroup & { visible: boolean })[] {
  const saved = normalizeSidebarGroups(settings);
  const byId = new Map(saved.map((item) => [item.id, item]));
  const orderedIds = saved.map((item) => item.id);
  return orderedIds.flatMap((id) => {
    const group = NAV_GROUPS.find((item) => item.label === id);
    if (!group) return [];
    const custom = byId.get(id);
    return [
      {
        ...group,
        id,
        label: custom?.label.trim() || group.label,
        visible: custom?.visible ?? true,
      },
    ];
  });
}

/* Bound Edition nav: quiet rows on the docked rail. The active row is
 * a white sheet lifted off the rail with a short coral tick at its edge
 * — one accent, no filled block. Structure inspiration: shadcn sidebar
 * blocks and the 21st dashboard-shell shortlist (reimplemented, not
 * vendored; per-component licence unverified). */
const navLinkClass = (active: boolean) =>
  cn(
    "press group relative mb-0.5 flex items-center gap-2.5 rounded-[calc(var(--radius)*0.5)] px-2.5 py-2 text-sm transition-paper duration-(--motion-fast) [@media(pointer:coarse)]:min-h-11",
    active
      ? "bg-foreground font-semibold text-background shadow-[3px_3px_0_var(--primary)] dark:shadow-none"
      : "font-medium text-sidebar-foreground/70 hover:bg-surface-2 hover:text-foreground",
  );

const navIconClass = (active: boolean) =>
  cn(
    "grid size-8 shrink-0 place-items-center rounded-[calc(var(--radius)*0.4)] border transition-colors duration-(--motion-fast)",
    active
      ? "border-transparent bg-primary text-primary-foreground"
      : "border-border bg-surface text-muted-foreground group-hover:text-foreground",
  );

/** Quiet, always-labelled nav row: icon tile · name · one-line hint. */
function NavRow({
  item,
  active,
  dueCount,
  pendingFriendRequests,
}: {
  item: NavItem;
  active: boolean;
  dueCount?: number;
  /** Pending INCOMING friend requests — the red badge on Friends. */
  pendingFriendRequests?: number;
}) {
  const body = (
    <>
      <span className={navIconClass(active)}>
        <item.icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm leading-tight">{item.label}</span>
        {item.hint && (
          <span
            className={cn(
              "mt-0.5 block break-words text-[11px] font-normal leading-tight transition-colors",
              active ? "text-background/70" : "text-muted-foreground",
            )}
          >
            {item.hint}
          </span>
        )}
      </span>
      {item.to === "/review" && dueCount != null && dueCount > 0 && (
        <span className="press inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary/15 px-1.5 text-[10px] font-bold tabular-nums text-primary ring-1 ring-inset ring-primary/30">
          {dueCount > 99 ? "99+" : dueCount}
        </span>
      )}
      {item.to === "/friends" && pendingFriendRequests != null && (
        <NotificationBadge
          count={pendingFriendRequests}
          label={`${pendingFriendRequests} pending friend request${pendingFriendRequests === 1 ? "" : "s"}`}
        />
      )}
    </>
  );

  const title = item.hint ?? item.label;

  if (item.onClick) {
    return (
      <button
        type="button"
        onClick={item.onClick}
        title={title}
        className={cn(navLinkClass(active), "w-full text-left")}
      >
        {body}
      </button>
    );
  }

  return (
    <Link to={item.to} title={title} className={navLinkClass(active)}>
      {body}
    </Link>
  );
}

export type SharedDeckTool =
  | "details"
  | "study"
  | "arena"
  | "review"
  | "weak-spots"
  | "cram"
  | "quiz"
  | "exam"
  | "print"
  | "cards";

export interface SharedDeckViewOptions {
  kind: "deck";
  deckId: string;
  onNavigate: (tool: SharedDeckTool) => void;
}

export interface SharedModuleViewOptions {
  kind: "module";
  moduleId: string;
  onNavigate: (tool: SharedModuleTool) => void;
}

export type SharedViewOptions = SharedDeckViewOptions | SharedModuleViewOptions;

export function AppShell({
  children,
  sharedView = false,
}: {
  children: ReactNode;
  sharedView?: boolean | SharedViewOptions;
}) {
  const { state, updateSettings } = useKnowly();
  const { user, signOut, isDemoSession, demoProfile } = useAuth();
  const avatarUrl = useAvatarUrl(state.settings.avatarImage);
  const palette = useCommandPalette();
  const [paletteMounted, setPaletteMounted] = useState(false);
  useEffect(() => {
    if (palette.open) setPaletteMounted(true);
  }, [palette.open]);
  const importRequest = useImportPanel();
  const [importMounted, setImportMounted] = useState(false);
  useEffect(() => {
    if (importRequest.open) setImportMounted(true);
  }, [importRequest.open]);
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  // SPA navigation: move focus to the new <main> (audit D5).
  useRouteChangeFocus(pathname);
  // Full-bleed routes (chat) own the whole content area: no shell
  // padding, no footer — the page fills the space by flex instead of
  // approximating it with negative margins (which never quite reached
  // the edges and left the page framed).
  const fullBleed = isFullBleedRoute(pathname);
  const search = useRouterState({ select: (r) => r.location.searchStr });
  const collapsed = sharedView ? false : state.settings.sidebarCollapsed;
  const activeSharedTool =
    typeof sharedView === "object"
      ? sharedView.kind === "module"
        ? getSharedModuleActiveTool(pathname)
        : getSharedDeckActiveTool(pathname, search)
      : undefined;
  const navGroups: (NavGroup & { visible: boolean })[] =
    typeof sharedView === "object"
      ? sharedView.kind === "module"
        ? [
            {
              id: "this-module",
              label: "This module",
              icon: BookOpen,
              visible: true,
              items: [
                {
                  to: "/modules/",
                  label: "Full module view",
                  icon: Library,
                  exact: false,
                  active: activeSharedTool === "details",
                  onClick: () => sharedView.onNavigate("details"),
                  hint: "Open all module controls in your local workspace",
                },
              ],
            },
            {
              id: "module-tools",
              label: "Module tools",
              icon: Library,
              visible: true,
              items: [
                {
                  to: "/modules/",
                  label: "Print module",
                  icon: Printer,
                  exact: false,
                  active: activeSharedTool === "print",
                  onClick: () => sharedView.onNavigate("print"),
                },
                {
                  to: "/modules/",
                  label: "Export JSON",
                  icon: Download,
                  exact: false,
                  active: false,
                  onClick: () => sharedView.onNavigate("export"),
                },
                {
                  to: "/modules/",
                  label: "Mark complete",
                  icon: CheckCircle2,
                  exact: false,
                  active: false,
                  onClick: () => sharedView.onNavigate("complete"),
                },
              ],
            },
          ]
        : [
            {
              id: "this-deck",
              label: "This deck",
              icon: BookOpen,
              visible: true,
              items: [
                {
                  to: "/decks/",
                  label: "Full deck view",
                  icon: Library,
                  exact: false,
                  active: activeSharedTool === "details",
                  onClick: () => sharedView.onNavigate("details"),
                  hint: "Open all deck controls in your local workspace",
                },
              ],
            },
            {
              id: "study-this-deck",
              label: "Study this deck",
              icon: Brain,
              hint: "Try Knowly's study tools with this deck",
              visible: true,
              items: [
                {
                  to: "/study/",
                  label: "Study Rounds",
                  icon: Play,
                  exact: false,
                  active: activeSharedTool === "study",
                  onClick: () => sharedView.onNavigate("study"),
                },
                {
                  to: "/arena/",
                  label: "Arena Mode",
                  icon: Swords,
                  exact: false,
                  active: activeSharedTool === "arena",
                  onClick: () => sharedView.onNavigate("arena"),
                },
                {
                  to: "/review",
                  label: "Daily Review",
                  icon: Brain,
                  exact: false,
                  active: activeSharedTool === "review",
                  onClick: () => sharedView.onNavigate("review"),
                },
                {
                  to: "/review",
                  label: "Weak Spots",
                  icon: Target,
                  exact: false,
                  active: activeSharedTool === "weak-spots",
                  onClick: () => sharedView.onNavigate("weak-spots"),
                },
                {
                  to: "/cram",
                  label: "Cram Mode",
                  icon: Rocket,
                  exact: false,
                  active: activeSharedTool === "cram",
                  onClick: () => sharedView.onNavigate("cram"),
                },
                {
                  to: "/quiz",
                  label: "Practice Quiz",
                  icon: BrainCircuit,
                  exact: false,
                  active: activeSharedTool === "quiz",
                  onClick: () => sharedView.onNavigate("quiz"),
                },
                {
                  to: "/exam",
                  label: "Exam Simulator",
                  icon: GraduationCap,
                  exact: false,
                  active: activeSharedTool === "exam",
                  onClick: () => sharedView.onNavigate("exam"),
                },
                {
                  to: "/print",
                  label: "Print Exam",
                  icon: Printer,
                  exact: false,
                  active: activeSharedTool === "print",
                  onClick: () => sharedView.onNavigate("print"),
                },
              ],
            },
            {
              id: "deck-tools",
              label: "Deck tools",
              icon: Library,
              visible: true,
              items: [
                {
                  to: "/cards",
                  label: "Card Browser",
                  icon: Table2,
                  exact: false,
                  active: activeSharedTool === "cards",
                  onClick: () => sharedView.onNavigate("cards"),
                },
              ],
            },
          ]
      : sharedView === true
        ? [
            {
              id: "shared-resource",
              label: "Shared resource",
              icon: BookOpen,
              visible: true,
              items: [
                {
                  to: pathname,
                  label: "Resource",
                  icon: BookOpen,
                  exact: true,
                  onClick: () => window.scrollTo({ top: 0, behavior: smoothScrollBehavior() }),
                },
              ],
            },
          ]
        : resolveNavGroups(state.settings.sidebarGroups);
  const visibleNavGroups = navGroups.filter((group) => group.visible);
  // The palette lists every page even when its sidebar section is hidden.
  const paletteTargets = navGroups.flatMap((group) => group.items);
  const courseMatch = pathname.match(/^\/courses\/([^/]+)/);
  const activeCourse = courseMatch
    ? state.courses.find((course) => course.id === courseMatch[1])
    : undefined;
  const courseMode = Boolean(activeCourse);
  /** Sections stay open by default; a click on the heading tucks it away. */
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const activeGroupId = navGroups.find((group) =>
    group.items.some((item) => isNavItemActive(item, pathname, search, group.items)),
  )?.id;
  useEffect(() => {
    if (!activeGroupId) return;
    setClosedGroups((current) =>
      current.includes(activeGroupId) ? current.filter((id) => id !== activeGroupId) : current,
    );
  }, [activeGroupId, pathname]);
  const toggleGroup = (id: string) =>
    setClosedGroups((current) =>
      current.includes(id) ? current.filter((name) => name !== id) : [...current, id],
    );
  const { level, pct, intoLevel, needed } = levelFromXp(state.progress.lifetimeXp);
  const dueCount = useMemo(() => {
    const decks =
      typeof sharedView === "object" && sharedView.kind === "deck"
        ? state.decks.filter((deck) => deck.id === sharedView.deckId)
        : state.decks;
    return collectDue(decks).length;
  }, [sharedView, state.decks]);
  // Pending friend requests for the sidebar badge (5.2.3): the real
  // incoming-list length, loaded on sign-in and refreshed live when
  // friendships change. 0 (or unconfigured / signed-out) hides it. A demo
  // session counts as signed in here — the demo incoming list (Noah Kim)
  // is what the badge counts.
  const [pendingFriendRequests, setPendingFriendRequests] = useState(0);
  useEffect(() => {
    if (!isDemoSession && (!user || !isSocialConfigured())) {
      setPendingFriendRequests(0);
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      const result = await listIncomingRequests();
      if (!cancelled && result.ok) setPendingFriendRequests(result.data.length);
    };
    void refresh();
    const unsubscribe = subscribeToFriendshipChanges(() => void refresh());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [user, isDemoSession]);
  const density = state.settings.density;
  const pad =
    density === "compact"
      ? "p-2.5 sm:p-3 lg:p-4"
      : density === "spacious"
        ? "p-5 sm:p-7 lg:p-10"
        : "p-3 sm:p-4 lg:p-5";
  const wallpaper = useWallpaperUrl(state.settings.wallpaper);
  /** Mobile "More" popover: controlled, so it can close on an outside tap,
   *  Escape, or navigation. The old bare details element only closed when a
   *  link inside it was tapped, and its fixed panel could sit over content
   *  with no visible dismiss once the (non-sticky) nav bar scrolled away. */
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  // Navigating (pill or menu link) closes the menu.
  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      // Taps inside the panel (including the text-size stepper) or on the
      // trigger itself are not "outside" — the trigger's click toggles.
      if (moreMenuRef.current?.contains(target)) return;
      if (moreTriggerRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);
  /**
   * Mobile pills: the daily-loop destinations from navigation.ts, limited
   * to groups the user hasn't hidden. The shared (limited) view has its
   * own small nav — keep the old behaviour there (first item of the first
   * two groups), and use it as the fallback if every primary group is
   * hidden.
   */
  const mobilePrimaryItems =
    typeof sharedView === "object" || sharedView === true
      ? visibleNavGroups.slice(0, 2).flatMap((group) => group.items.slice(0, 1))
      : (() => {
          const visible = getMobilePrimaryNavItems().filter((item) =>
            visibleNavGroups.some((group) =>
              group.items.some((groupItem) => groupItem.to === item.to),
            ),
          );
          return visible.length > 0
            ? visible
            : visibleNavGroups.slice(0, 2).flatMap((group) => group.items.slice(0, 1));
        })();
  const mobileTotalItems = visibleNavGroups.reduce((count, group) => count + group.items.length, 0);
  const showMobileMore = mobileTotalItems > mobilePrimaryItems.length;
  // Pop-out windows (`?popup=1`, raw query string — see src/lib/popout.ts)
  // render just the page: no sidebar, no sticky header, no mobile nav, no
  // footer, no ImportPanel / CommandPalette / DeveloperDashboard. Each
  // page's own PageHeader/custom header survives because it renders
  // inside `children`. Mirrors how `fullBleed` already branches `main`'s
  // classes. Keep this after every hook in the component, so the early
  // return cannot break hook order.
  const popup = isPopupWindow();
  if (popup) {
    // The root route owns the single skip link; this branch only
    // provides its focusable main-content target.
    return (
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
    );
  }
  const mobilePillClass =
    "press relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold leading-tight text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-primary data-[status=active]:text-primary-foreground";
  const mobileMoreItemClass =
    "press relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground data-[status=active]:bg-surface-2 data-[status=active]:font-semibold data-[status=active]:text-foreground";
  const renderMobileItem = (item: NavItem, key: string, className: string, compact = false) => {
    const label = (
      <>
        <item.icon className="size-4 shrink-0" />
        <span className="max-w-full truncate">
          {compact ? (item.shortLabel ?? item.label) : item.label}
        </span>
        {item.to === "/review" && dueCount > 0 && (
          <span className="absolute right-2 top-1 inline-grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground">
            {dueCount > 99 ? "99+" : dueCount}
          </span>
        )}
        {item.to === "/friends" && pendingFriendRequests > 0 && (
          <span className="absolute right-2 top-1 inline-grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold tabular-nums text-destructive-foreground">
            {pendingFriendRequests > 99 ? "99+" : pendingFriendRequests}
          </span>
        )}
      </>
    );
    const title = item.hint ? `${item.label} — ${item.hint}` : item.label;
    return item.onClick ? (
      <button key={key} type="button" onClick={item.onClick} title={title} className={className}>
        {label}
      </button>
    ) : (
      <Link
        key={key}
        to={item.to}
        title={title}
        className={className}
        activeOptions={{ exact: item.to === "/dashboard" }}
      >
        {label}
      </Link>
    );
  };

  return (
    <div className="workspace relative flex min-h-dvh w-full">
      {/* No skip link here: the root route renders the single one
          before its outlet; this shell only provides the focusable
          main-content target below. */}
      {!sharedView && wallpaper && !state.settings.potatoMode && (
        <>
          <div
            aria-hidden
            className="anim-fade-in pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
            style={{
              backgroundImage: `url(${wallpaper})`,
              opacity: state.settings.wallpaperOpacity,
              filter: `blur(${state.settings.wallpaperBlur}px)`,
            }}
          />
          <div aria-hidden className="pointer-events-none fixed inset-0 z-0 bg-background/55" />
        </>
      )}
      {/* Docked sidebar (Fred, PR #74 round): flush with the left, top
          and bottom viewport edges — no floating-card inset, radius or
          shadow, just the hairline where it meets the content. It stays
          in flow as the flex row's first column (sticky, full height),
          so the content column is offset by exactly the rail's width in
          every state (expanded / collapsed / course) with no separate
          margin to drift, and the sticky header can never slide under
          it. Below md it stays hidden; the mobile nav bar takes over. */}
      <aside
        className={cn(
          "sticky left-0 top-0 z-10 hidden h-dvh shrink-0 self-start flex-col overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width] duration-(--motion-standard) md:flex",
          courseMode ? "w-64 lg:w-[288px]" : collapsed ? "w-[72px]" : "md:w-60 lg:w-[264px]",
        )}
      >
        {activeCourse ? (
          <CourseSidebar course={activeCourse} pathname={pathname} search={search} />
        ) : (
          <>
            <div
              className={cn(
                "relative flex items-center gap-3 px-5 pb-4 pt-6",
                collapsed && "justify-center px-3",
              )}
            >
              {" "}
              <span className="anim-pop grid size-11 shrink-0 place-items-center rounded-[calc(var(--radius)*0.5)] border-[1.5px] border-foreground bg-foreground shadow-[3px_3px_0_var(--primary)] dark:shadow-none">
                <Logo className="size-7 rounded-lg" />
              </span>
              {!collapsed && (
                <div className="anim-fade-in min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-[22px] font-bold leading-none tracking-[-0.04em]">
                      Knowly
                    </p>
                    <span className="size-1.5 rounded-full bg-success" />
                  </div>
                  {sharedView ? (
                    <p className="mt-1.5 truncate text-xs font-medium text-muted-foreground">
                      {typeof sharedView === "object"
                        ? sharedView.kind === "module"
                          ? "Module preview"
                          : "Deck preview"
                        : "Shared resource"}
                    </p>
                  ) : (
                    <p className="mt-1.5 inline-flex max-w-full items-center gap-1.5 truncate text-xs font-medium text-muted-foreground">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt="Your avatar"
                          className="size-3.5 shrink-0 rounded-sm object-cover"
                        />
                      ) : (
                        <span>{state.settings.avatarEmoji}</span>
                      )}
                      {state.settings.displayName}
                    </p>
                  )}
                </div>
              )}
            </div>

            <nav className="relative flex-1 overflow-y-auto px-3 pb-4">
              {collapsed ? (
                visibleNavGroups.map((group) => (
                  <div key={group.id} className="mt-6 space-y-0.5 first:mt-2">
                    {group.items.map((item, index) => {
                      const active = isNavItemActive(item, pathname, search, group.items);
                      const icon = (
                        <span className={cn(navIconClass(active), "relative")}>
                          <item.icon className="size-4" />
                          {item.to === "/friends" && pendingFriendRequests > 0 && (
                            <span
                              aria-hidden
                              className="absolute -right-1 -top-1 size-2.5 rounded-full bg-destructive"
                            />
                          )}
                        </span>
                      );
                      const title = item.hint ? `${item.label} — ${item.hint}` : item.label;
                      const button = item.onClick ? (
                        <button
                          key={`${group.id}-${item.to}-${item.label}-${index}`}
                          type="button"
                          onClick={item.onClick}
                          title={title}
                          aria-label={title}
                          className={cn(navLinkClass(active), "w-full justify-center px-2")}
                        >
                          {icon}
                        </button>
                      ) : (
                        <Link
                          key={`${group.id}-${item.to}-${item.label}-${index}`}
                          to={item.to}
                          title={title}
                          aria-label={title}
                          className={cn(navLinkClass(active), "justify-center px-2")}
                        >
                          {icon}
                        </Link>
                      );
                      return (
                        <div key={`${group.id}-${item.to}-${item.label}-${index}`}>{button}</div>
                      );
                    })}
                  </div>
                ))
              ) : (
                <>
                  {visibleNavGroups.map((group, groupIndex) => {
                    const closed = closedGroups.includes(group.id);
                    const hasActive = group.items.some((item) =>
                      isNavItemActive(item, pathname, search, group.items),
                    );
                    const panelId = `sidebar-section-${group.id.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`;
                    return (
                      <section key={group.id} className="mt-7 first:mt-2" aria-label={group.label}>
                        <button
                          type="button"
                          aria-expanded={!closed}
                          aria-controls={panelId}
                          title={group.hint ? `${group.label} — ${group.hint}` : group.label}
                          onClick={() => toggleGroup(group.id)}
                          className="press group/head mb-2 flex w-full items-center gap-1.5 rounded-xl px-3 py-1 text-left [@media(pointer:coarse)]:min-h-11"
                        >
                          <span
                            aria-hidden
                            className="font-mono text-[10px] font-bold tabular-nums text-primary"
                          >
                            {String(groupIndex + 1).padStart(2, "0")}
                          </span>
                          <span
                            className={cn(
                              "eyebrow flex-1 truncate transition-colors",
                              hasActive && "text-foreground",
                            )}
                          >
                            {group.label}
                          </span>
                          <ChevronDown
                            className={cn(
                              "size-3.5 shrink-0 text-muted-foreground opacity-0 transition-[transform,opacity] duration-(--motion-emphasized) group-hover/head:opacity-100 group-focus-visible/head:opacity-100",
                              closed && "-rotate-90 opacity-100",
                            )}
                          />
                        </button>
                        {!closed && (
                          <ul id={panelId} className="space-y-0.5">
                            {group.items.map((item, index) => (
                              <li key={`${group.id}-${item.to}-${item.label}-${index}`}>
                                <NavRow
                                  item={item}
                                  active={isNavItemActive(item, pathname, search, group.items)}
                                  dueCount={dueCount}
                                  pendingFriendRequests={pendingFriendRequests}
                                />
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    );
                  })}
                </>
              )}
            </nav>

            {sharedView ? (
              <div className="relative space-y-3 border-t border-sidebar-border p-4">
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm font-semibold">Limited access</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {typeof sharedView === "object"
                      ? sharedView.kind === "module"
                        ? "Try the module tools or save a copy to your library."
                        : "Try deck-specific study tools or save a copy to your library."
                      : "View and print this resource. Shared decks can also be added to your library."}
                  </p>
                  <Button asChild size="sm" className="mt-3 w-full">
                    <Link to={user || isDemoSession ? "/dashboard" : "/login"}>
                      {user || isDemoSession ? "Open workspace" : "Create free account"}
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="relative space-y-3 border-t border-sidebar-border p-3">
                <div
                  className={cn(
                    "rounded-2xl border border-border bg-background",
                    collapsed ? "p-2.5 text-center" : "p-4",
                  )}
                  title={`Level ${level} · ${intoLevel}/${needed} XP`}
                >
                  <div
                    className={cn(
                      "flex items-center text-xs",
                      collapsed ? "justify-center" : "justify-between",
                    )}
                  >
                    <span className="whitespace-nowrap font-display text-sm font-bold">
                      Lv {level}
                    </span>
                    {!collapsed && (
                      <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                        {intoLevel}/{needed} XP
                      </span>
                    )}
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-hover">
                    <div
                      className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-[calc(700ms/var(--speed,1))] ease-(--ease-out-paper)"
                      style={{ transform: `scaleX(${pct / 100})` }}
                    />
                  </div>
                </div>
                <Button
                  variant="ghost"
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  onClick={() => updateSettings({ sidebarCollapsed: !collapsed })}
                  className="press flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                >
                  {collapsed ? (
                    <PanelLeft className="size-4" />
                  ) : (
                    <PanelLeftClose className="size-4" />
                  )}
                  {!collapsed && "Collapse"}
                </Button>
              </div>
            )}
          </>
        )}
      </aside>

      <div
        className={cn(
          "relative z-10 flex min-w-0 flex-1 flex-col",
          // Full-bleed (chat) owns the viewport height: without a definite
          // height here, main's flex-1/min-h-0 resolves against content
          // height, the thread list stretched the page to ~2200px, and
          // the empty state centred far below the fold (blank right half).
          fullBleed && "h-dvh min-h-0",
        )}
      >
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center gap-2 border-b-[1.5px] border-border bg-background/90 px-3 py-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur sm:px-4 md:px-5 lg:px-6">
          <div className="flex min-w-0 shrink-0 items-center gap-2 md:hidden">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-surface-2">
              <Logo className="size-5 rounded-md" />
            </span>
            <span className="font-display font-bold tracking-tight">Knowly</span>
          </div>
          {sharedView ? (
            <div className="hidden min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface-2/70 px-3.5 py-2 text-xs font-medium text-muted-foreground lg:flex">
              <BookOpen className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">
                {typeof sharedView === "object"
                  ? sharedView.kind === "module"
                    ? "Module preview"
                    : "Deck preview"
                  : "Shared resource"}{" "}
                · limited view
              </span>
            </div>
          ) : (
            <div className="hidden min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface-2/70 px-3.5 py-2 text-xs font-medium text-muted-foreground lg:flex">
              <span className="inline-flex size-2 shrink-0 rounded-full bg-success" />
              <HardDrive className="size-3.5 shrink-0" />
              <span className="truncate">
                <span className="hidden xl:inline">
                  Everything saved on this device · export a copy to move it
                </span>
                <span className="xl:hidden">Saved on this device</span>
              </span>
            </div>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
            {sharedView ? (
              <Button asChild variant="outline" size="sm">
                <Link to={user || isDemoSession ? "/dashboard" : "/login"}>
                  {user || isDemoSession ? <LayoutDashboard /> : <LogIn />}
                  <span>{user || isDemoSession ? "Open workspace" : "Sign in"}</span>
                </Link>
              </Button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => palette.setOpen(true)}
                  aria-label="Open command palette"
                  className="press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-surface-2/70 px-3 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground [@media(pointer:coarse)]:min-h-11 sm:px-3.5"
                >
                  <Search className="size-3.5" />
                  <span className="hidden sm:inline">Jump to…</span>
                  <kbd className="hidden rounded-md border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium sm:inline">
                    Ctrl K
                  </kbd>
                </button>
                <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold min-[720px]:inline-flex">
                  <Flame className="size-3.5 text-primary" />
                  {(() => {
                    const streak = currentStreak(state.progress);
                    return `${streak} ${streak === 1 ? "day" : "days"}`;
                  })()}
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold min-[720px]:inline-flex">
                  <Zap className="size-3.5 text-primary" />
                  <span className="max-w-[20vw] truncate">
                    {state.progress.lifetimeXp.toLocaleString()} XP
                  </span>
                </span>
                {user ? (
                  <>
                    <span className="hidden max-w-36 truncate text-xs font-semibold text-muted-foreground lg:inline">
                      {user.email}
                    </span>
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to="/account"
                        title="Account and cloud sync"
                        aria-label="Account and cloud sync"
                      >
                        <Cloud />
                        <span className="hidden sm:inline">Sync</span>
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="hidden md:inline-flex"
                      aria-label="Sign out"
                      title="Sign out"
                      onClick={() => {
                        void signOut().catch((error: unknown) => {
                          console.error("[Auth] Sign-out failed:", error);
                          toast.error("Could not sign out. Please try again.");
                        });
                      }}
                    >
                      <LogOut />
                      <span className="hidden sm:inline">Sign out</span>
                    </Button>
                  </>
                ) : isDemoSession && demoProfile ? (
                  <>
                    <span
                      className="hidden max-w-36 truncate text-xs font-semibold text-muted-foreground lg:inline"
                      title={`${demoProfile.display_name} (demo profile — local only, no account)`}
                    >
                      {demoProfile.display_name}
                      {demoProfile.username ? ` @${demoProfile.username}` : ""}
                    </span>
                    <span
                      className="inline rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary"
                      title="Demo profile — sample data on this device only, not real people"
                    >
                      Demo
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="hidden md:inline-flex"
                      aria-label="Sign out of the demo"
                      title="Sign out of the demo"
                      onClick={() => {
                        void signOut().catch((error: unknown) => {
                          console.error("[Auth] Sign-out failed:", error);
                          toast.error("Could not sign out. Please try again.");
                        });
                      }}
                    >
                      <LogOut />
                      <span className="hidden sm:inline">Sign out</span>
                    </Button>
                  </>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/login">
                      <LogIn />
                      Sign in
                    </Link>
                  </Button>
                )}
              </>
            )}
          </div>
        </header>

        {activeCourse && (
          <CourseMobileBar course={activeCourse} pathname={pathname} search={search} />
        )}
        <div className="print-hide fixed inset-x-0 bottom-0 z-40 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden">
          <nav
            aria-label="Main navigation"
            className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] flex gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-float"
          >
            {mobilePrimaryItems.map((item) =>
              renderMobileItem(item, `${item.to}-${item.label}`, mobilePillClass, true),
            )}
            {showMobileMore && (
              <button
                ref={moreTriggerRef}
                type="button"
                aria-expanded={moreOpen}
                aria-controls="mobile-more-menu"
                aria-label="More navigation options"
                onClick={() => setMoreOpen((open) => !open)}
                className={mobilePillClass}
              >
                More
                <ChevronUp
                  className={cn("size-3.5 transition-transform", moreOpen && "rotate-180")}
                />
              </button>
            )}
          </nav>
          {moreOpen && (
            <div
              ref={moreMenuRef}
              id="mobile-more-menu"
              onClick={(event) => {
                if (!(event.target instanceof Element)) return;
                // The text-size stepper lives in this menu and needs
                // several taps in a row — keep the menu open for it.
                if (event.target.closest("[data-keep-menu-open]")) return;
                if (event.target.closest("a, button")) {
                  setMoreOpen(false);
                }
              }}
              className="anim-fade-in fixed left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] bottom-[calc(var(--mobile-nav-clearance)+0.75rem)] z-50 max-h-[calc(100dvh-var(--mobile-nav-clearance)-env(safe-area-inset-top)-1.5rem)] overflow-y-auto overscroll-contain rounded-[24px] border border-border bg-surface p-2.5 text-foreground shadow-float"
            >
              {visibleNavGroups.map((group) => {
                if (!group.items.length) return null;
                return (
                  <section key={group.id} className="py-1">
                    <h2 className="eyebrow px-3 pb-1.5 pt-2.5">{group.label}</h2>
                    <div className="space-y-0.5">
                      {group.items.map((item) =>
                        renderMobileItem(
                          item,
                          `${group.id}-${item.to}-${item.label}`,
                          mobileMoreItemClass,
                        ),
                      )}
                    </div>
                  </section>
                );
              })}
              {/* App text size, same setting as Settings → Appearance →
                  Font scale. A− / A+ here so it is one tap away on a
                  phone instead of buried in Settings. */}
              <section className="mt-1 border-t border-border py-1">
                <h2 className="eyebrow px-3 pb-1.5 pt-2.5">Text size</h2>
                <div className="px-3 py-1">
                  <FontSizeStepper
                    value={state.settings.fontScale}
                    onChange={(fontScale) => updateSettings({ fontScale })}
                  />
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    App text size — also in Settings → Appearance.
                  </p>
                </div>
              </section>
              {(user || isDemoSession) && (
                <section className="mt-1 border-t border-border px-2 py-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    onClick={() => {
                      void signOut().catch((error: unknown) => {
                        console.error("[Auth] Sign-out failed:", error);
                        toast.error("Could not sign out. Please try again.");
                      });
                    }}
                  >
                    <LogOut className="size-4" />
                    Sign out
                  </Button>
                </section>
              )}
            </div>
          )}
        </div>

        <main
          id="main-content"
          tabIndex={-1}
          key={pathname}
          data-full-bleed={fullBleed ? true : undefined}
          className={cn(
            "anim-fade-up flex-1",
            fullBleed
              ? "flex min-h-0 flex-col p-0 pb-[calc(var(--mobile-nav-clearance)+0.75rem)] md:pb-0"
              : pad,
          )}
        >
          {children}
        </main>
        {!fullBleed && (
          <footer className="print-hide px-4 pb-[calc(var(--mobile-nav-clearance)+2rem)] pt-3 md:px-6 md:pb-4">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
              <BugReportForm />
              <CopyrightNotice />
            </div>
          </footer>
        )}
      </div>

      {!sharedView && (
        <>
          <Suspense fallback={null}>
            {importMounted && <ImportPanel />}
            {paletteMounted && (
              <CommandPalette
                open={palette.open}
                onOpenChange={palette.setOpen}
                targets={paletteTargets.map((item) => ({ to: item.to, label: item.label }))}
              />
            )}
            {isDeveloperModeUnlocked() && state.settings.developerMode && <DeveloperDashboard />}
          </Suspense>
        </>
      )}
    </div>
  );
}

function CourseSidebar({
  course,
  pathname,
  search,
}: {
  course: Course;
  pathname: string;
  search: string;
}) {
  const courseProgress = useKnowlySelector((s) => s.courseProgress);
  const progress = courseProgress[course.id];
  const stats = courseStats(course, progress);
  const next = nextLesson(course, progress);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-sidebar-border p-5">
        <Link
          to="/courses"
          className="press inline-flex min-h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Course library
        </Link>

        <div className="mt-4 flex items-start gap-3">
          <span
            className="grid size-12 shrink-0 place-items-center rounded-2xl border border-border text-xl"
            style={{ background: `color-mix(in oklab, ${course.color} 14%, transparent)` }}
          >
            {course.emoji || "📘"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="eyebrow">{course.subject}</p>
            <h1 className="mt-1 line-clamp-2 font-display text-lg font-semibold leading-snug tracking-tight">
              {course.title}
            </h1>
          </div>
          <Link
            to="/courses/$courseId/edit"
            params={{ courseId: course.id }}
            aria-label="Edit course"
            className="press grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </Link>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">{stats.percent}% complete</span>
            <span className="text-muted-foreground">
              {stats.completedLessons}/{stats.lessons} lessons
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-(--motion-entrance) ease-(--ease-out-paper)"
              style={{ transform: `scaleX(${stats.percent / 100})`, background: course.color }}
            />
          </div>
        </div>
      </div>

      <CourseOutline course={course} pathname={pathname} search={search} />

      <div className="shrink-0 space-y-2 border-t border-sidebar-border p-4">
        <Button asChild className="w-full justify-start" size="sm">
          <Link
            to={next ? "/courses/$courseId/lessons/$lessonId" : "/courses/$courseId"}
            params={
              next ? { courseId: course.id, lessonId: next.lesson.id } : { courseId: course.id }
            }
          >
            <Play className="size-3.5" />
            {next ? "Continue learning" : "Review course"}
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm" className="w-full justify-start">
          <Link to="/courses/$courseId/print" params={{ courseId: course.id }}>
            <Printer className="size-3.5" /> Print course
          </Link>
        </Button>
        <Link
          to="/courses"
          className="press flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Exit to course library
        </Link>
      </div>
    </div>
  );
}

export function CourseOutline({
  course,
  pathname,
  search,
}: {
  course: Course;
  pathname: string;
  search: string;
}) {
  const courseProgress = useKnowlySelector((s) => s.courseProgress);
  const progress = courseProgress[course.id];
  const activeLessonId = pathname.match(/\/lessons\/([^/]+)/)?.[1];
  const activeAssessment = new URLSearchParams(search).get("assessment") ?? undefined;
  const overviewActive =
    pathname === `/courses/${course.id}` || pathname === `/courses/${course.id}/`;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const activeModule = course.modules.find(
      (module) =>
        module.lessons.some((lesson) => lesson.id === activeLessonId) ||
        (module.quiz && module.quiz.id === activeAssessment),
    );
    if (!activeModule) return;
    setExpanded((current) =>
      current[activeModule.id] === false ? { ...current, [activeModule.id]: true } : current,
    );
  }, [activeLessonId, activeAssessment, course.id, course.modules]);

  return (
    <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-4" aria-label="Course contents">
      <Link
        to="/courses/$courseId"
        params={{ courseId: course.id }}
        aria-current={overviewActive ? "page" : undefined}
        className={cn(
          "press flex min-h-11 items-center gap-2.5 rounded-2xl px-3 py-2.5 text-[13px] font-medium transition-colors",
          overviewActive
            ? "bg-primary/10 font-semibold text-foreground"
            : "text-sidebar-foreground/70 hover:bg-surface-2 hover:text-foreground",
        )}
      >
        <span className="grid size-7 place-items-center rounded-lg bg-surface-2">
          <BookOpenCheck className="size-3.5" />
        </span>
        Course home
      </Link>

      <div className="mb-2 mt-7 flex items-center justify-between px-3">
        <p className="eyebrow">Curriculum</p>
        <span className="text-[10px] tabular-nums text-muted-foreground">
          {course.modules.length} modules
        </span>
      </div>

      <div className="space-y-1">
        {course.modules.map((module, moduleIndex) => {
          const completed = module.lessons.filter(
            (lesson) => lessonProgress(progress, lesson.id).status === "completed",
          ).length;
          const moduleActive =
            module.lessons.some((lesson) => lesson.id === activeLessonId) ||
            Boolean(module.quiz && module.quiz.id === activeAssessment);
          const open = expanded[module.id] ?? (moduleIndex === 0 || moduleActive);
          const panelId = `course-module-${module.id}`;

          return (
            <div
              key={module.id}
              className={cn("rounded-2xl transition-colors", moduleActive && "bg-surface-2/70")}
            >
              <button
                type="button"
                onClick={() => setExpanded((current) => ({ ...current, [module.id]: !open }))}
                aria-expanded={open}
                aria-controls={panelId}
                className="press flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-surface-2"
              >
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-lg text-[11px] font-semibold",
                    moduleActive
                      ? "bg-primary/10 text-primary"
                      : "bg-surface-2 text-muted-foreground",
                  )}
                >
                  {moduleIndex + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-5">
                    {module.title}
                  </span>
                  <span className="block text-[10px] text-muted-foreground">
                    {completed}/{module.lessons.length} lessons
                    {module.quiz ? " · quiz" : ""}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-standard)",
                    open && "rotate-180",
                  )}
                />
              </button>

              {open && (
                <div id={panelId} className="relative ml-5 border-l border-border pb-2 pl-3 pr-1">
                  {module.lessons.map((lesson) => {
                    const lessonState = lessonProgress(progress, lesson.id);
                    const complete = lessonState.status === "completed";
                    const active = lesson.id === activeLessonId;
                    // In-progress lessons show how far the reader got, so
                    // the outline visibly moves while reading — a lesson
                    // that was opened but never finished no longer looks
                    // identical to one never started.
                    const readPercent =
                      lessonState.status === "in-progress"
                        ? Math.round((lessonState.readFraction ?? 0) * 100)
                        : 0;
                    return (
                      <Link
                        key={lesson.id}
                        to="/courses/$courseId/lessons/$lessonId"
                        params={{ courseId: course.id, lessonId: lesson.id }}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "press group/lesson relative -ml-3 flex min-h-10 items-center gap-2.5 rounded-xl py-2 pl-3 pr-2 text-[13px] transition-colors",
                          active
                            ? "bg-primary/10 font-semibold text-foreground"
                            : "text-sidebar-foreground/65 hover:bg-surface-2 hover:text-foreground",
                        )}
                      >
                        {complete ? (
                          <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                        ) : (
                          <Circle
                            className={cn(
                              "size-3.5 shrink-0",
                              active ? "text-primary" : "text-muted-foreground/45",
                            )}
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate">{lesson.title}</span>
                        {readPercent > 0 && (
                          <span className="shrink-0 text-[10px] tabular-nums text-primary">
                            {readPercent}%
                          </span>
                        )}
                        {lesson.estimatedMinutes ? (
                          <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                            {lesson.estimatedMinutes}m
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}

                  {module.quiz && module.quiz.questions.length > 0 && (
                    <Link
                      to="/courses/$courseId/quiz"
                      params={{ courseId: course.id }}
                      search={{ assessment: module.quiz.id }}
                      aria-current={activeAssessment === module.quiz.id ? "page" : undefined}
                      className={cn(
                        "press relative -ml-3 flex min-h-10 items-center gap-2.5 rounded-xl py-2 pl-3 pr-2 text-[13px] transition-colors",
                        activeAssessment === module.quiz.id
                          ? "bg-primary/10 font-semibold text-foreground"
                          : "text-sidebar-foreground/65 hover:bg-surface-2 hover:text-foreground",
                      )}
                    >
                      <FileQuestion className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{module.quiz.title}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {module.quiz.questions.length}q
                      </span>
                    </Link>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {course.finalExam && course.finalExam.questions.length > 0 && (
        <Link
          to="/courses/$courseId/quiz"
          params={{ courseId: course.id }}
          search={{ assessment: course.finalExam.id }}
          aria-current={activeAssessment === course.finalExam.id ? "page" : undefined}
          className={cn(
            "press mt-4 flex min-h-11 items-center gap-2.5 rounded-2xl border px-3 py-3 text-[13px] font-medium transition-colors",
            activeAssessment === course.finalExam.id
              ? "border-transparent bg-primary/10 font-semibold text-foreground"
              : "border-border bg-background text-sidebar-foreground/75 hover:bg-surface-2 hover:text-foreground",
          )}
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <GraduationCap className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate">{course.finalExam.title}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {course.finalExam.questions.length}q
          </span>
        </Link>
      )}
    </nav>
  );
}

function CourseMobileBar({
  course,
  pathname,
  search,
}: {
  course: Course;
  pathname: string;
  search: string;
}) {
  const courseProgress = useKnowlySelector((s) => s.courseProgress);
  const [open, setOpen] = useState(false);
  const stats = courseStats(course, courseProgress[course.id]);

  useEffect(() => {
    setOpen(false);
  }, [pathname, search]);

  return (
    <div className="print-hide mx-3 mt-2 overflow-hidden rounded-2xl border border-border bg-surface shadow-sheet md:hidden">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="press relative flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span
          className="grid size-9 shrink-0 place-items-center rounded-xl text-lg"
          style={{ background: `color-mix(in oklab, ${course.color} 14%, transparent)` }}
        >
          {course.emoji || "📘"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{course.title}</span>
          <span className="block text-[10px] text-muted-foreground">
            {stats.percent}% complete · {stats.completedLessons}/{stats.lessons} lessons
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
          Contents
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="max-h-[62dvh] overflow-y-auto border-t border-border bg-surface p-2">
          <CourseOutline course={course} pathname={pathname} search={search} />
          <div className="mt-2 border-t border-border p-2">
            <Button asChild variant="outline" size="sm" className="w-full justify-start">
              <Link to="/courses/$courseId/print" params={{ courseId: course.id }}>
                <Printer className="size-3.5" /> Print course
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Page chrome (Bound Edition): a short coral rule, an optional mono
 * eyebrow, a large tight display title, a calm description, and actions
 * resting on the same baseline — closed by a hairline, not an ink rule.
 * Responsive contract: below xl the title and actions stack; at xl the
 * title keeps a 20rem floor while the non-shrinking action group wraps.
 * Existing callers pass title/description/action exactly as before;
 * `eyebrow` is an optional addition for later surface phases.
 */
export function PageHeader({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  /** Plain string for most pages; a node when the line carries inline bits (e.g. a verified badge). */
  description?: ReactNode;
  action?: ReactNode;
  /** Optional small-caps context label above the title (e.g. a subject). */
  eyebrow?: ReactNode;
}) {
  return (
    <div className="anim-fade-up mb-5 flex flex-col gap-2.5 border-b-2 border-foreground pb-4 sm:mb-6 sm:gap-3 xl:flex-row xl:flex-wrap xl:items-end xl:justify-between xl:gap-5">
      <div className="min-w-0 flex-1 xl:min-w-80">
        <span aria-hidden className="mb-2.5 block h-1.5 w-14 rounded-full bg-primary" />
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="break-words font-display text-4xl font-bold leading-[0.98] tracking-[-0.04em] sm:text-5xl">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-[15px] leading-6 text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {action && (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 xl:w-auto xl:max-w-[55%] xl:shrink-0 xl:justify-end">
          {action}
        </div>
      )}
    </div>
  );
}
