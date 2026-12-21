/**
 * Dashboard launcher: an iOS-style icon grid on the dashboard.
 *
 * Two states:
 * - Empty library (no content yet): `EMPTY_LAUNCHER` — a fixed set of core
 *   destinations that invite the user in (make something, bring something
 *   in, open the library). Same grid, same look.
 * - With content: `rankLauncherIcons` — the same destinations, ordered by
 *   what THIS user actually uses most, derived at render time from local
 *   state only. No new tracking: every signal below already exists in
 *   AppState (session history, quiz results, last-studied/opened
 *   timestamps, paper sittings, journal entries). If a destination has no
 *   usable signal it falls back to its default position, so a quiet account
 *   still gets a sensible grid.
 *
 * Scoring: each usage event is worth 2 points if it happened in the last
 * 14 days, 1 point if older. Ties break by most recent event, then by
 * default order. The grid is capped at 10 icons; everything else stays
 * reachable from the sidebar.
 *
 * Custom selection: the user can pin their own launcher instead of the
 * ranked one (see `normalizeLauncherApps` / `resolveLauncherIcons`).
 * An explicit selection is the whole launcher — the ranked order does
 * not leak into it, and usage ranking keeps applying only while there
 * is no saved selection. That keeps the two modes predictable: either
 * "most-used, moving as habits change" or "exactly the apps I chose, in
 * the order I chose". A saved selection is a list of candidate ids; it
 * is repaired on load, so ids that no longer exist are dropped and the
 * list never exceeds the cap.
 */
import {
  Activity,
  BarChart3,
  BookMarked,
  BookOpen,
  Brain,
  BrainCircuit,
  CalendarClock,
  Database,
  Download,
  FileText,
  Globe,
  GraduationCap,
  Hammer,
  Layers,
  LayoutGrid,
  Library,
  MessageCircle,
  NotebookPen,
  NotebookText,
  Printer,
  Radio,
  Rocket,
  Swords,
  Table2,
  Timer,
  Trophy,
  Users,
  Video,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { openImportPanel } from "./import-panel";
import { mondayIndex, slotsForDay } from "./timetable";
import type { CheatSheet } from "./cheat-sheets";
import type { PaperRecord } from "./papers";
import type { NotebookMeta } from "./notes/types";
import type {
  CourseProgress,
  Deck,
  JournalEntry,
  ModuleProgress,
  PromptTemplate,
  QuizResult,
  SessionSummary,
  TimetableSlot,
} from "./types";

/** How many icons the launcher shows at most. */
export const LAUNCHER_MAX_ICONS = 10;

/** Events this fresh count double. */
const RECENT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export interface LauncherIconDef {
  /** Stable key. */
  id: string;
  label: string;
  /** Route to open. Ignored when `onClick` is set. */
  to: string;
  icon: LucideIcon;
  /** Tailwind bg class for the iOS-style tile. */
  tone: string;
  /** When set the tile runs an action instead of navigating. */
  onClick?: () => void;
}

export interface LauncherUsageInput {
  history: SessionSummary[];
  results: QuizResult[];
  decks: Deck[];
  courseProgress: Record<string, CourseProgress>;
  moduleProgress: Record<string, ModuleProgress>;
  papers: PaperRecord[];
  cheatSheets: CheatSheet[];
  timetable: TimetableSlot[];
  journal: JournalEntry[];
  templates: PromptTemplate[];
  notebooks: NotebookMeta[];
}

/**
 * Every launcher destination, in default (fallback) order, with the local
 * usage signal that ranks it. A destination with no signal never scores —
 * it only ever appears via the fallback order.
 */
const CANDIDATES: Array<{
  def: LauncherIconDef;
  /** Usage event timestamps for this destination (ms since epoch). */
  events: (input: LauncherUsageInput, now: number) => number[];
}> = [
  {
    def: { id: "review", label: "Daily Review", to: "/review", icon: Brain, tone: "bg-block-sky" },
    events: (input) => input.history.filter((h) => h.mode === "study").map((h) => h.date),
  },
  {
    def: {
      id: "decks",
      label: "Deck Library",
      to: "/decks",
      icon: Library,
      tone: "bg-block-coral",
    },
    events: (input) => input.decks.map((d) => d.lastStudiedAt ?? 0).filter(Boolean),
  },
  {
    def: {
      id: "courses",
      label: "Courses",
      to: "/courses",
      icon: BookMarked,
      tone: "bg-block-lemon",
    },
    events: (input) =>
      Object.values(input.courseProgress)
        .map((p) => p.lastStudiedAt ?? 0)
        .filter(Boolean),
  },
  {
    def: { id: "modules", label: "Modules", to: "/modules", icon: BookOpen, tone: "bg-block-mint" },
    events: (input) =>
      Object.values(input.moduleProgress)
        .flatMap((p) => [
          p.openedAt,
          p.completedAt ?? 0,
          ...Object.values(p.questionStats).map((s) => s.lastAnsweredAt),
        ])
        .filter(Boolean),
  },
  {
    def: {
      id: "quiz",
      label: "Practice Quiz",
      to: "/quiz",
      icon: BrainCircuit,
      tone: "bg-block-grape",
    },
    events: (input) => [
      ...input.history.filter((h) => h.mode === "quiz").map((h) => h.date),
      ...input.results.map((r) => r.createdAt),
    ],
  },
  {
    def: {
      id: "exam",
      label: "Exam Simulator",
      to: "/exam",
      icon: GraduationCap,
      tone: "bg-block-pink",
    },
    events: (input) => [
      ...input.papers.map((p) => p.createdAt),
      ...input.papers.flatMap((p) => p.sittings.map((s) => s.takenAt)),
    ],
  },
  {
    def: { id: "chat", label: "Chat", to: "/chat", icon: MessageCircle, tone: "bg-block-sky" },
    // Chat activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "question-bank",
      label: "Question Bank",
      to: "/question-bank",
      icon: Database,
      tone: "bg-block-lemon",
    },
    // Question Bank browsing is not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "papers",
      label: "Paper Shelf",
      to: "/papers",
      icon: FileText,
      tone: "bg-block-sky",
    },
    events: (input) => input.papers.flatMap((p) => p.sittings.map((s) => s.takenAt)),
  },
  {
    def: {
      id: "notes",
      label: "Notebooks",
      to: "/notes",
      icon: NotebookText,
      tone: "bg-block-grape",
    },
    events: (input) => input.notebooks.map((n) => n.lastOpenedAt).filter(Boolean),
  },
  {
    def: {
      id: "cheat-sheets",
      label: "Cheat Sheets",
      to: "/cheat-sheets",
      icon: LayoutGrid,
      tone: "bg-block-lemon",
    },
    events: (input) => input.cheatSheets.map((c) => c.updatedAt).filter(Boolean),
  },
  {
    def: {
      id: "timetable",
      label: "Timetable",
      to: "/timetable",
      icon: CalendarClock,
      tone: "bg-block-mint",
    },
    // No usage timestamps exist for the timetable; having a class today
    // counts once, weakly (see the [0] convention in scoreEvents), so it
    // surfaces for students who plan daily without outranking real use.
    events: (input, now) =>
      slotsForDay(input.timetable, mondayIndex(new Date(now))).length > 0 ? [0] : [],
  },
  {
    def: { id: "friends", label: "Friends", to: "/friends", icon: Users, tone: "bg-block-coral" },
    // Friends activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "duels", label: "Duels", to: "/duels", icon: Swords, tone: "bg-block-pink" },
    // Duel activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "cards", label: "Card Browser", to: "/cards", icon: Table2, tone: "bg-block-sky" },
    // Card Browser browsing is not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "print", label: "Print", to: "/print", icon: Printer, tone: "bg-block-mint" },
    // Print runs are not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "activity",
      label: "Activity",
      to: "/activity",
      icon: Activity,
      tone: "bg-block-grape",
    },
    // Activity feed views are not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "leagues", label: "Leagues", to: "/leagues", icon: Trophy, tone: "bg-block-lemon" },
    // League activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "live", label: "Live Rooms", to: "/live", icon: Radio, tone: "bg-block-coral" },
    // Live room activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "study-rooms",
      label: "Study Rooms",
      to: "/study-rooms",
      icon: Video,
      tone: "bg-block-pink",
    },
    // Study room activity is not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "public-library",
      label: "Public Library",
      to: "/library",
      icon: Globe,
      tone: "bg-block-mint",
    },
    // Public Library browsing is not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "cram", label: "Cram Mode", to: "/cram", icon: Rocket, tone: "bg-block-coral" },
    // History does not distinguish cram sessions from study sessions.
    events: () => [],
  },
  {
    def: { id: "focus", label: "Focus Timer", to: "/focus", icon: Timer, tone: "bg-block-sky" },
    // Focus rounds are not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "generate",
      label: "Prompt Studio",
      to: "/generate",
      icon: Wand2,
      tone: "bg-block-grape",
    },
    // Templates carry no timestamps; having made any counts once, weakly.
    events: (input) => (input.templates.length > 0 ? [0] : []),
  },
  {
    def: {
      id: "journal",
      label: "Study Journal",
      to: "/journal",
      icon: NotebookPen,
      tone: "bg-block-lemon",
    },
    events: (input) => input.journal.map((j) => j.createdAt).filter(Boolean),
  },
  {
    def: { id: "stats", label: "Statistics", to: "/stats", icon: BarChart3, tone: "bg-block-pink" },
    // Stats views are not recorded in AppState.
    events: () => [],
  },
  {
    def: {
      id: "import",
      label: "Import",
      to: "/import",
      icon: Download,
      tone: "bg-block-mint",
      onClick: () => openImportPanel(),
    },
    // Imports are not recorded in AppState.
    events: () => [],
  },
  {
    def: { id: "forge", label: "Deck Forge", to: "/forge", icon: Hammer, tone: "bg-block-coral" },
    // Forge sessions are not recorded in AppState.
    events: () => [],
  },
];

/** The candidate destinations in default order (used as the fallback). */
export const DEFAULT_LAUNCHER: LauncherIconDef[] = CANDIDATES.map((c) => c.def);

/**
 * The fixed set for an empty library: creation first, then the library
 * itself, then the social destinations that work with no content. Study
 * destinations (Review, Quiz, Exam) are pointless with nothing to study,
 * so they are left out here — they appear on the with-content grid once
 * there is something to practise. Likewise Duels, Leagues, Live Rooms and
 * Study Rooms need a deck to play or study from, Question Bank and Card
 * Browser need questions, Print needs something to print, and Activity
 * needs friends first — so none of those are here either. Public Library
 * sits with the library: remixing a published deck is the fastest way for
 * a brand-new user to get content at all.
 */
export const EMPTY_LAUNCHER: LauncherIconDef[] = [
  { id: "generate", label: "Prompt Studio", to: "/generate", icon: Wand2, tone: "bg-block-grape" },
  {
    id: "import",
    label: "Import",
    to: "/import",
    icon: Download,
    tone: "bg-block-lemon",
    onClick: () => openImportPanel(),
  },
  { id: "decks", label: "Deck Library", to: "/decks", icon: Library, tone: "bg-block-coral" },
  {
    id: "public-library",
    label: "Public Library",
    to: "/library",
    icon: Globe,
    tone: "bg-block-mint",
  },
  { id: "courses", label: "Courses", to: "/courses", icon: BookMarked, tone: "bg-block-lemon" },
  { id: "modules", label: "Modules", to: "/modules", icon: BookOpen, tone: "bg-block-mint" },
  { id: "notes", label: "Notebooks", to: "/notes", icon: NotebookText, tone: "bg-block-grape" },
  {
    id: "cheat-sheets",
    label: "Cheat Sheets",
    to: "/cheat-sheets",
    icon: LayoutGrid,
    tone: "bg-block-sky",
  },
  {
    id: "timetable",
    label: "Timetable",
    to: "/timetable",
    icon: CalendarClock,
    tone: "bg-block-mint",
  },
  {
    id: "course-forge",
    label: "Course Forge",
    to: "/courses/forge",
    icon: Hammer,
    tone: "bg-block-pink",
  },
  {
    id: "module-forge",
    label: "Module Forge",
    to: "/modules/forge",
    icon: Layers,
    tone: "bg-block-coral",
  },
  { id: "friends", label: "Friends", to: "/friends", icon: Users, tone: "bg-block-pink" },
  { id: "chat", label: "Chat", to: "/chat", icon: MessageCircle, tone: "bg-block-sky" },
];

function scoreEvents(dates: number[], now: number): { score: number; latest: number } {
  let score = 0;
  let latest = 0;
  for (const d of dates) {
    // A bare 0 marks "used, but we never recorded when" (templates, a
    // class today): it counts once, weakly, and never wins a recency tie.
    if (d === 0) {
      score += 1;
      continue;
    }
    if (!d) continue;
    score += d >= now - RECENT_WINDOW_MS ? 2 : 1;
    if (d > latest) latest = d;
  }
  return { score, latest };
}

/**
 * The launcher icons for an account with content, most-used first.
 * Pure function of local state — call it at render time so the grid moves
 * as usage changes. `now` is injectable for tests.
 */
export function rankLauncherIcons(
  input: LauncherUsageInput,
  now: number = Date.now(),
): LauncherIconDef[] {
  const scored = CANDIDATES.map((candidate, index) => {
    const { score, latest } = scoreEvents(candidate.events(input, now), now);
    return { def: candidate.def, score, latest, index };
  });
  scored.sort((a, b) => b.score - a.score || b.latest - a.latest || a.index - b.index);
  return scored.slice(0, LAUNCHER_MAX_ICONS).map((s) => s.def);
}

// ---- Custom launcher selection (persisted in settings.launcherApps) ----

/** The ids a custom launcher selection may hold — one per candidate. */
export const LAUNCHER_APP_IDS: readonly string[] = CANDIDATES.map((c) => c.def.id);

export function isLauncherAppId(value: unknown): value is string {
  return typeof value === "string" && (LAUNCHER_APP_IDS as readonly string[]).includes(value);
}

/**
 * Repairs a persisted/imported launcher selection. Unknown ids are
 * dropped, duplicates collapse to their first placement, and the list is
 * capped at LAUNCHER_MAX_ICONS. Never throws; garbage becomes [] — which
 * means "no custom selection", i.e. the ranked launcher.
 */
export function normalizeLauncherApps(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const apps: string[] = [];
  for (const entry of value) {
    if (!isLauncherAppId(entry) || seen.has(entry)) continue;
    seen.add(entry);
    apps.push(entry);
    if (apps.length >= LAUNCHER_MAX_ICONS) break;
  }
  return apps;
}

/** True when the user has pinned their own launcher selection. */
export function hasCustomLauncherApps(apps: readonly string[]): boolean {
  return apps.length > 0;
}

/**
 * The icons for an explicit selection, in the user's order. Unknown ids
 * are dropped (defensive — `normalizeLauncherApps` already drops them).
 */
export function launcherIconsForSelection(ids: readonly string[]): LauncherIconDef[] {
  const byId = new Map(CANDIDATES.map((c) => [c.def.id, c.def]));
  const icons: LauncherIconDef[] = [];
  for (const id of ids) {
    const def = byId.get(id);
    if (def) icons.push(def);
  }
  return icons;
}

/**
 * Which icons the launcher shows: the user's explicit selection when
 * they have one, the ranked most-used set otherwise. The custom set is
 * the whole launcher — ranking does not fill it in or reorder it.
 */
export function resolveLauncherIcons(
  customApps: readonly string[],
  ranked: LauncherIconDef[],
): LauncherIconDef[] {
  return customApps.length > 0 ? launcherIconsForSelection(customApps) : ranked;
}

/**
 * Moves one app one slot earlier (-1) or later (+1) in a selection.
 * Returns a new array; the input is untouched. A move past either end,
 * or of an id that is not in the list, is a no-op.
 */
export function moveLauncherApp(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  if (from === -1) return [...ids];
  const to = from + direction;
  if (to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/**
 * Appends an app to a selection. No-op when the id is not a candidate,
 * is already selected, or the selection is already at the cap.
 */
export function addLauncherApp(ids: readonly string[], id: string): string[] {
  if (!isLauncherAppId(id) || ids.includes(id) || ids.length >= LAUNCHER_MAX_ICONS) {
    return [...ids];
  }
  return [...ids, id];
}

/** Removes an app from a selection; no-op when it is not selected. */
export function removeLauncherApp(ids: readonly string[], id: string): string[] {
  return ids.filter((entry) => entry !== id);
}
