import type { AnswerRecord, Deck, Progress, Question, QuizResult } from "./types";
import type { SrsGrade } from "./srs";

export const XP_PER_ANSWER = 2;
export const XP_PER_CORRECT = 8;

/**
 * Level curve: level n requires 100 * n^1.35 cumulative-ish XP.
 * Imported XP is untrusted: negative/non-finite reads as 0, and the
 * effective XP is capped far beyond any real total — the loop below
 * iterates once per level, so an absurd finite value (1e30 from a
 * hand-edited backup) otherwise hangs the tab effectively forever.
 */
const MAX_LEVEL_XP = 1_000_000_000_000;
export function levelFromXp(xp: number) {
  let level = 1;
  let required = 100;
  let remaining = Number.isFinite(xp) ? Math.min(MAX_LEVEL_XP, Math.max(0, xp)) : 0;
  while (remaining >= required) {
    remaining -= required;
    level += 1;
    required = Math.round(100 * Math.pow(level, 1.35));
  }
  return { level, intoLevel: remaining, needed: required, pct: (remaining / required) * 100 };
}

/**
 * Score percentage over every question ASKED (Phase 11). A skipped
 * question is a blank answer, exactly like one left unanswered when the
 * clock expires (`completeTimedOutAttempt`) or a blank on a Proper Exam
 * paper — dividing by non-skipped answers only let 1 correct + 29 skips
 * score 100%, pass, and count as a perfect quiz. Accuracy among answers
 * actually given is a different, separately-labelled stat.
 */
export function quizScorePercentage(correct: number, totalAsked: number): number {
  return totalAsked > 0 ? Math.round((correct / totalAsked) * 100) : 0;
}

/**
 * The streak as it stands TODAY (Phase 11). The stored streak only
 * updates when a session is recorded, so without this a learner who
 * last studied a month ago still saw their old streak as "current" on
 * every surface until their next session reset it to 1. Studied today
 * or yesterday = still alive; anything older (or never) = 0.
 */
export function currentStreak(
  progress: { streak: number; lastStudyDay: string | null },
  now: number = Date.now(),
): number {
  if (!progress.lastStudyDay || progress.streak <= 0) return 0;
  const key = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return progress.lastStudyDay === key(now) || progress.lastStudyDay === key(yesterday.getTime())
    ? progress.streak
    : 0;
}

export function comboMultiplier(combo: number) {
  if (combo >= 15) return 3;
  if (combo >= 10) return 2.5;
  if (combo >= 5) return 2;
  if (combo >= 3) return 1.5;
  return 1;
}

export function xpForAnswer(record: AnswerRecord, combo: number) {
  if (record.skipped) return 0;
  // A wrong answer earns nothing — in particular it must not be paid at the
  // pre-answer combo multiplier for the miss.
  if (!record.correct) return 0;
  const base = XP_PER_ANSWER + (record.correct ? XP_PER_CORRECT : 0);
  const diffBonus = record.difficulty === "hard" ? 4 : record.difficulty === "medium" ? 2 : 0;
  return Math.round((base + (record.correct ? diffBonus : 0)) * comboMultiplier(combo));
}

/**
 * Daily Review XP by self-grade (#29). A card barely recalled ("hard")
 * earns half the base XP of a confident answer, "again" earns nothing, and
 * "easy" keeps the usual +2 bonus — so XP tracks recall strength instead
 * of paying a shaky card the same as a solid one.
 */
export function xpForReviewGrade(grade: SrsGrade, record: AnswerRecord): number {
  if (grade === "again") return 0;
  const base = xpForAnswer(record, 0);
  if (grade === "hard") return Math.round(base / 2);
  return base + (grade === "easy" ? 2 : 0);
}

/** Longest run of consecutive correct, non-skipped answers. */
export function bestComboOfAnswers(answers: AnswerRecord[]): number {
  let best = 0;
  let combo = 0;
  for (const a of answers) {
    combo = a.correct && !a.skipped ? combo + 1 : 0;
    best = Math.max(best, combo);
  }
  return best;
}

/**
 * One record per question, decided by the FIRST attempt. Study retries
 * append a second record for the same question (miss, then correct on the
 * retry); session totals must count that card once, as its first attempt
 * decided it, while the recap still lists both attempts.
 */
export function firstAttemptPerQuestion(answers: AnswerRecord[]): AnswerRecord[] {
  const firstByQuestion = new Map<string, AnswerRecord>();
  for (const answer of answers) {
    if (!firstByQuestion.has(answer.questionId)) firstByQuestion.set(answer.questionId, answer);
  }
  return [...firstByQuestion.values()];
}

/**
 * Complete a timed-out quiz/exam attempt: every pool question past the
 * answered ones counts as asked-but-wrong (not skipped), so the total is
 * the pool size and the percentage is over the whole attempt. Answering 2
 * of 30 correctly and letting the clock expire must score 2/30, not 100%.
 * Unanswered questions were never answered, so they carry no given answer
 * and no time — and nothing here grades SRS.
 */
export function completeTimedOutAttempt(pool: Question[], answers: AnswerRecord[]): AnswerRecord[] {
  // By question id, not by count: a retry record (or any duplicate) in
  // `answers` must not swallow a pool question from the remainder.
  const answeredIds = new Set(answers.map((a) => a.questionId));
  const unanswered: AnswerRecord[] = pool
    .filter((question) => !answeredIds.has(question.id))
    .map((question) => ({
      questionId: question.id,
      deckId: (question as Question & { deckId?: string }).deckId ?? "",
      type: question.type,
      difficulty: question.difficulty,
      concept: question.concept,
      correct: false,
      skipped: false,
      timeMs: 0,
    }));
  return [...answers, ...unanswered];
}

/**
 * Flip one wrong, non-skipped answer in a finished quiz result to correct
 * and recompute score / percentage / passed / XP from the corrected
 * answers. XP is replayed answer-by-answer so the corrected answer also
 * repairs the combo (and every later answer's multiplier). Returns null
 * when the answer is already correct, was skipped, or the index is out
 * of range. The caller is responsible for amending the stored session
 * (history, saved result, progress totals) to match.
 */
export function overrideQuizAnswer(
  result: QuizResult,
  index: number,
  xpEnabled: boolean,
): QuizResult | null {
  const target = result.answers[index];
  if (!target || target.correct || target.skipped) return null;
  const answers = result.answers.map((a, i) =>
    i === index ? { ...a, correct: true, overridden: true } : a,
  );
  const score = answers.filter((a) => a.correct).length;
  const percentage = quizScorePercentage(score, answers.length);
  let xpEarned = 0;
  if (xpEnabled) {
    let combo = 0;
    for (const a of answers) {
      xpEarned += xpForAnswer(a, combo);
      combo = a.correct && !a.skipped ? combo + 1 : 0;
    }
  }
  return {
    ...result,
    answers,
    score,
    percentage,
    passed: percentage >= result.config.passingScore,
    xpEarned,
  };
}

/**
 * Feature 125 — fold a "retry incorrect" run back into the original quiz
 * result. Each retried answer replaces its original (by question id); score,
 * percentage, pass state and XP are recomputed from the corrected answers
 * with the same combo replay `overrideQuizAnswer` uses, so a successful
 * retry truly corrects the record instead of stacking a second session on
 * top of the first. Returns null when no answer changed correctness — the
 * caller then leaves the stored session alone.
 */
export function mergeRetryAnswers(
  result: QuizResult,
  retryAnswers: AnswerRecord[],
  xpEnabled: boolean,
): QuizResult | null {
  const byId = new Map<string, AnswerRecord>();
  for (const a of retryAnswers) byId.set(a.questionId, a);
  let changed = false;
  const answers = result.answers.map((a) => {
    const retry = byId.get(a.questionId);
    if (!retry || retry.correct === a.correct) return a;
    changed = true;
    return { ...retry };
  });
  if (!changed) return null;
  const score = answers.filter((a) => a.correct).length;
  const percentage = quizScorePercentage(score, answers.length);
  let xpEarned = 0;
  if (xpEnabled) {
    let combo = 0;
    for (const a of answers) {
      xpEarned += xpForAnswer(a, combo);
      combo = a.correct && !a.skipped ? combo + 1 : 0;
    }
  }
  return {
    ...result,
    answers,
    score,
    percentage,
    passed: percentage >= result.config.passingScore,
    xpEarned,
  };
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  check: (p: Progress, decks: Deck[]) => boolean;
}

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: "first-deck",
    name: "First Deck",
    description: "Import your first deck into Knowly.",
    icon: "Layers",
    check: (_p, decks) => decks.length >= 1,
  },
  {
    id: "hundred",
    name: "100 Questions",
    description: "Answer 100 questions.",
    icon: "Target",
    check: (p) => p.totalAnswered >= 100,
  },
  {
    id: "thousand",
    name: "1000 Questions",
    description: "Answer 1,000 questions.",
    icon: "Crosshair",
    check: (p) => p.totalAnswered >= 1000,
  },
  {
    id: "perfect",
    name: "Perfect Quiz",
    description: "Finish a quiz with 100% accuracy.",
    icon: "Gem",
    check: (p) => p.perfectQuizzes >= 1,
  },
  {
    id: "streak-7",
    name: "7 Day Streak",
    description: "Study seven days in a row.",
    icon: "Flame",
    check: (p) => p.longestStreak >= 7,
  },
  {
    id: "streak-30",
    name: "30 Day Streak",
    description: "Study thirty days in a row.",
    icon: "Trophy",
    check: (p) => p.longestStreak >= 30,
  },
  {
    id: "night-owl",
    name: "Night Owl",
    description: "Study between midnight and 4am.",
    icon: "Moon",
    check: (p) => p.nightOwl,
  },
  {
    id: "early-bird",
    name: "Early Bird",
    description: "Study between 4am and 7am.",
    icon: "Sunrise",
    check: (p) => p.earlyBird,
  },
  {
    id: "deck-master",
    name: "Deck Master",
    description: "Master every question in a deck.",
    icon: "Award",
    check: (_p, decks) =>
      decks.some((d) => d.questions.length > 0 && d.masteredIds.length >= d.questions.length),
  },
  {
    id: "quiz-master",
    name: "Quiz Master",
    description: "Complete 25 quizzes.",
    icon: "Medal",
    check: (p) => p.quizzesCompleted >= 25,
  },
  {
    id: "recall-expert",
    name: "Active Recall Expert",
    description: "Reach a 90% lifetime accuracy over 200+ answers.",
    icon: "Brain",
    check: (p) => p.totalAnswered >= 200 && p.totalCorrect / p.totalAnswered >= 0.9,
  },
  {
    id: "combo-10",
    name: "On Fire",
    description: "Hit a 10-answer correct combo.",
    icon: "Zap",
    check: (p) => p.bestCombo >= 10,
  },
];

export function evaluateAchievements(progress: Progress, decks: Deck[]) {
  return ACHIEVEMENTS.filter(
    (a) => !progress.unlockedAchievements.includes(a.id) && a.check(progress, decks),
  );
}

export function gradeFor(pct: number) {
  if (pct >= 97) return "A+";
  if (pct >= 93) return "A";
  if (pct >= 90) return "A-";
  if (pct >= 87) return "B+";
  if (pct >= 83) return "B";
  if (pct >= 80) return "B-";
  if (pct >= 75) return "C+";
  if (pct >= 70) return "C";
  if (pct >= 60) return "D";
  return "F";
}
