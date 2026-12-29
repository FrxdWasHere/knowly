import type { ExamTheme } from "./exam-print";

export type QuestionType =
  | "flashcard"
  | "multiple-choice"
  | "multiple-select"
  | "true-false"
  | "fill-blank"
  | "short-answer"
  | "ordering"
  | "matching"
  | "word-bank"
  // Exam-grade types approved by Fred 21 Dec 2026 ("approve lahat") — all
  // twenty work across the app, never exam-only.
  | "passage-set"
  | "cloze-passage"
  | "table-interpretation"
  | "chart-reading"
  | "multi-part"
  | "computation"
  | "error-spotting"
  | "sentence-correction"
  | "assertion-reason"
  | "case-set"
  | "source-analysis"
  | "diagram-labelling"
  | "odd-one-out"
  | "ranking"
  | "two-tier"
  | "confidence-mc"
  | "grid-selection"
  | "short-response"
  | "essay"
  | "practical-task";

export type Difficulty = "easy" | "medium" | "hard";

export interface MatchPair {
  left: string;
  right: string;
}

/**
 * Pre-written tutor notes, authored with the question itself so the learner
 * never has to leave a session (or call out to an AI) for a second opinion.
 */
export interface TutorNotes {
  /** the idea in plain words, as if explaining to a beginner */
  simple?: string;
  /** why the correct multiple-choice, multiple-select, or true/false option(s) are right */
  whyCorrect?: string;
  /** a memory hook: acronym, rhyme, image or story */
  mnemonic?: string;
  /** a tiny concrete example or analogy */
  example?: string;
  /** why each wrong option is wrong */
  whyWrong?: { option: string; why: string }[];
}

export interface Question {
  id: string;
  type: QuestionType;
  question: string;
  answer: string;
  options?: string[];
  /** multiple-select: every correct option; all must be chosen for credit */
  correctOptions?: string[];
  explanation?: string;
  /** common incorrect answers and the misconceptions behind them */
  incorrectExplanation?: string;
  difficulty: Difficulty;
  concept?: string;
  hint?: string;
  tags?: string[];
  /** pre-written tutor notes: plain-words explanation, mnemonic, example, why each distractor fails */
  tutor?: TutorNotes;
  /** ordering: the items in their correct sequence */
  items?: string[];
  /** matching: prompt/answer couples the learner must pair up */
  pairs?: MatchPair[];
  /** word-bank: the correct word for each ___ blank, in order */
  blanks?: string[];
  /** word-bank: the full pool of selectable words (answers + distractors) */
  wordBank?: string[];
  /**
   * Extensible exam-grade payloads (Proper Exams, 21 Dec 2026). Every new
   * question type Fred approves is expressed through these shared fields so
   * it works in decks, courses, modules, quizzes and exams alike — never as
   * an exam-only orphan shape.
   */
  /** passage / source / scenario text shown above the question */
  stimulus?: string;
  /** data table shown above the question (data-interpretation style) */
  stimulusTable?: { columns: string[]; rows: string[][] };
  /** chart data drawn by the app (bar/line/pie), no image needed */
  stimulusChart?: {
    chartType: "bar" | "line" | "pie";
    labels: string[];
    values: number[];
    unit?: string;
  };
  /** numeric answer with tolerance and optional unit (computation style) */
  numeric?: { value: number; tolerance?: number; unit?: string };
  /** rubric criteria for self-marked long answers; points sum to the item total */
  rubric?: { criterion: string; points: number }[];
  /** structured sub-parts, each graded on its own (multi-part style) */
  parts?: {
    id: string;
    label: string;
    question: string;
    answer: string;
    options?: string[];
    points?: number;
  }[];
  /** points this item is worth on an exam paper (default 1) */
  points?: number;
  /** assertion-reason: the two statements judged together */
  assertion?: string;
  reason?: string;
  /** diagram-labelling: text description of the diagram; labels live in pairs */
  diagram?: string;
  /** grid-selection: tick every correct cell */
  grid?: { rows: string[]; columns: string[]; correct: string[] };
  /** practical-task: observable steps, self-checked against the checklist */
  checklist?: { step: string; points: number }[];
  /** two-tier: second tier asks for the reason behind the first answer */
  tier2?: { question: string; options: string[]; answer: string };
}

/** Shared length/detail presets used by every generation surface. */
export type LengthPreset = "shorter" | "short" | "regular" | "long" | "longer";

/**
 * Learning Path - the primary organizational structure for Deck study.
 * A path is a progressive journey through a deck's concepts: ordered stages,
 * each with activities that move from exposure to mastery.
 */
export interface LearningPath {
  id: string;
  deckId: string;
  title: string;
  description?: string;
  /** where the structure came from */
  source: "auto" | "smart" | "manual" | "imported";
  /** length/detail setting used when the path was planned */
  lengthPreset?: LengthPreset;
  stages: LearningStage[];
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  totalMasteryPct: number;
  conceptsCovered: string[];
  estimatedMinutes: number;
  /** concepts/cards that were missed and should come back in later practice */
  reinforcementQuestionIds: string[];
}

/** A learning milestone in a path. */
export interface LearningStage {
  id: string;
  /** position in the path, starting at 0 */
  index: number;
  title: string;
  description?: string;
  /** the pedagogical job of this stage */
  purpose: StagePurpose;
  /** what the learner should be able to do after this stage */
  objectives: string[];
  concepts: string[];
  /** concepts from earlier stages that this stage builds on */
  prerequisiteConcepts?: string[];
  /** the hardest difficulty this stage should reach */
  difficultyTarget: Difficulty;
  progress: StageProgress;
  activities: LearningActivity[];
  masteryPct: number;
  estimatedMinutes: number;
}

/** Progress tracking for a stage. */
export interface StageProgress {
  status: "not-started" | "in-progress" | "completed";
  completedAt?: number;
  startedAt?: number;
  totalQuestionsAnswered: number;
  correctAnswers: number;
  questionsRequiringReinforcement: string[];
}

/** A specific learning exercise inside a stage. */
export interface LearningActivity {
  id: string;
  type: ActivityType;
  title: string;
  description?: string;
  /** one line naming the skill this activity practises */
  objective?: string;
  questions: ActivityQuestionReference[];
  estimatedMinutes: number;
  masteryPct: number;
  completed: boolean;
  completedAt?: number;
}

/** A question's place inside an activity, with its own mastery history. */
export interface ActivityQuestionReference {
  questionId: string;
  /** true when this card is revisiting earlier material */
  isReinforcement?: boolean;
  mastered: boolean;
  attempts: number;
  correctAttempts: number;
  lastAnsweredAt?: number;
}

/**
 * Learning activities the planner can choose from. They are conceptual
 * formats, not a fixed template: a path only includes the ones that fit.
 */
export type ActivityType =
  | "concept-introduction"
  | "understanding-check"
  | "active-recall"
  | "application-exercises"
  | "reinforcement-practice"
  | "integration-challenge"
  | "final-assessment"
  | "review-session"
  | "practice-quiz"
  | "scenario-based"
  | "problem-solving"
  | "concept-mapping"
  | "self-assessment"
  | "mastery-check"
  | "bonus-challenge"
  | "error-analysis";

/** The learning purpose of a stage. */
export type StagePurpose =
  | "concept-exposure"
  | "comprehension"
  | "active-recall"
  | "application"
  | "reinforcement"
  | "integration"
  | "retention"
  | "mastery";

export interface Deck {
  id: string;
  title: string;
  subject: string;
  description?: string;
  color: string;
  tags: string[];
  /** math or science subject: shows math helpers and STEM-tuned instructions */
  isSTEM?: boolean;
  /** questions contain LaTeX equations ($…$), rendered locally by KaTeX */
  needsEquations?: boolean;
  /** questions may reference graphs and diagrams */
  needsGraphs?: boolean;
  /** binder labels stuck on this deck */
  labelIds?: string[];
  createdAt: number;
  lastStudiedAt?: number;
  favorite: boolean;
  questions: Question[];
  /** ids of questions answered correctly at least once */
  masteredIds: string[];
  bookmarks: string[];
  notes: Record<string, string>;
  /** spaced repetition schedule, keyed by question id */
  srs?: Record<string, import("./srs").SrsCard>;
  /** ids of questions paused: excluded from reviews and due counts */
  suspended?: string[];
  /** modules that imported this deck as an activity */
  linkedModuleIds?: string[];
  /** Learning Path for progressive study (Phase 2 feature) */
  learningPath?: LearningPath;
  /** Auto-generated Learning Path configuration */
  autoGenerateLearningPath?: boolean;
  /**
   * Public-library id this deck was remixed from (5.2). Set by remixDeck;
   * publishDeck records it as `remixed_from` so a re-publish carries the
   * attribution chain. Local-only until published.
   */
  remixedFromPublishedId?: string;
}

/* ------------------------------------------------------------------ *
 * Courses
 * ------------------------------------------------------------------ */

/**
 * Text/graphic-only lesson blocks (no image/audio/video uploads): structured
 * data the app draws itself, so they validate, print, work offline and can
 * be generated by Prompt Forge. The payload lives in `CourseBlock.content`,
 * shaped per type by the interfaces below.
 */
export type ContentBlockType =
  | "timeline"
  | "worked-problem"
  | "comparison-table"
  | "flowchart"
  | "chart"
  | "reading-passage"
  | "vocabulary"
  | "formula"
  | "mind-map"
  | "scenario";

export interface TimelineContent {
  events: { date: string; label: string; detail?: string }[];
}

export interface WorkedProblemContent {
  problem: string;
  hint?: string;
  steps: { title?: string; body: string }[];
  answer?: string;
}

export interface ComparisonTableContent {
  /** column headings, not counting the row-label column */
  columns: string[];
  rows: { label: string; cells: string[] }[];
}

export interface FlowchartContent {
  steps: {
    label: string;
    kind?: "start" | "step" | "decision" | "end";
    detail?: string;
    /** decision steps: what each branch means, e.g. "Yes → continue · No → review" */
    branch?: string;
  }[];
}

export interface BlockChoiceQuestion {
  question: string;
  options: string[];
  /** must exactly match one option */
  answer: string;
  explanation?: string;
}

export interface ChartContent {
  chartType: "bar" | "line" | "pie";
  labels: string[];
  values: number[];
  unit?: string;
  questions?: BlockChoiceQuestion[];
}

export interface ReadingPassageContent {
  /** passage text; lines are split on newlines and numbered for reference */
  passage: string;
  /** print continuation chunks: number of passage lines before this chunk */
  lineOffset?: number;
  questions?: (BlockChoiceQuestion & { lineStart?: number; lineEnd?: number })[];
}

export interface VocabularyContent {
  entries: { word: string; pronunciation?: string; definition: string; example?: string }[];
}

export interface FormulaContent {
  /** LaTeX source, without $ delimiters */
  latex: string;
  variables: { symbol: string; meaning: string }[];
  example?: string;
}

export interface MindMapContent {
  center: string;
  branches: { label: string; children?: string[] }[];
}

export interface ScenarioContent {
  situation: string;
  choices: { label: string; outcome: string; verdict?: "best" | "okay" | "poor" }[];
}

export type ContentBlockData =
  | TimelineContent
  | WorkedProblemContent
  | ComparisonTableContent
  | FlowchartContent
  | ChartContent
  | ReadingPassageContent
  | VocabularyContent
  | FormulaContent
  | MindMapContent
  | ScenarioContent;

export type CourseBlockType =
  | "markdown"
  | "callout"
  | "example"
  | "image"
  | "checkpoint"
  | "divider"
  | "activity"
  | ContentBlockType;

export interface CourseBlock {
  id: string;
  type: CourseBlockType;
  /** markdown / callout / example body; optional intro line on content blocks */
  markdown?: string;
  /** Exact visible passages the authoring AI recommends highlighting. */
  highlightedText?: string[];
  /** callout tone */
  tone?: "info" | "tip" | "warning" | "definition";
  title?: string;
  /** image blocks */
  url?: string;
  alt?: string;
  caption?: string;
  /** checkpoint blocks reference a question in the lesson */
  questionId?: string;
  /** structured payload for the text/graphic content block types */
  content?: ContentBlockData;
}

export interface CourseLesson {
  id: string;
  title: string;
  summary?: string;
  objectives: string[];
  estimatedMinutes?: number;
  blocks: CourseBlock[];
  /** course-owned checkpoint questions */
  questions: Question[];
  linkedDeckIds: string[];
}

export interface CourseAssessment {
  id: string;
  title: string;
  questions: Question[];
  passingScore: number;
  timeLimitMinutes?: number;
}

export interface CourseModule {
  id: string;
  title: string;
  summary?: string;
  objectives: string[];
  lessons: CourseLesson[];
  quiz?: CourseAssessment;
  linkedDeckIds: string[];
}

export interface CourseSource {
  id: string;
  title: string;
  content: string;
}

export interface Course {
  id: string;
  title: string;
  subject: string;
  description?: string;
  level?: string;
  color: string;
  emoji?: string;
  tags: string[];
  /** math or science subject: shows math helpers and STEM-tuned instructions */
  isSTEM?: boolean;
  /** lesson text and questions contain LaTeX equations ($…$ / $$…$$) */
  needsEquations?: boolean;
  /** lessons and questions may reference graphs and diagrams */
  needsGraphs?: boolean;
  /** binder labels stuck on this course */
  labelIds?: string[];
  /** starred in the course library: favourites sort first (item 93) */
  favorite?: boolean;
  objectives: string[];
  estimatedMinutes?: number;
  sources: CourseSource[];
  modules: CourseModule[];
  finalExam?: CourseAssessment;
  linkedDeckIds: string[];
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
}

export interface CourseLessonProgress {
  status: "not-started" | "in-progress" | "completed";
  openedAt?: number;
  completedAt?: number;
  /**
   * How far into the lesson the reader has got, 0–1 (max scroll depth
   * reached). In-progress lessons count this as partial credit in
   * courseStats percent, so the progress bar moves while reading instead of
   * only jumping when the Complete button is pressed.
   */
  readFraction?: number;
  /** spaced-repetition schedule for this lesson's checkpoints */
  srs: Record<string, import("./srs").SrsCard>;
  notes?: string;
  bookmarks?: string[];
}

export interface Module {
  id: string;
  title: string;
  subject: string;
  color: string;
  emoji: string;
  tags: string[];
  isSTEM: boolean;
  needsEquations: boolean;
  needsGraphs: boolean;
  objectives: string[];
  blocks: CourseBlock[];
  questions: Question[];
  linkedDeckIds: string[];
  estimatedMinutes: number;
  difficulty: 1 | 2 | 3;
  notes?: string;
  /** home textbook notebook id, if this module lives inside one */
  notebookId?: string;
  /** binder labels stuck on this module (item 93) */
  labelIds?: string[];
  /** starred in the module library: favourites sort first (item 93) */
  favorite?: boolean;
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
}

export interface ModuleProgress {
  moduleId: string;
  status: "not-started" | "in-progress" | "completed";
  openedAt: number;
  completedAt?: number;
  /** How far into the module the reader has got, 0–1 (max scroll depth). */
  readFraction?: number;
  questionStats: Record<string, { attempts: number; correct: number; lastAnsweredAt: number }>;
  notes?: string;
  bookmarks?: string[];
}
export interface CourseAssessmentResult {
  id: string;
  assessmentId: string;
  createdAt: number;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  durationMs: number;
}

export interface CourseProgress {
  courseId: string;
  startedAt: number;
  lastStudiedAt?: number;
  lessons: Record<string, CourseLessonProgress>;
  questionStats: Record<string, { attempts: number; correct: number; lastSeen: number }>;
  assessments: Record<string, CourseAssessmentResult[]>;
}

export interface AnswerRecord {
  questionId: string;
  deckId: string;
  type: QuestionType;
  difficulty: Difficulty;
  concept?: string;
  correct: boolean;
  skipped: boolean;
  overridden?: boolean;
  timeMs: number;
  given?: string;
}

export interface QuizConfig {
  deckIds: string[];
  questionCount: number;
  types: QuestionType[];
  difficulties: Difficulty[];
  shuffle: boolean;
  perQuestionSeconds: number | null;
  totalMinutes: number | null;
  unlimited: boolean;
  passingScore: number;
  xpEnabled: boolean;
  instantFeedback: boolean;
  feedbackOnNextQuestion: boolean;
  /** only use questions bookmarked in their deck */
  bookmarkedOnly: boolean;
  /** Enable round pauses after N questions */
  roundPauses: boolean;
  /** Questions per round before showing a pause screen */
  questionsPerRound: number;
  /** Auto-advance after N seconds (0 = manual button press only) */
  pauseAutoAdvanceSeconds: number | null;
  /** Pause when a quiz reaches the end of a concept/tag group. */
  pauseAfterSubtopic: boolean;
}

/** Quiz session saved mid-quiz for resuming later */
export interface SavedQuizSession {
  id: string;
  savedAt: number;
  pool: Question[];
  config: QuizConfig;
  answers: AnswerRecord[];
  currentIndex: number;
  /** Remaining quiz hearts; omitted in older saved sessions. */
  hearts?: number;
  totalElapsedMs: number;
  deckIds: string[];
  deckTitles: string[];
  combo: number;
  bestCombo: number;
  xp: number;
}

export interface QuizResult {
  id: string;
  createdAt: number;
  deckIds: string[];
  deckTitles: string[];
  config: QuizConfig;
  answers: AnswerRecord[];
  durationMs: number;
  xpEarned: number;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
}

export interface SessionSummary {
  id: string;
  date: number;
  mode: "study" | "quiz";
  deckTitles: string[];
  answered: number;
  correct: number;
  skipped: number;
  durationMs: number;
  xpEarned: number;
  percentage: number;
  /**
   * True for a duel win bonus session (Item 14): 0 answered, +25 XP, no
   * questions. It is a real session so the bonus lands in history and
   * Gradebook, and `syncSocialAfterSession` routes it to league XP only
   * (no activity-feed entry, no race day — it reports no study).
   */
  isDuelWinBonus?: boolean;
  /**
   * True for a live-room session (Item 65): the room's own XP award,
   * recorded once per player on their own client when the room
   * finishes. `syncSocialAfterSession` routes it to league XP (and
   * race days, since it is real study) but logs no generic
   * quiz-completed feed entry — the room logs its own `live_room`
   * event instead.
   */
  isLiveRoom?: boolean;
}

export interface Progress {
  xp: number;
  lifetimeXp: number;
  totalAnswered: number;
  totalCorrect: number;
  totalIncorrect: number;
  totalSkipped: number;
  studyTimeMs: number;
  streak: number;
  longestStreak: number;
  lastStudyDay: string | null;
  studyDays: Record<string, number>;
  /** studied between midnight and 4am at least once */
  nightOwl: boolean;
  /** studied between 4am and 7am at least once */
  earlyBird: boolean;
  unlockedAchievements: string[];
  perfectQuizzes: number;
  quizzesCompleted: number;
  bestAccuracy: number;
  bestCombo: number;
  conceptStats: Record<string, { correct: number; total: number }>;
}

export interface QuizWidgets {
  progress: boolean;
  timer: boolean;
  questionNumber: boolean;
  accuracy: boolean;
  score: boolean;
  xp: boolean;
  combo: boolean;
  remaining: boolean;
  difficulty: boolean;
  concept: boolean;
}

/** App colour theme: light, dark, or follow the OS preference ("system"). */
export type ThemeMode = "light" | "dark" | "system";

export interface Settings {
  // general
  displayName: string;
  gradeLevel: string;
  school: string;
  avatarEmoji: string;
  /** data URL of a user-uploaded avatar image, stored locally in IndexedDB */
  avatarImage: string | null;
  focusSubjects: string[];
  studyReason: string;
  /** When the learner usually studies (onboarding / Settings); "" = unset. */
  preferredStudyTime?: string;
  dailyGoal: number;
  confirmBeforeExit: boolean;
  // appearance — app theme (light/dark/system); reading themes are separate.
  /** Shared interior theme for Module and Course reading and print views. */
  documentTheme?: ExamTheme;
  /**
   * Item 97: the last onboarding profile sync failed (usually offline)
   * and has not been retried yet. Set by onboarding, cleared by any
   * later successful profile sync (Chat backfill, Account retry).
   */
  profileSyncPending?: boolean;
  /** legacy palette id; app theming now comes from the built-in light theme */
  colorTheme: string;
  /** legacy custom palette, kept so older backups still restore cleanly */
  customTheme: {
    background: string;
    surface: string;
    surface2: string;
    foreground: string;
    primary: string;
    accent: string;
  };
  /** user-created / edited palettes */
  customThemes?: {
    id: string;
    label: string;
    mode: "dark" | "light";
    colors: {
      background: string;
      surface: string;
      surface2: string;
      foreground: string;
      primary: string;
      accent: string;
    };
  }[];
  accent: string;
  /** data URL of a user-uploaded wallpaper image, stored locally */
  wallpaper: string | null;
  wallpaperOpacity: number;
  wallpaperBlur: number;
  fontScale: number;
  density: "compact" | "cozy" | "spacious";
  radius: number;
  buttonSize: "sm" | "default" | "lg";
  animationSpeed: number;
  /**
   * Barebones mode: no animations, gradients, shadows or wallpaper.
   * DEVICE-LOCAL, unlike every other setting here: the value lives under
   * its own localStorage key (knowly.potato-mode.v1) and is only mirrored
   * into settings by the store, so it survives sign-out/account switch/
   * demo on this device, is never synced with the account, and is
   * stripped before any serialisation. Read it here and write it via
   * updateSettings({ potatoMode }) as usual — the store intercepts.
   */
  potatoMode: boolean;
  /**
   * App colour theme. "system" follows the OS preference (light/dark) via
   * matchMedia; shared (/share/) views never follow it — they default to
   * light with their own in-page toggle (see theme-dom.ts).
   */
  theme: ThemeMode;
  showProgressBars: boolean;
  sidebarCollapsed: boolean;
  /** User-managed navigation section order, labels, and visibility. */
  sidebarGroups?: { id: string; label: string; visible: boolean }[];
  // accessibility
  reducedMotion: boolean;
  highContrast: boolean;
  colorblindPalette: boolean;
  focusIndicators: boolean;
  timerMultiplier: number;
  // study
  autoReveal: boolean;
  shuffleStudy: boolean;
  showHints: boolean;
  showExplanations: boolean;
  /** spaced-repetition scheduler tuning */
  srs: import("./srs").SrsConfig;
  // quiz defaults
  defaultQuizConfig: QuizConfig;
  quizWidgets: QuizWidgets;
  // gamification
  xpEnabled: boolean;
  achievementPopups: boolean;
  /** One-way local unlock for the developer dashboard. */
  developerMode: boolean;
  // dashboard
  hiddenWidgets: string[];
  /** Panel order + manual width overrides; empty means the shipped layout. */
  dashboardLayout: import("./dashboard-layout").DashboardLayout;
  /**
   * Explicit launcher selection (candidate ids, in order). Empty means
   * no custom selection: the launcher ranks itself by usage instead.
   */
  launcherApps: string[];
}

export interface PromptTemplate {
  id: string;
  name: string;
  body: string;
}

export type JournalMood = "great" | "good" | "okay" | "rough";

export interface JournalEntry {
  id: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  body: string;
  mood: JournalMood;
  tags: string[];
  /** optional session this entry reflects on */
  sessionId?: string;
}

export interface ReadingHighlight {
  id: string;
  documentType: "module" | "course";
  documentId: string;
  /** Module block id, or Course lesson + block id. */
  locationId: string;
  quote: string;
  prefix: string;
  suffix: string;
  startOffset: number;
  createdAt: number;
}

import { TimetableSlot } from "./timetable";

export type { TimetableSlot };

export interface AppState {
  version: number;
  onboardingComplete: boolean;
  decks: Deck[];
  courses: Course[];
  courseProgress: Record<string, CourseProgress>;
  modules: Module[];
  moduleProgress: Record<string, ModuleProgress>;
  /** dense one-page revision cards (see lib/cheat-sheets.ts) */
  cheatSheets: import("./cheat-sheets").CheatSheet[];
  settings: Settings;
  progress: Progress;
  history: SessionSummary[];
  /**
   * Per-week XP accumulator (Item 66): week-start key (Monday, local)
   * → XP earned that week. History only keeps the last 200 sessions,
   * so re-aggregating it silently dropped a heavy studier's earliest
   * sessions from the league total; the accumulator is incremented in
   * `recordSession` and never truncated, and `syncWeeklyXp` prefers it
   * over the truncated history. Seeded once from whatever history is
   * still held when a week is first seen.
   */
  leagueXpByWeek: Record<string, number>;
  results: QuizResult[];
  savedQuizSessions: SavedQuizSession[];
  templates: PromptTemplate[];
  journal: JournalEntry[];
  /** weekly class schedule */
  timetable: TimetableSlot[];
  /** binder labels: colour-coded tags shared by decks, courses and papers */
  labels: import("./labels").BinderLabel[];
  /** printed exam papers and their sittings */
  papers: import("./papers").PaperRecord[];
  /** persistent text annotations for Module and Course reading */
  readingHighlights: ReadingHighlight[];
  /** Proper Exams: simulated-paper exams (see lib/exams.ts) */
  exams: import("./exams").Exam[];
  /** submitted Proper Exam sittings, newest last */
  examAttempts: import("./exams").ExamAttempt[];
}
