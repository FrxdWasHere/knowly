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
import { useKnowly } from "@/store/knowly";
import { isDeveloperModeUnlocked } from "@/lib/developer-mode";
import { useAuth } from "@/store/auth-context";
import { levelFromXp } from "@/lib/gamification";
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
import { NotificationBadge } from "@/components/social/notification-badge";
import {
  isSocialConfigured,
  listIncomingRequests,
  subscribeToFriendshipChanges,
} from "@/lib/social";
import { useWallpaperUrl } from "@/hooks/use-wallpaper-url";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { FontSizeStepper } from "@/components/font-size-stepper";
import { CopyrightNotice } from "@/components/copyright-notice";
import { BugReportForm } from "@/components/bug-report-form";
import { CommandPalette, useCommandPalette } from "@/components/command-palette";
import { ImportPanel } from "@/components/import-panel";
import { DeveloperDashboard } from "@/components/developer-dashboard";
import { toast } from "sonner";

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

const navLinkClass = (active: boolean) =>
  cn(
    "press group relative mb-1 flex items-center gap-2.5 overflow-hidden rounded-xl border-[2px] px-2.5 py-2 text-sm transition-all duration-150",
    active
      ? "border-border bg-block-lemon text-ink shadow-[3px_3px_0_0_var(--shadow-ink)]"
      : "border-transparent text-sidebar-foreground/75 hover:border-border hover:bg-surface-2 hover:text-sidebar-accent-foreground",
  );

const navIconClass = (active: boolean) =>
  cn(
    "grid size-7 shrink-0 place-items-center rounded-lg border-[2px] transition-colors duration-150",
    active
      ? "border-border bg-surface text-foreground"
      : "border-transparent bg-transparent text-sidebar-foreground/80 group-hover:border-border group-hover:bg-surface group-hover:text-foreground",
  );

/** Flat, always-labelled nav row: icon · name · one-line hint. */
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
        <span className="block truncate text-[13px] font-semibold leading-tight">{item.label}</span>
        {item.hint && (
          <span
            className={cn(
              "mt-0.5 block truncate text-[10px] leading-tight transition-colors",
              active ? "text-ink/60" : "text-muted-foreground/70 group-hover:text-muted-foreground",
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
      {active && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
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
  const pathname = useRouterState({ select: (r) => r.location.pathname });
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
                  onClick: () => window.scrollTo({ top: 0, behavior: "smooth" }),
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
      ? "p-3 sm:p-4"
      : density === "spacious"
        ? "p-5 sm:p-7 lg:p-10"
        : "p-4 sm:p-5 lg:p-8";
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
  const mobileTotalItems = visibleNavGroups.reduce(
    (count, group) => count + group.items.length,
    0,
  );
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
    return <main>{children}</main>;
  }
  const mobilePillClass =
    "press inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-[2px] border-border bg-surface px-3 py-2 text-xs font-bold shadow-[2px_2px_0_0_var(--shadow-ink)] transition-colors data-[status=active]:bg-block-lemon data-[status=active]:text-ink";
  const mobileMoreItemClass =
    "press flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-surface-2";
  const renderMobileItem = (item: NavItem, key: string, className: string) => {
    const label = (
      <>
        <item.icon className="size-3.5 shrink-0" />
        <span className="truncate">{item.label}</span>
        {item.to === "/review" && dueCount > 0 && (
          <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-primary/15 px-1 text-[9px] font-bold tabular-nums text-primary">
            {dueCount > 99 ? "99+" : dueCount}
          </span>
        )}
        {item.to === "/friends" && pendingFriendRequests > 0 && (
          <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9px] font-bold tabular-nums text-destructive-foreground">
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
    <div className="workspace relative flex min-h-screen w-full">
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
      <aside
        className={cn(
          "sticky top-0 z-10 hidden h-screen shrink-0 flex-col overflow-hidden border-r-[3px] border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex",
          courseMode ? "w-64 lg:w-[304px]" : collapsed ? "w-[76px]" : "md:w-56 lg:w-64",
        )}
      >
        {activeCourse ? (
          <CourseSidebar course={activeCourse} pathname={pathname} search={search} />
        ) : (
          <>
            <div
              className={cn(
                "relative flex items-center gap-3 px-5 py-5",
                collapsed && "justify-center px-3",
              )}
            >
              {" "}
              <span className="anim-pop grid size-11 shrink-0 place-items-center rounded-xl border-[3px] border-border bg-surface shadow-[3px_3px_0_0_var(--shadow-ink)]">
                <Logo className="size-7 rounded-lg" />
              </span>
              {!collapsed && (
                <div className="anim-fade-in min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-base font-bold leading-none tracking-tight">
                      Knowly
                    </p>
                    <span className="size-1.5 rounded-full bg-success shadow-[0_0_8px_var(--success)]" />
                  </div>
                  {sharedView ? (
                    <p className="mt-1.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/60">
                      {typeof sharedView === "object"
                        ? sharedView.kind === "module"
                          ? "Module preview"
                          : "Deck preview"
                        : "Shared resource"}
                    </p>
                  ) : (
                    <p className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/60">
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

            <nav className="relative flex-1 overflow-y-auto px-3 pb-2">
              {collapsed ? (
                visibleNavGroups.map((group) => (
                  <div key={group.id} className="mt-4 space-y-0.5 first:mt-1">
                    <div aria-hidden className="mx-3 mb-2 border-t border-sidebar-border" />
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
                        <div key={`${group.id}-${item.to}-${item.label}-${index}`}>
                          {button}
                          {index < group.items.length - 1 && (
                            <div
                              aria-hidden
                              className="mx-2.5 my-0.5 border-t border-sidebar-border/40"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))
              ) : (
                <>
                  {visibleNavGroups.map((group) => {
                    const closed = closedGroups.includes(group.id);
                    const hasActive = group.items.some((item) =>
                      isNavItemActive(item, pathname, search, group.items),
                    );
                    const panelId = `sidebar-section-${group.id.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`;
                    return (
                      <section key={group.id} className="mt-4 first:mt-1" aria-label={group.label}>
                        {group.id !== "Home" && (
                          <div aria-hidden className="mx-3 mb-2 border-t border-sidebar-border" />
                        )}
                        <button
                          type="button"
                          aria-expanded={!closed}
                          aria-controls={panelId}
                          title={group.hint ? `${group.label} — ${group.hint}` : group.label}
                          onClick={() => toggleGroup(group.id)}
                          className="press group/head mb-1 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-left"
                        >
                          <span
                            className={cn(
                              "flex-1 truncate text-[10px] font-bold uppercase tracking-[0.18em] transition-colors",
                              hasActive ? "text-primary" : "text-muted-foreground",
                            )}
                          >
                            {group.label}
                          </span>
                          {hasActive && !closed && (
                            <span
                              aria-hidden
                              className="size-1.5 shrink-0 rounded-full bg-primary"
                            />
                          )}
                          <ChevronDown
                            className={cn(
                              "size-3.5 shrink-0 text-muted-foreground/50 transition-transform duration-300 group-hover/head:text-muted-foreground",
                              closed && "-rotate-90",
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
                                {index < group.items.length - 1 && (
                                  <div
                                    aria-hidden
                                    className="mx-2.5 my-0.5 border-t border-sidebar-border/40"
                                  />
                                )}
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
              <div className="relative space-y-3 border-t border-sidebar-border p-3">
                <div className="rounded-xl border-[2px] border-border bg-surface p-3 shadow-[2px_2px_0_0_var(--shadow-ink)]">
                  <p className="text-xs font-bold">Limited access</p>
                  <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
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
                <div className="rounded-xl border-[2px] border-border bg-surface p-3 shadow-[2px_2px_0_0_var(--shadow-ink)]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Lv {level}</span>
                    {!collapsed && (
                      <span className="text-muted-foreground">
                        {intoLevel}/{needed} XP
                      </span>
                    )}
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full border-[2px] border-border bg-surface-2">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-700 ease-out"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                <Button
                  variant="ghost"
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  onClick={() => updateSettings({ sidebarCollapsed: !collapsed })}
                  className="press flex w-full items-center gap-3 rounded-xl border-[2px] border-transparent px-3 py-2 text-xs font-bold text-muted-foreground transition-colors hover:border-border hover:bg-surface-2 hover:text-foreground"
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

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-2 border-b-[3px] border-border bg-background px-3 py-2.5 sm:px-4 md:px-8">
          <div className="flex min-w-0 shrink-0 items-center gap-2 md:hidden">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border-[2px] border-border bg-surface shadow-[2px_2px_0_0_var(--shadow-ink)]">
              <Logo className="size-5 rounded-md" />
            </span>
            <span className="font-display font-bold tracking-tight">Knowly</span>
          </div>
          {sharedView ? (
            <div className="hidden min-w-0 items-center gap-2 rounded-full border-[2px] border-border bg-surface px-3 py-1.5 text-xs font-bold lg:flex">
              <BookOpen className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">
                {typeof sharedView === "object"
                  ? sharedView.kind === "module"
                    ? "Module preview"
                    : "Deck preview"
                  : "Shared resource"} · limited view
              </span>
            </div>
          ) : (
            <div className="hidden min-w-0 items-center gap-2 rounded-full border-[2px] border-border bg-surface px-3 py-1.5 text-xs font-bold lg:flex">
              <span className="inline-flex size-2 shrink-0 rounded-full bg-success" />
              <HardDrive className="size-3.5 shrink-0" />
              <span className="truncate">
                Everything saved on this device · export a copy to move it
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
                  className="press inline-flex shrink-0 items-center gap-2 rounded-full border-[2px] border-border bg-surface px-2.5 py-1.5 text-xs font-bold shadow-[2px_2px_0_0_var(--shadow-ink)] transition-colors hover:bg-block-lemon hover:text-ink sm:px-3"
                >
                  <Search className="size-3.5" />
                  <span className="hidden sm:inline">Jump to…</span>
                  <kbd className="hidden rounded-md border-[2px] border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold sm:inline">
                    Ctrl K
                  </kbd>
                </button>
                <span className="press hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-[2px] border-border bg-block-lemon px-2.5 py-1.5 text-xs font-bold text-ink shadow-[2px_2px_0_0_var(--shadow-ink)] min-[480px]:inline-flex sm:px-3">
                  <Flame className="size-3.5" />
                  {state.progress.streak} day
                </span>
                <span className="press hidden shrink-0 items-center gap-1.5 rounded-full border-[2px] border-border bg-surface px-3 py-1.5 text-xs font-bold shadow-[2px_2px_0_0_var(--shadow-ink)] min-[480px]:inline-flex">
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
                    <span className="hidden rounded-full border border-border bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary sm:inline">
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

        {activeCourse ? (
          <CourseMobileBar course={activeCourse} pathname={pathname} search={search} />
        ) : (
          <div className="print-hide relative md:hidden">
            <nav
              aria-label="Main navigation"
              className="relative flex gap-1 overflow-x-auto border-b-[3px] border-border bg-surface px-2.5 py-2"
            >
              {mobilePrimaryItems.map((item) =>
                renderMobileItem(item, `${item.to}-${item.label}`, mobilePillClass),
              )}
              {showMobileMore && (
                <button
                  ref={moreTriggerRef}
                  type="button"
                  aria-expanded={moreOpen}
                  aria-controls="mobile-more-menu"
                  aria-label="More navigation options"
                  onClick={() => setMoreOpen((open) => !open)}
                  className={cn(mobilePillClass, "px-2.5")}
                >
                  More
                  <ChevronDown
                    className={cn(
                      "size-3.5 transition-transform",
                      moreOpen && "rotate-180",
                    )}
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
                className="absolute right-2.5 top-[calc(100%+0.5rem)] z-50 max-h-[calc(100dvh-5rem)] w-[min(22rem,calc(100vw-1.25rem))] overflow-y-auto rounded-xl border-2 border-border bg-surface p-2 text-foreground shadow-[4px_4px_0_0_var(--shadow-ink)]"
              >
                {visibleNavGroups.map((group) => {
                  if (!group.items.length) return null;
                  return (
                    <section key={group.id} className="py-1">
                      <h2 className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {group.label}
                      </h2>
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
                <section className="border-t border-sidebar-border py-1">
                  <h2 className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Text size
                  </h2>
                  <div className="px-3 py-1">
                    <FontSizeStepper
                      value={state.settings.fontScale}
                      onChange={(fontScale) => updateSettings({ fontScale })}
                    />
                    <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                      App text size — also in Settings → Appearance.
                    </p>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}

        <main
          key={pathname}
          data-full-bleed={fullBleed ? true : undefined}
          className={cn(
            "anim-fade-up flex-1",
            fullBleed ? "flex min-h-0 flex-col p-0" : pad,
          )}
        >
          {children}
        </main>
        {!fullBleed && (
          <footer className="print-hide border-t border-border px-4 py-4 text-center md:px-8">
            <div className="mx-auto flex max-w-6xl flex-col items-center gap-2">
              <BugReportForm />
              <CopyrightNotice />
            </div>
          </footer>
        )}
      </div>

      {!sharedView && (
        <>
          <ImportPanel />
          <CommandPalette
            open={palette.open}
            onOpenChange={palette.setOpen}
            targets={paletteTargets.map((item) => ({ to: item.to, label: item.label }))}
          />
          {isDeveloperModeUnlocked() && state.settings.developerMode && <DeveloperDashboard />}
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
  const { state } = useKnowly();
  const progress = state.courseProgress[course.id];
  const stats = courseStats(course, progress);
  const next = nextLesson(course, progress);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-sidebar-border p-4">
        <Link
          to="/courses"
          className="press inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Course library
        </Link>

        <div className="mt-4 flex items-start gap-3">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-xl border-[2px] border-border text-xl"
            style={{ background: `color-mix(in oklab, ${course.color} 14%, transparent)` }}
          >
            {course.emoji || "📘"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {course.subject}
            </p>
            <h1 className="mt-0.5 line-clamp-2 font-display text-base font-semibold leading-snug">
              {course.title}
            </h1>
          </div>
          <Link
            to="/courses/$courseId/edit"
            params={{ courseId: course.id }}
            aria-label="Edit course"
            className="press grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </Link>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-medium text-muted-foreground">{stats.percent}% complete</span>
            <span className="text-muted-foreground">
              {stats.completedLessons}/{stats.lessons} lessons
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sidebar-accent">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${stats.percent}%`, background: course.color }}
            />
          </div>
        </div>
      </div>

      <CourseOutline course={course} pathname={pathname} search={search} />

      <div className="shrink-0 space-y-1.5 border-t border-sidebar-border p-3">
        <Button asChild className="w-full justify-start rounded-xl" size="sm">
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
        <Button asChild variant="outline" size="sm" className="w-full justify-start rounded-xl">
          <Link to="/courses/$courseId/print" params={{ courseId: course.id }}>
            <Printer className="size-3.5" /> Print course
          </Link>
        </Button>
        <Link
          to="/courses"
          className="press flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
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
  const { state } = useKnowly();
  const progress = state.courseProgress[course.id];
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
    <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="Course contents">
      <Link
        to="/courses/$courseId"
        params={{ courseId: course.id }}
        aria-current={overviewActive ? "page" : undefined}
        className={cn(
          "press flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors",
          overviewActive
            ? "bg-primary/10 text-foreground ring-1 ring-inset ring-primary/20"
            : "text-sidebar-foreground/70 hover:bg-surface-hover hover:text-sidebar-accent-foreground",
        )}
      >
        <span className="grid size-6 place-items-center rounded-md bg-background/60 ring-1 ring-sidebar-border">
          <BookOpenCheck className="size-3.5" />
        </span>
        Course home
      </Link>

      <div className="mb-2 mt-5 flex items-center justify-between px-2.5">
        <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
          Curriculum
        </p>
        <span className="text-[9px] tabular-nums text-muted-foreground/60">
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
              className={cn(
                "rounded-xl transition-colors",
                moduleActive && "bg-sidebar-accent/45 ring-1 ring-inset ring-sidebar-border",
              )}
            >
              <button
                type="button"
                onClick={() => setExpanded((current) => ({ ...current, [module.id]: !open }))}
                aria-expanded={open}
                aria-controls={panelId}
                className="press flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-surface-hover"
              >
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-lg text-[10px] font-semibold ring-1",
                    moduleActive
                      ? "bg-primary/15 text-primary ring-primary/20"
                      : "bg-background/55 text-muted-foreground ring-sidebar-border",
                  )}
                >
                  {moduleIndex + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold leading-5">
                    {module.title}
                  </span>
                  <span className="block text-[9px] text-muted-foreground">
                    {completed}/{module.lessons.length} lessons
                    {module.quiz ? " · quiz" : ""}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                    open && "rotate-180",
                  )}
                />
              </button>

              {open && (
                <div
                  id={panelId}
                  className="relative ml-4 border-l border-sidebar-border/80 pb-2 pl-2.5 pr-1"
                >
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
                          "press group/lesson relative -ml-3 flex items-center gap-2 rounded-lg py-1.5 pl-3 pr-1.5 text-xs transition-colors",
                          active
                            ? "bg-primary/10 font-semibold text-foreground"
                            : "text-sidebar-foreground/65 hover:bg-surface-hover hover:text-sidebar-accent-foreground",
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
                          <span className="shrink-0 text-[9px] tabular-nums text-primary">
                            {readPercent}%
                          </span>
                        )}
                        {lesson.estimatedMinutes ? (
                          <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground/60">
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
                        "press relative -ml-3 flex items-center gap-2 rounded-lg py-1.5 pl-3 pr-1.5 text-xs transition-colors",
                        activeAssessment === module.quiz.id
                          ? "bg-primary/10 font-semibold text-foreground"
                          : "text-sidebar-foreground/65 hover:bg-surface-hover hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <FileQuestion className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{module.quiz.title}</span>
                      <span className="shrink-0 text-[9px] text-muted-foreground/60">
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
            "press mt-4 flex items-center gap-2.5 rounded-xl border px-2.5 py-2.5 text-xs font-medium transition-colors",
            activeAssessment === course.finalExam.id
              ? "border-primary/30 bg-primary/10 text-foreground"
              : "border-sidebar-border bg-background/40 text-sidebar-foreground/75 hover:border-primary/25 hover:bg-surface-hover",
          )}
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <GraduationCap className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate">{course.finalExam.title}</span>
          <span className="shrink-0 text-[9px] text-muted-foreground">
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
  const { state } = useKnowly();
  const [open, setOpen] = useState(false);
  const stats = courseStats(course, state.courseProgress[course.id]);

  useEffect(() => {
    setOpen(false);
  }, [pathname, search]);

  return (
    <div className="print-hide border-b border-border bg-sidebar/95 md:hidden">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="press flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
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
        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">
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
        <div className="max-h-[62dvh] overflow-y-auto border-t border-border bg-sidebar p-2">
          <CourseOutline course={course} pathname={pathname} search={search} />
          <div className="mt-2 border-t border-sidebar-border p-2">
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

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  /** Plain string for most pages; a node when the line carries inline bits (e.g. a verified badge). */
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="anim-fade-up mb-7 flex flex-col gap-4 border-b-[3px] border-border pb-6 lg:flex-row lg:items-end lg:justify-between lg:gap-6 lg:pb-7">
      <div className="min-w-0 flex-1">
        <h1 className="break-words font-display text-3xl font-bold leading-[1.05] tracking-tight sm:text-4xl">
          {title}
        </h1>
        {description && (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>
        )}
      </div>
      {action && (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:max-w-[52%] lg:justify-end">
          {action}
        </div>
      )}
    </div>
  );
}
