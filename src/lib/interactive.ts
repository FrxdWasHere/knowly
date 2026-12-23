import { decodeCompoundAnswer, decodePairAnswer, encodeCompoundAnswer } from "./compound-answer";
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

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");

/**
 * Serialisers for the legacy interactive widgets. These used to be raw
 * `ITEM_SEP` joins while the graders decoded with the compound-answer
 * codec, so a correct item containing e.g. `\|x\|` was emitted verbatim
 * and then decoded to `|x|` (CodeRabbit PR #94 round 2). Emit through the
 * codec so backslashes, separators and empty items round-trip; ordinary
 * items encode to themselves, so plain answers are unchanged.
 */
export const serializeOrdering = (items: string[]) => encodeCompoundAnswer(items);

/**
 * Decode a compound response, preserving legacy saved responses where that
 * is unambiguous. A pre-codec response is a raw join, so `\|x\| | B` meant
 * the parts `\|x\|` and `B`; the same string is also the codec encoding of
 * `|x|` and `B`. The question's known value pool breaks the tie: the codec
 * reading wins whenever every part is a value the widget could have
 * emitted (the current serialiser), and the raw reading is used only when
 * the codec reading contains values outside the pool while the raw reading
 * fits it exactly — then it can only be a legacy response. Without a pool
 * (free-text parts) the codec reading is authoritative.
 */
export function parseCompoundResponse(
  value: string,
  validParts?: readonly string[],
  isStructurallyValid?: (parts: string[]) => boolean,
): string[] {
  const decoded = decodeCompoundAnswer(value);
  if (!validParts?.length) return decoded;
  const valid = new Set(validParts.map(norm));
  const fits = (parts: string[]) => parts.every((part) => !part.trim() || valid.has(norm(part)));
  // Membership alone is not enough when the widget has structure: with
  // items [\|x\|, |x|] a legacy raw join decodes to [|x|, |x|] — every
  // part is in the pool, yet it is not a permutation the widget could
  // have emitted, while the raw reading is. A structural check (never
  // answer correctness) breaks that tie toward the raw reading.
  const acceptable = (parts: string[]) =>
    fits(parts) && (!isStructurallyValid || isStructurallyValid(parts));
  if (acceptable(decoded)) return decoded;
  const legacy = value.split(ITEM_SEP);
  return acceptable(legacy) ? legacy : decoded;
}

/** True when `parts` is a full permutation of `items` (multiset-equal). */
export const isPermutationOf = (parts: string[], items: readonly string[], normalise = false) => {
  if (parts.length !== items.length) return false;
  const key = (list: readonly string[]) =>
    JSON.stringify([...list].map((part) => (normalise ? norm(part) : part)).sort());
  return key(parts) === key(items);
};

/**
 * Parse a serialised ordering response back into row order, or null when it
 * is not a full ordering of `items` (#30). The ordering widget derives its
 * rows from the parent's `value` through this, so clearing the response
 * reshuffles instead of re-emitting the stale order. Legacy raw-join
 * responses still parse (see parseCompoundResponse).
 */
export function parseOrdering(value: string, items: string[]): string[] | null {
  if (!value) return null;
  const parts = parseCompoundResponse(value, items, (candidate) =>
    isPermutationOf(candidate, items),
  );
  return isPermutationOf(parts, items) ? parts : null;
}

/**
 * Escape one side of a matching pair. Mirrors the compound-answer codec
 * (backslash, pipe, and the pair separator inside a side), plus one case
 * the codec misses: a left side ending in ` =>` would otherwise put a
 * phantom ` => ` ahead of the real separator when joined. The decoder
 * already unescapes `\>` anywhere, so this stays codec-compatible.
 */
const escapePairSide = (side: string, isLeft: boolean): string => {
  const escaped = side.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/ => /g, " =\\> ");
  return isLeft && escaped.endsWith(" =>") ? `${escaped.slice(0, -1)}\\>` : escaped;
};

export const serializeMatching = (pairs: { left: string; right: string }[]) =>
  pairs
    .map((p) => `${escapePairSide(p.left, true)}${PAIR_SEP}${escapePairSide(p.right, false)}`)
    .join(ITEM_SEP);

/**
 * Decode a matching response, with the same legacy rule as
 * parseCompoundResponse: the codec reading wins when every side is a known
 * left/right value; a raw pre-codec join is used only when the codec
 * reading falls outside the known pairs and the raw reading fits them.
 */
export function parsePairResponse(
  value: string,
  validPairs?: readonly { left: string; right: string }[],
): { left: string; right: string }[] {
  const decoded = decodePairAnswer(value);
  if (!validPairs?.length) return decoded;
  const lefts = new Set(validPairs.map((pair) => norm(pair.left)));
  const rights = new Set(validPairs.map((pair) => norm(pair.right)));
  const fits = (pairs: { left: string; right: string }[]) =>
    pairs.every((pair) => lefts.has(norm(pair.left)) && rights.has(norm(pair.right)));
  // Structure, not just membership: the widget assigns each left side at
  // most once, so a decoded reading that collapses two left sides into
  // one (lefts [\|x\|, |x|] decoding to two |x| rows) cannot be what
  // was emitted, while the raw legacy reading keeps them distinct.
  const acceptable = (pairs: { left: string; right: string }[]) =>
    fits(pairs) && new Set(pairs.map((pair) => norm(pair.left))).size === pairs.length;
  if (acceptable(decoded)) return decoded;
  // The pre-codec reader split each chunk on every PAIR_SEP and kept only
  // chunks with exactly two sides; preserve that reading for legacy values.
  const legacy = value
    .split(ITEM_SEP)
    .map((chunk) => chunk.split(PAIR_SEP))
    .filter((parts) => parts.length === 2)
    .map(([left, right]) => ({ left, right }));
  return acceptable(legacy) ? legacy : decoded;
}

/** Matching widget reader: assigned pairs from a serialised response. */
export const parseMatching = (value: string, pairs?: readonly { left: string; right: string }[]) =>
  parsePairResponse(value, pairs);

export const serializeWordBank = (blanks: string[]) => encodeCompoundAnswer(blanks);

/** Word-bank widget reader: filled blanks ("" = unfilled) from a response. */
export const parseWordBank = (value: string, pool?: readonly string[]): string[] =>
  value ? parseCompoundResponse(value, pool) : [];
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
      return q.parts?.length ? encodeCompoundAnswer(q.parts.map((part) => part.answer)) : q.answer;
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
      return (q.items ?? decodeCompoundAnswer(canonicalAnswer(q)))
        .map((it, i) => `${i + 1}. ${it}`)
        .join("  ");
    case "matching":
    case "diagram-labelling":
      return (
        (q.pairs?.length ? q.pairs : decodePairAnswer(canonicalAnswer(q)))
          .map((p) => `${p.left} → ${p.right}`)
          .join("   ·   ") || canonicalAnswer(q)
      );
    case "word-bank":
    case "cloze-passage":
      return (q.blanks ?? decodeCompoundAnswer(canonicalAnswer(q))).join(", ");
    case "ranking":
      return (q.items ?? decodeCompoundAnswer(canonicalAnswer(q)))
        .map((it, i) => `${i + 1}. ${it}`)
        .join("  ");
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

/**
 * Human friendly form of a learner's stored response, for feedback
 * panels and reports. The legacy widget serialisers escape through the
 * compound-answer codec, so displaying the stored string verbatim leaks
 * escapes (`C:\temp` shown as `C:\\temp`). Decode ordering / matching /
 * word-bank (and multiple-select's JSON) for presentation only —
 * storage and grading keep the encoded value. Other types are shown
 * as given. `question` supplies the known pools that disambiguate
 * legacy raw-join responses; without it the codec reading is used.
 */
export function displayResponse(type: QuestionType, given: string, question?: Question): string {
  switch (type) {
    case "multiple-select":
      return parseMultipleSelect(given).join(", ");
    case "ordering": {
      const items = question?.items;
      const parts = parseCompoundResponse(
        given,
        items?.length ? items : undefined,
        items?.length ? (candidate) => isPermutationOf(candidate, items) : undefined,
      );
      return parts.map((part, i) => `${i + 1}. ${part}`).join("  ");
    }
    case "matching": {
      const pairs = parsePairResponse(given, question?.pairs);
      return pairs.length
        ? pairs.map((pair) => `${pair.left} → ${pair.right}`).join("   ·   ")
        : given;
    }
    case "word-bank": {
      const pool = question ? wordBankPool(question) : [];
      return parseCompoundResponse(given, pool.length ? pool : undefined).join(", ");
    }
    default:
      return given;
  }
}

/** Full pool of draggable words for a word-bank question (answers + distractors). */
export function wordBankPool(q: Question): string[] {
  const blanks = q.blanks ?? [];
  const extra = (q.wordBank ?? []).filter((w) => !blanks.includes(w));
  return [...blanks, ...extra];
}

/** Compares a serialised learner response against the expected answer. */
export function checkInteractive(q: Question, given: string): boolean {
  if (!given.trim()) return false;
  // Exam-grade types: binary credit only for a fully correct response;
  // partial credit lives in gradeQuestionFraction (answers.ts).
  if (q.type === "grid-selection") {
    try {
      const got = (JSON.parse(given) as string[]).map(norm).sort();
      const expected = (q.grid?.correct ?? []).map(norm).sort();
      // Fail closed: no correct cells means a malformed question, and
      // "[]" must not auto-pass it (same rule as essay/flashcard).
      if (!expected.length) return false;
      return JSON.stringify(got) === JSON.stringify(expected);
    } catch {
      return false;
    }
  }
  if (q.type === "practical-task") {
    try {
      const checked = JSON.parse(given) as number[];
      const checklist = q.checklist ?? [];
      if (!checklist.length) return false;
      return checklist.every((_, i) => checked.includes(i));
    } catch {
      return false;
    }
  }
  if (q.type === "confidence-mc" || q.type === "odd-one-out") {
    const choice = norm(decodeCompoundAnswer(given)[0] ?? "");
    // An empty choice against an empty (malformed) answer is not a hit.
    return choice !== "" && choice === norm(q.answer);
  }
  if (q.type === "two-tier") {
    const [first, second] = decodeCompoundAnswer(given);
    const firstNorm = norm(first ?? "");
    return (
      firstNorm !== "" &&
      firstNorm === norm(q.answer) &&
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
    // Legacy raw-join responses (pre-codec matching widget) still grade
    // when the codec reading cannot be a selection from these pairs.
    const got = toMap(parsePairResponse(given, q.pairs));
    if (exp.size === 0 || exp.size !== got.size) return false;
    for (const [l, r] of exp) if (got.get(l) !== r) return false;
    return true;
  }
  const expectedParts =
    q.type === "ordering" || q.type === "ranking"
      ? (q.items ?? decodeCompoundAnswer(expected))
      : q.type === "word-bank" || q.type === "cloze-passage"
        ? (q.blanks ?? decodeCompoundAnswer(expected))
        : q.parts?.length
          ? q.parts.map((part) => part.answer)
          : decodeCompoundAnswer(expected);
  const a = expectedParts.map(norm);
  // Only the legacy selection widgets (ordering, word-bank) can carry a
  // pre-codec raw-join response, and only their known pools can tell it
  // apart from a codec response. Free-text types (cloze, parts) and the
  // exam-grade types have always emitted codec responses, so decode only.
  const pool =
    q.type === "ordering" ? expectedParts : q.type === "word-bank" ? wordBankPool(q) : undefined;
  const b = parseCompoundResponse(
    given,
    pool?.length ? pool : undefined,
    // Ordering structure only (a full permutation), never correctness:
    // a valid but wrong legacy order must stay wrong.
    q.type === "ordering"
      ? (candidate) => isPermutationOf(candidate, expectedParts, true)
      : undefined,
  ).map(norm);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
