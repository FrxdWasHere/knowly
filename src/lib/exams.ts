import { createId } from "./id";
import { isSafeColor } from "./safe-url";
import { shuffleArray } from "./answers";
import { isCardActive } from "./srs";
import type { Course, Deck, Module, Question, QuestionType } from "./types";
import { EXAM_THEMES, type ExamTheme } from "./exam-print";
import { questionSchema, validateQuestionList } from "./schema";

/**
 * Proper Exams: a first-class content type (21 Dec 2026). An exam is a
 * simulated paper — header, instructions, sections, numbered items — taken
 * interactively on screen and printable on light paper in every doc theme.
 *
 * Storage: `AppState.exams` + `AppState.examAttempts`, the same local-first
 * blob as decks/courses/modules/cheat sheets, so backup, sync and restore
 * carry exams automatically and old saves simply get `[]`.
 *
 * Questions are ordinary Knowly Questions (plus `points`), so every question
 * type — including the exam-grade types Fred approves — works here and
 * across the app from one shape. No exam-only orphan types.
 */

export interface ExamSection {
  id: string;
  title: string;
  instructions?: string;
  /** shared passage/source/scenario printed above the section's items */
  stimulus?: string;
  questions: Question[];
}

export interface ExamSource {
  kind: "deck" | "course" | "module" | "forge" | "manual";
  id?: string;
  title?: string;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  description?: string;
  color: string;
  tags: string[];
  instructions: string;
  /** minutes allowed; undefined = untimed */
  timeLimitMinutes?: number;
  /** percent needed to pass */
  passingScore: number;
  /** doc theme the paper wears on screen and in print (all EXAM_THEMES) */
  theme?: ExamTheme;
  sections: ExamSection[];
  source?: ExamSource;
  favorite?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ExamAttemptItem {
  questionId: string;
  given: string;
  /** points earned (may be fractional for partial credit / self-mark) */
  earned: number;
  /** points available */
  possible: number;
  correct: boolean;
  /** true when the learner marked it against a rubric themselves */
  selfMarked?: boolean;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  /**
   * Fingerprint of the grading-relevant paper this attempt was marked
   * against (see examPaperFingerprint). Absent on attempts recorded
   * before PR #94 round 5 — those cannot be distinguished by paper
   * revision and keep counting toward best score, as they always did.
   */
  paperFingerprint?: string;
  startedAt: number;
  submittedAt: number;
  durationMs: number;
  items: ExamAttemptItem[];
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
}

export const EXAM_COLORS = ["#c1282e", "#8a4ada", "#1d4e89", "#35735b", "#b45309", "#1b1610"];

/**
 * Exam size caps, enforced where exams enter the app — creation from a
 * deck/course/module and JSON import — never by truncating a saved exam
 * on load. Creation, import and persistence must agree on what fits.
 */
export const MAX_EXAM_QUESTIONS = 2000;
export const MAX_EXAM_SECTIONS = 50;

export function examQuestions(exam: Exam): Question[] {
  return exam.sections.flatMap((s) => s.questions);
}

export function examTotalPoints(exam: Exam): number {
  return examQuestions(exam).reduce((sum, q) => sum + (q.points ?? 1), 0);
}

export function examStats(exam: Exam) {
  return {
    sections: exam.sections.length,
    questions: examQuestions(exam).length,
    points: examTotalPoints(exam),
  };
}

/**
 * Grading-relevant paper fingerprint (CodeRabbit PR #94, round 5).
 *
 * An attempt was bound only to an exam ID, so a different paper under
 * the same ID — Keep both mixing a remote attempt into this device's
 * definition, or a restore swapping the paper under an open review —
 * silently inherited marks earned against other questions/totals.
 * Attempts now carry this fingerprint of exactly what grading reads:
 * the passing score, each section's stimulus, and each question's
 * prompt/answer/options/points and exam-grade payloads. Cosmetic and
 * study-only fields (title, theme, concept, difficulty, hint, tags,
 * tutor notes) are excluded, so retitling or annotating a paper
 * never orphans its attempts; changing what was asked, what counts
 * as correct, or what it is worth does. `explanation` is excluded
 * except for `odd-one-out`, where it is the model justification
 * grading compares against (PR #95) — there it is a grading input.
 *
 * Accepts a raw snapshot exam as well as a normalised one (Keep both
 * merges raw cloud copies): each question is canonicalised through
 * the same schema + defaults `normalizeExam` applies (answer
 * conversion, omitted answer/points, generated part ids, malformed
 * questions dropped), so a raw copy and its normalised form
 * fingerprint identically and extra keys cannot change the result.
 * The one deliberate divergence: a question with no id fingerprints
 * as id-less rather than with the random id normalisation would
 * mint, so raw-vs-raw comparisons stay stable.
 */
const PAPER_QUESTION_FIELDS = [
  "id",
  "type",
  "question",
  "answer",
  "options",
  "correctOptions",
  "items",
  "pairs",
  "blanks",
  "wordBank",
  "stimulus",
  "stimulusTable",
  "stimulusChart",
  "numeric",
  "rubric",
  "parts",
  "points",
  "assertion",
  "reason",
  "diagram",
  "grid",
  "checklist",
  "tier2",
] as const;

/**
 * Whether a value is a paper fingerprint this build could have
 * minted (two cyrb53 hashes, 32 hex chars). Stamps arriving in raw
 * snapshots/backups are only trusted in this shape, so a crafted or
 * corrupt blob cannot park an unbounded string on an attempt and
 * have it duplicated into the preserved field on every save.
 */
export function isExamPaperFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

/**
 * Fingerprints memoised by exam object identity: canonicalising a
 * cap-size paper (2,000 questions through the schema) costs tens of
 * milliseconds, and callers re-fingerprint the same objects — the
 * library best-score memo over every exam, sync merge over every
 * shared attempt's targets. Exam objects are immutable state (edits
 * mint new objects), so identity is a sound key; a WeakMap lets
 * replaced papers be collected with their entries.
 */
const fingerprintCache = new WeakMap<object, string>();

export function examPaperFingerprint(
  exam: { passingScore?: unknown; sections?: unknown } & { questions?: unknown },
): string {
  const cached = fingerprintCache.get(exam);
  if (cached !== undefined) return cached;
  const fingerprint = computeExamPaperFingerprint(exam);
  fingerprintCache.set(exam, fingerprint);
  return fingerprint;
}

function computeExamPaperFingerprint(
  exam: { passingScore?: unknown; sections?: unknown } & { questions?: unknown },
): string {
  // Canonicalise the defaults normalizeExam fills, so a raw snapshot
  // copy and its normalised form fingerprint identically: passingScore
  // defaults/clamps, empty stimulus reads as absent, and each question
  // goes through the shared schema (answer conversion, unknown keys
  // stripped, malformed questions dropped exactly as normalisation
  // drops them) plus normalizeQuestion's answer/points/part-id
  // defaults. Nested payload key order (numeric, rubric, grid…) must
  // not matter either.
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, entry]) => [key, stable(entry)]),
      );
    }
    return value ?? null;
  };
  const canonicalQuestion = (questionValue: unknown): unknown[] | null => {
    const parsed = questionSchema.safeParse(questionValue);
    if (!parsed.success) return null;
    const q = parsed.data;
    const canonical: Record<string, unknown> = {
      ...q,
      id: q.id ? q.id : null,
      answer: q.answer ?? "",
      points: q.points ?? 1,
      parts: q.parts?.map((part, pi) => ({
        ...part,
        id: part.id ?? `${q.id || "q"}-part-${pi + 1}`,
      })),
    };
    const tuple = PAPER_QUESTION_FIELDS.map((field) => stable(canonical[field] ?? null));
    // Odd-one-out's model justification is a grading input; append it
    // only for that type so every other paper keeps the fingerprint
    // value it had before this field was included (PR #95 hire).
    if (q.type === "odd-one-out") tuple.push(stable(q.explanation ?? null));
    return tuple;
  };
  const rawSections = Array.isArray(exam.sections) ? exam.sections : [];
  let sections = rawSections
    .filter(
      (sectionValue): sectionValue is Record<string, unknown> =>
        !!sectionValue && typeof sectionValue === "object" && !Array.isArray(sectionValue),
    )
    .map((section) => ({
      stimulus: typeof section.stimulus === "string" && section.stimulus ? section.stimulus : null,
      questions: (Array.isArray(section.questions) ? section.questions : [])
        .map(canonicalQuestion)
        .filter((question) => question !== null),
    }));
  // Flat question list (Prompt Forge shorthand), as normalizeExam reads it.
  if (!sections.length && Array.isArray(exam.questions)) {
    const questions = exam.questions.map(canonicalQuestion).filter((question) => question !== null);
    if (questions.length) sections = [{ stimulus: null, questions }];
  }
  const canonical = JSON.stringify([
    typeof exam.passingScore === "number" && Number.isFinite(exam.passingScore)
      ? Math.min(100, Math.max(0, exam.passingScore))
      : 60,
    sections.map((section) => [section.stimulus, section.questions]),
  ]);
  // Two independent cyrb53 hashes: a fingerprint only needs to tell
  // paper revisions apart, and storing the canonical paper itself on
  // every attempt would duplicate up to 2,000 questions per sitting.
  const hash = (seed: number): string => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < canonical.length; i++) {
      const ch = canonical.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  return `${hash(0)}${hash(0x9e3779b9)}`;
}

/**
 * Whether an attempt counts toward this paper's best score: stamped
 * attempts only when they were marked against this exact revision;
 * unstamped (pre-round-5) attempts keep counting, since nothing can
 * prove which revision they sat.
 */
export function examAttemptCountsForPaper(
  attempt: ExamAttempt,
  exam: Exam,
  fingerprint: string = examPaperFingerprint(exam),
): boolean {
  return attempt.paperFingerprint === undefined || attempt.paperFingerprint === fingerprint;
}

export function createExam(partial: Partial<Exam> = {}): Exam {
  const now = Date.now();
  return {
    id: createId("exam"),
    title: "Untitled exam",
    subject: "General",
    color: EXAM_COLORS[0],
    tags: [],
    instructions:
      "Answer every question. Write clearly. The total marks for each question are shown beside it.",
    passingScore: 60,
    theme: "classic",
    sections: [{ id: createId("exs"), title: "Section A", questions: [] }],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/* ------------------------------------------------------------------ */
/* Normalise / validate (import + persisted-blob repair)               */
/* ------------------------------------------------------------------ */

const asText = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Repair one persisted/imported question through the shared question schema:
 * type allowlist, field allowlist (unknown keys stripped, never smuggled into
 * synced state), and the same size caps as deck import. Anything malformed
 * (e.g. stimulusTable.columns as a string) is dropped, never cast through to
 * a renderer that would crash on it.
 */
function normalizeQuestion(raw: unknown): Question | null {
  const parsed = questionSchema.safeParse(raw);
  if (!parsed.success) return null;
  const q = parsed.data;
  return {
    ...q,
    id: q.id || createId("q"),
    answer: q.answer ?? "",
    points: q.points ?? 1,
    parts: q.parts?.map((part, pi) => ({
      ...part,
      id: part.id ?? `${q.id ?? "q"}-part-${pi + 1}`,
    })),
  } as Question;
}

/**
 * Split candidate questions by the persisted-paper rules — the exact
 * `normalizeQuestion` repair `normalizeExam` applies on reload/restore.
 * A restored deck can hold questions the deck reader accepted but the
 * exam schema rejects (e.g. a prompt over the 20,000-char cap); copying
 * those into a paper meant the paper silently lost them on reload,
 * under the same exam ID, after it may already have been sat
 * (CodeRabbit PR #94 round 2, A1). Builders therefore keep only the
 * normalised form, so the paper sat is byte-for-byte the paper that
 * reloads, and callers can tell the learner what was left out.
 */
export function partitionPersistableExamQuestions(questions: readonly Question[]): {
  usable: Question[];
  excluded: Question[];
} {
  const usable: Question[] = [];
  const excluded: Question[] = [];
  for (const question of questions) {
    const normalized = normalizeQuestion(question);
    if (normalized) usable.push(normalized);
    else excluded.push(question);
  }
  return { usable, excluded };
}

function normalizeSection(raw: unknown, index: number): ExamSection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Partial<ExamSection>;
  // No truncation here: a saved exam must reload whole. Size caps live at
  // creation/import (MAX_EXAM_QUESTIONS), so anything persisted fits.
  const questions = Array.isArray(s.questions)
    ? s.questions.map(normalizeQuestion).filter((q): q is Question => q !== null)
    : [];
  return {
    id: typeof s.id === "string" && s.id ? s.id : createId("exs"),
    title: asText(s.title).trim() || `Section ${String.fromCharCode(65 + index)}`,
    instructions: asText(s.instructions) || undefined,
    stimulus: asText(s.stimulus) || undefined,
    questions,
  };
}

/** Repairs one exam from a persisted/imported blob; never throws. */
export function normalizeExam(raw: unknown): Exam | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const e = raw as Partial<Exam> & { questions?: unknown };
    const now = Date.now();
    let sections = Array.isArray(e.sections)
      ? e.sections.map(normalizeSection).filter((s): s is ExamSection => s !== null)
      : [];
    // Flat question list (Prompt Forge shorthand) becomes one section.
    if (!sections.length && Array.isArray(e.questions)) {
      const questions = e.questions.map(normalizeQuestion).filter((q): q is Question => q !== null);
      if (questions.length) sections = [{ id: createId("exs"), title: "Section A", questions }];
    }
    return {
      id: typeof e.id === "string" && e.id ? e.id : createId("exam"),
      title: (asText(e.title).trim() || "Untitled exam").slice(0, 500),
      subject: (asText(e.subject).trim() || "General").slice(0, 200),
      description: asText(e.description).slice(0, 10000) || undefined,
      color: isSafeColor(e.color) ? (e.color as string) : EXAM_COLORS[0],
      tags: Array.isArray(e.tags)
        ? e.tags.filter((t): t is string => typeof t === "string").slice(0, 100)
        : [],
      instructions: asText(e.instructions).slice(0, 20000),
      timeLimitMinutes:
        typeof e.timeLimitMinutes === "number" &&
        Number.isFinite(e.timeLimitMinutes) &&
        e.timeLimitMinutes > 0
          ? Math.min(e.timeLimitMinutes, 100000)
          : undefined,
      passingScore:
        typeof e.passingScore === "number" && Number.isFinite(e.passingScore)
          ? Math.min(100, Math.max(0, e.passingScore))
          : 60,
      // Allowlist: an unknown theme string would crash documentThemeStyle.
      theme: EXAM_THEMES.some((t) => t.id === e.theme) ? (e.theme as ExamTheme) : "classic",
      sections,
      source: e.source && typeof e.source === "object" ? (e.source as ExamSource) : undefined,
      favorite: e.favorite === true,
      archived: e.archived === true,
      createdAt: typeof e.createdAt === "number" ? e.createdAt : now,
      updatedAt: typeof e.updatedAt === "number" ? e.updatedAt : now,
    };
  } catch {
    return null;
  }
}

export function normalizeExamAttempt(raw: unknown): ExamAttempt | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Partial<ExamAttempt>;
  if (typeof a.examId !== "string" || !Array.isArray(a.items)) return null;
  return {
    id: typeof a.id === "string" && a.id ? a.id : createId("exa"),
    examId: a.examId,
    paperFingerprint: isExamPaperFingerprint(a.paperFingerprint) ? a.paperFingerprint : undefined,
    startedAt: typeof a.startedAt === "number" ? a.startedAt : Date.now(),
    submittedAt: typeof a.submittedAt === "number" ? a.submittedAt : Date.now(),
    durationMs: typeof a.durationMs === "number" ? a.durationMs : 0,
    items: (a.items as unknown[])
      .slice(0, 5000)
      .filter(
        (i): i is ExamAttemptItem =>
          !!i &&
          typeof i === "object" &&
          typeof (i as ExamAttemptItem).questionId === "string" &&
          Number.isFinite((i as ExamAttemptItem).earned) &&
          Number.isFinite((i as ExamAttemptItem).possible),
      )
      .map((i) => ({ ...i, given: typeof i.given === "string" ? i.given : "" })),
    score: typeof a.score === "number" ? a.score : 0,
    total: typeof a.total === "number" ? a.total : 0,
    percentage: typeof a.percentage === "number" ? a.percentage : 0,
    passed: a.passed === true,
  };
}

/**
 * Revision check for the post-submit self-mark review (CodeRabbit
 * round 4): the review screen holds its submitted attempt in
 * component state and writes rubric marks back by attempt id. If
 * Cloud Sync (or an import / other-tab reload) replaced the library
 * with a copy that predates the attempt — or holds an earlier
 * version of it — that write would silently no-op or overwrite the
 * stored version from stale review state while the screen showed the
 * adjusted score as saved. The review is only valid while the stored
 * attempt is exactly the version the screen is holding.
 */
export function examAttemptMatchesStored(
  submitted: ExamAttempt,
  stored: ExamAttempt | undefined,
): boolean {
  if (!stored) return false;
  if (
    stored.id !== submitted.id ||
    stored.examId !== submitted.examId ||
    stored.paperFingerprint !== submitted.paperFingerprint ||
    stored.startedAt !== submitted.startedAt ||
    stored.submittedAt !== submitted.submittedAt ||
    stored.durationMs !== submitted.durationMs ||
    stored.score !== submitted.score ||
    stored.total !== submitted.total ||
    stored.percentage !== submitted.percentage ||
    stored.passed !== submitted.passed ||
    stored.items.length !== submitted.items.length
  ) {
    return false;
  }
  return submitted.items.every((item, index) => {
    const other = stored.items[index];
    return (
      other !== undefined &&
      other.questionId === item.questionId &&
      other.given === item.given &&
      other.earned === item.earned &&
      other.possible === item.possible &&
      other.correct === item.correct &&
      other.selfMarked === item.selfMarked
    );
  });
}

export interface ExamValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  exam?: Exam;
}

/** Validates pasted/dropped exam JSON (Prompt Forge output). Never throws. */
export function validateExamJson(raw: string): ExamValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }
  if (data && typeof data === "object" && "exam" in data) {
    data = (data as { exam: unknown }).exam;
    warnings.push("Your file had the exam wrapped in an extra layer — we fixed it automatically.");
  }
  // Validate the ORIGINAL questions before repair: normalizeExam drops
  // malformed questions to keep saved state loadable, so validating only
  // afterwards would let an import silently succeed incomplete (e.g. a
  // table question whose stimulusTable.columns is a string vanishing).
  // Import must reject and report instead. Caps are counted here too,
  // before any per-question schema work, so oversized imports stay cheap
  // to refuse.
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const rawExam = data as { sections?: unknown; questions?: unknown };
    const sectionQuestions: unknown[][] = [];
    if (Array.isArray(rawExam.sections) && rawExam.sections.length) {
      if (rawExam.sections.length > MAX_EXAM_SECTIONS) {
        return {
          ok: false,
          errors: [`That exam has too many sections (max ${MAX_EXAM_SECTIONS}).`],
          warnings,
        };
      }
      rawExam.sections.forEach((section, si) => {
        if (!section || typeof section !== "object" || Array.isArray(section)) {
          errors.push(`sections[${si}]: each section must be an object with a questions list.`);
          return;
        }
        const qs = (section as { questions?: unknown }).questions;
        if (qs === undefined) return;
        if (!Array.isArray(qs)) {
          errors.push(`sections[${si}].questions: must be a list of questions.`);
          return;
        }
        sectionQuestions.push(qs);
      });
    } else if (Array.isArray(rawExam.questions)) {
      sectionQuestions.push(rawExam.questions);
    }
    if (errors.length) return { ok: false, errors, warnings };
    const rawCount = sectionQuestions.reduce((sum, qs) => sum + qs.length, 0);
    if (rawCount > MAX_EXAM_QUESTIONS) {
      return {
        ok: false,
        errors: [`That exam has too many questions (max ${MAX_EXAM_QUESTIONS}).`],
        warnings,
      };
    }
    const original = validateQuestionList(sectionQuestions.flat());
    if (original.errors.length) return { ok: false, errors: original.errors, warnings };
  }
  const exam = normalizeExam(data);
  if (!exam)
    return {
      ok: false,
      errors: ["That doesn't look like an exam — no usable exam found."],
      warnings,
    };
  const questions = examQuestions(exam);
  if (!questions.length) {
    return { ok: false, errors: ["That exam has no questions — nothing to import."], warnings };
  }
  if (questions.length > MAX_EXAM_QUESTIONS) {
    return {
      ok: false,
      errors: [`That exam has too many questions (max ${MAX_EXAM_QUESTIONS}).`],
      warnings,
    };
  }
  // Same trust boundary as deck import: every question must pass the shared
  // schema + per-type rules (computation needs numeric, grid needs correct
  // cells, assertion-reason answer must be a fixed verdict, ...).
  const checked = validateQuestionList(questions);
  errors.push(...checked.errors);
  warnings.push(...checked.warnings.slice(0, 8));
  if (errors.length) return { ok: false, errors, warnings };
  // Swap in the canonical built questions, regenerating duplicate ids so one
  // answer can never fill two items.
  const builtByIndex = checked.questions;
  const seenIds = new Set<string>();
  let cursor = 0;
  for (const section of exam.sections) {
    section.questions = section.questions.map(() => {
      const built = { ...builtByIndex[cursor++] };
      if (seenIds.has(built.id)) built.id = createId("q");
      seenIds.add(built.id);
      built.points = built.points ?? 1;
      return built;
    });
  }
  const seen = new Set<string>();
  for (const q of examQuestions(exam)) {
    const key = q.question.trim().toLowerCase();
    if (seen.has(key)) warnings.push(`Duplicate question text: “${q.question.slice(0, 60)}…”`);
    seen.add(key);
  }
  // Fresh id on import: a shared file must never silently overwrite an
  // existing exam (or inherit its attempt history) via a preserved id.
  exam.id = createId("exam");
  return { ok: true, errors, warnings, exam };
}

export const SAMPLE_EXAM_JSON = JSON.stringify(
  {
    title: "Sample Exam — General Knowledge",
    subject: "General",
    instructions: "Answer every question.",
    timeLimitMinutes: 20,
    passingScore: 60,
    sections: [
      {
        title: "Section A — Multiple choice",
        instructions: "Choose the best answer.",
        questions: [
          {
            type: "multiple-choice",
            question: "Which planet is known as the Red Planet?",
            options: ["Venus", "Mars", "Jupiter", "Mercury"],
            answer: "Mars",
            explanation: "Mars looks red because of iron oxide dust.",
            difficulty: "easy",
            points: 1,
          },
        ],
      },
    ],
  },
  null,
  2,
);

/* ------------------------------------------------------------------ */
/* Building exams from existing content                                */
/* ------------------------------------------------------------------ */

export interface DeckExamOptions {
  count: number;
  types?: QuestionType[];
  difficulties?: Question["difficulty"][];
  shuffle?: boolean;
  timeLimitMinutes?: number;
  title?: string;
}

/**
 * Deck behaviour (Fred, 21 Dec): the questions are already there — pick N,
 * filter by type/difficulty, and those become the exam. Answers are shuffled
 * at sitting/print time, never baked into the stored exam.
 */
export function buildExamFromDeck(deck: Deck, options: DeckExamOptions): Exam {
  const filtered = deck.questions.filter(
    (q) =>
      // Paused cards are out of every study surface (see isCardActive);
      // an exam built from the deck must not resurrect them (Phase 11).
      isCardActive(deck, q.id) &&
      (!options.types?.length || options.types.includes(q.type)) &&
      (!options.difficulties?.length || options.difficulties.includes(q.difficulty)),
  );
  // Persisted-paper rules before the first sitting (A1): questions the
  // exam reader would drop on reload never enter the paper. The dialog
  // surfaces the same partition's `excluded` list to the learner.
  let pool = partitionPersistableExamQuestions(filtered).usable;
  if (options.shuffle !== false) pool = shuffleArray(pool);
  const picked = pool
    .slice(0, Math.min(MAX_EXAM_QUESTIONS, Math.max(1, options.count)))
    .map((q) => ({
      ...q,
      id: createId("q"),
      points: q.points ?? 1,
    }));
  return createExam({
    // Same caps normalizeExam applies, so the header cannot change on reload.
    title: (options.title?.trim() || `${deck.title} — Exam`).slice(0, 500),
    subject: deck.subject.slice(0, 200),
    description: deck.description?.slice(0, 10000),
    tags: [...deck.tags].slice(0, 100),
    timeLimitMinutes: options.timeLimitMinutes,
    sections: [{ id: createId("exs"), title: "Section A", questions: picked }],
    source: { kind: "deck", id: deck.id, title: deck.title },
  });
}

/** Course/module questions, for the cheat-sheet-style exam button pool. */
export function courseExamQuestions(course: Course): Question[] {
  const out: Question[] = [];
  for (const mod of course.modules) {
    for (const lesson of mod.lessons) out.push(...lesson.questions);
    if (mod.quiz) out.push(...mod.quiz.questions);
  }
  if (course.finalExam) out.push(...course.finalExam.questions);
  return out;
}

export function buildExamFromCourse(course: Course, count = 30): Exam {
  const picked = shuffleArray(partitionPersistableExamQuestions(courseExamQuestions(course)).usable)
    .slice(0, Math.min(MAX_EXAM_QUESTIONS, Math.max(0, count)))
    .map((q) => ({ ...q, id: createId("q"), points: q.points ?? 1 }));
  return createExam({
    // Same caps normalizeExam applies, so the header cannot change on reload.
    title: `${course.title} — Exam`.slice(0, 500),
    subject: course.subject.slice(0, 200),
    description: course.description?.slice(0, 10000),
    tags: [...course.tags].slice(0, 100),
    sections: [{ id: createId("exs"), title: "Section A", questions: picked }],
    source: { kind: "course", id: course.id, title: course.title },
  });
}

export function buildExamFromModule(mod: Module, count = 30): Exam {
  const picked = shuffleArray(partitionPersistableExamQuestions(mod.questions).usable)
    .slice(0, Math.min(MAX_EXAM_QUESTIONS, Math.max(0, count)))
    .map((q) => ({ ...q, id: createId("q"), points: q.points ?? 1 }));
  return createExam({
    // Same caps normalizeExam applies, so the header cannot change on reload.
    // (Module has no description field to carry across.)
    title: `${mod.title} — Exam`.slice(0, 500),
    subject: mod.subject.slice(0, 200),
    tags: [...mod.tags].slice(0, 100),
    sections: [{ id: createId("exs"), title: "Section A", questions: picked }],
    source: { kind: "module", id: mod.id, title: mod.title },
  });
}

/** Demo/sample exam so the paper UI can be eyeballed immediately, offline. */
export function buildSampleExam(now = Date.now()): Exam {
  return {
    id: "exam-sample-proper",
    title: "Sample Proper Exam — Science & Maths",
    subject: "Science",
    description: "A short simulated paper showing sections, points and mixed question types.",
    color: EXAM_COLORS[0],
    tags: ["sample", "proper-exam"],
    instructions:
      "Answer every question. The marks for each question are shown beside it. You have 20 minutes.",
    timeLimitMinutes: 20,
    passingScore: 60,
    theme: "classic",
    source: { kind: "manual", title: "Sample" },
    createdAt: now,
    updatedAt: now,
    sections: [
      {
        id: "exam-sample-s1",
        title: "Section A — Multiple choice",
        instructions: "Choose the best answer for each question.",
        questions: [
          {
            id: "exam-sample-q1",
            type: "multiple-choice",
            question: "Which organelle produces most of a cell's ATP?",
            options: ["Nucleus", "Ribosome", "Mitochondrion", "Golgi apparatus"],
            answer: "Mitochondrion",
            explanation: "Mitochondria carry out aerobic respiration.",
            difficulty: "easy",
            concept: "Cells",
            points: 1,
          },
          {
            id: "exam-sample-q2",
            type: "true-false",
            question: "Water boils at a lower temperature at higher altitude.",
            answer: "true",
            explanation: "Lower air pressure lowers the boiling point.",
            difficulty: "medium",
            concept: "States of matter",
            points: 1,
          },
        ],
      },
      {
        id: "exam-sample-s2",
        title: "Section B — Structured",
        instructions: "Show your working. Partial credit is given.",
        questions: [
          {
            id: "exam-sample-q3",
            type: "computation",
            question: "A train travels 180 km in 2.5 hours. Calculate its average speed in km/h.",
            answer: "72",
            numeric: { value: 72, tolerance: 0.5, unit: "km/h" },
            explanation: "180 ÷ 2.5 = 72 km/h.",
            difficulty: "medium",
            concept: "Speed",
            points: 2,
          },
          {
            id: "exam-sample-q4",
            type: "matching",
            question: "Match each quantity to its SI unit.",
            answer: "Force => newton | Energy => joule | Power => watt",
            pairs: [
              { left: "Force", right: "newton" },
              { left: "Energy", right: "joule" },
              { left: "Power", right: "watt" },
            ],
            difficulty: "easy",
            concept: "Units",
            points: 3,
          },
          {
            id: "exam-sample-q5",
            type: "ranking",
            question: "Rank these by size, smallest first.",
            answer: "Atom | Molecule | Cell | Organ",
            items: ["Atom", "Molecule", "Cell", "Organ"],
            explanation: "Atoms form molecules, molecules form cells, cells form organs.",
            difficulty: "easy",
            concept: "Scale",
            points: 2,
          },
          {
            id: "exam-sample-q6",
            type: "essay",
            question:
              "Explain why mitochondria are often called the powerhouse of the cell. (Self-marked against the rubric.)",
            answer:
              "Model answer: mitochondria release energy from glucose by aerobic respiration, producing ATP.",
            rubric: [
              { criterion: "Names aerobic respiration", points: 2 },
              { criterion: "Links respiration to ATP production", points: 2 },
              { criterion: "Clear, structured explanation", points: 1 },
            ],
            difficulty: "medium",
            concept: "Cells",
            points: 5,
          },
        ],
      },
    ],
  };
}
