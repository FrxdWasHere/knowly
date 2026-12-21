import { bestComboOfAnswers, xpForAnswer } from "./gamification";
import type { SrsGrade } from "./srs";
import type {
  AnswerRecord,
  Course,
  CourseBlock,
  CourseLesson,
  CourseLessonProgress,
  CourseModule,
  CourseProgress,
  Deck,
  Question,
} from "./types";

export interface LessonStats {
  total: number;
  answered: number;
  correct: number;
  percent: number;
  due: number;
}

export interface CourseStats {
  lessons: number;
  completedLessons: number;
  questions: number;
  answered: number;
  percent: number;
  due: number;
  assessments: number;
  passedAssessments: number;
  lastStudiedAt: number | null;
}

export function findLesson(
  course: Course,
  lessonId: string,
): { module: CourseModule; lesson: CourseLesson } | null {
  for (const module of course.modules) {
    const lesson = module.lessons.find((item) => item.id === lessonId);
    if (lesson) return { module, lesson };
  }
  return null;
}

export function allLessons(course: Course): { module: CourseModule; lesson: CourseLesson }[] {
  return course.modules.flatMap((module) => module.lessons.map((lesson) => ({ module, lesson })));
}

export function allCourseQuestions(course: Course): Question[] {
  const questions = allLessons(course).flatMap(({ lesson }) => lesson.questions);
  for (const module of course.modules) {
    if (module.quiz) questions.push(...module.quiz.questions);
  }
  if (course.finalExam) questions.push(...course.finalExam.questions);
  return questions;
}

/**
 * The answers a finishing course quiz may tally against its current
 * pool: first answer per question, only for questions still in the
 * pool. The pool is derived from live state, so a cloud-sync state
 * replacement (or any same-id assessment edit) can shrink it
 * mid-attempt while earlier answers and the cursor survive; tallying
 * those stale answers against the smaller total recorded score >
 * total and percentages above 100 (CodeRabbit PR #94 round 3).
 * Normal attempts are unaffected: every answer is in-pool and unique.
 */
export function validAssessmentAnswers<T extends { question: Question }>(
  answers: readonly T[],
  pool: readonly Question[],
): T[] {
  const poolIds = new Set(pool.map((question) => question.id));
  const seen = new Set<string>();
  return answers.filter((answer) => {
    if (!poolIds.has(answer.question.id) || seen.has(answer.question.id)) return false;
    seen.add(answer.question.id);
    return true;
  });
}

/** One answered course-quiz question, as the quiz route records it. */
export interface CourseQuizAnswer {
  question: Question;
  correct: boolean;
}

/** Per-question progress a finished course quiz feeds back into the course. */
export interface CourseQuizSession {
  /** Lesson checkpoint questions, for `recordCourseQuestion` (SRS + stats). */
  lessonRecords: { lessonId: string; questionId: string; correct: boolean; grade: SrsGrade }[];
  /** Module-quiz questions, for `recordModuleQuestion` (stats). */
  moduleRecords: { moduleId: string; questionId: string; correct: boolean }[];
  /** Concept totals for the session record (questions without a concept are skipped, as in Study). */
  conceptStats: Record<string, { correct: number; total: number }>;
  /** XP replayed answer-by-answer through `xpForAnswer`, so difficulty and combo count. */
  xpEarned: number;
  bestCombo: number;
}

/**
 * Turn a finished course quiz into the progress it should feed back (#25).
 * Course quizzes used to be a dead end — flat `score * 5` XP, empty
 * `masteredIds`/`conceptStats`, and no per-question recording — while lesson
 * checkpoints already called `recordCourseQuestion`.
 *
 * Each answer is routed to the progress it belongs to: lesson questions to
 * their lesson (SRS grade "good"/"again" plus question stats), module-quiz
 * questions to their module (question stats). Final-exam questions belong
 * to no lesson or module, so they feed XP and concept stats only — there is
 * no course-level per-question store to record them into. `masteredIds`
 * stays empty by design: the session record only applies it to decks, and
 * course mastery lives in the lesson SRS the records above feed.
 */
export function buildCourseQuizSession(
  course: Course,
  answers: CourseQuizAnswer[],
): CourseQuizSession {
  const lessonByQuestionId = new Map<string, string>();
  for (const { lesson } of allLessons(course)) {
    for (const question of lesson.questions) lessonByQuestionId.set(question.id, lesson.id);
  }
  const moduleByQuestionId = new Map<string, string>();
  for (const module of course.modules) {
    if (!module.quiz) continue;
    for (const question of module.quiz.questions) moduleByQuestionId.set(question.id, module.id);
  }

  const lessonRecords: CourseQuizSession["lessonRecords"] = [];
  const moduleRecords: CourseQuizSession["moduleRecords"] = [];
  const conceptStats: Record<string, { correct: number; total: number }> = {};
  const records: AnswerRecord[] = [];
  let combo = 0;
  let xpEarned = 0;

  for (const { question, correct } of answers) {
    const lessonId = lessonByQuestionId.get(question.id);
    if (lessonId) {
      lessonRecords.push({
        lessonId,
        questionId: question.id,
        correct,
        grade: correct ? "good" : "again",
      });
    } else {
      const moduleId = moduleByQuestionId.get(question.id);
      if (moduleId) moduleRecords.push({ moduleId, questionId: question.id, correct });
    }

    if (question.concept) {
      const prev = conceptStats[question.concept] ?? { correct: 0, total: 0 };
      conceptStats[question.concept] = {
        correct: prev.correct + (correct ? 1 : 0),
        total: prev.total + 1,
      };
    }

    const record: AnswerRecord = {
      questionId: question.id,
      deckId: "",
      type: question.type,
      difficulty: question.difficulty,
      concept: question.concept,
      correct,
      skipped: false,
      timeMs: 0,
    };
    records.push(record);
    xpEarned += xpForAnswer(record, combo);
    combo = correct ? combo + 1 : 0;
  }

  return {
    lessonRecords,
    moduleRecords,
    conceptStats,
    xpEarned,
    bestCombo: bestComboOfAnswers(records),
  };
}

export function lessonProgress(
  progress: CourseProgress | undefined,
  lessonId: string,
): CourseLessonProgress {
  return (
    progress?.lessons[lessonId] ?? {
      status: "not-started",
      readFraction: 0,
      srs: {},
      bookmarks: [],
    }
  );
}

/**
 * Reading progress: reaching this fraction of a lesson/module counts as
 * having read it. 0.9 — not 1.0 — because the last stretch of a lesson is
 * usually the checkpoint/footer area, and a reader who got 90% of the way
 * down has read the lesson. A flick-scroll does not count: the fraction is
 * only stored when it actually grows, and auto-complete fires once.
 */
export const READ_COMPLETE_THRESHOLD = 0.9;

/** Bucket a raw 0–1 scroll fraction to 5% steps so the store is not written on every pixel. */
export function bucketReadFraction(fraction: number): number {
  const clamped = Math.min(1, Math.max(0, fraction));
  return Math.floor(clamped * 20) / 20;
}

/**
 * Dwell for short content: a lesson/module shorter than the viewport has
 * no scrollbar, so no scroll event ever fires and auto-complete used to be
 * dead for it. Content that fits entirely in the viewport counts as
 * "scrolled" once it has been continuously visible for this long — the
 * reader still has to actually sit with it, so merely opening it does not
 * award XP.
 */
export const SHORT_CONTENT_DWELL_MS = 3000;

/** True when the article fits entirely in the viewport (no scrollbar). */
export function contentFitsViewport(contentHeight: number, viewportHeight: number): boolean {
  return contentHeight <= viewportHeight + 1;
}

/**
 * How far the reader has got through an element, from the viewport's bottom
 * edge: 0 when the element's top is just below the viewport, 1 when the
 * bottom has passed it. Pure geometry — the pages feed it
 * window.scrollY + innerHeight, the element's document offsetTop and its height.
 */
export function readFractionForScroll(
  viewportBottom: number,
  elementTop: number,
  elementHeight: number,
): number {
  if (elementHeight <= 0) return 0;
  return Math.min(1, Math.max(0, (viewportBottom - elementTop) / elementHeight));
}

export function lessonStats(
  progress: CourseProgress | undefined,
  lesson: CourseLesson,
): LessonStats {
  const state = lessonProgress(progress, lesson.id);
  let answered = 0;
  let correct = 0;
  let due = 0;
  const now = Date.now();
  for (const question of lesson.questions) {
    const stats = progress?.questionStats[question.id];
    if (stats) {
      answered += stats.attempts;
      correct += stats.correct;
    }
    const card = state.srs[question.id];
    if (!card || card.due <= now) due += 1;
  }
  return {
    total: lesson.questions.length,
    answered,
    correct,
    percent: answered ? Math.round((correct / answered) * 100) : 0,
    due,
  };
}

export function courseStats(course: Course, progress: CourseProgress | undefined): CourseStats {
  const entries = allLessons(course);
  let completedLessons = 0;
  let questions = 0;
  let answered = 0;
  let due = 0;
  let assessments = 0;
  let passedAssessments = 0;
  let lastStudiedAt = progress?.lastStudiedAt ?? null;
  // Reading credit: a completed lesson counts 1, an in-progress lesson
  // counts its read fraction — so the percent bar moves while the reader
  // is still reading, instead of only jumping on the Complete button.
  let readingCredit = 0;

  for (const { lesson } of entries) {
    const state = lessonProgress(progress, lesson.id);
    if (state.status === "completed") {
      completedLessons += 1;
      readingCredit += 1;
    } else if (state.status === "in-progress") {
      readingCredit += Math.min(1, Math.max(0, state.readFraction ?? 0));
    }
    if (state.openedAt) lastStudiedAt = Math.max(lastStudiedAt ?? 0, state.openedAt);
    const stats = lessonStats(progress, lesson);
    questions += stats.total;
    answered += stats.answered;
    due += stats.due;
  }

  const assessmentList = [
    ...course.modules.flatMap((module) => (module.quiz ? [module.quiz] : [])),
    ...(course.finalExam ? [course.finalExam] : []),
  ];
  for (const assessment of assessmentList) {
    assessments += 1;
    const attempts = progress?.assessments[assessment.id] ?? [];
    if (attempts.some((attempt) => attempt.passed)) passedAssessments += 1;
  }

  const totalQuestions = questions || 0;
  return {
    lessons: entries.length,
    completedLessons,
    questions: totalQuestions,
    answered,
    // Lesson progress, not question progress: a course with lessons but no
    // questions still shows its reading percent (it used to report 0).
    percent: Math.round((readingCredit / Math.max(entries.length, 1)) * 100),
    due,
    assessments,
    passedAssessments,
    lastStudiedAt,
  };
}

export function nextLesson(
  course: Course,
  progress: CourseProgress | undefined,
): { module: CourseModule; lesson: CourseLesson } | null {
  for (const entry of allLessons(course)) {
    if (lessonProgress(progress, entry.lesson.id).status !== "completed") return entry;
  }
  return null;
}

export function courseQuestionCount(course: Course): number {
  return allCourseQuestions(course).length;
}

/** Activity squares carry the deck id in `block.markdown` (module-schema). */
export function activityDeckId(block: CourseBlock): string | undefined {
  if (!block || block.type !== "activity") return undefined;
  const id = typeof block.markdown === "string" ? block.markdown.trim() : "";
  return id ? id : undefined;
}

export function linkedDeckIdsForCourse(course: Course): string[] {
  return Array.from(
    new Set([
      ...course.linkedDeckIds,
      ...course.modules.flatMap((module) => module.linkedDeckIds),
      ...course.modules.flatMap((module) =>
        module.lessons.flatMap((lesson) => lesson.linkedDeckIds),
      ),
      // Feature 130 — activity blocks link decks too: a lesson's practice
      // square points at a deck, so it counts as linked to the course.
      ...course.modules.flatMap((module) =>
        module.lessons.flatMap((lesson) =>
          lesson.blocks.flatMap((block) => activityDeckId(block) ?? []),
        ),
      ),
    ]),
  );
}

export function decksForCourse(course: Course, decks: Deck[]): Deck[] {
  const ids = new Set(linkedDeckIdsForCourse(course));
  return decks.filter((deck) => ids.has(deck.id));
}

/** Copies a lesson's checkpoint questions into a normal deck. */
export function lessonDeckQuestions(lesson: CourseLesson): Question[] {
  return lesson.questions.map((question) => ({
    ...question,
    id: `${question.id}-deck-copy`,
  }));
}
