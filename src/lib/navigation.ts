import {
  Activity,
  BarChart3,
  BookMarked,
  BookOpen,
  Brain,
  BrainCircuit,
  Bug,
  CalendarCheck,
  CalendarClock,
  Camera,
  ClipboardList,
  Database,
  Download,
  FileBarChart,
  FileText,
  GraduationCap,
  Globe,
  Hammer,
  Hash,
  Keyboard,
  LayoutGrid,
  Layers,
  Library,
  MessageCircle,
  NotebookPen,
  NotebookText,
  Printer,
  Rocket,
  Settings as SettingsIcon,
  Shuffle,
  SlidersHorizontal,
  Star,
  Table2,
  Tags,
  Target,
  Timer,
  Trophy,
  User,
  Users,
  Wand2,
  LayoutDashboard,
  type LucideIcon,
} from "lucide-react";
import { openImportPanel } from "@/lib/import-panel";

export interface NavItem {
  to: string;
  label: string;
  /** Compact label for the mobile bottom-nav pill, where the full label
   * would run into its neighbours (Daily Review / Deck Library). */
  shortLabel?: string;
  icon: LucideIcon;
  exact: boolean;
  active?: boolean;
  /** Short line explaining what the feature does — shown under the label. */
  hint?: string;
  /** When set the row runs an action instead of navigating (e.g. open the import panel). */
  onClick?: () => void;
  /**
   * Query fragment this item claims, e.g. "type=module". When set, the item
   * is active only when the live search string carries those params. Items
   * without one are active on path match — unless a sibling with a matcher
   * claims the URL (see `isNavItemActive`).
   */
  search?: string;
}

export interface NavGroup {
  /** Stable key for the section — never renamed by the user. */
  id: string;
  label: string;
  icon: LucideIcon;
  /** One-liner shown next to the section heading. */
  hint?: string;
  items: NavItem[];
}

/**
 * Whether every param in a `search` matcher (e.g. "type=module") is present
 * with the same value in the live search string (with or without a leading
 * "?"). A matcher with no params matches anything.
 */
function matchesSearch(matcher: string, search: string): boolean {
  const live = new URLSearchParams(search);
  const wanted = new URLSearchParams(matcher);
  for (const [key, value] of wanted) {
    if (live.get(key) !== value) return false;
  }
  return true;
}

/**
 * Whether a sidebar item is active for this URL. The path part of `to`
 * (before any "?") is matched against the pathname; items carrying a
 * `search` matcher additionally need their query params present. A bare
 * item loses to a sibling whose matcher claims the URL, so /print?type=module
 * highlights "Module Print" while bare /print, an unknown type, or
 * /print?deckId=… (the reprint lock) still highlight "Deck Print".
 * `siblings` is the item's group — only needed for that bare-item case.
 */
export function isNavItemActive(
  item: NavItem,
  pathname: string,
  search = "",
  siblings: NavItem[] = [],
): boolean {
  if (item.active !== undefined) return item.active;
  const itemPath = item.to.split("?")[0];
  // Segment match, not raw prefix: "/exam" must not claim "/exams/…" (both
  // highlighted), while "/exams" still claims "/exams/<id>".
  const segmentMatches = (path: string) =>
    pathname === path || pathname.startsWith(path.endsWith("/") ? path : `${path}/`);
  const pathMatches = item.exact ? pathname === itemPath : segmentMatches(itemPath);
  if (!pathMatches) return false;
  if (item.search) return matchesSearch(item.search, search);
  return !siblings.some(
    (sibling) =>
      sibling !== item &&
      sibling.search &&
      matchesSearch(sibling.search, search) &&
      segmentMatches(sibling.to.split("?")[0]),
  );
}

/**
 * The destinations pinned as always-visible pills on the mobile nav bar.
 * Chosen by usage, not by sidebar order: the daily loop — Dashboard,
 * Daily Review, Deck Library, Chat. Everything else lives behind the
 * "More" popover. The old bar showed only the first item of the first
 * two sidebar groups (Dashboard + Prompt Studio), which hid the
 * destinations people actually tap every day.
 */
export const MOBILE_PRIMARY_ROUTES = ["/dashboard", "/review", "/decks", "/chat"] as const;

/** The nav items behind `MOBILE_PRIMARY_ROUTES`, in pill order. */
export function getMobilePrimaryNavItems(): NavItem[] {
  const byTo = new Map<string, NavItem>();
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (!byTo.has(item.to)) byTo.set(item.to, item);
    }
  }
  return MOBILE_PRIMARY_ROUTES.flatMap((to) => {
    const item = byTo.get(to);
    return item ? [item] : [];
  });
}

/**
 * Every sidebar section and its items. The order they appear in is controlled by
 * `DEFAULT_SIDEBAR_GROUPS` (and each user's saved `settings.sidebarGroups`), so this
 * array only declares what lives inside each section.
 *
 * Library holds four things — your decks, modules, and courses, plus the
 * Public Library: decks other students published, which you can remix into
 * your own library. Everything else that used to live there has a home
 * elsewhere: card-browsing tools under Study, deck manipulation under
 * Create, notebooks and the timetable under Learning, the study journal
 * under Progress, and binder labels under Settings.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "Home",
    label: "Home",
    icon: LayoutDashboard,
    items: [
      {
        to: "/dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        exact: true,
        hint: "Due cards, streak & weak topics",
      },
      {
        to: "/friends",
        label: "Friends",
        icon: Users,
        exact: false,
        hint: "Add friends & invite codes",
      },
      {
        to: "/social-profile",
        label: "Social Profile",
        icon: User,
        exact: false,
        hint: "Username, avatar & showcase",
      },
      {
        to: "/chat",
        label: "Chat",
        icon: MessageCircle,
        exact: false,
        hint: "DMs, groups & study rooms",
      },
    ],
  },
  {
    id: "Create",
    label: "Create",
    icon: Wand2,
    hint: "Build, generate, or import study materials",
    items: [
      {
        to: "/generate",
        label: "Prompt Studio",
        icon: Wand2,
        exact: false,
        hint: "Build AI study prompts",
      },
      {
        to: "/import",
        label: "Import",
        icon: Download,
        exact: false,
        hint: "Decks, courses, notes & backups",
        onClick: () => openImportPanel(),
      },
      {
        to: "/forge",
        label: "Deck Forge",
        icon: Hammer,
        exact: false,
        hint: "Build cards by hand",
      },
      {
        to: "/modules/forge",
        label: "Module Forge",
        icon: Hammer,
        exact: false,
        hint: "Build a module by block",
      },
      {
        to: "/deck-tools",
        label: "Merge & Split",
        icon: Shuffle,
        exact: false,
        hint: "Combine or split decks",
      },
    ],
  },
  {
    id: "Library",
    label: "Library",
    icon: Library,
    hint: "Decks, modules, and courses",
    items: [
      {
        to: "/decks",
        label: "Deck Library",
        shortLabel: "Decks",
        icon: Library,
        exact: false,
        hint: "Due counts & mastery",
      },
      {
        to: "/modules",
        label: "Modules",
        icon: BookOpen,
        exact: true,
        hint: "Standalone lessons",
      },
      {
        to: "/courses",
        label: "Courses",
        icon: BookMarked,
        exact: false,
        hint: "Lessons, quizzes & exams",
      },
      {
        to: "/exams",
        label: "Exams",
        icon: FileText,
        exact: false,
        hint: "Timed & printable papers",
      },
      {
        to: "/library",
        label: "Public Library",
        icon: Globe,
        exact: false,
        hint: "Browse & remix decks",
      },
    ],
  },
  {
    id: "Learning",
    label: "Learning",
    icon: BookMarked,
    hint: "Notebooks and your class schedule",
    items: [
      {
        to: "/notes",
        label: "Notebooks",
        icon: NotebookText,
        exact: false,
        hint: "Ink, PDFs & audio notes",
      },
      {
        to: "/cheat-sheets",
        label: "Cheat Sheets",
        icon: LayoutGrid,
        exact: false,
        hint: "One-page revision sheets",
      },
      {
        to: "/timetable",
        label: "Timetable",
        icon: CalendarClock,
        exact: true,
        hint: "Classes & revision plan",
      },
    ],
  },
  {
    id: "Study",
    label: "Study",
    icon: Brain,
    hint: "Every way to practice",
    items: [
      {
        to: "/review",
        label: "Daily Review",
        shortLabel: "Review",
        icon: Brain,
        exact: false,
        hint: "Due cards on your schedule",
      },
      {
        to: "/cram",
        label: "Cram Mode",
        icon: Rocket,
        exact: false,
        hint: "Blitz cards off-schedule",
      },
      {
        to: "/quiz",
        label: "Practice Quiz",
        icon: BrainCircuit,
        exact: false,
        hint: "Custom quiz from decks",
      },
      {
        to: "/exam",
        label: "Exam Simulator",
        icon: GraduationCap,
        exact: false,
        hint: "Timed mock exam",
      },
      {
        to: "/papers",
        label: "Paper Shelf",
        icon: FileText,
        exact: true,
        hint: "Saved papers & scores",
      },
      {
        to: "/focus",
        label: "Focus Timer",
        icon: Timer,
        exact: false,
        hint: "Pomodoro study rounds",
      },
      {
        to: "/cards",
        label: "Card Browser",
        icon: Table2,
        exact: false,
        hint: "Searchable card table",
      },
      {
        to: "/question-bank",
        label: "Question Bank",
        icon: Database,
        exact: false,
        hint: "Unified pool & mocks",
      },
      {
        to: "/tags",
        label: "Tag Explorer",
        icon: Hash,
        exact: false,
        hint: "Browse tags & concepts",
      },
      {
        to: "/bookmarks",
        label: "Bookmarks & Notes",
        icon: Star,
        exact: false,
        hint: "Starred cards & notes",
      },
    ],
  },
  {
    id: "Print",
    label: "Print",
    icon: Printer,
    hint: "Paper, PDF and Word versions of your work",
    items: [
      {
        to: "/print",
        label: "Deck Print",
        icon: Layers,
        exact: false,
        hint: "Exam paper + answer key",
      },
      {
        to: "/print?type=proper-exam",
        label: "Exam Print",
        icon: FileText,
        exact: false,
        search: "type=proper-exam",
        hint: "Printable exam papers",
      },
      {
        to: "/print?type=module",
        label: "Module Print",
        icon: BookOpen,
        exact: false,
        search: "type=module",
        hint: "Module study sheets",
      },
      {
        to: "/print?type=course",
        label: "Course Print",
        icon: GraduationCap,
        exact: false,
        search: "type=course",
        hint: "Full course book set",
      },
      {
        to: "/print?type=cheat-sheet",
        label: "Cheat Sheet Print",
        icon: LayoutGrid,
        exact: false,
        search: "type=cheat-sheet",
        hint: "One-page revision cards",
      },
      {
        to: "/print?type=flashcard",
        label: "Flashcard Print",
        icon: Layers,
        exact: false,
        search: "type=flashcard",
        hint: "Double-sided cards",
      },
    ],
  },
  {
    id: "Progress",
    label: "Progress",
    icon: Activity,
    hint: "See how you're doing",
    items: [
      {
        to: "/stats",
        label: "Statistics",
        icon: BarChart3,
        exact: false,
        hint: "Heatmap, time & accuracy",
      },
      {
        to: "/gradebook",
        label: "Gradebook",
        icon: ClipboardList,
        exact: false,
        hint: "Grades & score trends",
      },
      {
        to: "/goals",
        label: "Goals & Streaks",
        icon: CalendarCheck,
        exact: false,
        hint: "Daily goals & milestones",
      },
      {
        to: "/achievements",
        label: "Achievements",
        icon: Trophy,
        exact: false,
        hint: "Badges you've unlocked",
      },
      {
        to: "/weak-spots",
        label: "Weak Spots",
        icon: Target,
        exact: false,
        hint: "Shakiest cards & topics",
      },
      {
        to: "/leeches",
        label: "Trouble Cards",
        icon: Bug,
        exact: false,
        hint: "Cards you keep missing",
      },
      {
        to: "/report",
        label: "Progress Report",
        icon: FileBarChart,
        exact: false,
        hint: "Printable summary",
      },
      {
        to: "/journal",
        label: "Study Journal",
        icon: NotebookPen,
        exact: false,
        hint: "Daily reflections & mood",
      },
    ],
  },
  {
    id: "Settings",
    label: "Settings",
    icon: SlidersHorizontal,
    hint: "Backups and preferences",
    items: [
      {
        to: "/settings",
        label: "Settings",
        icon: SettingsIcon,
        exact: false,
        hint: "Appearance & preferences",
      },
      {
        to: "/snapshots",
        label: "Snapshots",
        icon: Camera,
        exact: false,
        hint: "Back up & restore library",
      },
      {
        to: "/shortcuts",
        label: "Shortcuts & Help",
        icon: Keyboard,
        exact: false,
        hint: "Keyboard shortcuts & FAQ",
      },
      {
        to: "/labels",
        label: "Binder Labels",
        icon: Tags,
        exact: true,
        hint: "Colour-code your library",
      },
    ],
  },
];
