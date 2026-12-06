import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  ACCENTS,
  AVATAR_EMOJIS,
  DEFAULT_PROGRESS,
  DEFAULT_QUIZ_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_STATE,
  STATE_VERSION,
  oceanDeckColor,
} from "@/lib/defaults";
import { DEFAULT_CUSTOM_THEME } from "@/lib/themes";
import { evaluateAchievements, levelFromXp, ACHIEVEMENTS } from "@/lib/gamification";
import {
  addLeagueWeekXp,
  backfillLeagueXpWeek,
  weekStartKey,
} from "@/lib/social/league-logic";
import { dayKey } from "@/lib/answers";
import { applyThemeToRoot, isThemeMode } from "@/lib/theme-dom";
import { loadWallpaper, saveWallpaper } from "@/lib/wallpaper-store";
import { loadAvatar, saveAvatar } from "@/lib/avatar-store";
import { normalizeSidebarGroups } from "@/lib/sidebar-preferences";
import { createId } from "@/lib/id";
import { isDocumentTheme } from "@/lib/document-themes";
import { syncSocialAfterSession } from "@/lib/social-sync";
import { clampSrsConfig, schedule, DAY_MS, type SrsCard, type SrsConfig, type SrsGrade } from "@/lib/srs";
import {
  applyLearningPathAnswer,
  buildLearningPath,
  isWellFormedLearningPath,
  markStageCompleted as markStageCompletedPath,
  markStageStarted as markStageStartedPath,
  mergeQuestionsIntoPath,
  parseLearningPath,
  rebuildLearningPath,
  type BuildLearningPathOptions,
} from "@/lib/learning-paths";
import * as storage from "@/lib/storage";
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
  CourseProgress,
  Deck,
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
import type { BinderLabel } from "@/lib/labels";
import type { PaperRecord } from "@/lib/papers";
import type { CheatSheet } from "@/lib/cheat-sheets";
import { normalizeCheatSheet } from "@/lib/cheat-sheets";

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
      types: withFallback(
        asStringArray(raw.types).filter((type): type is (typeof QUESTION_TYPES)[number] =>
          (QUESTION_TYPES as readonly string[]).includes(type),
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
    return { ...d, deckIds: [...d.deckIds], types: [...d.types], difficulties: [...d.difficulties] };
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
          const colorKeys = ["background", "surface", "surface2", "foreground", "primary", "accent"];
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
    dailyGoal: asFiniteNumber(raw.dailyGoal, d.dailyGoal),
    confirmBeforeExit: asBoolean(raw.confirmBeforeExit, d.confirmBeforeExit),
    documentTheme: isDocumentTheme(raw.documentTheme) ? raw.documentTheme : undefined,
    colorTheme: asString(raw.colorTheme, d.colorTheme),
    customTheme,
    customThemes,
    accent,
    wallpaper: typeof raw.wallpaper === "string" ? raw.wallpaper : null,
    wallpaperOpacity: asFiniteNumber(raw.wallpaperOpacity, d.wallpaperOpacity),
    wallpaperBlur: asFiniteNumber(raw.wallpaperBlur, d.wallpaperBlur),
    fontScale: asFiniteNumber(raw.fontScale, d.fontScale),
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
  };
}


/**
 * Repairs older persisted progress: earlier versions stored the night-owl and
 * early-bird achievements as `__nightowl` / `__earlybird` keys inside
 * `studyDays`, which polluted per-day statistics. Pull them out into booleans.
 * Idempotent — safe to run on any state. Defensive: a `null` / non-object
 * progress (or a `null` `unlockedAchievements` / `studyDays`) repairs to
 * defaults instead of throwing, so one bad field never wipes the library.
 */
function normalizeProgress(input: unknown): Progress {
  const safe = asRecord<unknown>(input);
  const rawDays = asRecord<number>(safe.studyDays);
  const days: Record<string, number> = {};
  for (const [key, value] of Object.entries(rawDays)) {
    if (!key.startsWith("__")) days[key] = value;
  }
  return {
    ...DEFAULT_PROGRESS,
    ...(safe as Partial<Progress>),
    studyDays: days,
    nightOwl: Boolean(safe.nightOwl) || Boolean(rawDays["__nightowl"]),
    earlyBird: Boolean(safe.earlyBird) || Boolean(rawDays["__earlybird"]),
    unlockedAchievements: asArray<string>(safe.unlockedAchievements),
    conceptStats: asRecord<{ correct: number; total: number }>(safe.conceptStats),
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
  if (deck.learningPath && isWellFormedLearningPath(deck.learningPath)) return deck;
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
  const keepIds = (list: unknown) =>
    asArray(list).filter((id): id is string => typeof id === "string" && ids.has(id));
  const keepKeys = <T,>(record: unknown) => {
    const kept: Record<string, T> = {};
    for (const [key, value] of Object.entries(asRecord<T>(record))) {
      if (ids.has(key)) kept[key] = value;
    }
    return kept;
  };
  return {
    ...deck,
    masteredIds: keepIds(deck.masteredIds),
    bookmarks: keepIds(deck.bookmarks),
    suspended: keepIds(deck.suspended),
    srs: keepKeys(deck.srs),
    notes: keepKeys<string>(deck.notes),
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
      tags: asArray(deck.tags),
      createdAt: typeof deck.createdAt === "number" ? deck.createdAt : Date.now(),
      favorite: Boolean(deck.favorite),
      questions: asArray(deck.questions),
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
 * Merges defaults, applies migrations, and repairs known field shapes.
 * Defensive by design: it must not throw on any JSON-shaped input — a bad
 * deck is repaired or dropped, an explicit `null` collection becomes `[]`,
 * and a `null` settings/progress repairs to defaults. Exported so snapshot
 * restore (and any other load path) runs the same normalization as import.
 */
export function normalizeState(parsed: Partial<AppState>): AppState {
  const state = migrate(parsed);
  const settings = normalizeSettings(state.settings);
  // Preset palettes are gone: whatever this save was last using — a dark
  // preset or a dark custom palette — it comes up on the built-in theme
  // now. The palette id is retired below.
  return {
    ...state,
    settings: {
      ...settings,
      colorTheme: "default",
    },
    decks: state.decks
      .map((deck) => normalizeDeck(deck))
      .filter((deck): deck is Deck => deck !== null),
    courses: asArray(state.courses),
    courseProgress: asRecord(state.courseProgress),
    modules: asArray(state.modules),
    moduleProgress: asRecord(state.moduleProgress),
    cheatSheets: asArray(state.cheatSheets)
      .map((raw) => normalizeCheatSheet(raw))
      .filter((sheet): sheet is CheatSheet => sheet !== null),
    timetable: asArray(state.timetable),
    labels: asArray(state.labels),
    papers: asArray(state.papers),
    readingHighlights: asArray(state.readingHighlights),
    savedQuizSessions: asArray<SavedQuizSession>(state.savedQuizSessions)
      .filter((session): session is SavedQuizSession => session != null)
      .map((session) => ({
        ...session,
        config: { ...DEFAULT_SETTINGS.defaultQuizConfig, ...(session?.config ?? {}) },
      })),
    // Explicit `null`s survive a plain `??` spread via `...state`, so repair
    // them here — later code assumes arrays (state.history.length, .map).
    history: asArray(state.history),
    leagueXpByWeek: asLeagueXpByWeek(state.leagueXpByWeek),
    results: asArray(state.results),
    templates: asArray(state.templates),
    journal: asArray(state.journal),
    progress: normalizeProgress(state.progress),
  };
}

export interface LoadPersistedResult {
  state: AppState;
  /**
   * True when the stored blob could not be parsed or normalized at all.
   * While this is true the autosave must stay paused (see `canAutosave`) so
   * it never overwrites the quarantined original.
   */
  loadFailed: boolean;
}

/**
 * Loads the persisted blob. On failure it returns an empty state *and*
 * quarantines the raw blob under `STORAGE_CORRUPT_KEY` — the caller must not
 * autosave over the original until the user confirms (see `loadFailed` in
 * the provider context).
 */
export async function loadPersistedState(): Promise<LoadPersistedResult> {
  if (typeof window === "undefined") return { state: DEFAULT_STATE, loadFailed: false };
  try {
    const raw = await storage.getItem(STORAGE_KEY);
    if (!raw) return { state: DEFAULT_STATE, loadFailed: false };
    return { state: normalizeState(JSON.parse(raw) as Partial<AppState>), loadFailed: false };
  } catch (err) {
    console.error("[Storage] Error loading persisted state:", err);
    try {
      const raw = await storage.getItem(STORAGE_KEY);
      if (raw) await storage.setItem(STORAGE_CORRUPT_KEY, raw);
    } catch (quarantineErr) {
      console.error("[Storage] Could not quarantine the corrupt state blob:", quarantineErr);
    }
    return { state: DEFAULT_STATE, loadFailed: true };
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
 * The exact shape the autosave writes to storage: the in-memory state with
 * the wallpaper stripped out (it lives in IndexedDB separately, and a large
 * image must never exhaust the state blob's quota). One definition, used by
 * the autosave, the hydration seed and the cross-tab reload, so the
 * no-op-save check always compares like with like.
 */
export function buildAutosaveSnapshot(state: AppState): AppState {
  return {
    ...state,
    settings: { ...state.settings, wallpaper: null },
  };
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
  /** grade one question's spaced-repetition card */
  reviewQuestion: (deckId: string, questionId: string, grade: SrsGrade) => void;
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
  /** spend banked XP (heart refills). Returns false when there isn't enough. */
  spendXp: (amount: number) => boolean;
  recordSession: (input: RecordSessionInput) => void;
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
  resetAll: () => void;
  exportState: () => string;
  importState: (json: string) => boolean;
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

// Keep one shared context even when this file hot-reloads, so the provider
// and the pages never end up holding two different copies.
const g = globalThis as unknown as { __knowlyCtx?: import("react").Context<Ctx | null> };
const KnowlyContext = (g.__knowlyCtx ??= createContext<Ctx | null>(null));

export function KnowlyProvider({ children }: { children: ReactNode }) {
  const [state, setInternal] = useState<AppState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [externalStateChange, setExternalStateChange] = useState<ExternalStateChange | null>(null);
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
  const persistSnapshot = useCallback((force: boolean): Promise<number | null> => {
    const run = saveChainRef.current.then(async () => {
      const snapshot = buildAutosaveSnapshot(stateRef.current);
      const json = JSON.stringify(snapshot);
      if (!force && json === lastSavedJsonRef.current) return null;
      const stamp = nextStamp(Date.now(), knownStampRef.current);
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
    });
    // A failure must not break the chain for the next save.
    saveChainRef.current = run.catch(() => {});
    return run;
  }, []);

  useEffect(() => {
    // Parse + swap the persisted blob as a transition so the first paint and
    // the first interactions stay responsive even with a large study history.
    let cancelled = false;
    void (async () => {
      try {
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
          setInternal(persisted.state);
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

        // Load avatar image from IndexedDB
        const avatar = await loadAvatar();
        if (!cancelled && avatar) {
          setInternal((s) => ({ ...s, settings: { ...s.settings, avatarImage: avatar } }));
        }

        if (persisted.loadFailed && !cancelled) {
          toast.error("Couldn't load your saved library", {
            id: "storage-load-failed",
            description:
              "Your saved data couldn't be read, so Knowly started empty. A copy was preserved — restore a backup from Snapshots to recover it.",
          });
        }

        if (!cancelled) {
          // A save from another tab may have arrived while we were loading:
          // if the blob we just read already includes it, there is nothing
          // to warn about.
          setExternalStateChange((prev) =>
            prev && prev.stamp <= knownStampRef.current ? null : prev,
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
  }, []);

  const setState = useCallback((updater: (s: AppState) => AppState) => {
    setInternal((prev) => updater(prev));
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
    // Listen for other tabs' saves for the whole life of the tab. The
    // listener only records the event; the banner (and the choice it
    // forces) lives in state below. Registering before hydration is safe:
    // hydration clears any banner whose stamp the loaded blob already
    // includes, and later broadcasts compare against the seeded stamp.
    if (typeof window === "undefined") return;
    initStateTabSync();
    const unsubscribe = subscribeToStateSync((message: StateSyncMessage) => {
      if (message.type !== "state-saved") return;
      setExternalStateChange((prev) =>
        nextExternalChange(prev, message.stamp, knownStampRef.current),
      );
    });
    return unsubscribe;
  }, []);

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
        setInternal(persisted.state);
      });
      setExternalStateChange(null);
    } catch (err) {
      console.error("[Storage] Error reloading state from another tab:", err);
      toast.error("Couldn't load the library from the other tab", {
        id: "tab-sync-reload-failed",
        description:
          "The saved data couldn't be read. Try reloading the page, or keep working here.",
      });
    }
  }, [externalStateChange, setLoadFailedFlag]);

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
      setExternalStateChange(null);
    } catch (err) {
      console.error("[Storage] Error saving state (keep mine):", err);
      toast.error("Couldn't save your work — storage unavailable", {
        id: "storage-full",
        description: "Check your browser's storage quota or try exporting a backup.",
      });
    }
  }, [loadFailed, persistSnapshot]);

  useEffect(() => {
    if (!hydrated) return;
    applyThemeToRoot(state.settings);
  }, [state.settings, hydrated]);

  // "system" follows the OS live: if the OS flips dark/light while the
  // setting is "system", re-apply without waiting for a reload or a
  // settings change. Only subscribed while the setting is "system".
  useEffect(() => {
    if (!hydrated || state.settings.theme !== "system") return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemeToRoot(state.settings);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [state.settings, hydrated]);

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
            ? { ...d, learningPath: markStageCompletedPath(d.learningPath, stageId) }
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
            ? { ...d, learningPath: markStageStartedPath(d.learningPath, stageId) }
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
      const accuracy = input.answered ? (input.correct / input.answered) * 100 : 0;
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
        percentage: Math.round(accuracy),
        isDuelWinBonus: input.isDuelWinBonus,
        isLiveRoom: input.isLiveRoom,
      };
      // Post-session values for the social sync below, computed from
      // the state at call time (Items 66 + 68). The setState updater
      // recomputes the same from `s` for the stored state.
      const syncWeekStart = weekStartKey(new Date(now));
      const syncHistory = [summary, ...stateRef.current.history].slice(0, HISTORY_LIMIT);
      const syncPrevAccumulator = stateRef.current.leagueXpByWeek ?? {};
      const nextAccumulatorForSync =
        typeof syncPrevAccumulator[syncWeekStart] === "number"
          ? addLeagueWeekXp(syncPrevAccumulator, syncWeekStart, summary.xpEarned)
          : {
              ...syncPrevAccumulator,
              [syncWeekStart]: backfillLeagueXpWeek(syncHistory, syncWeekStart),
            };
      const syncToday = dayKey();
      const nextStudyDaysForSync = {
        ...stateRef.current.progress.studyDays,
        [syncToday]: (stateRef.current.progress.studyDays[syncToday] ?? 0) + input.answered,
      };
      // Item 79: streak / level before and after, for the feed's
      // milestone and level-up events. The streak formula mirrors the
      // updater below exactly (same day -> same streak; yesterday ->
      // +1; otherwise a fresh streak of 1).
      const beforeProgress = stateRef.current.progress;
      const todayKey = dayKey();
      const yesterdayKey = dayKey(Date.now() - DAY_MS);
      const streakAfter =
        beforeProgress.lastStudyDay === todayKey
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
        const streak =
          p.lastStudyDay === today ? p.streak : p.lastStudyDay === yesterday ? p.streak + 1 : 1;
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
          lastStudyDay: today,
          studyDays: {
            ...p.studyDays,
            [today]: (p.studyDays[today] ?? 0) + input.answered,
          },
          nightOwl: p.nightOwl || hour < 4,
          earlyBird: p.earlyBird || (hour >= 4 && hour < 7),
          quizzesCompleted: p.quizzesCompleted + (input.mode === "quiz" ? 1 : 0),
          perfectQuizzes:
            p.perfectQuizzes +
            (input.mode === "quiz" && input.answered > 0 && input.correct === input.answered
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
            ? addLeagueWeekXp(prevAccumulator, weekStart, summary.xpEarned)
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
        streakBefore: beforeProgress.streak,
        streakAfter,
        levelBefore,
        levelAfter,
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

  const value = useMemo<Ctx>(
    () => ({
      state,
      hydrated,
      loadFailed,
      acknowledgeLoadFailure: () => setLoadFailedFlag(false),
      externalStateChange,
      reloadExternalState,
      keepLocalState,
      setState,
      updateSettings: (patch) => setState((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
      setWallpaper: (dataUrl) => {
        setState((s) => ({ ...s, settings: { ...s.settings, wallpaper: dataUrl } }));
        void saveWallpaper(dataUrl);
      },
      setAvatar: (dataUrl) => {
        setState((s) => ({ ...s, settings: { ...s.settings, avatarImage: dataUrl } }));
        void saveAvatar(dataUrl);
      },
      resetSettings: () => {
        setState((s) => ({
          ...s,
          settings: { ...DEFAULT_SETTINGS, developerMode: s.settings.developerMode },
        }));
        void saveWallpaper(null);
        void saveAvatar(null);
      },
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
      reviewQuestion,
      restoreSrsCard,
      clearSrsLapse,
      spendXp,
      recordSession,
      saveQuizSession,
      deleteSavedQuizSession,
      saveTemplate: (t) =>
        setState((s) => ({
          ...s,
          templates: [t, ...s.templates.filter((x) => x.id !== t.id)],
        })),
      deleteTemplate: (id) =>
        setState((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== id) })),
      completeOnboarding: () => setState((s) => ({ ...s, onboardingComplete: true })),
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
      resetAll: () => {
        setState((s) => ({
          ...DEFAULT_STATE,
          onboardingComplete: true,
          settings: { ...DEFAULT_SETTINGS, developerMode: s.settings.developerMode },
        }));
        void saveWallpaper(null);
        // The avatar lives in IndexedDB, not the state blob — clear it too,
        // or it resurrects on the next reload.
        void saveAvatar(null);
        // An explicit wipe is the user's confirmation: drop the quarantine
        // and let the autosave run again.
        setLoadFailedFlag(false);
        void storage.removeItem(STORAGE_CORRUPT_KEY);
      },
      exportState: () => JSON.stringify(state, null, 2),
      importState: (json) => {
        try {
          const parsed = JSON.parse(json) as Partial<AppState> | null;
          if (!parsed || typeof parsed !== "object") return false;
          const next = normalizeState(parsed);
          setState((current) => ({
            ...next,
            settings: {
              ...next.settings,
              developerMode: current.settings.developerMode,
            },
          }));
          void saveWallpaper(next.settings.wallpaper ?? null);
          // The avatar lives in IndexedDB, not the state blob — sync it to
          // the imported value (or clear it when the backup has none), or
          // the old avatar resurrects on the next reload.
          void saveAvatar(next.settings.avatarImage ?? null);
          // A successful import replaces the blob by the user's choice.
          setLoadFailedFlag(false);
          void storage.removeItem(STORAGE_CORRUPT_KEY);
          return true;
        } catch {
          return false;
        }
      },
    }),
    [
      state,
      hydrated,
      loadFailed,
      externalStateChange,
      reloadExternalState,
      keepLocalState,
      setLoadFailedFlag,
      setState,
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
      reviewQuestion,
      restoreSrsCard,
      clearSrsLapse,
      spendXp,
      recordSession,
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
    ],
  );

  return (
    <KnowlyContext.Provider value={value}>
      {children}
      {hydrated && externalStateChange ? (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border-2 border-border bg-surface p-4 shadow-[4px_4px_0_0_var(--shadow-ink)]"
        >
          <p className="font-bold">This library changed in another tab</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Another tab saved a newer version of your library. Reload to switch to it — your unsaved
            edits in this tab will be lost — or keep your version, which saves it over the other
            tab&rsquo;s changes.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void reloadExternalState()}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border-2 border-border bg-primary px-3 py-1.5 text-sm font-bold text-primary-foreground shadow-[2px_2px_0_0_var(--shadow-ink)] transition-all hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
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
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border-2 border-border bg-surface px-3 py-1.5 text-sm font-bold text-foreground shadow-[2px_2px_0_0_var(--shadow-ink)] transition-all hover:bg-block-lemon hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-x-[1px] active:translate-y-[1px] active:shadow-none disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none"
            >
              Keep mine
            </button>
          </div>
        </div>
      ) : null}
    </KnowlyContext.Provider>
  );
}

export function useKnowly() {
  const ctx = useContext(KnowlyContext);
  if (!ctx) throw new Error("useKnowly must be used inside KnowlyProvider");
  return ctx;
}
