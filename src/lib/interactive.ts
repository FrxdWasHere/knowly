import { decodeCompoundAnswer, decodePairAnswer } from "./compound-answer";
import type { Question, QuestionType } from "./types";

/** Separators used to serialise multi-item answers into the flat `answer` string. */
export const ITEM_SEP = " | ";
export const PAIR_SEP = " => ";
/** Placeholder marking a blank inside a word-bank question. */
export const BLANK_TOKEN = "___";

export const INTERACTIVE_TYPES: QuestionType[] = [
  "multiple-select",
  "ordering",
  "matching",
  "word-bank",
  // Exam-grade structured types (21 Dec 2026): serialised answers, rendered
  // by the shared question input everywhere.
  "passage-set",
  "cloze-passage",
  "multi-part",
  "case-set",
  "source-analysis",
  "diagram-labelling",
  "ranking",
  "two-tier",
  "confidence-mc",
  "grid-selection",
  "odd-one-out",
  "practical-task",
  "table-interpretation",
  "chart-reading",
  "computation",
  "error-spotting",
  "sentence-correction",
  "assertion-reason",
  "short-response",
  "essay",
];

export const isInteractive = (t: QuestionType) => INTERACTIVE_TYPES.includes(t);

/**
 * Types whose answer a raw text box would corrupt (#35): the interactive
 * types serialise their answers (JSON for multiple-select, ` | ` joins
 * for ordering / matching / word-bank) and a multiple-choice answer must
 * stay one of its options. Rewrites of these cards may only change the
 * prompt text, never the answer string.
 */
export const hasStructuredAnswer = (t: QuestionType) => isInteractive(t) || t === "multiple-choice";

export const serializeOrdering = (items: string[]) => items.join(ITEM_SEP);

/**
 * Parse a serialised ordering response back into row order, or null when it
 * is not a full ordering of `items` (#30). The ordering widget derives its
 * rows from the parent's `value` through this, so clearing the response
 * reshuffles instead of re-emitting the stale order.
 */
export function parseOrdering(value: string, items: string[]): string[] | null {
  if (!value) return null;
  const parts = value.split(ITEM_SEP);
  if (parts.length !== items.length) return null;
  const sorted = (list: string[]) => JSON.stringify([...list].sort());
  return sorted(parts) === sorted(items) ? parts : null;
}

export const serializeMatching = (pairs: { left: string; right: string }[]) =>
  pairs.map((p) => `${p.left}${PAIR_SEP}${p.right}`).join(ITEM_SEP);

export const serializeWordBank = (blanks: string[]) => blanks.join(ITEM_SEP);
export const serializeMultipleSelect = (options: string[]) => JSON.stringify(options);

export function parseMultipleSelect(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

/** Number of `___` placeholders in a word-bank prompt. */
export const countBlanks = (text: string) => text.split(BLANK_TOKEN).length - 1;

/** Splits a word-bank prompt into the text segments surrounding each blank. */
export const splitBlanks = (text: string) => text.split(BLANK_TOKEN);

/** The authoritative answer string for a question, derived from structured fields. */
export function canonicalAnswer(q: Question): string {
  switch (q.type) {
    case "multiple-select":
      return serializeMultipleSelect(q.correctOptions ?? parseMultipleSelect(q.answer));
    case "ordering":
      return q.items?.length ? serializeOrdering(q.items) : q.answer;
    case "matching":
      return q.pairs?.length ? serializeMatching(q.pairs) : q.answer;
    case "word-bank":
    case "cloze-passage":
      return q.blanks?.length ? serializeWordBank(q.blanks) : q.answer;
    case "diagram-labelling":
      return q.pairs?.length ? serializeMatching(q.pairs) : q.answer;
    case "ranking":
      return q.items?.length ? serializeOrdering(q.items) : q.answer;
    case "grid-selection":
      return q.grid?.correct?.length ? JSON.stringify(q.grid.correct) : q.answer;
    case "passage-set":
    case "multi-part":
    case "case-set":
    case "source-analysis":
      return q.parts?.length ? q.parts.map((part) => part.answer).join(ITEM_SEP) : q.answer;
    default:
      return q.answer;
  }
}

/** Human friendly answer text used in feedback panels and reports. */
export function displayAnswer(q: Question): string {
  switch (q.type) {
    case "multiple-select":
      return (q.correctOptions ?? parseMultipleSelect(q.answer)).join(", ");
    case "ordering":
      return (q.items ?? canonicalAnswer(q).split(ITEM_SEP))
        .map((it, i) => `${i + 1}. ${it}`)
        .join("  ");
    case "matching":
      return (
        (q.pairs ?? []).map((p) => `${p.left} → ${p.right}`).join("   ·   ") || canonicalAnswer(q)
      );
    case "word-bank":
    case "cloze-passage":
      return (q.blanks ?? canonicalAnswer(q).split(ITEM_SEP)).join(", ");
    case "diagram-labelling":
      return (q.pairs ?? []).map((p) => `${p.left} → ${p.right}`).join("   ·   ") || q.answer;
    case "ranking":
      return (q.items ?? []).map((it, i) => `${i + 1}. ${it}`).join("  ");
    case "grid-selection":
      return (q.grid?.correct ?? []).join(", ");
    case "passage-set":
    case "multi-part":
    case "case-set":
    case "source-analysis":
      return (q.parts ?? []).map((part) => `(${part.label}) ${part.answer}`).join("   ·   ");
    case "two-tier":
      return q.tier2 ? `${q.answer} — because: ${q.tier2.answer}` : q.answer;
    case "computation":
      return q.numeric
        ? `${q.numeric.value}${q.numeric.unit ? ` ${q.numeric.unit}` : ""}${q.numeric.tolerance ? ` (±${q.numeric.tolerance})` : ""}`
        : q.answer;
    case "short-response":
    case "essay":
      return q.rubric?.length
        ? q.rubric.map((r) => `${r.criterion} [${r.points}]`).join("   ·   ")
        : q.answer;
    case "practical-task":
      return (q.checklist ?? []).map((c) => `${c.step} [${c.points}]`).join("   ·   ");
    default:
      return q.answer;
  }
}

/** Full pool of draggable words for a word-bank question (answers + distractors). */
export function wordBankPool(q: Question): string[] {
  const blanks = q.blanks ?? [];
  const extra = (q.wordBank ?? []).filter((w) => !blanks.includes(w));
  return [...blanks, ...extra];
}

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");

/** Compares a serialised learner response against the expected answer. */
export function checkInteractive(q: Question, given: string): boolean {
  if (!given.trim()) return false;
  // Exam-grade types: binary credit only for a fully correct response;
  // partial credit lives in gradeQuestionFraction (answers.ts).
  if (q.type === "grid-selection") {
    try {
      const got = (JSON.parse(given) as string[]).map(norm).sort();
      const expected = (q.grid?.correct ?? []).map(norm).sort();
      return JSON.stringify(got) === JSON.stringify(expected);
    } catch {
      return false;
    }
  }
  if (q.type === "practical-task") {
    try {
      const checked = JSON.parse(given) as number[];
      return (q.checklist ?? []).every((_, i) => checked.includes(i));
    } catch {
      return false;
    }
  }
  if (q.type === "confidence-mc" || q.type === "odd-one-out") {
    return norm(decodeCompoundAnswer(given)[0] ?? "") === norm(q.answer);
  }
  if (q.type === "two-tier") {
    const [first, second] = decodeCompoundAnswer(given);
    return (
      norm(first ?? "") === norm(q.answer) &&
      (!q.tier2 || norm(second ?? "") === norm(q.tier2.answer))
    );
  }
  const expected = canonicalAnswer(q);
  if (q.type === "multiple-select") {
    const correct = (q.correctOptions ?? parseMultipleSelect(expected)).map(norm);
    const selected = parseMultipleSelect(given).map(norm);
    if (!correct.length || correct.length !== selected.length) return false;
    const correctSet = new Set(correct);
    const selectedSet = new Set(selected);
    return (
      correctSet.size === correct.length &&
      selectedSet.size === selected.length &&
      correct.every((option) => selectedSet.has(option))
    );
  }
  if (q.type === "matching" || q.type === "diagram-labelling") {
    const toMap = (pairs: { left: string; right: string }[]) =>
      new Map(pairs.map((pair) => [norm(pair.left), norm(pair.right)] as const));
    const exp = toMap(q.pairs?.length ? q.pairs : decodePairAnswer(expected));
    const got = toMap(decodePairAnswer(given));
    if (exp.size === 0 || exp.size !== got.size) return false;
    for (const [l, r] of exp) if (got.get(l) !== r) return false;
    return true;
  }
  const expectedParts =
    q.type === "ordering" || q.type === "ranking"
      ? (q.items ?? expected.split(ITEM_SEP))
      : q.type === "word-bank" || q.type === "cloze-passage"
        ? (q.blanks ?? expected.split(ITEM_SEP))
        : q.parts?.length
          ? q.parts.map((part) => part.answer)
          : expected.split(ITEM_SEP);
  const a = expectedParts.map(norm);
  const b = decodeCompoundAnswer(given).map(norm);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
