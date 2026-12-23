import { decodeCompoundAnswer, decodePairAnswer } from "./compound-answer";
import {
  checkInteractive,
  isInteractive,
  isPermutationOf,
  parseCompoundResponse,
  parsePairResponse,
  wordBankPool,
} from "./interactive";
import { QUESTION_TYPE_DEFS } from "./question-types";
import type { Question } from "./types";

// Decimal points are meaning, not punctuation: "1.2" must never normalise
// to "12" (a table/chart option "12" would pass for the answer "1.2"), and
// a leading ".5" must stay distinct from "5". Park them behind a sentinel
// while the other punctuation is stripped, then restore them.
const DECIMAL_POINT = "\u0000";
const normalize = (v: string) =>
  v
    .toLowerCase()
    .trim()
    .replace(/(\d)\.(?=\d)/g, `$1${DECIMAL_POINT}`)
    .replace(/(^|[\s-])\.(?=\d)/g, `$1${DECIMAL_POINT}`)
    .replace(/[.,;:!?"'`]/g, "")
    // eslint-disable-next-line no-control-regex -- sentinel round-trip, see DECIMAL_POINT above
    .replace(/\u0000/g, ".")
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
  const cleaned = given.replace(/,/g, "");
  // A simple fraction is its value: "1/2" is 0.5, never its numerator 1
  // (Phase 11 — the plain number match below read the numerator, so a
  // fraction answer passed against 1 and failed against 0.5). Only when
  // the fraction leads the answer, so "72 km/h" stays 72.
  const fraction = cleaned.match(/^\s*(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator !== 0) return Number(fraction[1]) / denominator;
  }
  // Leading-decimal forms count too: ".5" is 0.5 and "-.5" is -0.5, never 5.
  const match = cleaned.match(/-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
  return match ? Number(match[0]) : NaN;
}

/**
 * Tokens with punctuation and case intact (only wrapping quotes/brackets
 * shed). Sentence correction is judged on these: a punctuation- or
 * capitalisation-only fix must be visible, not normalised away.
 */
const punctTokens = (v: string) =>
  v
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/^["“”([{]+/, "").replace(/["“”)\]}]+$/, ""))
    .filter(Boolean);

/** Tokens in `a` beyond their multiplicity in `b` (multiset difference). */
function multisetDiff(a: string[], b: string[]): string[] {
  const counts = new Map<string, number>();
  for (const t of b) counts.set(t, (counts.get(t) ?? 0) + 1);
  const out: string[] = [];
  for (const t of a) {
    const left = counts.get(t) ?? 0;
    if (left > 0) counts.set(t, left - 1);
    else out.push(t);
  }
  return out;
}

/**
 * Sentence correction: token similarity alone passes the unchanged error
 * (8 of 9 tokens already match the corrected sentence), so similarity is
 * necessary but not sufficient. When the erroneous sentence is embedded in
 * the question/stimulus (it shares most tokens with the model correction),
 * the diff between them defines the fix: every corrected token must appear
 * in the response and no error token may survive beyond its count in the
 * model. That also keeps punctuation-only corrections distinguishable.
 */
function checkSentenceCorrection(question: Question, given: string): boolean {
  const answerTokens = punctTokens(question.answer);
  const givenTokens = punctTokens(given);
  if (givenTokens.join(" ") === answerTokens.join(" ")) return true;
  if (similarity(given, question.answer) < 0.8) return false;
  let original: string[] | null = null;
  let bestShare = 0;
  // Detect the embedded erroneous sentence by normalised containment (a
  // punctuation-only fix shares almost no punctuated tokens with the
  // original, but every normalised one); diff on punctuated tokens below.
  const answerNorm = normalize(question.answer).split(" ").filter(Boolean);
  for (const candidate of [question.question, question.stimulus ?? ""]) {
    if (!candidate.trim()) continue;
    const normTokens = normalize(candidate).split(" ").filter(Boolean);
    const shared = answerNorm.length - multisetDiff(answerNorm, normTokens).length;
    const share = answerNorm.length ? shared / answerNorm.length : 0;
    if (share > bestShare) {
      bestShare = share;
      original = punctTokens(candidate);
    }
  }
  // No embedded erroneous sentence to diff against (e.g. it lives in an
  // image or a passage the answer barely overlaps): similarity decides.
  if (!original || bestShare < 0.5) return true;
  const added = multisetDiff(answerTokens, original);
  if (multisetDiff(added, givenTokens).length) return false;
  const removed = multisetDiff(original, answerTokens);
  for (const token of new Set(removed)) {
    const inGiven = givenTokens.filter((t) => t === token).length;
    const inAnswer = answerTokens.filter((t) => t === token).length;
    if (inGiven > inAnswer) return false;
  }
  return true;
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
      return checkSentenceCorrection(question, given);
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
      const got = decodeCompoundAnswer(given);
      const hits = expected.filter(
        (e, i) => (got[i] ?? "").trim().toLowerCase() === e.trim().toLowerCase(),
      ).length;
      return hits / expected.length;
    }
    case "diagram-labelling": {
      const pairs = question.pairs ?? [];
      if (!pairs.length) break;
      const got = new Map(
        decodePairAnswer(given).map(
          (pair) => [pair.left.trim().toLowerCase(), pair.right.trim().toLowerCase()] as const,
        ),
      );
      const hits = pairs.filter(
        (pair) => got.get(pair.left.trim().toLowerCase()) === pair.right.trim().toLowerCase(),
      ).length;
      return hits / pairs.length;
    }
    case "ranking": {
      const expected = question.items ?? [];
      if (!expected.length) break;
      const got = decodeCompoundAnswer(given);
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
      const [first, second] = decodeCompoundAnswer(given);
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
      const [choice, confRaw] = decodeCompoundAnswer(given);
      // Confidence alone earns nothing: " | 1" with no choice chosen is a
      // blank answer, not a low-confidence wrong one worth ~0.2.
      if (!choice?.trim()) return 0;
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
        got = decodeCompoundAnswer(given).filter(Boolean);
      }
      const normSet = new Set(correct.map((c) => c.trim().toLowerCase()));
      const unique = [...new Set(got.map((g) => g.trim().toLowerCase()))];
      const hits = unique.filter((g) => normSet.has(g)).length;
      const wrong = unique.length - hits;
      return Math.min(1, Math.max(0, (hits - wrong) / correct.length));
    }
    case "odd-one-out": {
      const [choice, justification] = decodeCompoundAnswer(given);
      const picked =
        (choice ?? "").trim() !== "" &&
        (choice ?? "").trim().toLowerCase() === question.answer.trim().toLowerCase();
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
    const answers = decodeCompoundAnswer(given);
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
      const hits = unique.filter((g) => expected.some((e) => e.trim().toLowerCase() === g)).length;
      const wrong = unique.length - hits;
      return Math.min(1, Math.max(0, (hits - wrong) / expected.length));
    }
    if (question.type === "matching") {
      // Partial credit by mapping identity, not position: answering only
      // "B => 2" earns its pair even though it sits in slot 1. (Ordering
      // and word-bank below stay positional — there, position IS meaning.)
      const chosen = new Map(
        parsePairResponse(given, question.pairs).map(
          (pair) => [pair.left.trim().toLowerCase(), pair.right.trim().toLowerCase()] as const,
        ),
      );
      const pairs = question.pairs ?? [];
      const hits = pairs.filter(
        (pair) => chosen.get(pair.left.trim().toLowerCase()) === pair.right.trim().toLowerCase(),
      ).length;
      return hits / expected.length;
    }
    // Legacy raw-join responses from the pre-codec widgets still earn
    // partial credit when the codec reading cannot be a selection from
    // the question's pool (see parseCompoundResponse in interactive.ts);
    // new widget responses are codec-encoded and decode as themselves.
    // (Matching above reads parsePairResponse instead, so this is only
    // computed for ordering/word-bank.) Ordering also needs the
    // structural permutation check binary grading uses: with items
    // [\|x\|, |x|, C] a legacy wrong order's codec reading duplicates
    // |x| — every part is in the pool, so membership alone kept the
    // codec reading and over-credited a position the learner missed.
    // Word-bank has no such structure (blanks repeat, distractors sit
    // unused), so it stays membership-only.
    got = parseCompoundResponse(
      given,
      question.type === "ordering" ? question.items : wordBankPool(question),
      question.type === "ordering" && question.items?.length
        ? (candidate) => isPermutationOf(candidate, question.items ?? [], true)
        : undefined,
    );
    const hits = expected.filter(
      (e, i) => (got[i] ?? "").trim().toLowerCase() === e.trim().toLowerCase(),
    ).length;
    return hits / expected.length;
  }
  return checkAnswer(question, given) ? 1 : 0;
}
