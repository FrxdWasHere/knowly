/**
 * Gradebook — a local-only rollup of everything the app already knows
 * about how the student is doing. No Supabase reads/writes, no new
 * tracking: every number here is computed from `state.results`
 * (quiz attempts), `state.courseProgress` (course assessment attempts
 * and lesson completion), `state.progress.conceptStats` (lifetime
 * per-concept accuracy) and `deck.masteredIds`.
 *
 * Grading / mastery formulas (judgment calls, all local):
 * - Per-deck accuracy is computed from the ANSWER records inside each
 *   result (question-weighted: a 30-question quiz counts 15x a
 *   2-question quiz), not from the mean of result percentages — so a
 *   result that spans several decks attributes each answer to exactly
 *   the deck it came from instead of crediting its whole score to
 *   every deck it touched.
 * - "Best" is the best stored result percentage for that deck/course.
 * - Trend is the percentage-point delta between the deck's most recent
 *   3 attempts and all earlier attempts; null when there is nothing
 *   earlier to compare against.
 * - Mastery is `masteredIds.length / questions.length` — questions
 *   answered correctly at least once, as the store already tracks.
 * - The pass mark for a deck is the most recent result's
 *   `config.passingScore` for that deck, defaulting to 70 (the app's
 *   default quiz passing score).
 * - Weakest concepts come from lifetime `conceptStats`, but only
 *   concepts with at least 3 attempts — a 0/1 concept is noise, not a
 *   weak spot.
 * - Course assessment attempts and quiz results are counted together
 *   in subject rollups (both are graded attempts); lesson checkpoint
 *   `questionStats` are practice, not graded, so they are left out.
 */
import type { AppState, Course } from "./types";

export const GRADEBOOK_DEFAULT_PASSING_SCORE = 70;
/** Minimum attempts before a concept counts as a weak spot. */
export const WEAK_CONCEPT_MIN_ATTEMPTS = 3;
/** How many weakest concepts / drag items the page shows. */
export const WEAK_CONCEPT_LIMIT = 8;
export const DRAG_SUMMARY_LIMIT = 4;
/** Attempts counted as "recent" for the trend delta. */
export const TREND_RECENT_ATTEMPTS = 3;

export interface DeckGradeRow {
  deckId: string;
  deckTitle: string;
  subject: string;
  questionCount: number;
  masteredCount: number;
  /** Share of questions answered correctly at least once (0–1). */
  mastery: number;
  attempts: number;
  /** Question-weighted accuracy across this deck's answers (0–100). */
  average: number | null;
  /** Best stored result percentage for this deck (0–100). */
  best: number | null;
  lastAttemptAt: number | null;
  lastPercentage: number | null;
  /** Recent-3 minus earlier accuracy, in percentage points; null if no earlier attempts. */
  trend: number | null;
  passingScore: number;
}

export interface CourseAssessmentGradeRow {
  assessmentId: string;
  title: string;
  attempts: number;
  average: number | null;
  best: number | null;
  lastAttemptAt: number | null;
  lastPercentage: number | null;
}

export interface CourseGradeRow {
  courseId: string;
  courseTitle: string;
  subject: string;
  lessonsCompleted: number;
  lessonsTotal: number;
  assessments: CourseAssessmentGradeRow[];
  attempts: number;
  average: number | null;
  best: number | null;
  lastAttemptAt: number | null;
  lastPercentage: number | null;
}

export interface SubjectGradeRow {
  subject: string;
  deckCount: number;
  courseCount: number;
  attempts: number;
  answered: number;
  correct: number;
  /** Question-weighted accuracy across decks + course assessments (0–100). */
  average: number | null;
  best: number | null;
}

export interface ConceptWeakness {
  concept: string;
  correct: number;
  total: number;
  /** Accuracy 0–100. */
  accuracy: number;
}

export interface GradebookData {
  overall: {
    attempts: number;
    answered: number;
    correct: number;
    average: number | null;
    best: number | null;
  };
  subjects: SubjectGradeRow[];
  decks: DeckGradeRow[];
  courses: CourseGradeRow[];
  weakestConcepts: ConceptWeakness[];
  /** Plain-language "what's dragging me down" lines, lowest-mastery first. */
  dragSummary: string[];
}

type GradebookInput = Pick<
  AppState,
  "decks" | "courses" | "courseProgress" | "results" | "progress"
>;

function pct(correct: number, total: number): number | null {
  return total > 0 ? Math.round((correct / total) * 1000) / 10 : null;
}

function findAssessmentTitle(course: Course, assessmentId: string): string {
  if (course.finalExam?.id === assessmentId) return course.finalExam.title;
  for (const module of course.modules) {
    if (module.quiz?.id === assessmentId) return module.quiz.title;
  }
  return "Assessment";
}

export function buildGradebook(input: GradebookInput): GradebookData {
  const decksById = new Map(input.decks.map((d) => [d.id, d]));
  const coursesById = new Map(input.courses.map((c) => [c.id, c]));

  // --- Per-deck rows, from answer records inside results. -------------
  const deckRows: DeckGradeRow[] = input.decks.map((deck) => {
    const resultsForDeck = input.results
      .filter((r) => r.deckIds.includes(deck.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    let correct = 0;
    let answered = 0;
    let recentCorrect = 0;
    let recentAnswered = 0;
    let earlierCorrect = 0;
    let earlierAnswered = 0;
    const recentIds = new Set(resultsForDeck.slice(-TREND_RECENT_ATTEMPTS).map((r) => r.id));
    for (const result of resultsForDeck) {
      for (const answer of result.answers) {
        if (answer.deckId !== deck.id || answer.skipped) continue;
        correct += answer.correct ? 1 : 0;
        answered += 1;
        if (recentIds.has(result.id)) {
          recentCorrect += answer.correct ? 1 : 0;
          recentAnswered += 1;
        } else {
          earlierCorrect += answer.correct ? 1 : 0;
          earlierAnswered += 1;
        }
      }
    }
    const last = resultsForDeck[resultsForDeck.length - 1];
    const recentAvg = pct(recentCorrect, recentAnswered);
    const earlierAvg = pct(earlierCorrect, earlierAnswered);
    return {
      deckId: deck.id,
      deckTitle: deck.title,
      subject: deck.subject,
      questionCount: deck.questions.length,
      masteredCount: deck.masteredIds.length,
      mastery: deck.questions.length ? deck.masteredIds.length / deck.questions.length : 0,
      attempts: resultsForDeck.length,
      average: pct(correct, answered),
      best: resultsForDeck.length ? Math.max(...resultsForDeck.map((r) => r.percentage)) : null,
      lastAttemptAt: last?.createdAt ?? null,
      lastPercentage: last?.percentage ?? null,
      trend:
        recentAvg !== null && earlierAvg !== null
          ? Math.round((recentAvg - earlierAvg) * 10) / 10
          : null,
      passingScore: last?.config.passingScore ?? GRADEBOOK_DEFAULT_PASSING_SCORE,
    };
  });

  // --- Per-course rows, from stored course assessment attempts. ------
  const courseRows: CourseGradeRow[] = input.courses.map((course) => {
    const progress = input.courseProgress[course.id];
    const assessmentRows: CourseAssessmentGradeRow[] = [];
    let totalScore = 0;
    let totalQuestions = 0;
    let attempts = 0;
    let best: number | null = null;
    let lastAttemptAt: number | null = null;
    let lastPercentage: number | null = null;
    for (const [assessmentId, attemptsList] of Object.entries(progress?.assessments ?? {})) {
      const sorted = [...attemptsList].sort((a, b) => a.createdAt - b.createdAt);
      let aScore = 0;
      let aTotal = 0;
      for (const attempt of sorted) {
        aScore += attempt.score;
        aTotal += attempt.total;
        totalScore += attempt.score;
        totalQuestions += attempt.total;
        attempts += 1;
        best = best === null ? attempt.percentage : Math.max(best, attempt.percentage);
        if (lastAttemptAt === null || attempt.createdAt >= lastAttemptAt) {
          lastAttemptAt = attempt.createdAt;
          lastPercentage = attempt.percentage;
        }
      }
      const lastAttempt = sorted[sorted.length - 1];
      assessmentRows.push({
        assessmentId,
        title: findAssessmentTitle(course, assessmentId),
        attempts: sorted.length,
        average: pct(aScore, aTotal),
        best: sorted.length ? Math.max(...sorted.map((a) => a.percentage)) : null,
        lastAttemptAt: lastAttempt?.createdAt ?? null,
        lastPercentage: lastAttempt?.percentage ?? null,
      });
    }
    assessmentRows.sort((a, b) => (b.lastAttemptAt ?? 0) - (a.lastAttemptAt ?? 0));
    const lessons = progress ? Object.values(progress.lessons) : [];
    return {
      courseId: course.id,
      courseTitle: course.title,
      subject: course.subject,
      lessonsCompleted: lessons.filter((l) => l.status === "completed").length,
      lessonsTotal: course.modules.reduce((n, m) => n + m.lessons.length, 0),
      assessments: assessmentRows,
      attempts,
      average: pct(totalScore, totalQuestions),
      best,
      lastAttemptAt,
      lastPercentage,
    };
  });

  // --- Subject rollups: deck answers + course assessment scores. -----
  const subjectMap = new Map<
    string,
    {
      deckCount: number;
      courseCount: number;
      attempts: number;
      answered: number;
      correct: number;
      best: number | null;
    }
  >();
  const subjectOfDeck = (deckId: string) => decksById.get(deckId)?.subject ?? "";
  for (const deck of input.decks) {
    const row = subjectMap.get(deck.subject) ?? {
      deckCount: 0,
      courseCount: 0,
      attempts: 0,
      answered: 0,
      correct: 0,
      best: null,
    };
    row.deckCount += 1;
    subjectMap.set(deck.subject, row);
  }
  for (const course of input.courses) {
    const row = subjectMap.get(course.subject) ?? {
      deckCount: 0,
      courseCount: 0,
      attempts: 0,
      answered: 0,
      correct: 0,
      best: null,
    };
    row.courseCount += 1;
    subjectMap.set(course.subject, row);
  }
  const bumpSubject = (subject: string, answered: number, correct: number, best: number | null) => {
    if (!subject) return;
    const row = subjectMap.get(subject) ?? {
      deckCount: 0,
      courseCount: 0,
      attempts: 0,
      answered: 0,
      correct: 0,
      best: null,
    };
    row.attempts += 1;
    row.answered += answered;
    row.correct += correct;
    row.best = row.best === null || (best !== null && best > row.best) ? best : row.best;
    subjectMap.set(subject, row);
  };
  for (const result of input.results) {
    // Attribute each answer to its own deck's subject.
    const bySubject = new Map<string, { answered: number; correct: number }>();
    for (const answer of result.answers) {
      if (answer.skipped) continue;
      const subject = subjectOfDeck(answer.deckId);
      if (!subject) continue;
      const slot = bySubject.get(subject) ?? { answered: 0, correct: 0 };
      slot.answered += 1;
      slot.correct += answer.correct ? 1 : 0;
      bySubject.set(subject, slot);
    }
    for (const [subject, slot] of bySubject) {
      bumpSubject(subject, slot.answered, slot.correct, result.percentage);
    }
    // Results whose answers carry no deck subject at all still count as
    // an attempt against the first listed deck's subject.
    if (bySubject.size === 0 && result.deckIds.length) {
      bumpSubject(subjectOfDeck(result.deckIds[0]), 0, 0, result.percentage);
    }
  }
  for (const courseRow of courseRows) {
    const course = coursesById.get(courseRow.courseId);
    if (!course) continue;
    const row = subjectMap.get(course.subject);
    if (!row) continue;
    for (const assessment of courseRow.assessments) {
      // Re-sum from the stored attempts so the rollup is question-weighted.
      const attemptsList =
        input.courseProgress[courseRow.courseId]?.assessments[assessment.assessmentId] ?? [];
      row.attempts += attemptsList.length;
      for (const attempt of attemptsList) {
        row.answered += attempt.total;
        row.correct += attempt.score;
      }
      if (assessment.best !== null && (row.best === null || assessment.best > row.best)) {
        row.best = assessment.best;
      }
    }
  }
  const subjects: SubjectGradeRow[] = [...subjectMap.entries()]
    .map(([subject, row]) => ({
      subject,
      deckCount: row.deckCount,
      courseCount: row.courseCount,
      attempts: row.attempts,
      answered: row.answered,
      correct: row.correct,
      average: pct(row.correct, row.answered),
      best: row.best,
    }))
    .sort((a, b) => (a.average ?? 101) - (b.average ?? 101));

  // --- Weakest concepts (lifetime stats, min attempts). --------------
  const weakestConcepts: ConceptWeakness[] = Object.entries(input.progress.conceptStats)
    .filter(([, stats]) => stats.total >= WEAK_CONCEPT_MIN_ATTEMPTS)
    .map(([concept, stats]) => ({
      concept,
      correct: stats.correct,
      total: stats.total,
      accuracy: Math.round((stats.correct / stats.total) * 1000) / 10,
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total)
    .slice(0, WEAK_CONCEPT_LIMIT);

  // --- Overall. -------------------------------------------------------
  const totalAnswered = subjects.reduce((n, s) => n + s.answered, 0);
  const totalCorrect = subjects.reduce((n, s) => n + s.correct, 0);
  const totalAttempts = input.results.length + courseRows.reduce((n, c) => n + c.attempts, 0);
  const bestScores = subjects.map((s) => s.best).filter((b): b is number => b !== null);
  const overall = {
    attempts: totalAttempts,
    answered: totalAnswered,
    correct: totalCorrect,
    average: pct(totalCorrect, totalAnswered),
    best: bestScores.length ? Math.max(...bestScores) : null,
  };

  // --- Plain-language "what's dragging me down". ----------------------
  const dragSummary = buildDragSummary({
    subjects,
    decks: deckRows,
    weakestConcepts,
    overall,
  });

  return { overall, subjects, decks: deckRows, courses: courseRows, weakestConcepts, dragSummary };
}

function buildDragSummary(args: {
  subjects: SubjectGradeRow[];
  decks: DeckGradeRow[];
  weakestConcepts: ConceptWeakness[];
  overall: GradebookData["overall"];
}): string[] {
  const lines: string[] = [];
  const { subjects, decks, weakestConcepts, overall } = args;
  if (overall.attempts === 0) {
    return [
      "No graded attempts yet — sit a quiz or a course assessment and this page will show what's dragging you down.",
    ];
  }
  const attemptedSubjects = subjects.filter((s) => s.attempts > 0 && s.average !== null);
  const lowestSubject = attemptedSubjects[0];
  if (lowestSubject) {
    lines.push(
      `${lowestSubject.subject} is your lowest subject at ${lowestSubject.average}% across ${lowestSubject.attempts} ${lowestSubject.attempts === 1 ? "attempt" : "attempts"}.`,
    );
  }
  const belowPass = decks
    .filter((d) => d.attempts > 0 && d.average !== null && d.average < d.passingScore)
    .sort((a, b) => (a.average ?? 0) - (b.average ?? 0));
  for (const deck of belowPass.slice(0, 2)) {
    lines.push(
      `${deck.deckTitle} is below its ${deck.passingScore}% pass mark at ${deck.average}% — best so far ${deck.best}%.`,
    );
  }
  const slipping = decks
    .filter((d) => d.trend !== null && d.trend <= -5)
    .sort((a, b) => (a.trend ?? 0) - (b.trend ?? 0));
  for (const deck of slipping.slice(0, 2)) {
    lines.push(
      `${deck.deckTitle} has slipped ${Math.abs(deck.trend ?? 0)} points in your last ${TREND_RECENT_ATTEMPTS} attempts — worth a re-read before your next try.`,
    );
  }
  const weakest = weakestConcepts[0];
  if (weakest) {
    lines.push(
      `${weakest.concept} is your weakest topic at ${weakest.accuracy}% (${weakest.correct}/${weakest.total} correct).`,
    );
  }
  const unattempted = decks.filter((d) => d.attempts === 0);
  if (lines.length < 2 && unattempted.length > 0) {
    lines.push(
      `You haven't attempted ${unattempted.length === 1 ? unattempted[0].deckTitle : `${unattempted.length} decks`} yet — no grade to report there.`,
    );
  }
  if (lines.length === 0 && overall.average !== null) {
    lines.push(
      `Nothing is dragging you down right now — your overall average is ${overall.average}%.`,
    );
  }
  return lines.slice(0, DRAG_SUMMARY_LIMIT);
}
