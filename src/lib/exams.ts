import { createId } from "./id";
import { isSafeColor } from "./safe-url";
import { shuffleArray } from "./answers";
import type { Course, Deck, Module, Question, QuestionType } from "./types";
import type { ExamTheme } from "./exam-print";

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

function normalizeQuestion(raw: unknown): Question | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const q = raw as Partial<Question>;
  if (typeof q.type !== "string" || !asText(q.question).trim()) return null;
  return {
    ...(q as Question),
    id: typeof q.id === "string" && q.id ? q.id : createId("q"),
    answer: typeof q.answer === "string" ? q.answer : String(q.answer ?? ""),
    difficulty: q.difficulty === "easy" || q.difficulty === "hard" ? q.difficulty : "medium",
    points: typeof q.points === "number" && q.points > 0 ? q.points : 1,
  };
}

function normalizeSection(raw: unknown, index: number): ExamSection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Partial<ExamSection>;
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
      title: asText(e.title).trim() || "Untitled exam",
      subject: asText(e.subject).trim() || "General",
      description: asText(e.description) || undefined,
      color: isSafeColor(e.color) ? (e.color as string) : EXAM_COLORS[0],
      tags: Array.isArray(e.tags) ? e.tags.filter((t): t is string => typeof t === "string") : [],
      instructions: asText(e.instructions),
      timeLimitMinutes:
        typeof e.timeLimitMinutes === "number" && e.timeLimitMinutes > 0
          ? e.timeLimitMinutes
          : undefined,
      passingScore:
        typeof e.passingScore === "number" ? Math.min(100, Math.max(0, e.passingScore)) : 60,
      theme: typeof e.theme === "string" ? (e.theme as ExamTheme) : "classic",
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
    startedAt: typeof a.startedAt === "number" ? a.startedAt : Date.now(),
    submittedAt: typeof a.submittedAt === "number" ? a.submittedAt : Date.now(),
    durationMs: typeof a.durationMs === "number" ? a.durationMs : 0,
    items: a.items as ExamAttemptItem[],
    score: typeof a.score === "number" ? a.score : 0,
    total: typeof a.total === "number" ? a.total : 0,
    percentage: typeof a.percentage === "number" ? a.percentage : 0,
    passed: a.passed === true,
  };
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
  const seen = new Set<string>();
  for (const q of questions) {
    const key = q.question.trim().toLowerCase();
    if (seen.has(key)) warnings.push(`Duplicate question text: “${q.question.slice(0, 60)}…”`);
    seen.add(key);
    if (
      (q.type === "multiple-choice" || q.type === "multiple-select") &&
      (!q.options || q.options.length < 2)
    )
      errors.push(`“${q.question.slice(0, 60)}…” needs at least 2 options.`);
    if (q.type === "multiple-choice" && q.options && !q.options.includes(q.answer))
      errors.push(`“${q.question.slice(0, 60)}…” — the answer isn't one of its options.`);
  }
  if (errors.length) return { ok: false, errors, warnings };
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
  let pool = deck.questions.filter(
    (q) =>
      (!options.types?.length || options.types.includes(q.type)) &&
      (!options.difficulties?.length || options.difficulties.includes(q.difficulty)),
  );
  if (options.shuffle !== false) pool = shuffleArray(pool);
  const picked = pool.slice(0, Math.max(1, options.count)).map((q) => ({
    ...q,
    id: createId("q"),
    points: q.points ?? 1,
  }));
  return createExam({
    title: options.title?.trim() || `${deck.title} — Exam`,
    subject: deck.subject,
    description: deck.description,
    tags: [...deck.tags],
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
  const picked = shuffleArray(courseExamQuestions(course))
    .slice(0, count)
    .map((q) => ({ ...q, id: createId("q"), points: q.points ?? 1 }));
  return createExam({
    title: `${course.title} — Exam`,
    subject: course.subject,
    tags: [...course.tags],
    sections: [{ id: createId("exs"), title: "Section A", questions: picked }],
    source: { kind: "course", id: course.id, title: course.title },
  });
}

export function buildExamFromModule(mod: Module, count = 30): Exam {
  const picked = shuffleArray(mod.questions)
    .slice(0, count)
    .map((q) => ({ ...q, id: createId("q"), points: q.points ?? 1 }));
  return createExam({
    title: `${mod.title} — Exam`,
    subject: mod.subject,
    tags: [...mod.tags],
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
            type: "short-answer",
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
        ],
      },
    ],
  };
}
