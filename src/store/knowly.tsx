import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  startTransition,
  type ReactNode,
} from "react";
import {
  createKnowlySelectorStore,
  createSelectionCache,
  type KnowlySelectorStore,
} from "./knowly-selector";
import { toast } from "sonner";
import {
  ACCENTS,
  AVATAR_EMOJIS,
  DEFAULT_PROGRESS,
  DEFAULT_QUIZ_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_STATE,
  STATE_VERSION,
  isSelfMarkedQuestionType,
  oceanDeckColor,
} from "@/lib/defaults";
import { DEFAULT_CUSTOM_THEME } from "@/lib/themes";
import {
  currentStreak,
  evaluateAchievements,
  levelFromXp,
  quizScorePercentage,
  ACHIEVEMENTS,
} from "@/lib/gamification";
import { addLeagueWeekXp, backfillLeagueXpWeek, weekStartKey } from "@/lib/social/league-logic";
import { dayKey } from "@/lib/answers";
import {
  DEVICE_THEME_KEY,
  POTATO_MODE_KEY,
  applyThemeToRoot,
  clampFontScale,
  clearDeviceThemeMode,
  effectiveThemeMode,
  getDevicePotatoMode,
  getDeviceThemeMode,
  hasDeviceThemeMigrationRun,
  markDeviceThemeMigrated,
  setDeviceThemeMode,
  hasUnpersistedDevicePotatoMode,
  isThemeMode,
  refreshDevicePotatoMode,
  refreshDeviceThemeMode,
  setDevicePotatoMode,
} from "@/lib/theme-dom";
import { loadWallpaper, saveWallpaper } from "@/lib/wallpaper-store";
import { loadAvatar, saveAvatar } from "@/lib/avatar-store";
import { normalizeSidebarGroups } from "@/lib/sidebar-preferences";
import { normalizeDashboardLayout } from "@/lib/dashboard-layout";
import { normalizeLauncherApps } from "@/lib/dashboard-launcher";
import { createId } from "@/lib/id";
import { isDocumentTheme } from "@/lib/document-themes";
import { syncSocialAfterSession } from "@/lib/social-sync";
import {
  amendSrsGrade,
  clampDailyNewCardCap,
  clampSrsConfig,
  schedule,
  DAY_MS,
  type SrsCard,
  type SrsConfig,
  type SrsGrade,
} from "@/lib/srs";
import {
  applyLearningPathAnswer,
  buildLearningPath,
  isWellFormedLearningPath,
  markStageCompleted as markStageCompletedPath,
  markStageStarted as markStageStartedPath,
  mergeQuestionsIntoPath,
  parseLearningPath,
  rebuildLearningPath,
  recomputeLearningPathProgress,
  type BuildLearningPathOptions,
} from "@/lib/learning-paths";
import * as storage from "@/lib/storage";
import { clearCloudLocalContent, clearRestorePoints } from "@/lib/cloud-local-content";
import {
  STATE_STAMP_KEY,
  broadcastStateSaved,
  initStateTabSync,
  isNewerStamp,
  nextStamp,
  parseStamp,
  subscribeToStateSync,
  type StateSyncMessage,
} from "@/lib/state-tab-sync";
import type {
  AppState,
  Course,
  CourseAssessmentResult,
  CourseModule,
  CourseProgress,
  Deck,
  JournalEntry,
  LearningPath,
  LearningStage,
  Module,
  ModuleProgress,
  Progress,
  Question,
  QuizConfig,
  QuizResult,
  QuizWidgets,
  SavedQuizSession,
  SessionSummary,
  Settings,
  PromptTemplate,
  TimetableSlot,
} from "@/lib/types";
import { LABEL_COLORS, type BinderLabel } from "@/lib/labels";
import type { PaperRecord } from "@/lib/papers";
import type { CheatSheet } from "@/lib/cheat-sheets";
import { normalizeCheatSheet } from "@/lib/cheat-sheets";
import type { Exam, ExamAttempt } from "@/lib/exams";
import {
  examAttemptMatchesStored,
  isExamPaperFingerprint,
  normalizeExam,
  normalizeExamAttempt,
} from "@/lib/exams";

const STORAGE_KEY = "studyforge.state.v1";
/**
 * Quarantine key: when a load fails, the raw blob is copied here before
 * anything else can overwrite it, so the autosave can never destroy the only
 * copy of a corrupt library. It is only ever written by `loadPersistedState`
 * and only ever cleared by an explicit user wipe (`resetAll`) or a successful
 * import (`importState`).
 */
export const STORAGE_CORRUPT_KEY = `${STORAGE_KEY}.corrupt`;
const HISTORY_LIMIT = 200;
const RESULTS_LIMIT = 50;

/**
 * Potato Mode is device-local (Fred, 15 Dec 2026): it belongs to this
 * device/browser, not the account. The value lives under its own
 * localStorage key (`knowly.potato-mode.v1`, see theme-dom.ts) and is
 * mirrored into `state.settings.potatoMode` so every existing reader —
 * the Settings toggle, the homepage button, the app shell — keeps using
 * `state.settings.potatoMode` + `updateSettings({ potatoMode })`
 * unchanged. The store is the one place that keeps the mirror honest:
 *
 * - `updateSettings({ potatoMode })` writes the device key;
 * - the public `setState` forces the device value back onto any state an
 *   updater produces, so no path (cloud snapshot apply, account switch,
 *   demo/sample import, restore point, reset) can overwrite it with an
 *   account's value, and sign-out — which touches no settings at all —
 *   leaves it standing;
 * - serialisation boundaries strip it (`withoutDeviceLocalSettings`), so
 *   it is never written into the state blob, a backup file, or (via the
 *   same helper in cloud-sync's capture) the Supabase account snapshot.
 *   Another device therefore never inherits it.
 */

/** The state with `settings.potatoMode` forced to this device's value (`fallback` when never set here). */
export function withDevicePotatoMode(state: AppState, fallback = false): AppState {
  const potatoMode = getDevicePotatoMode() ?? fallback;
  // The theme choice is device-local too (see DEVICE_THEME_KEY), but it
  // is deliberately NOT mirrored into `settings.theme` the way Potato
  // Mode is: `settings.theme` is the account value and serialises into
  // the blob, backups and the cloud snapshot, so mirroring the device
  // choice there let a display preference dirty the account snapshot,
  // trigger a whole-account upload at startup, and write itself back
  // over the account theme on load (CodeRabbit, PR #78). Display code
  // reads `effectiveThemeMode(settings)` instead; an explicit choice
  // still writes both places (updateSettings).
  if (state.settings.potatoMode === potatoMode) {
    return state;
  }
  return { ...state, settings: { ...state.settings, potatoMode } };
}

/**
 * The state as it may leave this device / be persisted as account data:
 * device-local settings removed. Potato Mode is omitted entirely (not
 * written as false), so an account snapshot or backup file carries no
 * trace of this device's choice. The cast is deliberate — the result is
 * for serialisation, and `normalizeState` refills the field (then the
 * device value overrides it) on the way back in.
 */
export function withoutDeviceLocalSettings(state: AppState): AppState {
  const { potatoMode: _deviceLocal, ...settings } = state.settings;
  void _deviceLocal;
  return { ...state, settings: settings as Settings };
}

/**
 * One-time migration for a state that came from THIS device's own storage
 * (the persisted blob, or its quarantined copy): when the device key has
 * never been set, adopt the settings value the old account-shaped storage
 * held, so an existing Potato Mode user keeps it across the move. States
 * arriving from elsewhere (cloud snapshot, backup import, demo sample)
 * must NOT go through here — adopting their value is exactly the
 * cross-device inheritance this change removes; they use
 * `withDevicePotatoMode` with its `false` fallback instead.
 */
function adoptLocalPotatoMode(
  state: AppState,
  options: { adoptTheme?: boolean; storedTheme?: unknown } = {},
): AppState {
  // Same one-time adoption for the theme choice: a dark/system choice
  // made before the device key existed starts applying signed-out. The
  // migration marker makes it exactly once — without it, every load of
  // a blob whose theme merely arrived from the account (cloud download,
  // backup import) would silently convert the account fallback into a
  // device choice. `adoptTheme: false` is the fresh-device path: there
  // is no saved choice to adopt, and sealing the default "light" in as
  // one would block the account fallback (CodeRabbit, PR #78).
  //
  // Validity is judged on the ORIGINAL stored value (`storedTheme`),
  // never on the normalized state: normalizeSettings supplies the
  // "light" default for a blob whose settings carry no theme (or a
  // garbage one), and adopting that default would seal it in as an
  // explicit device choice that blocks a later dark account import.
  // An absent/invalid original marks the migration complete with no
  // override; a valid saved choice still migrates.
  if (!hasDeviceThemeMigrationRun()) {
    if (
      options.adoptTheme !== false &&
      getDeviceThemeMode() === null &&
      isThemeMode(options.storedTheme)
    ) {
      setDeviceThemeMode(options.storedTheme);
    } else {
      markDeviceThemeMigrated();
    }
  }
  const deviceValue = getDevicePotatoMode();
  if (deviceValue === null) {
    // If this write cannot be verified, buildAutosaveSnapshot retains
    // the value in the device-local blob (stripped at every sync/export
    // boundary) so the next load retries instead of losing it.
    setDevicePotatoMode(state.settings.potatoMode === true);
  } else if (hasUnpersistedDevicePotatoMode()) {
    // A previous write failed (session copy only): retry confirming it
    // now that this device's own state has loaded again.
    setDevicePotatoMode(deviceValue);
  }
  return withDevicePotatoMode(state);
}

/** Non-array (including explicit `null`) → empty array. */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

/** Non-object (including explicit `null`) → empty record. */
function asRecord<T>(value: unknown): Record<string, T> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, T>)
    : {};
}

/**
 * Per-week XP accumulator (Item 66): keep only YYYY-MM-DD keys with
 * finite, non-negative numbers — anything else is dropped, never
 * trusted, so a corrupt entry cannot inflate a league total.
 */
function asLeagueXpByWeek(value: unknown): Record<string, number> {
  const raw = asRecord<unknown>(value);
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (typeof entry !== "number" || !Number.isFinite(entry) || entry < 0) continue;
    out[key] = entry;
  }
  return out;
}

/** Non-finite number (including explicit `null`) → fallback. */
function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Non-finite number → fallback; an explicit `null` stays `null`. */
function asFiniteNumberOrNull(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Non-string (including explicit `null`) → fallback. */
function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

/** Non-boolean (including explicit `null`) → fallback. */
function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** String array; non-strings are dropped, a non-array becomes `fallback`. */
function asStringArray(value: unknown, fallback: string[] = []): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [...fallback];
}

/** Empty repaired list → fallback (an empty list would be unusable). */
function withFallback<T>(value: T[], fallback: readonly T[]): T[] {
  return value.length > 0 ? value : [...fallback];
}

// Every declared question type (registry in lib/question-types.ts). This
// whitelist gates persisted-blob repair, so it must list all 29 types or
// exam-grade deck questions would be dropped on reload/restore.
const QUESTION_TYPES = [
  "flashcard",
  "multiple-choice",
  "multiple-select",
  "true-false",
  "fill-blank",
  "short-answer",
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
  "short-response",
  "essay",
  "practical-task",
] as const;
const DIFFICULTIES = ["easy", "medium", "hard"] as const;

/**
 * Repairs one quiz config from a persisted/imported blob. A hand-edited or
 * old backup may carry explicit `null`s (or wrong types) on any field; each
 * field falls back to its default instead of breaking the quiz engine.
 * Never throws.
 */
function normalizeQuizConfig(input: unknown): QuizConfig {
  const raw = asRecord<unknown>(input);
  const d = DEFAULT_QUIZ_CONFIG;
  try {
    return {
      ...d,
      ...(raw as Partial<QuizConfig>),
      deckIds: asStringArray(raw.deckIds, d.deckIds),
      questionCount: asFiniteNumber(raw.questionCount, d.questionCount),
      // An absent or fully-invalid list falls back to the defaults — an
      // empty type/difficulty list would make every quiz unbuildable.
      // Self-marked types are stripped even when a saved config (written
      // before the exclusion, or hand-edited) lists them: the ordinary
      // quiz is binary-scored and must never grade a rubric answer.
      types: withFallback(
        asStringArray(raw.types).filter(
          (type): type is (typeof QUESTION_TYPES)[number] =>
            (QUESTION_TYPES as readonly string[]).includes(type) &&
            !isSelfMarkedQuestionType(type as Question["type"]),
        ),
        d.types,
      ),
      difficulties: withFallback(
        asStringArray(raw.difficulties).filter((level): level is (typeof DIFFICULTIES)[number] =>
          (DIFFICULTIES as readonly string[]).includes(level),
        ),
        d.difficulties,
      ),
      shuffle: asBoolean(raw.shuffle, d.shuffle),
      perQuestionSeconds: asFiniteNumberOrNull(raw.perQuestionSeconds, d.perQuestionSeconds),
      totalMinutes: asFiniteNumberOrNull(raw.totalMinutes, d.totalMinutes),
      unlimited: asBoolean(raw.unlimited, d.unlimited),
      passingScore: asFiniteNumber(raw.passingScore, d.passingScore),
      xpEnabled: asBoolean(raw.xpEnabled, d.xpEnabled),
      instantFeedback: asBoolean(raw.instantFeedback, d.instantFeedback),
      feedbackOnNextQuestion: asBoolean(raw.feedbackOnNextQuestion, d.feedbackOnNextQuestion),
      bookmarkedOnly: asBoolean(raw.bookmarkedOnly, d.bookmarkedOnly),
      roundPauses: asBoolean(raw.roundPauses, d.roundPauses),
      questionsPerRound: asFiniteNumber(raw.questionsPerRound, d.questionsPerRound),
      pauseAutoAdvanceSeconds: asFiniteNumberOrNull(
        raw.pauseAutoAdvanceSeconds,
        d.pauseAutoAdvanceSeconds,
      ),
      pauseAfterSubtopic: asBoolean(raw.pauseAfterSubtopic, d.pauseAfterSubtopic),
    };
  } catch (err) {
    console.warn("[Storage] Could not repair a quiz config, using defaults:", err);
    return {
      ...d,
      deckIds: [...d.deckIds],
      types: [...d.types],
      difficulties: [...d.difficulties],
    };
  }
}

/**
 * Repairs the settings object from a persisted/imported blob. A plain
 * spread (`{ ...DEFAULT_SETTINGS, ...settings }`) lets an explicit `null`
 * on any field survive and crash pages that read it
 * (`focusSubjects.length`, …), so every field is coerced by type after the
 * spread and bad values fall back to defaults (report item #19).
 * Never throws.
 */
function normalizeSettings(input: unknown): Settings {
  const raw = asRecord<unknown>(input);
  const d = DEFAULT_SETTINGS;
  const accent = ACCENTS.some((item) => item.id === raw.accent) ? (raw.accent as string) : d.accent;
  const avatarEmoji =
    typeof raw.avatarEmoji === "string" && AVATAR_EMOJIS.includes(raw.avatarEmoji)
      ? raw.avatarEmoji
      : d.avatarEmoji;
  // The theme setting is valid if it names a known mode; a save from
  // before dark mode existed (or with a garbage value) falls back to the
  // light default. A pre-BB3 save carrying theme: "dark" is honoured.
  const theme = isThemeMode(raw.theme) ? raw.theme : d.theme;
  const customThemeRaw = asRecord(raw.customTheme);
  const customTheme = {
    background: asString(customThemeRaw.background, DEFAULT_CUSTOM_THEME.background),
    surface: asString(customThemeRaw.surface, DEFAULT_CUSTOM_THEME.surface),
    surface2: asString(customThemeRaw.surface2, DEFAULT_CUSTOM_THEME.surface2),
    foreground: asString(customThemeRaw.foreground, DEFAULT_CUSTOM_THEME.foreground),
    primary: asString(customThemeRaw.primary, DEFAULT_CUSTOM_THEME.primary),
    accent: asString(customThemeRaw.accent, DEFAULT_CUSTOM_THEME.accent),
  };
  const customThemes = Array.isArray(raw.customThemes)
    ? raw.customThemes
        .map((entry) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
          const item = entry as Record<string, unknown>;
          if (typeof item.id !== "string" || !item.id) return null;
          if (typeof item.label !== "string") return null;
          if (item.mode !== "dark" && item.mode !== "light") return null;
          const colors = asRecord(item.colors);
          const colorKeys = [
            "background",
            "surface",
            "surface2",
            "foreground",
            "primary",
            "accent",
          ];
          if (!colorKeys.every((key) => typeof colors[key] === "string")) return null;
          return {
            id: item.id,
            label: item.label,
            mode: item.mode as "dark" | "light",
            colors: {
              background: colors.background as string,
              surface: colors.surface as string,
              surface2: colors.surface2 as string,
              foreground: colors.foreground as string,
              primary: colors.primary as string,
              accent: colors.accent as string,
            },
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    : undefined;
  const srsRaw = asRecord(raw.srs);
  // Range-clamp, not just fall back: an imported backup can carry
  // maxIntervalDays 0 or a negative learning step, which would silently
  // break all scheduling (#27). clampSrsConfig falls back to the default
  // for non-finite values and clamps the rest to the slider ranges.
  const srs: SrsConfig = clampSrsConfig({
    learningStepMinutes: asFiniteNumber(srsRaw.learningStepMinutes, d.srs.learningStepMinutes),
    easyBonus: asFiniteNumber(srsRaw.easyBonus, d.srs.easyBonus),
    intervalModifier: asFiniteNumber(srsRaw.intervalModifier, d.srs.intervalModifier),
    maxIntervalDays: asFiniteNumber(srsRaw.maxIntervalDays, d.srs.maxIntervalDays),
    dailyNewCardCap: clampDailyNewCardCap(srsRaw.dailyNewCardCap ?? d.srs.dailyNewCardCap),
  });
  const quizWidgetsRaw = asRecord(raw.quizWidgets);
  const quizWidgets: QuizWidgets = {
    progress: asBoolean(quizWidgetsRaw.progress, d.quizWidgets.progress),
    timer: asBoolean(quizWidgetsRaw.timer, d.quizWidgets.timer),
    questionNumber: asBoolean(quizWidgetsRaw.questionNumber, d.quizWidgets.questionNumber),
    accuracy: asBoolean(quizWidgetsRaw.accuracy, d.quizWidgets.accuracy),
    score: asBoolean(quizWidgetsRaw.score, d.quizWidgets.score),
    xp: asBoolean(quizWidgetsRaw.xp, d.quizWidgets.xp),
    combo: asBoolean(quizWidgetsRaw.combo, d.quizWidgets.combo),
    remaining: asBoolean(quizWidgetsRaw.remaining, d.quizWidgets.remaining),
    difficulty: asBoolean(quizWidgetsRaw.difficulty, d.quizWidgets.difficulty),
    concept: asBoolean(quizWidgetsRaw.concept, d.quizWidgets.concept),
  };
  return {
    ...d,
    ...(raw as Partial<Settings>),
    displayName: asString(raw.displayName, d.displayName),
    gradeLevel: asString(raw.gradeLevel, d.gradeLevel),
    school: asString(raw.school, d.school),
    avatarEmoji,
    avatarImage: typeof raw.avatarImage === "string" ? raw.avatarImage : null,
    focusSubjects: asStringArray(raw.focusSubjects),
    studyReason: asString(raw.studyReason, d.studyReason),
    preferredStudyTime: asString(raw.preferredStudyTime, d.preferredStudyTime ?? ""),
    dailyGoal: asFiniteNumber(raw.dailyGoal, d.dailyGoal),
    confirmBeforeExit: asBoolean(raw.confirmBeforeExit, d.confirmBeforeExit),
    documentTheme: isDocumentTheme(raw.documentTheme) ? raw.documentTheme : undefined,
    profileSyncPending: asBoolean(raw.profileSyncPending, false),
    colorTheme: asString(raw.colorTheme, d.colorTheme),
    customTheme,
    customThemes,
    accent,
    wallpaper: typeof raw.wallpaper === "string" ? raw.wallpaper : null,
    wallpaperOpacity: asFiniteNumber(raw.wallpaperOpacity, d.wallpaperOpacity),
    wallpaperBlur: asFiniteNumber(raw.wallpaperBlur, d.wallpaperBlur),
    fontScale: clampFontScale(raw.fontScale, d.fontScale),
    density:
      raw.density === "compact" || raw.density === "cozy" || raw.density === "spacious"
        ? raw.density
        : d.density,
    radius: asFiniteNumber(raw.radius, d.radius),
    buttonSize:
      raw.buttonSize === "sm" || raw.buttonSize === "default" || raw.buttonSize === "lg"
        ? raw.buttonSize
        : d.buttonSize,
    animationSpeed: asFiniteNumber(raw.animationSpeed, d.animationSpeed),
    // Device-local (see withDevicePotatoMode): the parsed value is kept
    // here only as the one-time migration candidate for this device's own
    // blob; normalizeState overrides it with the device value whenever
    // one is set, and import paths ignore it outright.
    potatoMode: asBoolean(raw.potatoMode, d.potatoMode),
    theme,
    showProgressBars: asBoolean(raw.showProgressBars, d.showProgressBars),
    sidebarCollapsed: asBoolean(raw.sidebarCollapsed, d.sidebarCollapsed),
    sidebarGroups: normalizeSidebarGroups(raw.sidebarGroups),
    reducedMotion: asBoolean(raw.reducedMotion, d.reducedMotion),
    highContrast: asBoolean(raw.highContrast, d.highContrast),
    colorblindPalette: asBoolean(raw.colorblindPalette, d.colorblindPalette),
    focusIndicators: asBoolean(raw.focusIndicators, d.focusIndicators),
    timerMultiplier: asFiniteNumber(raw.timerMultiplier, d.timerMultiplier),
    autoReveal: asBoolean(raw.autoReveal, d.autoReveal),
    shuffleStudy: asBoolean(raw.shuffleStudy, d.shuffleStudy),
    showHints: asBoolean(raw.showHints, d.showHints),
    showExplanations: asBoolean(raw.showExplanations, d.showExplanations),
    srs,
    defaultQuizConfig: normalizeQuizConfig(raw.defaultQuizConfig),
    quizWidgets,
    xpEnabled: asBoolean(raw.xpEnabled, d.xpEnabled),
    achievementPopups: asBoolean(raw.achievementPopups, d.achievementPopups),
    developerMode: asBoolean(raw.developerMode, d.developerMode),
    hiddenWidgets: asStringArray(raw.hiddenWidgets),
    dashboardLayout: normalizeDashboardLayout(raw.dashboardLayout),
    launcherApps: normalizeLauncherApps(raw.launcherApps),
  };
}

/**
 * Coerces an imported progress number: a real finite number stays, a numeric
 * string ("10") becomes its number, anything else falls back. Without this,
 * a backup with `"xp": "10"` turns every later gain into string
 * concatenation (`"10" + 5 === "105"`), quietly corrupting XP, streaks and
 * league maths (report item #88). Never throws.
 */
function coerceProgressNumber(value: unknown, fallback: number): number {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Repairs older persisted progress: earlier versions stored the night-owl and
 * early-bird achievements as `__nightowl` / `__earlybird` keys inside
 * `studyDays`, which polluted per-day statistics. Pull them out into booleans.
 * Idempotent — safe to run on any state. Defensive: a `null` / non-object
 * progress (or a `null` `unlockedAchievements` / `studyDays`) repairs to
 * defaults instead of throwing, so one bad field never wipes the library.
 * Every numeric field is coerced (item #88): a string XP from a hand-edited
 * or old backup must never reach `recordSession` as a string.
 */
function normalizeProgress(input: unknown): Progress {
  const safe = asRecord<unknown>(input);
  const d = DEFAULT_PROGRESS;
  const rawDays = asRecord<unknown>(safe.studyDays);
  const days: Record<string, number> = {};
  for (const [key, value] of Object.entries(rawDays)) {
    if (!key.startsWith("__")) days[key] = Math.max(0, coerceProgressNumber(value, 0));
  }
  const rawStats = asRecord<unknown>(safe.conceptStats);
  const conceptStats: Record<string, { correct: number; total: number }> = {};
  for (const [key, value] of Object.entries(rawStats)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    const total = Math.max(0, coerceProgressNumber(entry.total, 0));
    conceptStats[key] = {
      correct: Math.min(total, Math.max(0, coerceProgressNumber(entry.correct, 0))),
      total,
    };
  }
  return {
    ...DEFAULT_PROGRESS,
    xp: Math.max(0, coerceProgressNumber(safe.xp, d.xp)),
    lifetimeXp: Math.max(0, coerceProgressNumber(safe.lifetimeXp, d.lifetimeXp)),
    totalAnswered: Math.max(0, coerceProgressNumber(safe.totalAnswered, d.totalAnswered)),
    totalCorrect: Math.max(0, coerceProgressNumber(safe.totalCorrect, d.totalCorrect)),
    totalIncorrect: Math.max(0, coerceProgressNumber(safe.totalIncorrect, d.totalIncorrect)),
    totalSkipped: Math.max(0, coerceProgressNumber(safe.totalSkipped, d.totalSkipped)),
    studyTimeMs: Math.max(0, coerceProgressNumber(safe.studyTimeMs, d.studyTimeMs)),
    streak: Math.max(0, coerceProgressNumber(safe.streak, d.streak)),
    longestStreak: Math.max(0, coerceProgressNumber(safe.longestStreak, d.longestStreak)),
    lastStudyDay: typeof safe.lastStudyDay === "string" ? safe.lastStudyDay : null,
    studyDays: days,
    nightOwl: Boolean(safe.nightOwl) || Boolean(rawDays["__nightowl"]),
    earlyBird: Boolean(safe.earlyBird) || Boolean(rawDays["__earlybird"]),
    unlockedAchievements: asStringArray(safe.unlockedAchievements),
    perfectQuizzes: Math.max(0, coerceProgressNumber(safe.perfectQuizzes, d.perfectQuizzes)),
    quizzesCompleted: Math.max(0, coerceProgressNumber(safe.quizzesCompleted, d.quizzesCompleted)),
    bestAccuracy: Math.min(
      100,
      Math.max(0, coerceProgressNumber(safe.bestAccuracy, d.bestAccuracy)),
    ),
    bestCombo: Math.max(0, coerceProgressNumber(safe.bestCombo, d.bestCombo)),
    conceptStats,
  };
}

/**
 * Every deck is a Learning Path. Older saves (and hand-built decks) may lack
 * one, so this repairs the shape without touching any progress already
 * recorded on an existing path. A stored path that exists but is misshapen
 * — `stages` missing, a stage without `progress`, `conceptsCovered` missing,
 * from an old backup, hand-edited JSON or an AI import — is repaired through
 * `parseLearningPath` (which guards every field and keeps recorded progress)
 * instead of trusted: a truthy path is not a well-formed one, and trusting
 * it blanks the deck page. When nothing is salvageable, a fresh path is
 * built; when the deck has no cards, it keeps its cards and no path.
 */
function ensureDeckLearningPath(deck: Deck): Deck {
  if (!deck.questions?.length) return deck;
  if (deck.learningPath && isWellFormedLearningPath(deck.learningPath)) {
    // A well-formed stored path can still carry pre-eligibility
    // denominators (self-marked refs counted toward mastery, capping
    // a stage below its unlock bar). Re-derive progress over
    // round-eligible refs; unchanged paths return as-is. The recompute
    // stays inside a guard: a throw here must fall through to the
    // guarded repair below, never escape into normalizeDeck's catch
    // and drop the whole deck.
    try {
      const learningPath = recomputeLearningPathProgress(deck.learningPath, deck);
      return learningPath === deck.learningPath ? deck : { ...deck, learningPath };
    } catch (err) {
      console.warn("[Storage] Could not recompute learning path for deck", deck.id, err);
    }
  }
  try {
    const previousSource =
      deck.learningPath && typeof deck.learningPath === "object"
        ? (deck.learningPath as { source?: unknown }).source
        : undefined;
    const source: LearningPath["source"] =
      previousSource === "auto" ||
      previousSource === "smart" ||
      previousSource === "manual" ||
      previousSource === "imported"
        ? previousSource
        : "auto";
    return {
      ...deck,
      learningPath: deck.learningPath
        ? parseLearningPath(deck.learningPath, deck, {
            source,
            lengthPreset: "regular",
          })
        : buildLearningPath(deck, {
            source,
            lengthPreset: "regular",
          }),
    };
  } catch (err) {
    // A deck whose questions can't build a path still keeps its cards.
    console.warn("[Storage] Could not build a learning path for deck", deck.id, err);
    return deck;
  }
}

/**
 * Repairs one deck from a persisted/imported blob. A deck with no `color`,
 * no `questions` array, or other malformed fields is repaired in place; an
 * entry that isn't a usable deck at all (null, a string, …) returns `null`
 * so the caller drops it. Never throws — one bad deck must never wipe the
 * whole library.
 */
/**
 * Drops references to questions the deck no longer contains (#38): a stale
 * mastered id inflates "percent mastered" past 100% and can trigger the
 * Deck Master achievement for cards that aren't there, and stale SRS,
 * bookmark, suspended and note entries describe cards the deck doesn't have.
 */
function pruneDeckReferences(deck: Deck): Deck {
  const ids = new Set(
    deck.questions
      .filter(
        (q): q is Question =>
          Boolean(q) && typeof q === "object" && typeof (q as Question).id === "string",
      )
      .map((q) => q.id),
  );
  // Dedupe as well as prune: a duplicated mastered id inflates percent
  // mastered past 100% exactly like a stale one does.
  const keepIds = (list: unknown) => [
    ...new Set(asArray(list).filter((id): id is string => typeof id === "string" && ids.has(id))),
  ];
  // SRS cards and notes are repaired field by field, not trusted: a
  // NaN/string `due` made a card never due again, a non-string note
  // crashed the bookmarks page on `.trim()`, and a string `ease`
  // poisoned every later schedule computation.
  const srs: Record<string, SrsCard> = {};
  for (const [key, value] of Object.entries(asRecord<unknown>(deck.srs))) {
    if (!ids.has(key) || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const card = value as Partial<SrsCard>;
    const nonNegativeInt = (field: unknown) =>
      typeof field === "number" && Number.isFinite(field) ? Math.max(0, Math.floor(field)) : 0;
    srs[key] = {
      ease:
        typeof card.ease === "number" && Number.isFinite(card.ease)
          ? Math.min(3, Math.max(1.3, card.ease))
          : 2.5,
      interval:
        typeof card.interval === "number" && Number.isFinite(card.interval)
          ? Math.max(0, card.interval)
          : 0,
      due: typeof card.due === "number" && Number.isFinite(card.due) ? card.due : 0,
      reps: nonNegativeInt(card.reps),
      lapses: nonNegativeInt(card.lapses),
      lastReviewed:
        typeof card.lastReviewed === "number" && Number.isFinite(card.lastReviewed)
          ? Math.max(0, card.lastReviewed)
          : 0,
      streak: nonNegativeInt(card.streak),
    };
  }
  const notes: Record<string, string> = {};
  for (const [key, value] of Object.entries(asRecord<unknown>(deck.notes))) {
    if (ids.has(key) && typeof value === "string") notes[key] = value;
  }
  return {
    ...deck,
    masteredIds: keepIds(deck.masteredIds),
    bookmarks: keepIds(deck.bookmarks),
    suspended: keepIds(deck.suspended),
    srs,
    notes,
  };
}

function normalizeDeck(raw: unknown): Deck | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const deck = raw as Partial<Deck>;
    const repaired: Deck = {
      ...(deck as Deck),
      id: typeof deck.id === "string" && deck.id ? deck.id : createId("deck"),
      title: typeof deck.title === "string" ? deck.title : "Untitled deck",
      subject: typeof deck.subject === "string" ? deck.subject : "",
      color: oceanDeckColor(typeof deck.color === "string" ? deck.color : ""),
      tags: asStringArray(deck.tags),
      labelIds: deck.labelIds === undefined ? undefined : asStringArray(deck.labelIds),
      linkedModuleIds:
        deck.linkedModuleIds === undefined ? undefined : asStringArray(deck.linkedModuleIds),
      createdAt: asFiniteNumber(deck.createdAt, Date.now()),
      lastStudiedAt:
        typeof deck.lastStudiedAt === "number" && Number.isFinite(deck.lastStudiedAt)
          ? deck.lastStudiedAt
          : undefined,
      favorite: Boolean(deck.favorite),
      // One malformed question must not crash the deck page: repair or
      // drop each question the same way the deck itself is repaired
      // (report item #87).
      questions: asArray(deck.questions)
        .map((question) => normalizeQuestion(question))
        .filter((question): question is Question => question !== null),
      masteredIds: asArray(deck.masteredIds),
      bookmarks: asArray(deck.bookmarks),
      notes: asRecord(deck.notes),
    };
    return ensureDeckLearningPath(pruneDeckReferences(repaired));
  } catch (err) {
    console.warn("[Storage] Skipping a deck that could not be repaired:", err);
    return null;
  }
}

/**
 * Repairs one question from a persisted/imported blob. A question needs a
 * known `type` and string `question` + `answer`; anything else is dropped
 * (returns `null`) so one malformed question can't crash its page. Missing
 * ids and difficulties are repaired, not dropped. Never throws.
 * (Report item #87 — the same normalizeDeck pattern, for questions.)
 */
function normalizeQuestion(raw: unknown): Question | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const q = raw as Partial<Question>;
    if (!(QUESTION_TYPES as readonly string[]).includes(q.type ?? "")) return null;
    if (typeof q.question !== "string" || typeof q.answer !== "string") return null;
    const optionalStringArray = (value: unknown): string[] | undefined =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : undefined;
    const optionalString = (value: unknown): string | undefined =>
      typeof value === "string" ? value : undefined;
    const optionalFinite = (value: unknown): number | undefined =>
      typeof value === "number" && Number.isFinite(value) ? value : undefined;
    // Points must be positive (the import schema requires it; persisted
    // repair must agree): negative points invert totals and fractions.
    const optionalPositive = (value: unknown): number | undefined => {
      const n = optionalFinite(value);
      return n !== undefined && n > 0 ? n : undefined;
    };
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      Boolean(value) && typeof value === "object" && !Array.isArray(value);
    // Structured exam-grade payloads are validated field by field, not
    // spread through on trust (CodeRabbit PR #94, finding 28): a
    // persisted `parts: {}` (or a rubric with string points, a chart
    // with non-numeric values, …) previously survived repair verbatim
    // and reached renderers/graders that assume the declared shape.
    // A malformed structured field is dropped — the question itself,
    // with its prompt and answer, is kept — and malformed entries
    // inside a list field are dropped individually.
    const stimulusTable = isRecord(q.stimulusTable)
      ? (() => {
          const columns = optionalStringArray(q.stimulusTable.columns);
          const rows = Array.isArray(q.stimulusTable.rows)
            ? q.stimulusTable.rows
                .map((row) => optionalStringArray(row))
                .filter((row): row is string[] => row !== undefined)
            : undefined;
          return columns && rows ? { columns, rows } : undefined;
        })()
      : undefined;
    const stimulusChart =
      isRecord(q.stimulusChart) &&
      (q.stimulusChart.chartType === "bar" ||
        q.stimulusChart.chartType === "line" ||
        q.stimulusChart.chartType === "pie") &&
      optionalStringArray(q.stimulusChart.labels) !== undefined &&
      Array.isArray(q.stimulusChart.values) &&
      q.stimulusChart.values.every((value) => typeof value === "number" && Number.isFinite(value))
        ? {
            chartType: q.stimulusChart.chartType,
            labels: optionalStringArray(q.stimulusChart.labels) as string[],
            values: [...(q.stimulusChart.values as number[])],
            unit: optionalString(q.stimulusChart.unit),
          }
        : undefined;
    const numeric =
      isRecord(q.numeric) && optionalFinite(q.numeric.value) !== undefined
        ? {
            value: q.numeric.value as number,
            // A negative tolerance makes even the exact answer wrong.
            tolerance: (() => {
              const t = optionalFinite(q.numeric.tolerance);
              return t !== undefined && t >= 0 ? t : undefined;
            })(),
            unit: optionalString(q.numeric.unit),
          }
        : undefined;
    const rubric = Array.isArray(q.rubric)
      ? q.rubric.filter(
          (entry): entry is { criterion: string; points: number } =>
            isRecord(entry) &&
            typeof entry.criterion === "string" &&
            optionalPositive(entry.points) !== undefined,
        )
      : undefined;
    const parts = Array.isArray(q.parts)
      ? q.parts
          .filter(
            (part) =>
              isRecord(part) &&
              typeof part.question === "string" &&
              typeof part.answer === "string",
          )
          .map((part, index) => {
            const entry = part as Record<string, unknown>;
            return {
              id: typeof entry.id === "string" && entry.id ? entry.id : `part-${index + 1}`,
              label: typeof entry.label === "string" ? entry.label : String(index + 1),
              question: entry.question as string,
              answer: entry.answer as string,
              options: optionalStringArray(entry.options),
              points: optionalPositive(entry.points),
            };
          })
      : undefined;
    const grid =
      isRecord(q.grid) &&
      optionalStringArray(q.grid.rows) !== undefined &&
      optionalStringArray(q.grid.columns) !== undefined &&
      optionalStringArray(q.grid.correct) !== undefined
        ? {
            rows: optionalStringArray(q.grid.rows) as string[],
            columns: optionalStringArray(q.grid.columns) as string[],
            correct: optionalStringArray(q.grid.correct) as string[],
          }
        : undefined;
    const checklist = Array.isArray(q.checklist)
      ? q.checklist.filter(
          (entry): entry is { step: string; points: number } =>
            isRecord(entry) &&
            typeof entry.step === "string" &&
            optionalPositive(entry.points) !== undefined,
        )
      : undefined;
    const tier2 =
      isRecord(q.tier2) &&
      typeof q.tier2.question === "string" &&
      typeof q.tier2.answer === "string" &&
      optionalStringArray(q.tier2.options) !== undefined
        ? {
            question: q.tier2.question,
            options: optionalStringArray(q.tier2.options) as string[],
            answer: q.tier2.answer,
          }
        : undefined;
    const tutor = isRecord(q.tutor)
      ? {
          simple: optionalString(q.tutor.simple),
          whyCorrect: optionalString(q.tutor.whyCorrect),
          mnemonic: optionalString(q.tutor.mnemonic),
          example: optionalString(q.tutor.example),
          whyWrong: Array.isArray(q.tutor.whyWrong)
            ? q.tutor.whyWrong.filter(
                (entry): entry is { option: string; why: string } =>
                  isRecord(entry) &&
                  typeof entry.option === "string" &&
                  typeof entry.why === "string",
              )
            : undefined,
        }
      : undefined;
    return {
      ...(q as Question),
      id: typeof q.id === "string" && q.id ? q.id : createId("q"),
      type: q.type as Question["type"],
      question: q.question,
      answer: q.answer,
      difficulty: (DIFFICULTIES as readonly string[]).includes(q.difficulty ?? "")
        ? (q.difficulty as Question["difficulty"])
        : "medium",
      options: optionalStringArray(q.options),
      correctOptions: optionalStringArray(q.correctOptions),
      explanation: optionalString(q.explanation),
      incorrectExplanation: optionalString(q.incorrectExplanation),
      concept: optionalString(q.concept),
      hint: optionalString(q.hint),
      items: optionalStringArray(q.items),
      blanks: optionalStringArray(q.blanks),
      wordBank: optionalStringArray(q.wordBank),
      tags: optionalStringArray(q.tags),
      tutor,
      pairs: Array.isArray(q.pairs)
        ? q.pairs.filter(
            (pair): pair is { left: string; right: string } =>
              Boolean(pair) &&
              typeof pair === "object" &&
              typeof (pair as { left?: unknown }).left === "string" &&
              typeof (pair as { right?: unknown }).right === "string",
          )
        : undefined,
      stimulus: optionalString(q.stimulus),
      stimulusTable,
      stimulusChart,
      numeric,
      rubric: rubric && rubric.length > 0 ? rubric : undefined,
      parts: parts && parts.length > 0 ? parts : undefined,
      points: optionalPositive(q.points),
      assertion: optionalString(q.assertion),
      reason: optionalString(q.reason),
      diagram: optionalString(q.diagram),
      grid,
      checklist: checklist && checklist.length > 0 ? checklist : undefined,
      tier2,
    };
  } catch (err) {
    console.warn("[Storage] Skipping a question that could not be repaired:", err);
    return null;
  }
}

/**
 * Downgrade preservation (CodeRabbit PR #94, A1).
 *
 * A pre-Proper-Exams client (state version 9, nine known question
 * types) that opens a version-10 library drops every exam-grade
 * question nested in a deck/module/paper as "malformed" in its
 * `normalizeQuestion`, then autosaves / cloud-pushes the pruned
 * library over the good copy. Nothing written into the version-10
 * blob can make that old client refuse the library — it ignores the
 * version number entirely (verified against the base code: `migrate`
 * only walks versions *up* to its own and restamps). What the old
 * client does do, on every path (local load, autosave, cloud capture,
 * import), is spread unknown top-level fields through untouched.
 *
 * So every serialisation boundary in this client also writes a
 * preserved copy of exactly the questions an old client would drop —
 * the twenty exam-grade types — under an unknown top-level key. The
 * old client carries it through its save/push verbatim; when a
 * version-10 client next normalizes that blob, any preserved question
 * missing from its container is restored. `exams`/`examAttempts`
 * need no such copy: as unknown top-level collections they already
 * spread through the old client untouched.
 *
 * Limits, honestly: this preserves the questions, not their position
 * (restored questions append to their container) and not edits an old
 * client makes to a deck's other fields in the meantime (those stand).
 * A container deleted on the old client stays deleted — its preserved
 * questions are ignored and dropped on the next version-10 save,
 * which regenerates this field from the live library. And a library
 * that never passes through a version-10 save after gaining
 * exam-grade questions (e.g. hand-crafted) has no preserved copy.
 *
 * The same trick covers exam attempt paper stamps (PR #95): the
 * merge-base version-10 client understands exams, so it is a
 * compatible writer by version, but its attempt normaliser predates
 * `paperFingerprint` and drops the stamp — after which the attempt
 * reads as legacy and can count against the wrong paper revision.
 * Rather than bump the state version and lock that client out of
 * Cloud Sync entirely, every serialisation also writes the stamps
 * under a second unknown top-level key; the older client carries it
 * through untouched and this client restores any stamp the attempt
 * itself no longer holds. A stamp already on the attempt always
 * wins, and entries for deleted attempts are ignored and dropped
 * on the next save, exactly like the preserved questions.
 */
export const PRESERVED_QUESTIONS_KEY = "__knowlyPreservedExamQuestions";
export const PRESERVED_ATTEMPT_FINGERPRINTS_KEY = "__knowlyPreservedAttemptPaperFingerprints";

interface PreservedAttemptFingerprintEntry {
  attemptId: string;
  paperFingerprint: string;
}

/** The nine types a pre-Proper-Exams client knows; everything else is preserved. */
const LEGACY_QUESTION_TYPES: readonly string[] = [
  "flashcard",
  "multiple-choice",
  "multiple-select",
  "true-false",
  "fill-blank",
  "short-answer",
  "ordering",
  "matching",
  "word-bank",
];

interface PreservedQuestionEntry {
  container: "deck" | "module" | "paper";
  containerId: string;
  question: Question;
}

/**
 * The state as it may be serialised (local blob, backup file, cloud
 * snapshot): with the preserved copy of exam-grade questions attached,
 * regenerated from the live library so deletions stick. The in-memory
 * state never carries the field — `normalizeStateWithReport` strips
 * it after restoring from it.
 */
export function withPreservedExamQuestions<T extends AppState>(state: T): T {
  const entries: PreservedQuestionEntry[] = [];
  const collect = (
    container: PreservedQuestionEntry["container"],
    containers: readonly { id: string; questions?: Question[] }[],
  ) => {
    for (const item of containers ?? []) {
      for (const question of item.questions ?? []) {
        if (!LEGACY_QUESTION_TYPES.includes(question.type)) {
          entries.push({ container, containerId: item.id, question });
        }
      }
    }
  };
  collect("deck", state.decks);
  collect("module", state.modules);
  collect("paper", state.papers);
  const stampEntries: PreservedAttemptFingerprintEntry[] = (state.examAttempts ?? [])
    .filter((attempt) => isExamPaperFingerprint(attempt.paperFingerprint))
    .map((attempt) => ({
      attemptId: attempt.id,
      paperFingerprint: attempt.paperFingerprint as string,
    }));
  const {
    [PRESERVED_QUESTIONS_KEY]: _stale,
    [PRESERVED_ATTEMPT_FINGERPRINTS_KEY]: _staleStamps,
    ...rest
  } = state as T & Record<string, unknown>;
  void _stale;
  void _staleStamps;
  const serialised: Record<string, unknown> = { ...rest };
  if (entries.length > 0) serialised[PRESERVED_QUESTIONS_KEY] = entries;
  if (stampEntries.length > 0) {
    serialised[PRESERVED_ATTEMPT_FINGERPRINTS_KEY] = stampEntries;
  }
  return serialised as T;
}

/**
 * Restores attempt paper stamps a pre-stamp client stripped (see
 * PRESERVED_ATTEMPT_FINGERPRINTS_KEY). Only fills a missing stamp —
 * one the attempt itself holds is authoritative — and ignores
 * entries for attempts the library no longer holds.
 */
function restorePreservedAttemptFingerprints(
  examAttempts: AppState["examAttempts"],
  rawField: unknown,
): AppState["examAttempts"] {
  if (!Array.isArray(rawField) || rawField.length === 0) return examAttempts;
  const stampByAttemptId = new Map<string, string>();
  for (const entry of rawField) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const { attemptId, paperFingerprint } = entry as Partial<PreservedAttemptFingerprintEntry>;
    if (typeof attemptId !== "string" || !attemptId) continue;
    if (!isExamPaperFingerprint(paperFingerprint)) continue;
    if (!stampByAttemptId.has(attemptId)) stampByAttemptId.set(attemptId, paperFingerprint);
  }
  if (stampByAttemptId.size === 0) return examAttempts;
  return examAttempts.map((attempt) => {
    if (attempt.paperFingerprint) return attempt;
    const stamp = stampByAttemptId.get(attempt.id);
    return stamp ? { ...attempt, paperFingerprint: stamp } : attempt;
  });
}

/**
 * Restores preserved exam-grade questions into their containers when
 * they are missing there (the signature of an old client having pruned
 * them). Entries are re-validated through `normalizeQuestion`; a
 * container that no longer exists keeps its deletion.
 */
function restorePreservedQuestions(
  collections: { decks: Deck[]; modules: Module[]; papers: PaperRecord[] },
  rawField: unknown,
): { decks: Deck[]; modules: Module[]; papers: PaperRecord[] } {
  if (!Array.isArray(rawField) || rawField.length === 0) return collections;
  const targets = {
    deck: new Map(collections.decks.map((deck) => [deck.id, deck])),
    module: new Map(collections.modules.map((module) => [module.id, module])),
    paper: new Map(collections.papers.map((paper) => [paper.id, paper])),
  } as const;
  let restored = 0;
  const restoredByDeck = new Map<string, Question[]>();
  for (const entry of rawField) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const { container, containerId, question } = entry as Partial<PreservedQuestionEntry>;
    if (container !== "deck" && container !== "module" && container !== "paper") continue;
    if (typeof containerId !== "string") continue;
    const target = targets[container].get(containerId);
    if (!target) continue;
    const repaired = normalizeQuestion(question);
    if (!repaired) continue;
    if (target.questions.some((existing) => existing.id === repaired.id)) continue;
    target.questions = [...target.questions, repaired];
    restored += 1;
    if (container === "deck") {
      restoredByDeck.set(containerId, [...(restoredByDeck.get(containerId) ?? []), repaired]);
    }
  }
  if (restoredByDeck.size > 0) {
    // Deck normalisation (and its learning-path recompute) ran BEFORE
    // restoration, over the pruned question set: a stage whose only
    // unmastered question was pruned could have been marked complete
    // vacuously, and restoration alone never recomputed it — the
    // restored, unanswered question sat in a "completed" stage with
    // the next stage unlocked (CodeRabbit round 4). Re-ensure the
    // path for every deck that gained a question back; unchanged
    // paths return as-is.
    collections = {
      ...collections,
      decks: collections.decks.map((deck) => {
        const restoredQuestions = restoredByDeck.get(deck.id);
        if (!restoredQuestions) return deck;
        const ensured = ensureDeckLearningPath(deck);
        if (!ensured.learningPath) return ensured;
        // A misshapen/absent stored path was parsed or built over the
        // pruned set, so the restored question may have no reference
        // at all (specialist hire): merge it in, which also
        // recomputes progress over the full eligible set.
        const refIds = new Set(
          ensured.learningPath.stages.flatMap((stage) =>
            stage.activities.flatMap((activity) => activity.questions.map((ref) => ref.questionId)),
          ),
        );
        const missing = restoredQuestions.filter((question) => !refIds.has(question.id));
        return missing.length
          ? {
              ...ensured,
              learningPath: mergeQuestionsIntoPath(ensured.learningPath, ensured, missing),
            }
          : ensured;
      }),
    };
  }
  if (restored > 0) {
    console.warn(
      `[Storage] Restored ${restored} exam-grade question${restored === 1 ? "" : "s"} an older Knowly had dropped.`,
    );
  }
  return collections;
}

/**
 * Repairs one course module inside a course. Lessons are kept as-is (their
 * blocks are validated where they render); the module shell — id, title,
 * objectives, linked decks — is repaired. Returns `null` when the entry
 * isn't a usable module at all. Never throws.
 */
function normalizeCourseModule(raw: unknown): CourseModule | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const m = raw as Partial<CourseModule>;
  if (typeof m.id !== "string" || !m.id) return null;
  if (typeof m.title !== "string") return null;
  return {
    ...(m as CourseModule),
    id: m.id,
    title: m.title,
    objectives: asStringArray(m.objectives),
    lessons: asArray(m.lessons),
    linkedDeckIds: asStringArray(m.linkedDeckIds),
  };
}

/**
 * Repairs one course from a persisted/imported blob, mirroring
 * `normalizeDeck`: an entry that isn't a usable course at all returns `null`
 * so the caller drops it. Never throws — one bad course must never wipe the
 * whole library (report item #87).
 */
function normalizeCourse(raw: unknown): Course | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const c = raw as Partial<Course>;
    return {
      ...(c as Course),
      id: typeof c.id === "string" && c.id ? c.id : createId("course"),
      title: typeof c.title === "string" ? c.title : "Untitled course",
      subject: typeof c.subject === "string" ? c.subject : "",
      color: typeof c.color === "string" ? c.color : "",
      tags: asStringArray(c.tags),
      objectives: asStringArray(c.objectives),
      sources: asArray(c.sources),
      modules: asArray(c.modules)
        .map((module) => normalizeCourseModule(module))
        .filter((module): module is CourseModule => module !== null),
      linkedDeckIds: asStringArray(c.linkedDeckIds),
      createdAt: asFiniteNumber(c.createdAt, Date.now()),
      updatedAt: asFiniteNumber(c.updatedAt, Date.now()),
      archived: Boolean(c.archived),
      // Item 93: a missing favourite is false (old saves predate the
      // flag) and a non-array label list is dropped, so the library
      // sort/filter never reads an undefined favourite or garbage labels.
      favorite: Boolean(c.favorite),
      labelIds: Array.isArray(c.labelIds) ? [...c.labelIds] : undefined,
    };
  } catch (err) {
    console.warn("[Storage] Skipping a course that could not be repaired:", err);
    return null;
  }
}

/**
 * Repairs one standalone module, mirroring `normalizeDeck`. Questions are
 * repaired or dropped per item via `normalizeQuestion`. Never throws
 * (report item #87).
 */
function normalizeModule(raw: unknown): Module | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const m = raw as Partial<Module>;
    return {
      ...(m as Module),
      id: typeof m.id === "string" && m.id ? m.id : createId("module"),
      title: typeof m.title === "string" ? m.title : "Untitled module",
      subject: typeof m.subject === "string" ? m.subject : "",
      color: typeof m.color === "string" ? m.color : "",
      emoji: typeof m.emoji === "string" ? m.emoji : "",
      tags: asStringArray(m.tags),
      isSTEM: Boolean(m.isSTEM),
      needsEquations: Boolean(m.needsEquations),
      needsGraphs: Boolean(m.needsGraphs),
      objectives: asStringArray(m.objectives),
      blocks: asArray(m.blocks),
      questions: asArray(m.questions)
        .map((question) => normalizeQuestion(question))
        .filter((question): question is Question => question !== null),
      linkedDeckIds: asStringArray(m.linkedDeckIds),
      estimatedMinutes: asFiniteNumber(m.estimatedMinutes, 0),
      difficulty: m.difficulty === 1 || m.difficulty === 2 || m.difficulty === 3 ? m.difficulty : 2,
      createdAt: asFiniteNumber(m.createdAt, Date.now()),
      updatedAt: asFiniteNumber(m.updatedAt, Date.now()),
      archived: Boolean(m.archived),
      // Item 93: same favourite/label normalisation as courses.
      favorite: Boolean(m.favorite),
      labelIds: Array.isArray(m.labelIds) ? [...m.labelIds] : undefined,
    };
  } catch (err) {
    console.warn("[Storage] Skipping a module that could not be repaired:", err);
    return null;
  }
}

/**
 * Repairs one timetable slot. The day must be 0–6 (Monday–Sunday) and the
 * start/end/title must be strings; anything else is dropped. Never throws
 * (report item #87).
 */
function normalizeTimetableSlot(raw: unknown): TimetableSlot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Partial<TimetableSlot>;
  if (typeof s.id !== "string" || !s.id) return null;
  if (typeof s.day !== "number" || !Number.isFinite(s.day) || s.day < 0 || s.day > 6) return null;
  if (typeof s.start !== "string" || typeof s.end !== "string") return null;
  if (typeof s.title !== "string") return null;
  return {
    ...(s as TimetableSlot),
    id: s.id,
    day: s.day,
    start: s.start,
    end: s.end,
    title: s.title,
  };
}

/**
 * Repairs one binder label. An unknown colour falls back to blue; an entry
 * without an id or name is dropped. Never throws (report item #87).
 */
function normalizeLabel(raw: unknown): BinderLabel | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const l = raw as Partial<BinderLabel>;
  if (typeof l.id !== "string" || !l.id) return null;
  if (typeof l.name !== "string") return null;
  return {
    ...(l as BinderLabel),
    id: l.id,
    name: l.name,
    color: (LABEL_COLORS as readonly string[]).includes(l.color ?? "")
      ? (l.color as BinderLabel["color"])
      : "blue",
  };
}

/**
 * Repairs one past-paper record. Its snapshotted questions are repaired or
 * dropped per item via `normalizeQuestion`; sittings keep only entries with
 * numeric scores. Never throws (report item #87).
 */
function normalizePaper(raw: unknown): PaperRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const p = raw as Partial<PaperRecord>;
    if (typeof p.id !== "string" || !p.id) return null;
    if (typeof p.title !== "string") return null;
    return {
      ...(p as PaperRecord),
      id: p.id,
      title: p.title,
      createdAt: asFiniteNumber(p.createdAt, Date.now()),
      options:
        p.options && typeof p.options === "object" && !Array.isArray(p.options)
          ? p.options
          : ({} as PaperRecord["options"]),
      questions: asArray(p.questions)
        .map((question) => normalizeQuestion(question))
        .filter((question): question is Question => question !== null),
      deckIds: asStringArray(p.deckIds),
      labelIds: asStringArray(p.labelIds),
      sittings: asArray(p.sittings).filter(
        (sitting): sitting is PaperRecord["sittings"][number] => {
          if (!sitting || typeof sitting !== "object" || Array.isArray(sitting)) return false;
          const s = sitting as Partial<PaperRecord["sittings"][number]>;
          return (
            typeof s.id === "string" &&
            typeof s.takenAt === "number" &&
            typeof s.score === "number" &&
            typeof s.total === "number" &&
            typeof s.percentage === "number"
          );
        },
      ),
    };
  } catch (err) {
    console.warn("[Storage] Skipping a paper that could not be repaired:", err);
    return null;
  }
}

const JOURNAL_MOODS = ["great", "good", "okay", "rough"] as const;

/**
 * Repairs one journal entry. An unknown mood falls back to "okay"; an entry
 * without an id or body is dropped. Never throws (report item #87).
 */
function normalizeJournalEntry(raw: unknown): JournalEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const j = raw as Partial<JournalEntry>;
  if (typeof j.id !== "string" || !j.id) return null;
  if (typeof j.body !== "string") return null;
  return {
    ...(j as JournalEntry),
    id: j.id,
    createdAt: asFiniteNumber(j.createdAt, Date.now()),
    updatedAt: asFiniteNumber(j.updatedAt, Date.now()),
    title: typeof j.title === "string" ? j.title : "",
    body: j.body,
    mood: (JOURNAL_MOODS as readonly string[]).includes(j.mood ?? "")
      ? (j.mood as JournalEntry["mood"])
      : "okay",
    tags: asStringArray(j.tags),
  };
}

/** Upgrades a state snapshot by exactly one version. */
type Migration = (state: AppState) => AppState;

/**
 * Oldest-first list of migrations, keyed by the version they upgrade *from*.
 * Saves written before versioning existed are treated as v1.
 */
const MIGRATIONS: Partial<Record<number, Migration>> = {
  // v1 → v2: sentinels moved out of `studyDays` into dedicated booleans.
  1: (state) => ({ ...state, progress: normalizeProgress(state.progress) }),
  // v2 → v3: first-class courses and their learning progress.
  2: (state) => ({
    ...state,
    courses: state.courses ?? [],
    courseProgress: state.courseProgress ?? {},
  }),
  // v3 → v4: timetable, binder labels and the past-paper shelf.
  3: (state) => ({
    ...state,
    timetable: state.timetable ?? [],
    labels: state.labels ?? [],
    papers: state.papers ?? [],
  }),
  // v4 → v5: standalone modules and their progress.
  4: (state) => ({
    ...state,
    modules: state.modules ?? [],
    moduleProgress: state.moduleProgress ?? {},
  }),
  // v5 → v6: resumable quiz checkpoints.
  5: (state) => ({ ...state, savedQuizSessions: state.savedQuizSessions ?? [] }),
  // v6 → v7: every deck becomes a Learning Path.
  6: (state) => ({
    ...state,
    decks: (state.decks ?? []).map((deck) => {
      try {
        return ensureDeckLearningPath(deck);
      } catch {
        // Left for normalizeState's per-deck repair (or drop) below.
        return deck;
      }
    }),
  }),
  // v7 → v8: persistent reading highlights and shared document theme.
  7: (state) => ({ ...state, readingHighlights: state.readingHighlights ?? [] }),
  // v8 → v9: subtopic-aware quiz pause setting.
  8: (state) => ({
    ...state,
    settings: {
      ...state.settings,
      defaultQuizConfig: normalizeQuizConfig(state.settings.defaultQuizConfig),
    },
    savedQuizSessions: (state.savedQuizSessions ?? [])
      .filter((session): session is NonNullable<typeof session> => session != null)
      .map((session) => ({
        ...session,
        config: { ...DEFAULT_SETTINGS.defaultQuizConfig, ...(session.config ?? {}) },
      })),
  }),
  // v9 → v10: Proper Exams (exams + examAttempts collections, twenty
  // exam-grade question types). The collections default empty; the
  // quiz-config repair strips self-marked types a v9 config may list.
  9: (state) => ({
    ...state,
    exams: state.exams ?? [],
    examAttempts: state.examAttempts ?? [],
    settings: {
      ...state.settings,
      defaultQuizConfig: normalizeQuizConfig(state.settings.defaultQuizConfig),
    },
  }),
};

/** Applies every migration needed to bring `parsed` up to `STATE_VERSION`. */
function migrate(parsed: Partial<AppState>): AppState {
  let state = { ...DEFAULT_STATE, ...parsed } as AppState;
  // A single malformed top-level field (`settings: null`, `decks: {...}`,
  // `progress: null`) must not throw out of any migration step below — coerce
  // the shapes first so every step reads what it expects.
  state = {
    ...state,
    decks: asArray(state.decks),
    courses: asArray(state.courses),
    modules: asArray(state.modules),
    cheatSheets: asArray(state.cheatSheets),
    exams: asArray(state.exams),
    examAttempts: asArray(state.examAttempts),
    timetable: asArray(state.timetable),
    labels: asArray(state.labels),
    papers: asArray(state.papers),
    readingHighlights: asArray(state.readingHighlights),
    savedQuizSessions: asArray(state.savedQuizSessions),
    courseProgress: asRecord(state.courseProgress),
    moduleProgress: asRecord(state.moduleProgress),
    settings:
      state.settings && typeof state.settings === "object" && !Array.isArray(state.settings)
        ? state.settings
        : DEFAULT_SETTINGS,
    progress:
      state.progress && typeof state.progress === "object" && !Array.isArray(state.progress)
        ? state.progress
        : DEFAULT_PROGRESS,
  };
  let version = typeof parsed.version === "number" ? parsed.version : 1;
  // A blob from a NEWER Knowly is refused, never repaired: this client
  // cannot know which of its collections/question types it would drop
  // as malformed, and normalizing anyway then autosaving/pushing is
  // exactly how an incompatible writer replaces data it cannot
  // preserve (CodeRabbit PR #94, A1). Callers already treat a throw
  // safely — local load quarantines the blob and pauses autosave,
  // import returns false, cloud apply fails before replacing anything.
  // (The pre-v10 client has no such guard, which is why v10 saves also
  // carry the preserved-questions copy above.)
  if (version > STATE_VERSION) {
    throw new Error(
      `This library was saved by a newer version of Knowly (state version ${version}; ` +
        `this build understands up to ${STATE_VERSION}). Update Knowly to open it — ` +
        `nothing was changed.`,
    );
  }
  // A save that declares no version predates versioning: treat it as v1.
  // Reading the version off the merged state instead would stamp it
  // current (DEFAULT_STATE carries STATE_VERSION) and skip every
  // migration — so an unversioned save carrying null saved-quiz entries
  // would never reach the v8 repair that drops them.
  while (version < STATE_VERSION) {
    const step = MIGRATIONS[version];
    if (step) state = step(state);
    version += 1;
  }
  return { ...state, version: STATE_VERSION };
}

/**
 * What `normalizeState` dropped while repairing a blob: per-collection
 * counts of items too malformed to repair, so the load path can tell the
 * user what was skipped instead of silently losing it (report item #87).
 */
export interface NormalizeReport {
  state: AppState;
  /** Items dropped per collection (`decks`, `courses`, `questions`, …). */
  dropped: Record<string, number>;
}

/**
 * Normalizes a persisted/imported blob AND reports what was dropped.
 * Every collection gets the `normalizeDeck` treatment: repair what can be
 * repaired, drop the rest, warn in the console and count it. Previously
 * only decks and cheat sheets were per-item validated — a single malformed
 * course, module, timetable slot, label, paper, journal entry or question
 * passed through as-is and could crash its page. `normalizeState` is the
 * same call without the report, for import/restore paths that don't need
 * the counts. Never throws on malformed data; the one deliberate
 * throw is a blob from a newer state version, which is refused
 * rather than pruned (see `migrate`).
 */
export function normalizeStateWithReport(parsed: Partial<AppState>): NormalizeReport {
  const state = migrate(parsed);
  const settings = normalizeSettings(state.settings);
  const dropped: Record<string, number> = {};
  const countDropped = (key: string, before: number, after: number) => {
    const n = before - after;
    if (n > 0) {
      dropped[key] = (dropped[key] ?? 0) + n;
      console.warn(`[Storage] Skipped ${n} malformed ${key} while loading the library.`);
    }
  };
  let decks = state.decks
    .map((deck) => normalizeDeck(deck))
    .filter((deck): deck is Deck => deck !== null);
  countDropped("decks", state.decks.length, decks.length);
  const courses = asArray(state.courses)
    .map((course) => normalizeCourse(course))
    .filter((course): course is Course => course !== null);
  countDropped("courses", asArray(state.courses).length, courses.length);
  let modules = asArray(state.modules)
    .map((module) => normalizeModule(module))
    .filter((module): module is Module => module !== null);
  countDropped("modules", asArray(state.modules).length, modules.length);
  const cheatSheets = asArray(state.cheatSheets)
    .map((raw) => normalizeCheatSheet(raw))
    .filter((sheet): sheet is CheatSheet => sheet !== null);
  countDropped("cheatSheets", asArray(state.cheatSheets).length, cheatSheets.length);
  const exams = asArray(state.exams)
    .map((raw) => normalizeExam(raw))
    .filter((exam): exam is Exam => exam !== null);
  countDropped("exams", asArray(state.exams).length, exams.length);
  const examAttempts = restorePreservedAttemptFingerprints(
    asArray(state.examAttempts)
      .map((raw) => normalizeExamAttempt(raw))
      .filter((a): a is ExamAttempt => a !== null),
    (parsed as Record<string, unknown>)[PRESERVED_ATTEMPT_FINGERPRINTS_KEY],
  );
  countDropped("examAttempts", asArray(state.examAttempts).length, examAttempts.length);
  const timetable = asArray(state.timetable)
    .map((slot) => normalizeTimetableSlot(slot))
    .filter((slot): slot is TimetableSlot => slot !== null);
  countDropped("timetable", asArray(state.timetable).length, timetable.length);
  const labels = asArray(state.labels)
    .map((label) => normalizeLabel(label))
    .filter((label): label is BinderLabel => label !== null);
  countDropped("labels", asArray(state.labels).length, labels.length);
  let papers = asArray(state.papers)
    .map((paper) => normalizePaper(paper))
    .filter((paper): paper is PaperRecord => paper !== null);
  countDropped("papers", asArray(state.papers).length, papers.length);
  const journal = asArray(state.journal)
    .map((entry) => normalizeJournalEntry(entry))
    .filter((entry): entry is JournalEntry => entry !== null);
  countDropped("journal", asArray(state.journal).length, journal.length);
  // An older client may have pruned exam-grade questions it could not
  // read; the preserved copy it carried through puts them back before
  // the dropped-question count is taken (see PRESERVED_QUESTIONS_KEY).
  ({ decks, modules, papers } = restorePreservedQuestions(
    { decks, modules, papers },
    (parsed as Record<string, unknown>)[PRESERVED_QUESTIONS_KEY],
  ));
  // Questions live nested inside decks, modules and papers: count them
  // across all three, so a dropped question is reported too.
  const questionInputs = [
    ...asArray(state.decks).map((deck) => asArray((deck as Partial<Deck> | null)?.questions)),
    ...asArray(state.modules).map((module) =>
      asArray((module as Partial<Module> | null)?.questions),
    ),
    ...asArray(state.papers).map((paper) =>
      asArray((paper as Partial<PaperRecord> | null)?.questions),
    ),
  ];
  const questionOutputs = [
    ...decks.map((deck) => deck.questions),
    ...modules.map((module) => module.questions),
    ...papers.map((paper) => paper.questions),
  ];
  countDropped(
    "questions",
    questionInputs.reduce((n, list) => n + list.length, 0),
    questionOutputs.reduce((n, list) => n + list.length, 0),
  );
  // Preset palettes are gone: whatever this save was last using — a dark
  // preset or a dark custom palette — it comes up on the built-in theme
  // now. The palette id is retired below.
  const {
    [PRESERVED_QUESTIONS_KEY]: _preserved,
    [PRESERVED_ATTEMPT_FINGERPRINTS_KEY]: _preservedStamps,
    ...stateWithoutPreserved
  } = state as AppState & Record<string, unknown>;
  void _preserved;
  void _preservedStamps;
  return {
    state: {
      ...stateWithoutPreserved,
      settings: {
        ...settings,
        colorTheme: "default",
        // Device-local: once this device has a Potato Mode value, no
        // blob — account snapshot, backup, restore point — overrides it.
        // Before that, the blob's value survives as the migration
        // candidate adoptLocalPotatoMode may adopt (local loads only).
        potatoMode: getDevicePotatoMode() ?? settings.potatoMode,
      },
      decks,
      courses,
      courseProgress: asRecord(state.courseProgress),
      modules,
      moduleProgress: asRecord(state.moduleProgress),
      cheatSheets,
      exams,
      examAttempts,
      timetable,
      labels,
      papers,
      readingHighlights: asArray(state.readingHighlights),
      savedQuizSessions: asArray<SavedQuizSession>(state.savedQuizSessions).map((session) => ({
        ...session,
        config: { ...DEFAULT_SETTINGS.defaultQuizConfig, ...(session?.config ?? {}) },
      })),
      // Explicit `null`s survive a plain `??` spread via `...state`, so repair
      // them here — later code assumes arrays (state.history.length, .map).
      history: asArray(state.history),
      leagueXpByWeek: asLeagueXpByWeek(state.leagueXpByWeek),
      results: asArray(state.results),
      templates: asArray(state.templates),
      journal,
      progress: normalizeProgress(state.progress),
    },
    dropped,
  };
}

/**
 * Merges defaults, applies migrations, and repairs known field shapes.
 * Defensive by design: it must not throw on any malformed JSON-shaped
 * input (a newer state version is refused instead — see `migrate`) — a bad
 * deck is repaired or dropped, an explicit `null` collection becomes `[]`,
 * and a `null` settings/progress repairs to defaults. Exported so snapshot
 * restore (and any other load path) runs the same normalization as import.
 */
export function normalizeState(parsed: Partial<AppState>): AppState {
  return normalizeStateWithReport(parsed).state;
}

export interface LoadPersistedResult {
  state: AppState;
  /**
   * True when the stored blob could not be parsed or normalized at all.
   * While this is true the autosave must stay paused (see `canAutosave`) so
   * it never overwrites the quarantined original.
   */
  loadFailed: boolean;
  /**
   * Items dropped while repairing the blob (report item #87): per-collection
   * counts, so the load path can tell the user what was skipped.
   */
  dropped: Record<string, number>;
}

/**
 * Companion to `STORAGE_CORRUPT_KEY`: when a blob is quarantined, its size
 * and quarantine time are recorded here so the Snapshots page can describe
 * the preserved copy (report item #84) — the raw blob itself carries no
 * timestamp.
 */
export const STORAGE_CORRUPT_META_KEY = `${STORAGE_CORRUPT_KEY}.meta`;

/** A quarantined corrupt library, as the Snapshots page shows it. */
export interface CorruptStateInfo {
  /** The raw preserved blob. */
  raw: string;
  /** Blob size in bytes. */
  size: number;
  /** When the blob was quarantined, or null when unknown (older saves). */
  savedAt: number | null;
  /** Deck count when the blob parses far enough to count, else null. */
  deckCount: number | null;
}

/**
 * Reads the quarantined corrupt blob, if one exists. Returns null when
 * there is nothing preserved. Never throws (report item #84).
 */
export async function loadCorruptState(): Promise<CorruptStateInfo | null> {
  if (typeof window === "undefined") return null;
  try {
    const raw = await storage.getItem(STORAGE_CORRUPT_KEY);
    if (!raw) return null;
    let savedAt: number | null = null;
    try {
      const metaRaw = await storage.getItem(STORAGE_CORRUPT_META_KEY);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw) as { savedAt?: unknown; size?: unknown };
        if (typeof meta.savedAt === "number" && Number.isFinite(meta.savedAt)) {
          savedAt = meta.savedAt;
        }
      }
    } catch {
      // No usable meta — the blob itself is still describable.
    }
    let deckCount: number | null = null;
    try {
      const parsed = JSON.parse(raw) as { decks?: unknown };
      if (Array.isArray(parsed.decks)) deckCount = parsed.decks.length;
    } catch {
      // Unparseable blob: no deck count, but recovery can still be attempted
      // (it will fail with a clear message) and discard stays available.
    }
    return { raw, size: raw.length, savedAt, deckCount };
  } catch (err) {
    console.error("[Storage] Could not read the quarantined state blob:", err);
    return null;
  }
}

/** The theme exactly as stored in a parsed blob, before normalization supplies defaults. */
function storedThemeOf(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const settings = (parsed as { settings?: unknown }).settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return undefined;
  return (settings as { theme?: unknown }).theme;
}

/**
 * Tries to recover a quarantined corrupt blob: parses it and runs the same
 * per-item repair as a normal load, reporting how many items were dropped.
 * Returns the recovered state (the caller applies it and clears the
 * quarantine) or a reason it could not be recovered. Never throws
 * (report item #84).
 */

export function recoverCorruptState(raw: string): {
  ok: boolean;
  state?: AppState;
  dropped?: Record<string, number>;
  reason?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "The preserved copy could not be parsed at all." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "The preserved copy is not a library." };
  }
  try {
    const { state, dropped } = normalizeStateWithReport(parsed as Partial<AppState>);
    // The quarantined blob is this device's own storage, so it is a valid
    // one-time migration source for Potato Mode (see adoptLocalPotatoMode).
    return {
      ok: true,
      state: adoptLocalPotatoMode(state, { storedTheme: storedThemeOf(parsed) }),
      dropped,
    };
  } catch (err) {
    console.error("[Storage] Could not recover the quarantined state blob:", err);
    return { ok: false, reason: "The preserved copy could not be repaired." };
  }
}

/**
 * Discards the quarantined corrupt blob (and its meta) after the user
 * chooses to let it go. Never throws (report item #84).
 */
export async function discardCorruptState(): Promise<void> {
  try {
    await clearCorruptStateVerified();
  } catch (err) {
    console.error("[Storage] Could not discard the quarantined state blob:", err);
  }
}

/**
 * Erase path: removes the quarantined blob AND its meta key and
 * verifies both are gone, throwing when either remains — an erase
 * must not report success while a preserved library copy survives.
 */
export async function clearCorruptStateVerified(): Promise<void> {
  if (typeof window === "undefined") return;
  const keys = [STORAGE_CORRUPT_KEY, STORAGE_CORRUPT_META_KEY];
  // Headless environments with neither physical store reachable
  // through `window` keep the storage-layer path; a real browser
  // always exposes at least localStorage, so this cannot mask an
  // IndexedDB outage there.
  let local: Storage | null = null;
  try {
    local = window.localStorage ?? null;
  } catch {
    local = null;
  }
  if (typeof window.indexedDB === "undefined" && !local) {
    for (const key of keys) await storage.removeItem(key);
    const [blob, meta] = await Promise.all(keys.map((key) => storage.getItem(key)));
    if (blob !== null || meta !== null) {
      throw new Error("The preserved copy of your library could not be erased from this device.");
    }
    return;
  }
  const fail = () => {
    throw new Error("The preserved copy of your library could not be erased from this device.");
  };
  // Strict physical deletion, not the tombstone-aware storage layer:
  // when IndexedDB is unavailable, removeItem records a tombstone and
  // getItem then reads null, so both checks passed while the
  // quarantined library remained stored. Delete and verify against
  // the shared store (`knowly-db`/`data`, see lib/storage) directly,
  // rejecting when it cannot be inspected or written.
  if (typeof window.indexedDB !== "undefined") {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = window.indexedDB.open("knowly-db", 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("data")) {
          request.result.createObjectStore("data");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB unavailable"));
      request.onblocked = () => reject(new Error("IndexedDB blocked"));
    }).catch(() => fail());
    try {
      for (const key of keys) {
        await new Promise<void>((resolve, reject) => {
          const request = db.transaction("data", "readwrite").objectStore("data").delete(key);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error ?? new Error("Delete failed"));
        }).catch(() => fail());
        const remaining = await new Promise<unknown>((resolve, reject) => {
          const request = db.transaction("data", "readonly").objectStore("data").get(key);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error ?? new Error("Verify failed"));
        }).catch(() => fail());
        if (remaining !== undefined && remaining !== null) fail();
      }
    } finally {
      db.close();
    }
  }
  // The localStorage fallback copies must go too, verified rather
  // than assumed; the coherence indexes are cleaned so a stale
  // tombstone/fallback entry cannot resurrect or shadow anything.
  try {
    for (const key of keys) window.localStorage.removeItem(key);
    for (const indexKey of ["knowly.storage.deleted-keys.v1", "knowly.storage.fallback-keys.v1"]) {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(indexKey) ?? "[]");
      if (Array.isArray(parsed)) {
        const kept = parsed.filter((entry) => !keys.includes(entry as string));
        if (kept.length === 0) window.localStorage.removeItem(indexKey);
        else window.localStorage.setItem(indexKey, JSON.stringify(kept));
      }
    }
  } catch {
    fail();
  }
  for (const key of keys) {
    let remaining: string | null = null;
    try {
      remaining = window.localStorage.getItem(key);
    } catch {
      fail();
    }
    if (remaining !== null) fail();
  }
}

/**
 * Waits until the browser is idle before running hydration work (#120).
 *
 * The parse itself (`JSON.parse` + `normalizeState`) is still synchronous
 * — it has to be, the state is one object — but it no longer runs in the
 * first task after mount, competing with first paint and first input.
 * `requestIdleCallback` fires when the main thread is idle; the 1s
 * timeout guarantees hydration still happens promptly on a tab that
 * never idles. Environments without it (older Safari, tests) yield one
 * macrotask instead, so first paint still happens first.
 */
export function waitForHydrationIdle(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const requestIdleCallback = (
    window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (typeof requestIdleCallback === "function") {
    return new Promise((resolve) => {
      requestIdleCallback(() => resolve(), { timeout: 1000 });
    });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Loads the persisted blob. On failure it returns an empty state *and*
 * quarantines the raw blob under `STORAGE_CORRUPT_KEY` — the caller must not
 * autosave over the original until the user confirms (see `loadFailed` in
 * the provider context). The quarantine time and size are recorded under
 * `STORAGE_CORRUPT_META_KEY` so the Snapshots page can describe the
 * preserved copy (report item #84).
 */
export async function loadPersistedState(): Promise<LoadPersistedResult> {
  if (typeof window === "undefined")
    return { state: DEFAULT_STATE, loadFailed: false, dropped: {} };
  try {
    const raw = await storage.getItem(STORAGE_KEY);
    // No blob: a fresh device. Adopting the default (off) seals the
    // one-time Potato Mode migration, so signing into an account whose
    // old snapshot carries potatoMode can never switch this device on.
    // The theme is NOT adopted here: nobody has chosen one on this
    // device, and sealing the default "light" in as a device choice
    // would block the account theme fallback after sign-in.
    if (!raw)
      return {
        state: adoptLocalPotatoMode(DEFAULT_STATE, { adoptTheme: false }),
        loadFailed: false,
        dropped: {},
      };
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const { state, dropped } = normalizeStateWithReport(parsed);
    // This device's own blob: the one-time Potato Mode migration source.
    return {
      state: adoptLocalPotatoMode(state, { storedTheme: storedThemeOf(parsed) }),
      loadFailed: false,
      dropped,
    };
  } catch (err) {
    console.error("[Storage] Error loading persisted state:", err);
    try {
      const raw = await storage.getItem(STORAGE_KEY);
      if (raw) {
        await storage.setItem(STORAGE_CORRUPT_KEY, raw);
        try {
          await storage.setItem(
            STORAGE_CORRUPT_META_KEY,
            JSON.stringify({ savedAt: Date.now(), size: raw.length }),
          );
        } catch (metaErr) {
          console.warn("[Storage] Could not record quarantine meta:", metaErr);
        }
      }
    } catch (quarantineErr) {
      console.error("[Storage] Could not quarantine the corrupt state blob:", quarantineErr);
    }
    // Load failed: the quarantined blob may still hold the pre-migration
    // Potato Mode value, so do not seal the migration here — recovery
    // (recoverCorruptState) can still adopt it. The device value, if one
    // is already set, still applies to the empty fallback state.
    return { state: withDevicePotatoMode(DEFAULT_STATE), loadFailed: true, dropped: {} };
  }
}

/**
 * The autosave may only run once hydration succeeded without a load failure.
 * Kept as a pure helper so the rule is unit-testable and has exactly one
 * definition.
 */
export function canAutosave(hydrated: boolean, loadFailed: boolean): boolean {
  return hydrated && !loadFailed;
}

/**
 * Human-readable summary of dropped items for the load toast, e.g.
 * "2 courses, 1 module". Exported so the wording is unit-testable
 * (report item #87).
 */
export function formatDroppedCounts(dropped: Record<string, number>): string {
  const labels: Record<string, [string, string]> = {
    decks: ["deck", "decks"],
    courses: ["course", "courses"],
    modules: ["module", "modules"],
    cheatSheets: ["cheat sheet", "cheat sheets"],
    timetable: ["timetable slot", "timetable slots"],
    labels: ["label", "labels"],
    papers: ["paper", "papers"],
    journal: ["journal entry", "journal entries"],
    questions: ["question", "questions"],
  };
  return Object.entries(dropped)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => {
      const [one, many] = labels[key] ?? [key, key];
      return `${n} ${n === 1 ? one : many}`;
    })
    .join(", ");
}

/**
 * The exact shape the autosave writes to storage: the in-memory state with
 * Potato Mode (device-local, its own localStorage key) and the wallpaper
 * and the avatar stripped out (both live in IndexedDB
 * separately, and a large image must never exhaust the state blob's quota).
 * One definition, used by the autosave, the hydration seed and the
 * cross-tab reload, so the no-op-save check always compares like with like.
 *
 * Item 102: the avatar used to ride along here — a 2 MB photo copied into
 * every autosave write — while the wallpaper was already stripped for
 * exactly this reason. Hydration re-applies the avatar from IndexedDB
 * (see below), so stripping it here loses nothing.
 */
export function buildAutosaveSnapshot(state: AppState): AppState {
  // Potato Mode is device-local: it lives under its own localStorage key,
  // never in the state blob (which is account data — it syncs). Stripping
  // it here is also what stops the blob resurrecting an old value after
  // the one-time migration has run.
  //
  // One exception: when the device-key write could not be verified
  // (quota / private mode / throwing storage), stripping here would
  // permanently lose the migration source on the next reload. The value
  // is then retained in this device-local blob only — cloud capture,
  // backups and restore points still strip it via
  // withoutDeviceLocalSettings, so it never re-enters account sync —
  // and the next load's adoptLocalPotatoMode retries the device write.
  // Once the write is confirmed, the next autosave strips it again.
  const stripped = withoutDeviceLocalSettings(state);
  const settings = hasUnpersistedDevicePotatoMode()
    ? { ...stripped.settings, potatoMode: state.settings.potatoMode === true }
    : stripped.settings;
  // Attach the preserved copy of exam-grade questions an older client
  // would drop, so its autosave cannot destroy them (see
  // PRESERVED_QUESTIONS_KEY).
  return withPreservedExamQuestions({
    ...stripped,
    settings: { ...settings, wallpaper: null, avatarImage: null },
  });
}

/**
 * Set when another tab saved the library after this tab loaded it. While
 * set, this tab's in-memory library is stale: its next autosave would
 * silently overwrite the other tab's work, so the banner must be answered
 * first (reload the other tab's version, or keep this tab's).
 */
export interface ExternalStateChange {
  /** Stamp broadcast by the other tab. */
  stamp: number;
  /** When this tab heard about it. */
  receivedAt: number;
}

/**
 * The banner decision, as a pure helper: a broadcast only matters when its
 * stamp is newer than the stamp this tab last wrote or loaded, and a repeat
 * of the stamp already on screen is not a new event. Kept pure so the rule
 * is unit-testable and has exactly one definition.
 */
export function nextExternalChange(
  prev: ExternalStateChange | null,
  incomingStamp: number,
  knownStamp: number,
): ExternalStateChange | null {
  if (!isNewerStamp(incomingStamp, knownStamp)) return prev;
  if (prev && prev.stamp === incomingStamp) return prev;
  return { stamp: incomingStamp, receivedAt: Date.now() };
}

/**
 * P1 data wave: whether this tab may write its library to storage.
 * The external-change banner existed, but the debounced autosave and
 * the pagehide/visibility flush never checked it — a stale tab
 * silently overwrote the other tab's save 400 ms after its next edit
 * (or on close), before the user ever answered the banner. A
 * non-forced save is now refused while another tab's newer save is
 * unanswered, whether this tab heard the broadcast (`externalStamp`)
 * or only discovers it from the stored stamp key (`storedStamp`,
 * e.g. BroadcastChannel unavailable). The explicit "Keep mine" save
 * (`force`) is the user's choice and always wins. Pure, so the rule
 * is unit-testable; `persistSnapshot` is its only caller.
 */
export function shouldPersistSnapshot(args: {
  force: boolean;
  externalStamp: number | null;
  knownStamp: number;
  storedStamp: number;
}): boolean {
  if (args.force) return true;
  if (args.externalStamp !== null && isNewerStamp(args.externalStamp, args.knownStamp)) {
    return false;
  }
  return !isNewerStamp(args.storedStamp, args.knownStamp);
}

interface Ctx {
  state: AppState;
  hydrated: boolean;
  /**
   * True when the persisted blob failed to load and was quarantined under
   * `STORAGE_CORRUPT_KEY`. While true the autosave is paused, so the empty
   * state never overwrites the original blob.
   */
  loadFailed: boolean;
  /**
   * The user confirmed the load failure (e.g. restored a backup, or accepted
   * starting empty). Re-enables the autosave; the quarantined copy is kept
   * for manual recovery.
   */
  acknowledgeLoadFailure: () => void;
  /**
   * Set when another tab saved the library after this tab loaded it. While
   * set, this tab's in-memory library is stale — its next autosave would
   * silently overwrite the other tab's work. Null when this tab matches the
   * stored blob.
   */
  externalStateChange: ExternalStateChange | null;
  /**
   * Loads the other tab's version of the library from storage, replacing
   * this tab's in-memory state (including any edits not yet autosaved).
   * Clears `externalStateChange`.
   */
  reloadExternalState: () => Promise<void>;
  /**
   * Keeps this tab's in-memory library: saves it now, with a fresh stamp,
   * so it becomes the stored version and the other tab is warned in turn.
   * Clears `externalStateChange`. Refuses while `loadFailed` is true, so an
   * empty fallback state can never overwrite the quarantined blob.
   */
  keepLocalState: () => Promise<void>;
  setState: (updater: (s: AppState) => AppState) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Persist (or clear) the wallpaper. Stored in IndexedDB, not the state blob. */
  setWallpaper: (dataUrl: string | null) => void;
  /** Persist (or clear) the avatar image. Stored in IndexedDB, not the state blob. */
  setAvatar: (dataUrl: string | null) => void;
  resetSettings: () => void;
  addDeck: (deck: Deck) => void;
  addQuestions: (deckId: string, questions: Question[]) => void;
  updateDeck: (id: string, patch: Partial<Deck>) => void;
  deleteDeck: (id: string) => void;
  addCourse: (course: Course) => void;
  updateCourse: (id: string, patch: Partial<Course>) => void;
  deleteCourse: (id: string) => void;
  updateCourseProgress: (
    courseId: string,
    updater: (progress: CourseProgress) => CourseProgress,
  ) => void;
  /**
   * Record how far the reader has got through a lesson (0–1). Only ever
   * grows, and only writes when the 5% bucket increases, so a scroll
   * listener can call it freely without spamming autosave.
   */
  updateLessonReadFraction: (courseId: string, lessonId: string, fraction: number) => void;
  addModule: (module: Module) => void;
  updateModule: (id: string, patch: Partial<Module>) => void;
  deleteModule: (id: string) => void;
  updateModuleProgress: (moduleId: string, updater: (p: ModuleProgress) => ModuleProgress) => void;
  recordModuleQuestion: (moduleId: string, questionId: string, correct: boolean) => void;

  // Learning Path methods
  updateLearningPath: (deckId: string, updater: (lp: LearningPath) => LearningPath) => void;
  markStageCompleted: (deckId: string, stageId: string) => void;
  markStageStarted: (deckId: string, stageId: string) => void;
  updateStageProgress: (
    deckId: string,
    stageId: string,
    questionId: string,
    correct: boolean,
    activityId?: string,
  ) => void;
  /** Re-plan a deck's Learning Path, carrying existing answer history across. */
  regenerateLearningPath: (deckId: string, options?: BuildLearningPathOptions) => void;

  markCourseLesson: (
    courseId: string,
    lessonId: string,
    status: "not-started" | "in-progress" | "completed",
  ) => void;
  recordCourseQuestion: (
    courseId: string,
    lessonId: string,
    questionId: string,
    correct: boolean,
    grade: SrsGrade,
  ) => void;
  recordCourseAssessment: (courseId: string, result: CourseAssessmentResult) => void;
  /**
   * Feature 127 — course-level question stats for questions that belong to
   * no lesson (module quiz / final exam): attempts + correct only, no
   * lesson SRS. Lesson questions go through `recordCourseQuestion` instead.
   */
  recordCourseQuestionStats: (courseId: string, questionId: string, correct: boolean) => void;
  /** grade one question's spaced-repetition card */
  reviewQuestion: (deckId: string, questionId: string, grade: SrsGrade) => void;
  /**
  /**
   * Restore a card's SRS entry to an earlier snapshot (or delete it when
   * the snapshot is undefined) — the "I was actually right" override
   * amends a grade instead of stacking a second one on top (#39).
   */
  restoreSrsCard: (deckId: string, questionId: string, card: SrsCard | undefined) => void;
  /**
   * Clear one lapse from a card, floored at zero — the fallback when the
   * pre-answer snapshot wasn't captured (e.g. a resumed session) and the
   * override still has to undo the lapse the miss added (#39).
   */
  clearSrsLapse: (deckId: string, questionId: string) => void;
  /**
   * Feature 125 — amend a previous SRS grade instead of stacking a new one:
   * recompute the card as if `previousGrade` had never been applied, then
   * apply `newGrade`. No-op when the card has no stored grade yet.
   */
  amendReviewQuestion: (
    deckId: string,
    questionId: string,
    previousGrade: SrsGrade,
    newGrade: SrsGrade,
  ) => void;
  /** spend banked XP (heart refills). Returns false when there isn't enough. */
  spendXp: (amount: number) => boolean;
  recordSession: (input: RecordSessionInput) => void;
  /**
   * Feature 125 — amend a stored quiz session by the exact delta between
   * the stored result and a corrected one (a retry-incorrect run), so
   * history, totals, XP and mastered cards agree with the corrected
   * answers instead of double-counting a second session.
   */
  amendQuizSession: (resultId: string, corrected: QuizResult) => void;
  saveQuizSession: (session: SavedQuizSession) => void;
  deleteSavedQuizSession: (id: string) => void;
  saveTemplate: (t: PromptTemplate) => void;
  deleteTemplate: (id: string) => void;
  completeOnboarding: () => void;
  /** weekly timetable */
  upsertSlot: (slot: TimetableSlot) => void;
  deleteSlot: (id: string) => void;
  /** binder labels */
  upsertLabel: (label: BinderLabel) => void;
  deleteLabel: (id: string) => void;
  /** past-paper shelf */
  addPaper: (paper: PaperRecord) => void;
  updatePaper: (id: string, patch: Partial<PaperRecord>) => void;
  deletePaper: (id: string) => void;
  addPaperSitting: (paperId: string, sitting: PaperRecord["sittings"][number]) => void;
  /** cheat sheets — dense one-page revision cards */
  addCheatSheet: (sheet: CheatSheet) => void;
  updateCheatSheet: (id: string, patch: Partial<CheatSheet>) => void;
  deleteCheatSheet: (id: string) => void;
  /** Proper Exams — simulated-paper exams */
  addExam: (exam: Exam) => void;
  updateExam: (id: string, patch: Partial<Exam>) => void;
  deleteExam: (id: string) => void;
  recordExamAttempt: (attempt: ExamAttempt) => void;
  updateExamAttempt: (attempt: ExamAttempt, expected?: ExamAttempt) => void;
  resetAll: () => void;
  exportState: () => string;
  /**
   * Replace the library from a JSON blob. By default a successful import
   * is the user's confirmation to drop any quarantined load-failure copy
   * and re-enable autosave. With `preserveLoadFailure`, neither happens:
   * the caller (demo entry) finalises explicitly via
   * acknowledgeLoadFailure + discardCorruptState only once its own setup
   * has succeeded, so a failed setup never destroys the recovery copy.
   */
  importState: (json: string, options?: { preserveLoadFailure?: boolean }) => boolean;
}

export interface RecordSessionInput {
  mode: "study" | "quiz";
  deckIds: string[];
  deckTitles: string[];
  /** cards actually answered — excludes skipped cards */
  answered: number;
  correct: number;
  /** cards the learner skipped; disjoint from `answered` */
  skipped: number;
  durationMs: number;
  xpEarned: number;
  bestCombo: number;
  masteredIds: Record<string, string[]>;
  conceptStats: Record<string, { correct: number; total: number }>;
  result?: QuizResult;
  /**
   * XP-only award (module/lesson completion): grants `xpEarned` and
   * nothing else — no history entry, no totals, no accuracy, no streak
   * or study day, no deck touch, no social sync. Without this, a
   * completion tap would fabricate a study session (report item #15).
   */
  xpOnly?: boolean;
  /** True when this session is only a duel win bonus (Item 14). */
  isDuelWinBonus?: boolean;
  /** True when this session is a live-room award (Item 65). */
  isLiveRoom?: boolean;
}

/**
 * Split contexts (Wave D perf/architecture): the old monolith value
 * changed identity on every state change, re-rendering all ~102
 * consumers — including action-only ones — and recreating the inline
 * action closures each time. Now:
 * - `KnowlyStateContext` carries state + hydration flags;
 * - `KnowlyActionsContext` carries only callbacks, all stabilised, so
 *   its identity never changes after mount;
 * - a selector store mirrors state for `useKnowlySelector`, letting a
 *   component subscribe to one slice and skip unrelated updates.
 * `useKnowly()` keeps the exact old shape for existing call sites.
 */
export type KnowlyStateCtx = Pick<Ctx, "state" | "hydrated" | "loadFailed" | "externalStateChange">;
export type KnowlyActionsCtx = Omit<Ctx, keyof KnowlyStateCtx>;

// Keep shared contexts even when this file hot-reloads, so the provider
// and the pages never end up holding two different copies.
const g = globalThis as unknown as {
  __knowlyStateCtx?: import("react").Context<KnowlyStateCtx | null>;
  __knowlyActionsCtx?: import("react").Context<KnowlyActionsCtx | null>;
  __knowlySelectorCtx?: import("react").Context<KnowlySelectorStore<AppState> | null>;
};
const KnowlyStateContext = (g.__knowlyStateCtx ??= createContext<KnowlyStateCtx | null>(null));
const KnowlyActionsContext = (g.__knowlyActionsCtx ??= createContext<KnowlyActionsCtx | null>(
  null,
));
const KnowlySelectorContext = (g.__knowlySelectorCtx ??=
  createContext<KnowlySelectorStore<AppState> | null>(null));

// Publish committed state to selector subscribers before paint on the
// client; plain effect on the server (no layout effects in SSR).
const usePublishEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function KnowlyProvider({ children }: { children: ReactNode }) {
  // Seed from the device-local Potato Mode value so state.settings is
  // already correct on the first render (homepage button, app shell) —
  // the bootstrap script has painted the class, this keeps React in step
  // before hydration swaps the persisted library in.
  const [state, setInternal] = useState<AppState>(() => withDevicePotatoMode(DEFAULT_STATE));
  // Selector store mirror (Wave D): created once, published on every
  // committed state change below. Initial snapshot is the same seed.
  const [selectorStore] = useState(() => createKnowlySelectorStore<AppState>(state));
  usePublishEffect(() => {
    selectorStore.publish(state);
  }, [selectorStore, state]);
  const [hydrated, setHydrated] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [externalStateChange, setExternalStateChange] = useState<ExternalStateChange | null>(null);
  // Ref mirror for persistSnapshot: the autosave timer and the
  // pagehide flush must see the banner state at fire time, not the
  // render that scheduled them (P1 cross-tab guard).
  const externalStateChangeRef = useRef<ExternalStateChange | null>(null);
  const setExternalChange = useCallback((next: ExternalStateChange | null) => {
    externalStateChangeRef.current = next;
    setExternalStateChange(next);
  }, []);
  // Bumped when another tab changes the device theme choice, so the
  // theme-apply and OS-listener effects below re-run even though
  // account settings themselves did not change.
  const [deviceThemeRevision, setDeviceThemeRevision] = useState(0);
  const seenAchievements = useRef<string[] | null>(null);
  const saveErrorShown = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Stamp of the last save this tab wrote, or loaded (0 = unknown / a save from before stamps existed). */
  const knownStampRef = useRef(0);
  /**
   * Serialised autosave snapshot this tab last wrote (or loaded). The
   * autosave skips when the next snapshot is identical, so a load that
   * changes nothing never rewrites the blob — and never broadcasts a stamp
   * that would banner other tabs for a no-op save.
   */
  const lastSavedJsonRef = useRef<string | null>(null);
  /**
   * Autosaves run one at a time, in order, so stamps stay strictly
   * increasing and a slow save can never land after a newer one.
   */
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  /** Keeps the `loadFailed` state and the autosave guard in sync. */
  const setLoadFailedFlag = useCallback((value: boolean) => {
    setLoadFailed(value);
  }, []);

  /**
   * Writes the current in-memory library to storage and broadcasts the save
   * to other tabs. Chained onto `saveChainRef` so concurrent callers (the
   * debounced autosave, "Keep mine") never interleave. Returns the stamp
   * broadcast, or null when nothing was written because the snapshot is
   * identical to the last save (unless `force`). Throws when the write
   * fails, so callers can toast exactly once.
   */
  const persistSnapshot = useCallback(
    (force: boolean): Promise<number | null> => {
      const doPersist = async (): Promise<number | null> => {
        // P1 cross-tab guard: never overwrite another tab's newer save
        // from the debounced autosave or the close flush. The stored
        // stamp is re-read here (inside the cross-tab lock below), so
        // even a save this tab never heard broadcast — no
        // BroadcastChannel, or it landed after the banner — blocks
        // the overwrite and raises the banner instead.
        let storedStamp = knownStampRef.current;
        try {
          storedStamp = parseStamp(await storage.getItem(STATE_STAMP_KEY));
        } catch {
          /* keep the known stamp; the broadcast check still applies */
        }
        if (
          !shouldPersistSnapshot({
            force,
            externalStamp: externalStateChangeRef.current?.stamp ?? null,
            knownStamp: knownStampRef.current,
            storedStamp,
          })
        ) {
          if (isNewerStamp(storedStamp, knownStampRef.current)) {
            setExternalChange(
              nextExternalChange(
                externalStateChangeRef.current,
                storedStamp,
                knownStampRef.current,
              ),
            );
          }
          return null;
        }
        const snapshot = buildAutosaveSnapshot(stateRef.current);
        const json = JSON.stringify(snapshot);
        if (!force && json === lastSavedJsonRef.current) return null;
        const stamp = nextStamp(Date.now(), Math.max(knownStampRef.current, storedStamp));
        await storage.setItem(STORAGE_KEY, json);
        try {
          await storage.setItem(STATE_STAMP_KEY, String(stamp));
        } catch (stampErr) {
          // The blob is saved; only the stamp key failed. Another tab that
          // loads from here may banner once on the next save — annoying, not
          // data loss — so warn and carry on with the broadcast.
          console.warn("[Storage] Could not save state stamp:", stampErr);
        }
        lastSavedJsonRef.current = json;
        knownStampRef.current = stamp;
        broadcastStateSaved(stamp);
        return stamp;
      };
      const run = saveChainRef.current.then(async () => {
        // Serialize the stamp-check + write across tabs where Web
        // Locks exist (Chromium 109 included), so two tabs cannot
        // both pass the check and interleave blob/stamp writes.
        // Without locks the re-read above still narrows the race to
        // the write itself, and the banner covers the rest.
        const locks =
          typeof navigator !== "undefined"
            ? (navigator as Navigator & { locks?: LockManager }).locks
            : undefined;
        if (locks) return locks.request("knowly-state-save", doPersist);
        return doPersist();
      });
      // A failure must not break the chain for the next save.
      saveChainRef.current = run.catch(() => {});
      return run;
    },
    [setExternalChange],
  );

  useEffect(() => {
    // Parse + swap the persisted blob as a transition so the first paint and
    // the first interactions stay responsive even with a large study history.
    // The parse itself is deferred until the browser is idle (#120): the
    // shell renders first, and the synchronous JSON.parse + normalizeState
    // no longer runs in the first task after mount.
    let cancelled = false;
    void (async () => {
      try {
        await waitForHydrationIdle();
        if (cancelled) return;
        const persisted = await loadPersistedState();
        if (cancelled) return;
        setLoadFailedFlag(persisted.loadFailed);
        // Learn the stamp the loaded copy already includes, so a save from
        // another tab that predates this load does not banner us. A missing
        // key means the blob was last written before stamps existed.
        try {
          knownStampRef.current = parseStamp(await storage.getItem(STATE_STAMP_KEY));
        } catch {
          knownStampRef.current = 0;
        }
        // Seed the autosave's no-op check from the blob we just loaded, so
        // the first autosave after hydration doesn't rewrite (and
        // broadcast) a library nobody changed.
        lastSavedJsonRef.current = JSON.stringify(buildAutosaveSnapshot(persisted.state));
        startTransition(() => {
          // Re-read the device Potato value inside the updater: a
          // storage-listener toggle that landed while hydration was in
          // flight must not be overwritten by the loaded blob's mirror.
          setInternal((prev) => withDevicePotatoMode(persisted.state, prev.settings.potatoMode));
        });

        // Migrate a legacy inline wallpaper out of the blob, otherwise hydrate
        // the wallpaper from its own store.
        const legacy = persisted.state.settings.wallpaper;
        if (legacy) {
          await saveWallpaper(legacy);
        } else {
          const stored = await loadWallpaper();
          if (!cancelled && stored) {
            setInternal((s) => ({ ...s, settings: { ...s.settings, wallpaper: stored } }));
          }
        }

        // Load avatar image from IndexedDB. A blob written before item
        // 102 may still carry an inline avatar: migrate it into IndexedDB
        // only when IndexedDB has none, so a stale tab's autosave can
        // never overwrite a newer avatar already stored there.
        const legacyAvatar = persisted.state.settings.avatarImage;
        const avatar = await loadAvatar();
        if (!cancelled) {
          if (avatar) {
            setInternal((s) => ({ ...s, settings: { ...s.settings, avatarImage: avatar } }));
          } else if (legacyAvatar) {
            await saveAvatar(legacyAvatar);
          }
        }

        if (persisted.loadFailed && !cancelled) {
          toast.error("Couldn't load your saved library", {
            id: "storage-load-failed",
            description:
              "Your saved data couldn't be read, so Knowly started empty. A copy was preserved — restore a backup from Snapshots to recover it.",
          });
        }

        // Report item #87: say plainly when repair dropped items, so a
        // skipped course or module is visible instead of silently gone.
        const droppedSummary = formatDroppedCounts(persisted.dropped);
        if (droppedSummary && !cancelled) {
          toast.warning("Some saved items couldn't be read and were skipped", {
            id: "storage-items-skipped",
            description: `${droppedSummary} — the rest of your library loaded normally.`,
          });
        }

        if (!cancelled) {
          // A save from another tab may have arrived while we were loading:
          // if the blob we just read already includes it, there is nothing
          // to warn about.
          setExternalChange(
            externalStateChangeRef.current &&
              externalStateChangeRef.current.stamp <= knownStampRef.current
              ? null
              : externalStateChangeRef.current,
          );
          setHydrated(true);
        }
      } catch (err) {
        console.error("[Storage] Error during hydration:", err);
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setExternalChange, setLoadFailedFlag]);

  const setState = useCallback((updater: (s: AppState) => AppState) => {
    setInternal((prev) => {
      const next = updater(prev);
      // Potato Mode is device-local: whatever an updater produced — a
      // cloud snapshot being applied on account switch, the demo sample
      // profile, a restore point, a settings reset — this device's value
      // wins. The only way to change it is updateSettings({ potatoMode }),
      // which writes the device key first. Before the device value exists
      // (pre-migration), the current in-memory value is kept rather than
      // adopting whatever the updater carried in. The theme needs no
      // such guard: `settings.theme` is the account value, so a state
      // replacement (cloud/backup import) correctly replaces it, while
      // the device display choice lives in its own key and is read via
      // effectiveThemeMode — the two can no longer desync each other.
      if (!next.settings) return next;
      const potatoMode = getDevicePotatoMode() ?? prev.settings.potatoMode;
      if (next.settings.potatoMode === potatoMode) return next;
      return { ...next, settings: { ...next.settings, potatoMode } };
    });
  }, []);

  // Device-local choices toggled in another tab of this browser: the
  // keys are shared, so follow them here too. Potato Mode mirrors into
  // settings (the settings effect re-applies the theme classes); the
  // theme choice lives only in its device key, so its cached copy is
  // refreshed and the theme effects re-run via deviceThemeRevision —
  // account settings are not touched (CodeRabbit, PR #78: this tab
  // otherwise kept displaying its cached choice until a full reload).
  // Sign-out/account events never touch either key, so this listener
  // is the only external writer they ever hear from.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === POTATO_MODE_KEY) {
        const potatoMode = refreshDevicePotatoMode() ?? false;
        setInternal((prev) =>
          prev.settings.potatoMode === potatoMode
            ? prev
            : { ...prev, settings: { ...prev.settings, potatoMode } },
        );
      } else if (event.key === DEVICE_THEME_KEY) {
        refreshDeviceThemeMode();
        setDeviceThemeRevision((count) => count + 1);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    // While a load failure is unacknowledged the autosave stays paused, so
    // the empty fallback state can never overwrite the quarantined blob.
    if (!canAutosave(hydrated, loadFailed)) return;
    if (typeof window === "undefined") return;
    const timer = window.setTimeout(async () => {
      try {
        await persistSnapshot(false);
        saveErrorShown.current = false;
      } catch (err) {
        console.error("[Storage] Error saving state:", err);
        if (!saveErrorShown.current) {
          saveErrorShown.current = true;
          toast.error("Couldn't save your work — storage unavailable", {
            id: "storage-full",
            description: "Check your browser's storage quota or try exporting a backup.",
          });
        }
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state, hydrated, loadFailed, persistSnapshot]);

  useEffect(() => {
    // Report item #89: the autosave above is a single 400 ms timer, so an
    // edit made just before the tab closes can be lost. Flush the pending
    // save when the tab goes away: `pagehide` fires on unload, and
    // `visibilitychange` to hidden fires on a mobile tab/app switch. The
    // write is still async IndexedDB, but starting it immediately instead
    // of waiting out the debounce is what gives it a chance to land. The
    // flush is NOT forced: `persistSnapshot(false)` no-ops when nothing
    // changed since the last save, so closing an untouched tab writes
    // nothing and broadcasts nothing to other tabs.
    if (typeof window === "undefined") return;
    const flush = () => {
      if (!canAutosave(hydrated, loadFailed)) return;
      void persistSnapshot(false).catch((err) => {
        console.error("[Storage] Error flushing state on close:", err);
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [hydrated, loadFailed, persistSnapshot]);

  useEffect(() => {
    // Listen for other tabs' saves for the whole life of the tab. The
    // listener only records the event; the banner (and the choice it
    // forces) lives in state below. Registering before hydration is safe:
    // hydration clears any banner whose stamp the loaded blob already
    // includes, and later broadcasts compare against the seeded stamp.
    if (typeof window === "undefined") return;
    initStateTabSync();
    const unsubscribe = subscribeToStateSync((message: StateSyncMessage) => {
      if (message.type !== "state-saved") return;
      setExternalChange(
        nextExternalChange(externalStateChangeRef.current, message.stamp, knownStampRef.current),
      );
    });
    return unsubscribe;
  }, [setExternalChange]);

  const reloadExternalState = useCallback(async () => {
    const bannerStamp = externalStateChange?.stamp ?? 0;
    try {
      const persisted = await loadPersistedState();
      if (persisted.loadFailed) {
        toast.error("Couldn't load the library from the other tab", {
          id: "tab-sync-reload-failed",
          description:
            "The saved data couldn't be read. Try reloading the page, or keep working here.",
        });
        return;
      }
      // The reload itself must not trigger a save + broadcast back: seed
      // the no-op check from exactly what the autosave would write.
      lastSavedJsonRef.current = JSON.stringify(buildAutosaveSnapshot(persisted.state));
      // Adopt the newest stamp we know about — the banner's, or the stamp
      // key's if another save landed after the banner appeared.
      let latestStamp = bannerStamp;
      try {
        latestStamp = Math.max(latestStamp, parseStamp(await storage.getItem(STATE_STAMP_KEY)));
      } catch {
        /* keep the banner stamp */
      }
      knownStampRef.current = Math.max(knownStampRef.current, latestStamp);
      setLoadFailedFlag(false);
      startTransition(() => {
        // Same device-Potato reconciliation as hydration: re-read inside
        // the updater so a cross-tab toggle during the reload wins over
        // the reloaded blob's mirror.
        setInternal((prev) => withDevicePotatoMode(persisted.state, prev.settings.potatoMode));
      });
      setExternalChange(null);
    } catch (err) {
      console.error("[Storage] Error reloading state from another tab:", err);
      toast.error("Couldn't load the library from the other tab", {
        id: "tab-sync-reload-failed",
        description:
          "The saved data couldn't be read. Try reloading the page, or keep working here.",
      });
    }
  }, [externalStateChange, setLoadFailedFlag, setExternalChange]);

  const keepLocalState = useCallback(async () => {
    // While a load failure is unacknowledged this tab holds the empty
    // fallback state: saving it would wipe the quarantined blob (and the
    // other tab's work). The banner disables this button in that case; this
    // is the backstop.
    if (loadFailed) {
      toast.error("Can't keep this version — your library failed to load", {
        id: "tab-sync-keep-failed",
        description:
          "Restore a backup from Snapshots first, or reload to take the other tab's version.",
      });
      return;
    }
    try {
      await persistSnapshot(true);
      setExternalChange(null);
    } catch (err) {
      console.error("[Storage] Error saving state (keep mine):", err);
      toast.error("Couldn't save your work — storage unavailable", {
        id: "storage-full",
        description: "Check your browser's storage quota or try exporting a backup.",
      });
    }
  }, [loadFailed, persistSnapshot, setExternalChange]);

  useEffect(() => {
    if (!hydrated) return;
    applyThemeToRoot(state.settings);
    // deviceThemeRevision: another tab changed the device choice —
    // re-apply (and re-cache) without any settings change here.
  }, [state.settings, hydrated, deviceThemeRevision]);

  // "system" follows the OS live: if the OS flips dark/light while the
  // setting is "system", re-apply without waiting for a reload or a
  // settings change. Only subscribed while the setting is "system".
  useEffect(() => {
    // Effective theme, not the account value: a device "system" choice
    // must keep following the OS even when an imported account theme is
    // "light" (the import no longer overwrites the device choice, and
    // settings.theme no longer mirrors it).
    if (!hydrated || effectiveThemeMode(state.settings) !== "system") return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemeToRoot(state.settings);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
    // deviceThemeRevision: a cross-tab device choice of "system" must
    // start following the OS here, and leaving "system" must stop.
  }, [state.settings, hydrated, deviceThemeRevision]);

  /** Pure: returns progress with any newly-earned achievements unlocked. */
  const flushAchievements = useCallback((progress: Progress, decks: Deck[]): Progress => {
    const unlocked = evaluateAchievements(progress, decks);
    if (!unlocked.length) return progress;
    return {
      ...progress,
      unlockedAchievements: [...progress.unlockedAchievements, ...unlocked.map((a) => a.id)],
    };
  }, []);

  // Announce achievements that appear after this session has hydrated. The ref
  // seeds a baseline so already-unlocked achievements aren't re-announced.
  useEffect(() => {
    if (!hydrated) return;
    const unlockedIds = state.progress.unlockedAchievements;
    if (seenAchievements.current === null) {
      seenAchievements.current = unlockedIds;
      return;
    }
    const previous = seenAchievements.current;
    seenAchievements.current = unlockedIds;
    if (!state.settings.achievementPopups) return;
    const fresh = [...new Set(unlockedIds.filter((id) => !previous.includes(id)))];
    fresh.forEach((id, i) => {
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (!a) return;
      window.setTimeout(() => {
        toast.success(`Achievement unlocked — ${a.name}`, {
          id: `achievement-${a.id}`,
          description: a.description,
        });
      }, i * 500);
    });
  }, [hydrated, state.progress.unlockedAchievements, state.settings.achievementPopups]);

  const addDeck = useCallback(
    (deck: Deck) => {
      setState((s) => {
        const decks = [ensureDeckLearningPath(deck), ...s.decks];
        return { ...s, decks, progress: flushAchievements(s.progress, decks) };
      });
    },
    [flushAchievements, setState],
  );

  const addQuestions = useCallback(
    (deckId: string, questions: Question[]) => {
      setState((s) => {
        const decks = s.decks.map((d) => {
          if (d.id !== deckId) return d;
          const existing = new Set(d.questions.map((q) => q.id));
          // Same question text, new id, still lands twice without this —
          // dedupe by normalised text as well as by id, including within
          // the incoming batch itself (#33).
          const existingText = new Set(d.questions.map((q) => q.question.trim().toLowerCase()));
          const fresh = questions.filter((q) => {
            if (existing.has(q.id)) return false;
            const text = q.question.trim().toLowerCase();
            if (existingText.has(text)) return false;
            existingText.add(text);
            return true;
          });
          if (!fresh.length) return d;
          const updated: Deck = { ...d, questions: [...d.questions, ...fresh] };
          if (updated.learningPath) {
            return {
              ...updated,
              learningPath: mergeQuestionsIntoPath(updated.learningPath, updated, fresh),
            };
          }
          return ensureDeckLearningPath(updated);
        });
        return { ...s, decks, progress: flushAchievements(s.progress, decks) };
      });
    },
    [flushAchievements, setState],
  );

  const updateDeck = useCallback(
    (id: string, patch: Partial<Deck>) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) => {
          if (d.id !== id) return d;

          const next: Deck = { ...d, ...patch };

          if (patch.learningPath) {
            next.learningPath = {
              ...d.learningPath,
              ...patch.learningPath,
              updatedAt: Date.now(),
            };
          } else {
            // Rebuild only when the set of question ids actually changed, so
            // editing wording does not reshuffle a path mid-course. Pausing
            // or resuming a card rebuilds too: paths are planned over active
            // cards only, so a paused card must leave the path (and a
            // resumed one must come back) instead of lingering until the
            // next question edit.
            const before = new Set(d.questions.map((q) => q.id));
            const after = new Set((patch.questions ?? d.questions).map((q) => q.id));
            const questionsChanged =
              patch.questions !== undefined &&
              (before.size !== after.size || [...after].some((qid) => !before.has(qid)));
            const beforeSuspended = new Set(d.suspended ?? []);
            const afterSuspended = new Set(patch.suspended ?? d.suspended ?? []);
            const suspendedChanged =
              patch.suspended !== undefined &&
              (beforeSuspended.size !== afterSuspended.size ||
                [...afterSuspended].some((qid) => !beforeSuspended.has(qid)));
            if (questionsChanged || suspendedChanged) {
              next.learningPath = d.learningPath
                ? rebuildLearningPath(next, d.learningPath)
                : undefined;
            }
            if (questionsChanged) {
              // The question set changed: drop mastered, bookmark,
              // suspended, SRS and note entries for cards that are gone,
              // so mastery and due counts describe the deck as it is now
              // (#38).
              const pruned = pruneDeckReferences(next);
              next.masteredIds = pruned.masteredIds;
              next.bookmarks = pruned.bookmarks;
              next.suspended = pruned.suspended;
              next.srs = pruned.srs;
              next.notes = pruned.notes;
            }
          }

          return ensureDeckLearningPath(next);
        }),
      }));
    },
    [setState],
  );

  const reviewQuestion = useCallback(
    (deckId: string, questionId: string, grade: SrsGrade) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) =>
          d.id === deckId
            ? {
                ...d,
                lastStudiedAt: Date.now(),
                // Phase 11: "mastered" must mean currently mastered. A
                // lapse ("again") un-masters the card instead of leaving
                // mastery at 100% for a card just forgotten.
                masteredIds:
                  grade === "again"
                    ? d.masteredIds.filter((id) => id !== questionId)
                    : d.masteredIds,
                srs: {
                  ...(d.srs ?? {}),
                  [questionId]: schedule(d.srs?.[questionId], grade, Date.now(), s.settings.srs),
                },
              }
            : d,
        ),
      }));
    },
    [setState],
  );

  const restoreSrsCard = useCallback(
    (deckId: string, questionId: string, card: SrsCard | undefined) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) => {
          if (d.id !== deckId) return d;
          const srs = { ...(d.srs ?? {}) };
          if (card === undefined) delete srs[questionId];
          else srs[questionId] = card;
          return { ...d, srs };
        }),
      }));
    },
    [setState],
  );

  const clearSrsLapse = useCallback(
    (deckId: string, questionId: string) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) => {
          if (d.id !== deckId) return d;
          const current = d.srs?.[questionId];
          if (!current || current.lapses <= 0) return d;
          return {
            ...d,
            srs: {
              ...(d.srs ?? {}),
              [questionId]: { ...current, lapses: current.lapses - 1 },
            },
          };
        }),
      }));
    },
    [setState],
  );

  const amendReviewQuestion = useCallback(
    (deckId: string, questionId: string, previousGrade: SrsGrade, newGrade: SrsGrade) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) => {
          if (d.id !== deckId) return d;
          const card = d.srs?.[questionId];
          if (!card) return d;
          return {
            ...d,
            lastStudiedAt: Date.now(),
            masteredIds:
              newGrade === "again"
                ? d.masteredIds.filter((id) => id !== questionId)
                : d.masteredIds,
            srs: {
              ...(d.srs ?? {}),
              [questionId]: amendSrsGrade(
                card,
                previousGrade,
                newGrade,
                Date.now(),
                s.settings.srs,
              ),
            },
          };
        }),
      }));
    },
    [setState],
  );

  const spendXp = useCallback(
    (amount: number) => {
      if (!Number.isFinite(amount) || amount <= 0) return false;
      if (stateRef.current.progress.xp < amount) return false;
      setState((s) =>
        s.progress.xp < amount
          ? s
          : { ...s, progress: { ...s.progress, xp: s.progress.xp - amount } },
      );
      return true;
    },
    [setState],
  );

  const deleteDeck = useCallback(
    (id: string) => {
      setState((s) => ({
        ...s,
        decks: s.decks.filter((d) => d.id !== id),
        courses: s.courses.map((course) => ({
          ...course,
          linkedDeckIds: course.linkedDeckIds.filter((deckId) => deckId !== id),
          modules: course.modules.map((module) => ({
            ...module,
            linkedDeckIds: module.linkedDeckIds.filter((deckId) => deckId !== id),
            lessons: module.lessons.map((lesson) => ({
              ...lesson,
              linkedDeckIds: lesson.linkedDeckIds.filter((deckId) => deckId !== id),
            })),
          })),
        })),
        modules: s.modules.map((m) => ({
          ...m,
          linkedDeckIds: m.linkedDeckIds.filter((deckId) => deckId !== id),
        })),
      }));
    },
    [setState],
  );

  /** Returns existing course progress or a fresh record. */
  const ensureProgress = (state: AppState, courseId: string): CourseProgress =>
    state.courseProgress[courseId] ?? {
      courseId,
      startedAt: Date.now(),
      lessons: {},
      questionStats: {},
      assessments: {},
    };

  const addCourse = useCallback(
    (course: Course) => {
      setState((s) => ({
        ...s,
        courses: [course, ...s.courses.filter((c) => c.id !== course.id)],
        courseProgress: {
          ...s.courseProgress,
          [course.id]: ensureProgress(s, course.id),
        },
      }));
    },
    [setState],
  );

  const updateCourse = useCallback(
    (id: string, patch: Partial<Course>) => {
      setState((s) => ({
        ...s,
        courses: s.courses.map((course) =>
          course.id === id ? { ...course, ...patch, updatedAt: Date.now() } : course,
        ),
      }));
    },
    [setState],
  );

  const addModule = useCallback(
    (module: Module) => {
      setState((s) => ({
        ...s,
        modules: [module, ...s.modules.filter((m) => m.id !== module.id)],
        moduleProgress: {
          ...s.moduleProgress,
          [module.id]: s.moduleProgress[module.id] ?? {
            moduleId: module.id,
            status: "not-started",
            openedAt: Date.now(),
            questionStats: {},
          },
        },
      }));
    },
    [setState],
  );

  const updateModule = useCallback(
    (id: string, patch: Partial<Module>) => {
      setState((s) => ({
        ...s,
        modules: s.modules.map((m) =>
          m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m,
        ),
      }));
    },
    [setState],
  );

  const deleteModule = useCallback(
    (id: string) => {
      setState((s) => {
        const { [id]: _removed, ...rest } = s.moduleProgress;
        return {
          ...s,
          modules: s.modules.filter((m) => m.id !== id),
          moduleProgress: rest,
          readingHighlights: s.readingHighlights.filter(
            (highlight) => !(highlight.documentType === "module" && highlight.documentId === id),
          ),
          // peel from decks that linked to it
          decks: s.decks.map((d) => ({
            ...d,
            linkedModuleIds: (d.linkedModuleIds ?? []).filter((x) => x !== id),
          })),
        };
      });
    },
    [setState],
  );

  const updateModuleProgress = useCallback(
    (moduleId: string, updater: (p: ModuleProgress) => ModuleProgress) => {
      setState((s) => {
        const current = s.moduleProgress[moduleId] ?? {
          moduleId,
          status: "not-started",
          openedAt: Date.now(),
          questionStats: {},
        };
        const next = updater(current);
        return { ...s, moduleProgress: { ...s.moduleProgress, [moduleId]: next } };
      });
    },
    [setState],
  );

  /**
   * Update Learning Path progress for a deck
   */
  const updateLearningPath = useCallback(
    (deckId: string, updater: (lp: LearningPath) => LearningPath) => {
      setState((s) => {
        const decks = s.decks.map((d) => {
          if (d.id !== deckId || !d.learningPath) return d;
          return { ...d, learningPath: updater(d.learningPath) };
        });
        return { ...s, decks };
      });
    },
    [setState],
  );

  /**
   * Mark a stage as completed
   */
  const markStageCompleted = useCallback(
    (deckId: string, stageId: string) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) =>
          d.id === deckId && d.learningPath
            ? { ...d, learningPath: markStageCompletedPath(d.learningPath, stageId, d) }
            : d,
        ),
      }));
    },
    [setState],
  );

  /**
   * Mark a stage as started
   */
  const markStageStarted = useCallback(
    (deckId: string, stageId: string) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) =>
          d.id === deckId && d.learningPath
            ? { ...d, learningPath: markStageStartedPath(d.learningPath, stageId, d) }
            : d,
        ),
      }));
    },
    [setState],
  );

  /**
   * Update stage progress based on question answer
   */
  const updateStageProgress = useCallback(
    (
      deckId: string,
      stageId: string,
      questionId: string,
      correct: boolean,
      activityId?: string,
    ) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) =>
          d.id === deckId && d.learningPath
            ? {
                ...d,
                learningPath: applyLearningPathAnswer(d.learningPath, questionId, correct, {
                  stageId,
                  activityId,
                  deck: d,
                }),
              }
            : d,
        ),
      }));
    },
    [setState],
  );

  const regenerateLearningPath = useCallback(
    (deckId: string, options: BuildLearningPathOptions = {}) => {
      setState((s) => ({
        ...s,
        decks: s.decks.map((d) =>
          d.id === deckId
            ? {
                ...d,
                learningPath: rebuildLearningPath(d, d.learningPath, options),
              }
            : d,
        ),
      }));
    },
    [setState],
  );

  const recordModuleQuestion = useCallback(
    (moduleId: string, questionId: string, correct: boolean) => {
      setState((s) => {
        const current = s.moduleProgress[moduleId] ?? {
          moduleId,
          status: "not-started",
          openedAt: Date.now(),
          questionStats: {},
        };
        const prev = current.questionStats[questionId] ?? {
          attempts: 0,
          correct: 0,
          lastAnsweredAt: 0,
        };
        const next: ModuleProgress = {
          ...current,
          questionStats: {
            ...current.questionStats,
            [questionId]: {
              attempts: prev.attempts + 1,
              correct: prev.correct + (correct ? 1 : 0),
              lastAnsweredAt: Date.now(),
            },
          },
        };
        return { ...s, moduleProgress: { ...s.moduleProgress, [moduleId]: next } };
      });
    },
    [setState],
  );

  const upsertSlot = useCallback(
    (slot: TimetableSlot) => {
      setState((s) => ({
        ...s,
        timetable: s.timetable.some((x) => x.id === slot.id)
          ? s.timetable.map((x) => (x.id === slot.id ? slot : x))
          : [...s.timetable, slot],
      }));
    },
    [setState],
  );

  const deleteSlot = useCallback(
    (id: string) => {
      setState((s) => ({ ...s, timetable: s.timetable.filter((x) => x.id !== id) }));
    },
    [setState],
  );

  const upsertLabel = useCallback(
    (label: BinderLabel) => {
      setState((s) => ({
        ...s,
        labels: s.labels.some((x) => x.id === label.id)
          ? s.labels.map((x) => (x.id === label.id ? label : x))
          : [...s.labels, label],
      }));
    },
    [setState],
  );

  const deleteLabel = useCallback(
    (id: string) => {
      setState((s) => ({
        ...s,
        labels: s.labels.filter((x) => x.id !== id),
        // peel the label off everything it was stuck to
        decks: s.decks.map((d) => ({
          ...d,
          labelIds: (d.labelIds ?? []).filter((x) => x !== id),
        })),
        courses: s.courses.map((c) => ({
          ...c,
          labelIds: (c.labelIds ?? []).filter((x) => x !== id),
        })),
        modules: s.modules.map((m) => ({
          ...m,
          labelIds: (m.labelIds ?? []).filter((x) => x !== id),
        })),
        papers: s.papers.map((p) => ({
          ...p,
          labelIds: (p.labelIds ?? []).filter((x) => x !== id),
        })),
      }));
    },
    [setState],
  );

  const addPaper = useCallback(
    (paper: PaperRecord) => {
      setState((s) => ({
        ...s,
        papers: [paper, ...s.papers.filter((p) => p.id !== paper.id)],
      }));
    },
    [setState],
  );

  const updatePaper = useCallback(
    (id: string, patch: Partial<PaperRecord>) => {
      setState((s) => ({
        ...s,
        papers: s.papers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
    },
    [setState],
  );

  const deletePaper = useCallback(
    (id: string) => {
      setState((s) => ({ ...s, papers: s.papers.filter((p) => p.id !== id) }));
    },
    [setState],
  );

  const addPaperSitting = useCallback(
    (paperId: string, sitting: PaperRecord["sittings"][number]) => {
      setState((s) => ({
        ...s,
        papers: s.papers.map((p) =>
          p.id === paperId ? { ...p, sittings: [sitting, ...p.sittings] } : p,
        ),
      }));
    },
    [setState],
  );

  const addCheatSheet = useCallback(
    (sheet: CheatSheet) => {
      setState((s) => ({
        ...s,
        cheatSheets: [sheet, ...s.cheatSheets.filter((c) => c.id !== sheet.id)],
      }));
    },
    [setState],
  );

  const updateCheatSheet = useCallback(
    (id: string, patch: Partial<CheatSheet>) => {
      setState((s) => ({
        ...s,
        cheatSheets: s.cheatSheets.map((c) =>
          c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c,
        ),
      }));
    },
    [setState],
  );

  const deleteCheatSheet = useCallback(
    (id: string) => {
      setState((s) => ({ ...s, cheatSheets: s.cheatSheets.filter((c) => c.id !== id) }));
    },
    [setState],
  );

  const addExam = useCallback(
    (exam: Exam) => {
      setState((s) => ({ ...s, exams: [exam, ...s.exams.filter((e) => e.id !== exam.id)] }));
    },
    [setState],
  );
  const updateExam = useCallback(
    (id: string, patch: Partial<Exam>) => {
      setState((s) => ({
        ...s,
        exams: s.exams.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e)),
      }));
    },
    [setState],
  );
  const deleteExam = useCallback(
    (id: string) => {
      setState((s) => ({
        ...s,
        exams: s.exams.filter((e) => e.id !== id),
        examAttempts: s.examAttempts.filter((a) => a.examId !== id),
      }));
    },
    [setState],
  );
  const recordExamAttempt = useCallback(
    (attempt: ExamAttempt) => {
      setState((s) => ({ ...s, examAttempts: [...s.examAttempts, attempt] }));
    },
    [setState],
  );
  // Self-marking after submit re-grades the same attempt in place, so the
  // stored score/best-% include rubric marks instead of freezing at submit.
  // Revision-bound when `expected` is given (round 4): if the library
  // was replaced with a copy predating the attempt or holding an
  // earlier version, the update refuses instead of silently no-oping
  // or overwriting that version from stale review state.
  const updateExamAttempt = useCallback(
    (attempt: ExamAttempt, expected?: ExamAttempt) => {
      setState((s) => {
        const stored = s.examAttempts.find((a) => a.id === attempt.id);
        if (!stored) return s;
        if (expected && !examAttemptMatchesStored(expected, stored)) return s;
        return {
          ...s,
          examAttempts: s.examAttempts.map((a) => (a.id === attempt.id ? attempt : a)),
        };
      });
    },
    [setState],
  );

  const deleteCourse = useCallback(
    (id: string) => {
      setState((s) => {
        const { [id]: _removed, ...rest } = s.courseProgress;
        return {
          ...s,
          courses: s.courses.filter((course) => course.id !== id),
          courseProgress: rest,
          readingHighlights: s.readingHighlights.filter(
            (highlight) => !(highlight.documentType === "course" && highlight.documentId === id),
          ),
        };
      });
    },
    [setState],
  );

  const updateCourseProgress = useCallback(
    (courseId: string, updater: (progress: CourseProgress) => CourseProgress) => {
      setState((s) => {
        const current = ensureProgress(s, courseId);
        const next = updater(current);
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: { ...next, lastStudiedAt: Date.now() },
          },
        };
      });
    },
    [setState],
  );

  const markCourseLesson = useCallback(
    (courseId: string, lessonId: string, status: "not-started" | "in-progress" | "completed") => {
      setState((s) => {
        const progress = ensureProgress(s, courseId);
        const existing = progress.lessons[lessonId];
        const now = Date.now();
        const lessonProgress = {
          // Spread first: readFraction (and any future per-lesson field)
          // must survive a status change — a rebuild that drops it would
          // silently erase the reader's progress.
          ...existing,
          status,
          openedAt: existing?.openedAt ?? now,
          completedAt: status === "completed" ? (existing?.completedAt ?? now) : undefined,
          srs: existing?.srs ?? {},
          notes: existing?.notes,
          bookmarks: existing?.bookmarks ?? [],
        };
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: {
              ...progress,
              lastStudiedAt: now,
              lessons: { ...progress.lessons, [lessonId]: lessonProgress },
            },
          },
        };
      });
    },
    [setState],
  );

  const updateLessonReadFraction = useCallback(
    (courseId: string, lessonId: string, fraction: number) => {
      const bucketed = Math.min(1, Math.max(0, Math.floor(fraction * 20) / 20));
      setState((s) => {
        const progress = ensureProgress(s, courseId);
        const existing = progress.lessons[lessonId];
        // Completed lessons already count as 1 — nothing to record.
        if (existing?.status === "completed") return s;
        const prev = existing?.readFraction ?? 0;
        // Only ever grows, and only on a bucket step: returning the same
        // state reference keeps React (and the autosave) quiet.
        if (bucketed <= prev) return s;
        const now = Date.now();
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: {
              ...progress,
              lastStudiedAt: now,
              lessons: {
                ...progress.lessons,
                [lessonId]: {
                  ...existing,
                  status: existing?.status ?? "in-progress",
                  openedAt: existing?.openedAt ?? now,
                  readFraction: bucketed,
                  srs: existing?.srs ?? {},
                  bookmarks: existing?.bookmarks ?? [],
                },
              },
            },
          },
        };
      });
    },
    [setState],
  );

  const recordCourseQuestion = useCallback(
    (courseId: string, lessonId: string, questionId: string, correct: boolean, grade: SrsGrade) => {
      setState((s) => {
        const progress = ensureProgress(s, courseId);
        const existing = progress.lessons[lessonId];
        const now = Date.now();
        const stats = progress.questionStats[questionId] ?? {
          attempts: 0,
          correct: 0,
          lastSeen: now,
        };
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: {
              ...progress,
              lastStudiedAt: now,
              lessons: {
                ...progress.lessons,
                [lessonId]: {
                  // Spread first so readFraction survives answering a
                  // checkpoint — otherwise a checkpoint answer would wipe
                  // the reader's scroll progress for the lesson.
                  ...existing,
                  status: existing?.status === "completed" ? "completed" : "in-progress",
                  openedAt: existing?.openedAt ?? now,
                  completedAt: existing?.completedAt,
                  srs: {
                    ...(existing?.srs ?? {}),
                    [questionId]: schedule(existing?.srs?.[questionId], grade, now, s.settings.srs),
                  },
                  notes: existing?.notes,
                  bookmarks: existing?.bookmarks ?? [],
                },
              },
              questionStats: {
                ...progress.questionStats,
                [questionId]: {
                  attempts: stats.attempts + 1,
                  correct: stats.correct + (correct ? 1 : 0),
                  lastSeen: now,
                },
              },
            },
          },
        };
      });
    },
    [setState],
  );

  const recordCourseAssessment = useCallback(
    (courseId: string, result: CourseAssessmentResult) => {
      setState((s) => {
        const progress = ensureProgress(s, courseId);
        const attempts = progress.assessments[result.assessmentId] ?? [];
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: {
              ...progress,
              lastStudiedAt: Date.now(),
              assessments: {
                ...progress.assessments,
                [result.assessmentId]: [result, ...attempts].slice(0, 20),
              },
            },
          },
        };
      });
    },
    [setState],
  );

  const recordCourseQuestionStats = useCallback(
    (courseId: string, questionId: string, correct: boolean) => {
      setState((s) => {
        const progress = ensureProgress(s, courseId);
        const now = Date.now();
        const stats = progress.questionStats[questionId] ?? {
          attempts: 0,
          correct: 0,
          lastSeen: now,
        };
        return {
          ...s,
          courseProgress: {
            ...s.courseProgress,
            [courseId]: {
              ...progress,
              lastStudiedAt: now,
              questionStats: {
                ...progress.questionStats,
                [questionId]: {
                  attempts: stats.attempts + 1,
                  correct: stats.correct + (correct ? 1 : 0),
                  lastSeen: now,
                },
              },
            },
          },
        };
      });
    },
    [setState],
  );

  const recordSession = useCallback(
    (input: RecordSessionInput) => {
      // XP-only award (module/lesson completion): grant the XP and stop.
      // Recording a session here would fabricate study that never
      // happened — a perfect session for a module, a 0% empty session
      // for a lesson — inflating totals, best accuracy and streaks
      // (report item #15). Achievements still flush so XP milestones
      // earned by the award can unlock.
      if (input.xpOnly) {
        setState((s) => ({
          ...s,
          progress: flushAchievements(
            {
              ...s.progress,
              xp: s.progress.xp + input.xpEarned,
              lifetimeXp: s.progress.lifetimeXp + input.xpEarned,
            },
            s.decks,
          ),
        }));
        return;
      }
      // The summary is built here (not inside the updater) so the same
      // object is both stored and handed to the social sync below — one
      // hook for every session the app records (quiz, study, review,
      // Arena, lessons, course/module quizzes). The sync is fire-and-
      // forget and no-ops entirely when social is unconfigured, so
      // offline solo study is unaffected. See src/lib/social-sync.ts.
      const now = Date.now();
      // Phase 11: session percentage is a score over everything asked,
      // skips included (blanks), matching the quiz result percentage.
      const accuracy = quizScorePercentage(input.correct, input.answered + input.skipped);
      // A session that answered nothing (all skipped, duel bonus) is not
      // study: it must not extend the streak, mark today studied, earn
      // night-owl/early-bird, or count as a completed quiz.
      const studied = input.answered > 0;
      const summary: SessionSummary = {
        id: createId(),
        date: now,
        mode: input.mode,
        deckTitles: input.deckTitles,
        answered: input.answered,
        correct: input.correct,
        skipped: input.skipped,
        durationMs: input.durationMs,
        xpEarned: input.xpEarned,
        percentage: accuracy,
        isDuelWinBonus: input.isDuelWinBonus,
        isLiveRoom: input.isLiveRoom,
      };
      // Post-session values for the social sync below, computed from
      // the state at call time (Items 66 + 68). The setState updater
      // recomputes the same from `s` for the stored state.
      const syncWeekStart = weekStartKey(new Date(now));
      const syncHistory = [summary, ...stateRef.current.history].slice(0, HISTORY_LIMIT);
      const syncPrevAccumulator = stateRef.current.leagueXpByWeek ?? {};
      // Legacy duel-bonus / live-room summaries never enter the league
      // accumulator or studyDays (local-only / no-XP rules); seeding a
      // new week from history already excludes them.
      const excludedFromSocial = input.isDuelWinBonus === true || input.isLiveRoom === true;
      const nextAccumulatorForSync =
        typeof syncPrevAccumulator[syncWeekStart] === "number"
          ? excludedFromSocial
            ? syncPrevAccumulator
            : addLeagueWeekXp(syncPrevAccumulator, syncWeekStart, summary.xpEarned)
          : {
              ...syncPrevAccumulator,
              [syncWeekStart]: backfillLeagueXpWeek(syncHistory, syncWeekStart),
            };
      const syncToday = dayKey();
      const nextStudyDaysForSync =
        studied && input.isLiveRoom !== true
          ? {
              ...stateRef.current.progress.studyDays,
              [syncToday]: (stateRef.current.progress.studyDays[syncToday] ?? 0) + input.answered,
            }
          : stateRef.current.progress.studyDays;
      // Item 79: streak / level before and after, for the feed's
      // milestone and level-up events. The streak formula mirrors the
      // updater below exactly (same day -> same streak; yesterday ->
      // +1; otherwise a fresh streak of 1).
      const beforeProgress = stateRef.current.progress;
      const todayKey = dayKey();
      const yesterdayKey = dayKey(Date.now() - DAY_MS);
      const streakAfter = !studied
        ? currentStreak(beforeProgress)
        : beforeProgress.lastStudyDay === todayKey
          ? beforeProgress.streak
          : beforeProgress.lastStudyDay === yesterdayKey
            ? beforeProgress.streak + 1
            : 1;
      const levelBefore = levelFromXp(beforeProgress.xp).level;
      const levelAfter = levelFromXp(beforeProgress.xp + input.xpEarned).level;
      setState((s) => {
        const today = dayKey();
        const p = s.progress;
        const yesterday = dayKey(Date.now() - DAY_MS);
        const streak = !studied
          ? p.streak
          : p.lastStudyDay === today
            ? p.streak
            : p.lastStudyDay === yesterday
              ? p.streak + 1
              : 1;
        const hour = new Date().getHours();
        const conceptStats = { ...p.conceptStats };
        for (const [k, v] of Object.entries(input.conceptStats)) {
          const prev = conceptStats[k] ?? { correct: 0, total: 0 };
          conceptStats[k] = { correct: prev.correct + v.correct, total: prev.total + v.total };
        }

        let progress: Progress = {
          ...p,
          xp: p.xp + input.xpEarned,
          lifetimeXp: p.lifetimeXp + input.xpEarned,
          totalAnswered: p.totalAnswered + input.answered,
          totalCorrect: p.totalCorrect + input.correct,
          // `answered` already excludes skipped cards, so incorrect is simply the remainder.
          totalIncorrect: p.totalIncorrect + (input.answered - input.correct),
          totalSkipped: p.totalSkipped + input.skipped,
          studyTimeMs: p.studyTimeMs + input.durationMs,
          streak,
          longestStreak: Math.max(p.longestStreak, streak),
          lastStudyDay: studied ? today : p.lastStudyDay,
          studyDays:
            studied && input.isLiveRoom !== true
              ? {
                  ...p.studyDays,
                  [today]: (p.studyDays[today] ?? 0) + input.answered,
                }
              : p.studyDays,
          nightOwl: p.nightOwl || (studied && hour < 4),
          earlyBird: p.earlyBird || (studied && hour >= 4 && hour < 7),
          quizzesCompleted: p.quizzesCompleted + (input.mode === "quiz" && studied ? 1 : 0),
          perfectQuizzes:
            p.perfectQuizzes +
            (input.mode === "quiz" &&
            input.answered > 0 &&
            input.correct === input.answered + input.skipped
              ? 1
              : 0),
          bestAccuracy: Math.max(p.bestAccuracy, accuracy),
          bestCombo: Math.max(p.bestCombo, input.bestCombo),
          conceptStats,
        };

        const decks = s.decks.map((d) => {
          const mastered = input.masteredIds[d.id];
          if (!mastered && !input.deckIds.includes(d.id)) return d;
          return {
            ...d,
            lastStudiedAt: now,
            masteredIds: Array.from(new Set([...d.masteredIds, ...(mastered ?? [])])),
          };
        });

        progress = flushAchievements(progress, decks);

        // Item 66: keep the per-week league accumulator in step with
        // every session. A week seen for the first time is seeded once
        // from the history still held (backfill); later sessions add
        // their XP, so the league total never shrinks when history is
        // truncated at HISTORY_LIMIT.
        const newHistory = [summary, ...s.history].slice(0, HISTORY_LIMIT);
        const weekStart = weekStartKey(new Date(now));
        const prevAccumulator = s.leagueXpByWeek ?? {};
        const leagueXpByWeek =
          typeof prevAccumulator[weekStart] === "number"
            ? excludedFromSocial
              ? prevAccumulator
              : addLeagueWeekXp(prevAccumulator, weekStart, summary.xpEarned)
            : {
                ...prevAccumulator,
                [weekStart]: backfillLeagueXpWeek(newHistory, weekStart),
              };

        return {
          ...s,
          decks,
          progress,
          leagueXpByWeek,
          history: newHistory,
          results: input.result ? [input.result, ...s.results].slice(0, RESULTS_LIMIT) : s.results,
        };
      });
      void syncSocialAfterSession({
        summary,
        history: [summary, ...stateRef.current.history],
        resultId: input.result?.id ?? null,
        // Post-update values, computed from the pre-update state the
        // same way the updater does (stateRef is stale until the next
        // render — same reason `history` above is built by hand).
        // A racing second recordSession self-heals on its own sync.
        leagueXpByWeek: nextAccumulatorForSync,
        studyDays: nextStudyDaysForSync,
        streakBefore: currentStreak(beforeProgress),
        streakAfter,
        levelBefore,
        levelAfter,
      });
    },
    [flushAchievements, setState],
  );

  /**
   * Feature 125 — amend a stored quiz session by the exact delta between
   * the stored result and a corrected one (a retry-incorrect run). The
   * stored result is replaced; progress totals move by the delta only
   * (correct/incorrect, XP, concept correct counts, perfect-quiz flag);
   * the history summary is matched the same way the override handler
   * matches it (mode + duration + answered + deck titles); newly-correct
   * questions join `masteredIds`. A second recordSession call would
   * double-count the whole quiz, so this deliberately never creates one.
   */
  const amendQuizSession = useCallback(
    (resultId: string, corrected: QuizResult) => {
      setState((s) => {
        const stored = s.results.find((r) => r.id === resultId);
        if (!stored) return s;
        const correctDelta = corrected.score - stored.score;
        const xpDelta = corrected.xpEarned - stored.xpEarned;
        if (correctDelta === 0 && xpDelta === 0 && corrected.percentage === stored.percentage) {
          return {
            ...s,
            results: s.results.map((r) => (r.id === resultId ? corrected : r)),
          };
        }
        const conceptStats = { ...s.progress.conceptStats };
        const newlyCorrect = new Map<string, string[]>();
        corrected.answers.forEach((answer, i) => {
          const before = stored.answers[i];
          if (!before || before.correct === answer.correct) return;
          if (answer.concept) {
            const cs = conceptStats[answer.concept] ?? { correct: 0, total: 0 };
            conceptStats[answer.concept] = {
              correct: cs.correct + (answer.correct ? 1 : -1),
              total: cs.total,
            };
          }
          if (answer.correct && answer.deckId) {
            newlyCorrect.set(answer.deckId, [
              ...(newlyCorrect.get(answer.deckId) ?? []),
              answer.questionId,
            ]);
          }
        });
        const answered = stored.answers.filter((a) => !a.skipped).length;
        const historyIndex = s.history.findIndex(
          (h) =>
            h.mode === "quiz" &&
            h.durationMs === stored.durationMs &&
            h.answered === answered &&
            h.deckTitles.join(" · ") === stored.deckTitles.join(" · "),
        );
        const progress: Progress = {
          ...s.progress,
          xp: s.progress.xp + xpDelta,
          lifetimeXp: s.progress.lifetimeXp + xpDelta,
          totalCorrect: s.progress.totalCorrect + correctDelta,
          totalIncorrect: s.progress.totalIncorrect - correctDelta,
          perfectQuizzes:
            s.progress.perfectQuizzes +
            (corrected.percentage === 100 && stored.percentage < 100 ? 1 : 0),
          bestAccuracy: Math.max(s.progress.bestAccuracy, corrected.percentage),
          conceptStats,
        };
        const decks = s.decks.map((d) => {
          const mastered = newlyCorrect.get(d.id);
          if (!mastered) return d;
          return {
            ...d,
            masteredIds: Array.from(new Set([...d.masteredIds, ...mastered])),
          };
        });
        return {
          ...s,
          progress: flushAchievements(progress, decks),
          decks,
          history:
            historyIndex === -1
              ? s.history
              : s.history.map((h, i) =>
                  i === historyIndex
                    ? {
                        ...h,
                        correct: corrected.score,
                        xpEarned: corrected.xpEarned,
                        percentage: corrected.percentage,
                      }
                    : h,
                ),
          results: s.results.map((r) => (r.id === resultId ? corrected : r)),
        };
      });
    },
    [flushAchievements, setState],
  );

  const saveQuizSession = useCallback(
    (session: SavedQuizSession) => {
      setState((s) => ({
        ...s,
        savedQuizSessions: [
          session,
          ...s.savedQuizSessions.filter((saved) => saved.id !== session.id),
        ],
      }));
    },
    [setState],
  );

  const deleteSavedQuizSession = useCallback(
    (id: string) => {
      setState((s) => ({
        ...s,
        savedQuizSessions: s.savedQuizSessions.filter((session) => session.id !== id),
      }));
    },
    [setState],
  );

  // Inline actions stabilised (Wave D): previously recreated on every
  // state change inside the monolith context value, breaking memo and
  // effect deps in every consumer. Bodies are unchanged.
  const acknowledgeLoadFailure = useCallback(() => setLoadFailedFlag(false), [setLoadFailedFlag]);
  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      // Potato Mode is device-local: write the device key (the setState
      // guard then mirrors it into settings). A theme patch is an
      // explicit choice, so it writes both: the device key (display
      // on this device, signed-out included) and `settings.theme`
      // (the account value other devices fall back to). Hydration and
      // imports never write the device value back — only this does.
      if (typeof patch.potatoMode === "boolean") setDevicePotatoMode(patch.potatoMode);
      if (patch.theme && isThemeMode(patch.theme)) setDeviceThemeMode(patch.theme);
      setState((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
    },
    [setState],
  );
  const setWallpaper = useCallback(
    (dataUrl: string | null) => {
      setState((s) => ({ ...s, settings: { ...s.settings, wallpaper: dataUrl } }));
      void saveWallpaper(dataUrl);
    },
    [setState],
  );
  const setAvatar = useCallback(
    (dataUrl: string | null) => {
      setState((s) => ({ ...s, settings: { ...s.settings, avatarImage: dataUrl } }));
      void saveAvatar(dataUrl);
    },
    [setState],
  );
  const resetSettings = useCallback(() => {
    // The reset dialog promises appearance defaults, so the theme
    // really resets: the account value returns to the default AND
    // this device's override is cleared (re-marking the migration
    // so the next load does not re-adopt anything). Potato Mode is
    // this device's, not the account's — resetting account settings
    // does not clear it (same as developerMode).
    clearDeviceThemeMode();
    markDeviceThemeMigrated();
    setState((s) => ({
      ...s,
      settings: {
        ...DEFAULT_SETTINGS,
        developerMode: s.settings.developerMode,
        potatoMode: s.settings.potatoMode,
      },
    }));
    void saveWallpaper(null);
    void saveAvatar(null);
  }, [setState]);
  const saveTemplate = useCallback(
    (t: PromptTemplate) =>
      setState((s) => ({
        ...s,
        templates: [t, ...s.templates.filter((x) => x.id !== t.id)],
      })),
    [setState],
  );
  const deleteTemplate = useCallback(
    (id: string) => setState((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== id) })),
    [setState],
  );
  const completeOnboarding = useCallback(
    () => setState((s) => ({ ...s, onboardingComplete: true })),
    [setState],
  );
  const resetAll = useCallback(() => {
    // P1 data wave: restore points are full library copies. Clear
    // them synchronously, before the live library is wiped, or the
    // next cloud capture re-exports them and the erased library
    // resurrects in the cloud copy (and stays one tap from a local
    // restore). Module print pages follow asynchronously; the
    // Settings erase paths await the full clear before reporting
    // success.
    try {
      clearRestorePoints();
    } catch (err) {
      console.error("[Storage] Could not erase restore points:", err);
      toast.error("Restore points could not be erased from this device");
    }
    void clearCloudLocalContent().catch((err: unknown) => {
      console.error("[Storage] Could not clear saved content on erase:", err);
    });
    // The wipe confirmation says settings are deleted, so the
    // theme really goes: the account value returns to the default
    // (via DEFAULT_SETTINGS below) and this device's override is
    // cleared, re-marking the migration so the next load does not
    // re-adopt anything — the same treatment as Reset settings
    // (CodeRabbit, PR #78).
    clearDeviceThemeMode();
    markDeviceThemeMigrated();
    setState((s) => ({
      ...DEFAULT_STATE,
      onboardingComplete: true,
      // Potato Mode survives even a full library wipe: it describes
      // this device, not the library being erased.
      settings: {
        ...DEFAULT_SETTINGS,
        developerMode: s.settings.developerMode,
        potatoMode: s.settings.potatoMode,
      },
    }));
    void saveWallpaper(null);
    // The avatar lives in IndexedDB, not the state blob — clear it too,
    // or it resurrects on the next reload.
    void saveAvatar(null);
    // An explicit wipe is the user's confirmation: drop the quarantine
    // and let the autosave run again.
    setLoadFailedFlag(false);
    void storage.removeItem(STORAGE_CORRUPT_KEY);
    void storage.removeItem(STORAGE_CORRUPT_META_KEY);
  }, [setState, setLoadFailedFlag]);
  const exportState = useCallback(() => {
    // Device-local settings (Potato Mode) never leave this device,
    // not even in a backup file.
    const stripped = withoutDeviceLocalSettings(stateRef.current);
    return JSON.stringify(
      withPreservedExamQuestions({
        ...stripped,
        settings: { ...stripped.settings, avatarImage: null },
      }),
      null,
      2,
    );
  }, []);
  const importState = useCallback(
    (json: string, options?: { preserveLoadFailure?: boolean }) => {
      try {
        const parsed = JSON.parse(json) as Partial<AppState> | null;
        if (!parsed || typeof parsed !== "object") return false;
        const next = normalizeState(parsed);
        // An imported theme is the account/backup value, never a
        // device choice: it lands in settings.theme (the fallback a
        // never-chosen device displays) and the device key is left
        // exactly as it was. Seal the one-time adoption so a later
        // load of the saved blob cannot convert this imported value
        // into a device choice either.
        markDeviceThemeMigrated();
        setState((current) => ({
          ...next,
          settings: {
            ...next.settings,
            developerMode: current.settings.developerMode,
            // Potato Mode is device-local: an imported state — cloud
            // snapshot on sign-in/account switch, backup file, demo
            // sample profile — never sets it. This device's value (or
            // off, if never set here) stands, whatever the import
            // carried. The setState guard enforces the same rule; this
            // makes the intent explicit at the import boundary.
            potatoMode: getDevicePotatoMode() ?? false,
          },
        }));
        void saveWallpaper(next.settings.wallpaper ?? null);
        // The avatar lives in IndexedDB, not the state blob — sync it to
        // the imported value (or clear it when the backup has none), or
        // the old avatar resurrects on the next reload.
        void saveAvatar(next.settings.avatarImage ?? null);
        if (!options?.preserveLoadFailure) {
          // A successful import replaces the blob by the user's choice.
          setLoadFailedFlag(false);
          void storage.removeItem(STORAGE_CORRUPT_KEY);
          void storage.removeItem(STORAGE_CORRUPT_META_KEY);
        }
        // With preserveLoadFailure the autosave hold and the quarantined
        // recovery copy stay exactly as they were until the caller
        // finalises after its own setup succeeds.
        return true;
      } catch {
        return false;
      }
    },
    [setState, setLoadFailedFlag],
  );

  const actions = useMemo<KnowlyActionsCtx>(
    () => ({
      acknowledgeLoadFailure,
      reloadExternalState,
      keepLocalState,
      setState,
      updateSettings,
      setWallpaper,
      setAvatar,
      resetSettings,
      addDeck,
      addQuestions,
      updateDeck,
      deleteDeck,
      addCourse,
      updateCourse,
      deleteCourse,
      updateCourseProgress,
      addModule,
      updateModule,
      deleteModule,
      updateModuleProgress,
      recordModuleQuestion,
      updateLearningPath,
      markStageCompleted,
      markStageStarted,
      updateStageProgress,
      regenerateLearningPath,
      markCourseLesson,
      updateLessonReadFraction,
      recordCourseQuestion,
      recordCourseAssessment,
      recordCourseQuestionStats,
      reviewQuestion,
      restoreSrsCard,
      clearSrsLapse,
      amendReviewQuestion,
      spendXp,
      recordSession,
      amendQuizSession,
      saveQuizSession,
      deleteSavedQuizSession,
      saveTemplate,
      deleteTemplate,
      completeOnboarding,
      upsertSlot,
      deleteSlot,
      upsertLabel,
      deleteLabel,
      addPaper,
      updatePaper,
      deletePaper,
      addPaperSitting,
      addCheatSheet,
      updateCheatSheet,
      deleteCheatSheet,
      addExam,
      updateExam,
      deleteExam,
      recordExamAttempt,
      updateExamAttempt,
      resetAll,
      // Item 102: a backup file must not carry the avatar either — it
      // lives in IndexedDB, and a 2 MB data URL in every export is the
      // same waste as in the autosave. (Importing such a backup clears
      // the avatar via importState, exactly as a backup taken with no
      // avatar would; the avatar itself stays in this device's IndexedDB.)
      exportState,
      importState,
    }),
    [
      reloadExternalState,
      keepLocalState,
      setLoadFailedFlag,
      setState,
      acknowledgeLoadFailure,
      updateSettings,
      setWallpaper,
      setAvatar,
      resetSettings,
      saveTemplate,
      deleteTemplate,
      completeOnboarding,
      resetAll,
      exportState,
      importState,
      addDeck,
      addQuestions,
      updateDeck,
      deleteDeck,
      addCourse,
      updateCourse,
      deleteCourse,
      updateCourseProgress,
      addModule,
      updateModule,
      deleteModule,
      updateModuleProgress,
      recordModuleQuestion,
      updateLearningPath,
      markStageCompleted,
      markStageStarted,
      updateStageProgress,
      regenerateLearningPath,
      markCourseLesson,
      updateLessonReadFraction,
      recordCourseQuestion,
      recordCourseAssessment,
      recordCourseQuestionStats,
      reviewQuestion,
      restoreSrsCard,
      clearSrsLapse,
      amendReviewQuestion,
      spendXp,
      recordSession,
      amendQuizSession,
      saveQuizSession,
      deleteSavedQuizSession,
      upsertSlot,
      deleteSlot,
      upsertLabel,
      deleteLabel,
      addPaper,
      updatePaper,
      deletePaper,
      addPaperSitting,
      addCheatSheet,
      updateCheatSheet,
      deleteCheatSheet,
      addExam,
      updateExam,
      deleteExam,
      recordExamAttempt,
      updateExamAttempt,
    ],
  );

  const stateValue = useMemo<KnowlyStateCtx>(
    () => ({ state, hydrated, loadFailed, externalStateChange }),
    [state, hydrated, loadFailed, externalStateChange],
  );

  return (
    <KnowlySelectorContext.Provider value={selectorStore}>
      <KnowlyActionsContext.Provider value={actions}>
        <KnowlyStateContext.Provider value={stateValue}>
          {children}
          {hydrated && externalStateChange ? (
            <div
              role="alert"
              className="panel fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 p-5 shadow-float"
            >
              <p className="font-display font-semibold">This library changed in another tab</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Another tab saved a newer version of your library. Reload to switch to it — your
                unsaved edits in this tab will be lost — or keep your version, which saves it over
                the other tab&rsquo;s changes.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void reloadExternalState()}
                  className="press inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sheet transition-paper hover:-translate-y-px hover:bg-primary-hover hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0"
                >
                  Reload
                </button>
                <button
                  type="button"
                  disabled={loadFailed}
                  title={
                    loadFailed
                      ? "Your library failed to load, so there is no local version to keep"
                      : undefined
                  }
                  onClick={() => void keepLocalState()}
                  className="press inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-border bg-surface px-5 py-2 text-sm font-semibold text-foreground shadow-sheet transition-paper hover:-translate-y-px hover:bg-surface-2 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0 disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none"
                >
                  Keep mine
                </button>
              </div>
            </div>
          ) : null}
        </KnowlyStateContext.Provider>
      </KnowlyActionsContext.Provider>
    </KnowlySelectorContext.Provider>
  );
}

/**
 * Legacy combined hook: exact old shape, so existing call sites are
 * untouched. It subscribes to state, so it re-renders on every state
 * change — prefer useKnowlyActions / useKnowlySelector in new or
 * always-mounted code.
 */
export function useKnowly(): Ctx {
  const stateCtx = useContext(KnowlyStateContext);
  const actions = useContext(KnowlyActionsContext);
  if (!stateCtx || !actions) throw new Error("useKnowly must be used inside KnowlyProvider");
  return useMemo(() => ({ ...stateCtx, ...actions }), [stateCtx, actions]);
}

/** State + hydration flags only; re-renders on state change. */
export function useKnowlyState(): KnowlyStateCtx {
  const ctx = useContext(KnowlyStateContext);
  if (!ctx) throw new Error("useKnowlyState must be used inside KnowlyProvider");
  return ctx;
}

/**
 * Actions only. The actions object identity is stable across ordinary
 * state changes (it only changes if loadFailed/externalStateChange
 * flip, which two callbacks close over), so action-only consumers do
 * not re-render when the library changes.
 */
export function useKnowlyActions(): KnowlyActionsCtx {
  const ctx = useContext(KnowlyActionsContext);
  if (!ctx) throw new Error("useKnowlyActions must be used inside KnowlyProvider");
  return ctx;
}

/**
 * Subscribe to one slice of AppState. Re-renders only when the
 * selected value's identity changes (pass `shallowEqual` from
 * knowly-selector for flat-object selectors). The selector must be
 * pure; it is captured on first render, so select by slice, not by
 * changing props — or key the component when the slice changes.
 */
export function useKnowlySelector<S>(
  selector: (state: AppState) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): S {
  const store = useContext(KnowlySelectorContext);
  if (!store) throw new Error("useKnowlySelector must be used inside KnowlyProvider");
  const [select] = useState(() => createSelectionCache(selector, isEqual));
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.getSnapshot()),
    () => select(store.getSnapshot()),
  );
}
