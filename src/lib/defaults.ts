import type {
  AppState,
  Progress,
  QuestionType,
  QuizConfig,
  Settings,
  TimetableSlot,
} from "./types";
import type { BinderLabel } from "./labels";
import type { PaperRecord } from "./papers";
import { DEFAULT_CUSTOM_THEME } from "./themes";
import { DEFAULT_SRS_CONFIG } from "./srs";
import { DEFAULT_SIDEBAR_GROUPS } from "./sidebar-preferences";

/**
 * Brand accents for the paper workspace. Each value clears 4.5:1 against paper
 * so it can be used for links and icons, and takes white text when used as a
 * fill. The `glow` is the bright block version, for decorative fills only.
 */
export const ACCENTS: { id: string; label: string; value: string; glow: string }[] = [
  {
    id: "coral",
    label: "Coral",
    value: "oklch(0.527 0.188 24.9)",
    glow: "oklch(0.712 0.181 22.8)",
  },
  {
    id: "grape",
    label: "Grape",
    value: "oklch(0.49 0.23 303.9)",
    glow: "oklch(0.627 0.233 303.9)",
  },
  { id: "sky", label: "Sky", value: "oklch(0.488 0.217 264)", glow: "oklch(0.714 0.143 254.6)" },
  {
    id: "mint",
    label: "Mint",
    value: "oklch(0.508 0.115 163.2)",
    glow: "oklch(0.773 0.153 163.2)",
  },
  { id: "pink", label: "Pink", value: "oklch(0.49 0.19 5)", glow: "oklch(0.656 0.212 354.3)" },
  { id: "ink", label: "Ink", value: "oklch(0 0 0)", glow: "oklch(0.35 0 0)" },
];

export const DECK_COLORS = [
  "var(--deck-1)",
  "var(--deck-2)",
  "var(--deck-3)",
  "var(--deck-4)",
  "var(--deck-5)",
  "var(--deck-6)",
];

export function oceanDeckColor(color: string) {
  if (DECK_COLORS.includes(color)) return color;
  const index =
    Array.from(color).reduce((sum, char) => sum + char.charCodeAt(0), 0) % DECK_COLORS.length;
  return DECK_COLORS[index];
}

/**
 * Types graded only by the learner against a rubric/checklist
 * (`autoGraded: false` in lib/question-types.ts, beside flashcard).
 * Binary workflows — ordinary quiz scoring, Arena, Live Room, duels —
 * must never route these through `checkAnswer`: an essay always
 * "fails" it, a short response would be auto-graded by text
 * similarity despite being self-marked, and a practical task's
 * checklist serialisation never equals its answer string. They stay
 * fully usable where self-marking exists (Proper Exams, study);
 * binary pools exclude them (CodeRabbit PR #94, A4).
 */
export const SELF_MARKED_QUESTION_TYPES: readonly QuestionType[] = [
  "short-response",
  "essay",
  "practical-task",
];

export function isSelfMarkedQuestionType(type: QuestionType): boolean {
  return SELF_MARKED_QUESTION_TYPES.includes(type);
}

export const DEFAULT_QUIZ_CONFIG: QuizConfig = {
  deckIds: [],
  questionCount: 10,
  types: [
    "multiple-choice",
    "multiple-select",
    "true-false",
    "fill-blank",
    "short-answer",
    "flashcard",
    "ordering",
    "matching",
    "word-bank",
    "passage-set",
    "cloze-passage",
    "table-interpretation",
    "chart-reading",
    "multi-part",
    "computation",
    "error-spotting",
    "sentence-correction",
    "assertion-reason",
    "case-set",
    "source-analysis",
    "diagram-labelling",
    "odd-one-out",
    "ranking",
    "two-tier",
    "confidence-mc",
    "grid-selection",
    // short-response / essay / practical-task are deliberately absent:
    // self-marked types never enter the binary quiz pool (see
    // SELF_MARKED_QUESTION_TYPES above).
  ],
  difficulties: ["easy", "medium", "hard"],
  shuffle: true,
  perQuestionSeconds: null,
  totalMinutes: null,
  unlimited: false,
  passingScore: 70,
  xpEnabled: true,
  instantFeedback: true,
  feedbackOnNextQuestion: false,
  bookmarkedOnly: false,
  roundPauses: false,
  questionsPerRound: 10,
  pauseAutoAdvanceSeconds: null,
  pauseAfterSubtopic: false,
};

export const DEFAULT_SETTINGS: Settings = {
  displayName: "Scholar",
  gradeLevel: "",
  school: "",
  avatarEmoji: "🌊",
  avatarImage: null,
  focusSubjects: [],
  studyReason: "",
  preferredStudyTime: "",
  dailyGoal: 20,
  confirmBeforeExit: true,
  colorTheme: "default",
  customTheme: { ...DEFAULT_CUSTOM_THEME },
  accent: "coral",
  wallpaper: null,
  wallpaperOpacity: 0.35,
  wallpaperBlur: 4,
  fontScale: 1,
  density: "cozy",
  radius: 1,
  buttonSize: "default",
  animationSpeed: 1,
  // Device-local (see types.ts): this default is only the never-set-on-
  // this-device fallback; the store mirrors the device value over it.
  potatoMode: false,
  // Dark mode is setting-gated: new installs start light until the sweep
  // passes, and the user picks light / dark / system explicitly.
  theme: "light",
  showProgressBars: true,
  sidebarCollapsed: false,
  sidebarGroups: DEFAULT_SIDEBAR_GROUPS.map((group) => ({ ...group })),
  reducedMotion: false,
  highContrast: false,
  colorblindPalette: false,
  focusIndicators: true,
  timerMultiplier: 1,
  profileSyncPending: false,
  autoReveal: false,
  shuffleStudy: false,
  showHints: true,
  showExplanations: true,
  srs: DEFAULT_SRS_CONFIG,
  defaultQuizConfig: DEFAULT_QUIZ_CONFIG,
  quizWidgets: {
    progress: true,
    timer: true,
    questionNumber: true,
    accuracy: true,
    score: true,
    xp: true,
    combo: true,
    remaining: true,
    difficulty: true,
    concept: true,
  },
  xpEnabled: true,
  achievementPopups: true,
  developerMode: false,
  hiddenWidgets: [],
  dashboardLayout: { order: [], spans: {}, heights: {} },
  launcherApps: [],
};

export const DEFAULT_PROGRESS: Progress = {
  xp: 0,
  lifetimeXp: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  totalIncorrect: 0,
  totalSkipped: 0,
  studyTimeMs: 0,
  streak: 0,
  longestStreak: 0,
  lastStudyDay: null,
  studyDays: {},
  nightOwl: false,
  earlyBird: false,
  unlockedAchievements: [],
  perfectQuizzes: 0,
  quizzesCompleted: 0,
  bestAccuracy: 0,
  bestCombo: 0,
  conceptStats: {},
};

/**
 * Persisted schema version. Bump this whenever the shape of `AppState` changes
 * in a way that older saves need repair; add a matching entry to the migration
 * table in `src/store/knowly.tsx`.
 */
export const STATE_VERSION = 10;

export const DEFAULT_STATE: AppState = {
  version: STATE_VERSION,
  onboardingComplete: false,
  decks: [],
  courses: [],
  courseProgress: {},
  modules: [],
  moduleProgress: {},
  cheatSheets: [],
  exams: [],
  examAttempts: [],
  settings: DEFAULT_SETTINGS,
  progress: DEFAULT_PROGRESS,
  history: [],
  leagueXpByWeek: {},
  results: [],
  savedQuizSessions: [],
  templates: [],
  journal: [],
  timetable: [],
  labels: [],
  papers: [],
  readingHighlights: [],
};

export const GRADE_LEVELS = [
  "Primary school",
  "Middle school",
  "Grade 9",
  "Grade 10",
  "Grade 11",
  "Grade 12",
  "College / TAFE",
  "Undergraduate",
  "Honours",
  "Masters",
  "PhD / research",
  "Professional / certification",
  "Bootcamp",
  "Self-directed learner",
  "Teacher / tutor",
];

export const SUBJECT_SUGGESTIONS = [
  "Mathematics",
  "Further Maths",
  "Statistics",
  "Biology",
  "Chemistry",
  "Physics",
  "Psychology",
  "Health & Medicine",
  "Nursing",
  "History",
  "Geography",
  "Politics",
  "Philosophy",
  "Literature",
  "Writing",
  "Languages",
  "Computer Science",
  "Data Science",
  "Engineering",
  "Economics",
  "Accounting",
  "Business",
  "Marketing",
  "Law",
  "Art & Design",
  "Music",
  "Sport Science",
];

/* ------------------------------------------------------------------ *
 * Subject → maths flags
 * ------------------------------------------------------------------ */

export interface StemFlags {
  isSTEM: boolean;
  needsEquations: boolean;
  needsGraphs: boolean;
}

const NO_STEM_FLAGS: StemFlags = { isSTEM: false, needsEquations: false, needsGraphs: false };

/** Quantitative subjects: they get the maths helpers and STEM-tuned instructions. */
const STEM_SUBJECTS = [
  "math",
  "physic",
  "chem",
  "biolog",
  "statistic",
  "econom",
  "engineer",
  "comput",
  "data science",
  "nursing",
  "medicine",
  "medical",
  "accounting",
  "finance",
  "astronom",
  "geolog",
  "psycholog",
  "sport science",
];

/** Subjects that routinely carry real formulas, so notation becomes LaTeX. */
const EQUATION_SUBJECTS = [
  "math",
  "physic",
  "chem",
  "statistic",
  "econom",
  "engineer",
  "comput",
  "data science",
  "nursing",
  "medicine",
  "medical",
  "accounting",
  "finance",
  "astronom",
];

/** Subjects that routinely plot data or curves for the learner to read. */
const GRAPH_SUBJECTS = [
  "math",
  "physic",
  "chem",
  "biolog",
  "statistic",
  "econom",
  "geograph",
  "psycholog",
  "business",
  "accounting",
  "finance",
  "data science",
  "sport science",
];

const matchesSubject = (subject: string, keywords: string[]) => {
  const normalized = subject.trim().toLowerCase();
  return keywords.some((keyword) => normalized.includes(keyword));
};

/**
 * Best guess at the maths flags a subject implies, so a module or course forged
 * from a brief starts out marked correctly instead of fully switched off.
 * An unrecognised or empty subject stays neutral — the learner can still flip
 * the switches by hand in the editor.
 */
export function stemFlagsForSubject(subject: string | undefined): StemFlags {
  if (!subject?.trim()) return { ...NO_STEM_FLAGS };
  return {
    isSTEM: matchesSubject(subject, STEM_SUBJECTS),
    needsEquations: matchesSubject(subject, EQUATION_SUBJECTS),
    needsGraphs: matchesSubject(subject, GRAPH_SUBJECTS),
  };
}

/**
 * Profile marks. Objects and symbols only — no faces, no animals, no people.
 * The avatar is an identity badge, not a mascot.
 */
export const AVATAR_EMOJIS = [
  "🌊",
  "💧",
  "⚓",
  "🌀",
  "🧠",
  "📘",
  "📐",
  "🔬",
  "🧪",
  "📚",
  "✏️",
  "🖋️",
  "🫐",
  "💎",
  "🔷",
  "🩵",
  "💙",
  "⚡",
  "🔥",
  "🏆",
  "🎯",
  "🚀",
  "⭐",
  "🌙",
];

export const STUDY_REASONS = [
  "Exam prep",
  "Daily revision",
  "Certification",
  "Assignments",
  "Interview prep",
  "Language fluency",
  "Teaching others",
  "Curiosity",
];

export const STUDY_TIMES = ["Early morning", "Daytime", "Evening", "Late night", "Whenever I can"];

export const SESSION_LENGTHS = [
  { label: "Quick", detail: "5–10 min bursts", goal: 10 },
  { label: "Balanced", detail: "20 min a day", goal: 25 },
  { label: "Deep", detail: "45 min sessions", goal: 60 },
  { label: "Marathon", detail: "Cramming season", goal: 120 },
];
