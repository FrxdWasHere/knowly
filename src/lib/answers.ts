import { checkInteractive, isInteractive } from "./interactive";
import { QUESTION_TYPE_DEFS } from "./question-types";
import type { Question } from "./types";

const normalize = (v: string) =>
  v
    .toLowerCase()
    .trim()
    .replace(/[.,;:!?"'`]/g, "")
    .replace(/\s+/g, " ");

/** Lightweight similarity for short answers (token overlap). */
export function similarity(a: string, b: string) {
  const at = new Set(normalize(a).split(" ").filter(Boolean));
  const bt = new Set(normalize(b).split(" ").filter(Boolean));
  if (!at.size || !bt.size) return 0;
  let hits = 0;
  at.forEach((t) => {
    if (bt.has(t)) hits += 1;
  });
  return hits / Math.max(at.size, bt.size);
}

/** Strict numeric parse: "72 km/h" and "1,200" parse; "1e3" is 1000, "" is NaN (never 0). */
export function parseNumericAnswer(given: string): number {
  const match = given.replace(/,/g, "").match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  return match ? Number(match[0]) : NaN;
}

export function checkAnswer(question: Question, given: string): boolean {
  // Tolerant graders first: these types are also "interactive" for rendering,
  // but binary grading must use tolerance/similarity, not exact serialised
  // string match (computation "72.0" must equal 72 everywhere, not just exams).
  if (
    question.type === "computation" ||
    question.type === "sentence-correction" ||
    question.type === "table-interpretation" ||
    question.type === "chart-reading" ||
    question.type === "error-spotting" ||
    question.type === "assertion-reason" ||
    question.type === "short-response" ||
    question.type === "essay"
  ) {
    // fall through to the switch below
  } else if (isInteractive(question.type)) {
    return checkInteractive(question, given);
  }
  const g = normalize(given);
  const a = normalize(question.answer);
  if (!g) return false;
  switch (question.type) {
    case "multiple-choice":
    case "multiple-select":
    case "true-false":
      return g === a;
    case "fill-blank":
      return g === a || similarity(given, question.answer) >= 0.8;
    case "short-answer":
      return g === a || similarity(given, question.answer) >= 0.55;
    case "table-interpretation":
    case "chart-reading":
    case "error-spotting":
    case "assertion-reason":
      return g === a;
    case "sentence-correction":
    case "short-response":
      return g === a || similarity(given, question.answer) >= 0.8;
    case "essay":
      // Self-marked against a rubric; never auto-passed by typed text.
      return false;
    case "computation": {
      if (!question.numeric) return g === a;
      const value = parseNumericAnswer(given);
      return (
        Number.isFinite(value) &&
        Math.abs(value - question.numeric.value) <= (question.numeric.tolerance ?? 0)
      );
    }
    case "flashcard":
      // Flashcards are self-graded ("Got it / Missed it") and must never be
      // auto-passed by a typed answer: returning false here is fail-closed
      // for any caller that still routes one through checkAnswer.
      return false;
    default:
      return g === a;
  }
}

export function questionFeedbackExplanation(
  question: Question,
  given: string | undefined,
  correct: boolean,
): string | undefined {
  if (
    question.type === "multiple-choice" ||
    question.type === "multiple-select" ||
    question.type === "true-false"
  ) {
    if (correct) {
      return question.tutor?.whyCorrect || question.explanation;
    }

    const normalizedGiven = given?.trim().toLowerCase();
    const optionExplanation = normalizedGiven
      ? question.tutor?.whyWrong?.find(
          (entry) => entry.option.trim().toLowerCase() === normalizedGiven,
        )?.why
      : undefined;
    return optionExplanation || question.incorrectExplanation || question.explanation;
  }

  return correct ? question.explanation : question.incorrectExplanation || question.explanation;
}

export function questionOptionExplanation(question: Question, option: string): string | undefined {
  const isCorrect =
    question.type === "multiple-select"
      ? (question.correctOptions?.some(
          (correct) => correct.trim().toLowerCase() === option.trim().toLowerCase(),
        ) ?? false)
      : option.trim().toLowerCase() === question.answer.trim().toLowerCase();
  if (isCorrect) {
    return question.tutor?.whyCorrect || question.explanation;
  }
  const normalizedOption = option.trim().toLowerCase();
  const wrongOptionExplanation = question.tutor?.whyWrong?.find(
    (entry) => entry.option.trim().toLowerCase() === normalizedOption,
  )?.why;
  return (
    wrongOptionExplanation ||
    (question.type === "true-false" ? question.incorrectExplanation : undefined)
  );
}

export function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const TYPE_LABELS: Record<string, string> = Object.fromEntries(
  QUESTION_TYPE_DEFS.map((d) => [d.id, d.label]),
);

export function formatDuration(ms: number) {
  const totalSeconds = Math.round(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

/**
 * Local calendar day key (`YYYY-MM-DD`). Uses the user's local date rather than
 * UTC so streaks and daily goals roll over at local midnight, not 00:00 UTC.
 * The zero-padded format keeps plain string comparison meaningful.
 */
export const dayKey = (d: Date | number = new Date()) => {
  const date = new Date(d);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * Fraction of an item's points earned, 0–1. Binary types are all-or-nothing;
 * structured types (matching, ordering, word-bank, multi-part, cloze-style
 * blanks) earn partial credit per correct part. Self-marked types (essay /
 * rubric / flashcard) take the learner's own fraction when supplied and
 * otherwise earn nothing automatically — never auto-passed.
 */
export function gradeQuestionFraction(
  question: Question,
  given: string,
  selfMarkFraction?: number,
): number {
  if (!given.trim() && selfMarkFraction === undefined) return 0;
  switch (question.type) {
    case "cloze-passage": {
      const expected = question.blanks ?? [];
      if (!expected.length) break;
      const got = given.split(" | ");
      const hits = expected.filter(
        (e, i) => (got[i] ?? "").trim().toLowerCase() === e.trim().toLowerCase(),
      ).length;
      return hits / expected.length;
    }
    case "diagram-labelling": {
      const pairs = question.pairs ?? [];
      if (!pairs.length) break;
      const got = new Map(
        given
          .split(" | ")
          .map((c) => c.split(" => "))
          .filter((x) => x.length === 2)
          .map(([l, r]) => [l.trim().toLowerCase(), r.trim().toLowerCase()] as const),
      );
      const hits = pairs.filter(
        (pair) => got.get(pair.left.trim().toLowerCase()) === pair.right.trim().toLowerCase(),
      ).length;
      return hits / pairs.length;
    }
    case "ranking": {
      const expected = question.items ?? [];
      if (!expected.length) break;
      const got = given.split(" | ");
      // Partial credit: pairs in the correct relative order (Kendall-style),
      // so one swap costs a little, a reversal costs everything.
      let totalPairs = 0;
      let rightPairs = 0;
      for (let i = 0; i < expected.length; i++)
        for (let j = i + 1; j < expected.length; j++) {
          totalPairs += 1;
          const gi = got.findIndex(
            (g) => g.trim().toLowerCase() === expected[i].trim().toLowerCase(),
          );
          const gj = got.findIndex(
            (g) => g.trim().toLowerCase() === expected[j].trim().toLowerCase(),
          );
          if (gi !== -1 && gj !== -1 && gi < gj) rightPairs += 1;
        }
      return totalPairs ? rightPairs / totalPairs : 0;
    }
    case "two-tier": {
      const [first, second] = given.split(" | ");
      let earned = 0;
      if (first && first.trim().toLowerCase() === question.answer.trim().toLowerCase())
        earned += 0.5;
      if (
        question.tier2 &&
        second &&
        second.trim().toLowerCase() === question.tier2.answer.trim().toLowerCase()
      )
        earned += 0.5;
      return earned;
    }
    case "confidence-mc": {
      const [choice, confRaw] = given.split(" | ");
      const confidence = Math.min(3, Math.max(1, Number(confRaw) || 1));
      const correct = (choice ?? "").trim().toLowerCase() === question.answer.trim().toLowerCase();
      return correct ? 0.6 + (0.4 * confidence) / 3 : Math.max(0, 0.3 - 0.1 * confidence);
    }
    case "grid-selection": {
      const correct = question.grid?.correct ?? [];
      if (!correct.length) break;
      let got: string[] = [];
      try {
        const parsed: unknown = JSON.parse(given);
        got = Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        got = given.split(" | ").filter(Boolean);
      }
      const normSet = new Set(correct.map((c) => c.trim().toLowerCase()));
      const unique = [...new Set(got.map((g) => g.trim().toLowerCase()))];
      const hits = unique.filter((g) => normSet.has(g)).length;
      const wrong = unique.length - hits;
      return Math.min(1, Math.max(0, (hits - wrong) / correct.length));
    }
    case "odd-one-out": {
      const [choice, justification] = given.split(" | ");
      const picked = (choice ?? "").trim().toLowerCase() === question.answer.trim().toLowerCase();
      if (!picked) return 0;
      // Choice is auto-graded; justification earns its share when present and
      // on-topic (token overlap with the model justification), else self-mark.
      if (selfMarkFraction !== undefined)
        return 0.7 + 0.3 * Math.min(1, Math.max(0, selfMarkFraction));
      const model = question.explanation ?? "";
      return justification?.trim()
        ? 0.7 + 0.3 * Math.min(1, similarity(justification, model) * 2)
        : 0.7;
    }
    case "practical-task": {
      const checklist = question.checklist ?? [];
      if (!checklist.length) break;
      let checked: number[] = [];
      try {
        const parsed: unknown = JSON.parse(given);
        checked = Array.isArray(parsed) ? parsed.map(Number) : [];
      } catch {
        checked = [];
      }
      const possible = checklist.reduce((sum, c) => sum + c.points, 0);
      const earned = checklist.reduce((sum, c, i) => sum + (checked.includes(i) ? c.points : 0), 0);
      return possible ? earned / possible : 0;
    }
    case "short-response":
    case "essay":
      return selfMarkFraction === undefined ? 0 : Math.min(1, Math.max(0, selfMarkFraction));
    default:
      break;
  }
  if (question.parts?.length) {
    let earned = 0;
    let possible = 0;
    const answers = given.split(" | ");
    question.parts.forEach((part, i) => {
      const pts = part.points ?? 1;
      possible += pts;
      const sub: Question = {
        ...question,
        type: part.options?.length ? "multiple-choice" : "short-answer",
        question: part.question,
        answer: part.answer,
        options: part.options,
        parts: undefined,
      };
      if (checkAnswer(sub, answers[i] ?? "")) earned += pts;
    });
    return possible ? earned / possible : 0;
  }
  if (question.numeric) {
    const value = parseNumericAnswer(given);
    if (!Number.isFinite(value)) return 0;
    const tolerance = question.numeric.tolerance ?? 0;
    return Math.abs(value - question.numeric.value) <= tolerance ? 1 : 0;
  }
  if (question.rubric?.length || question.type === "flashcard") {
    return selfMarkFraction === undefined ? 0 : Math.min(1, Math.max(0, selfMarkFraction));
  }
  if (
    question.type === "matching" ||
    question.type === "ordering" ||
    question.type === "word-bank" ||
    question.type === "multiple-select"
  ) {
    if (checkAnswer(question, given)) return 1;
    // Partial credit: fraction of parts in the right place / selected.
    const expected =
      question.type === "matching"
        ? (question.pairs ?? []).map((p) => `${p.left} => ${p.right}`)
        : question.type === "ordering"
          ? (question.items ?? [])
          : question.type === "word-bank"
            ? (question.blanks ?? [])
            : (question.correctOptions ?? []);
    if (!expected.length) return 0;
    let got: string[] = [];
    if (question.type === "multiple-select") {
      try {
        const parsed: unknown = JSON.parse(given);
        got = Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        got = [];
      }
      const unique = [...new Set(got.map((g) => g.trim().toLowerCase()))];
      const hits = unique.filter((g) =>
        expected.some((e) => e.trim().toLowerCase() === g),
      ).length;
      const wrong = unique.length - hits;
      return Math.min(1, Math.max(0, (hits - wrong) / expected.length));
    }
    got = given.split(" | ");
    const hits = expected.filter(
      (e, i) => (got[i] ?? "").trim().toLowerCase() === e.trim().toLowerCase(),
    ).length;
    return hits / expected.length;
  }
  return checkAnswer(question, given) ? 1 : 0;
}
