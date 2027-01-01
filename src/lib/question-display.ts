/**
 * Question display helpers — shuffling choice order for practice and print.
 *
 * CONTRACT
 * --------
 * What is shuffled: ONLY the `options` array, and only for `multiple-choice`
 * and `multiple-select` questions. Everything else — `answer`,
 * `correctOptions`, `items`, `pairs`, `blanks`, `wordBank`, `tutor`,
 * `explanation`, and every other field — is carried over untouched.
 *
 * What is NEVER touched:
 * - `items` (ordering): the array IS the canonical correct order, and
 *   `InteractiveQuestion` already shuffles it for display.
 * - `blanks` / `wordBank` (word-bank): the pool is already shuffled for
 *   display inside `InteractiveQuestion`; grading compares the filled
 *   `blanks` sequence.
 * - `pairs` (matching): the right-hand bank is already shuffled for display;
 *   grading compares left→right maps, order-independent.
 * - `true-false` (binary — there is nothing to shuffle), `flashcard`
 *   (no choices), `fill-blank` / `short-answer` (typed answers).
 * - `error-spotting`: its `options` are the sentence segments in sentence
 *   order — shuffling them destroys the sentence on every surface (Deck
 *   Print, course/module papers, interactive), so they are never shuffled.
 *
 * `shuffleQuestionDisplay` is the print/static counterpart of
 * `shuffleQuestionChoices`: it shuffles EVERY display list — MC/MS options,
 * ordering items, matching lefts AND rights (each with its own seed), and
 * the word-bank pool — while `shuffleQuestionChoices` stays MC/MS-only for
 * the interactive surfaces, whose ordering / matching / word-bank shuffles
 * already live inside `InteractiveQuestion`. The answer key never moves:
 * grading is by option TEXT (multiple-choice), by SET of selected texts
 * (multiple-select), by left→right MAP (matching), by filled-blank SEQUENCE
 * (word-bank) or by the canonical stored order (ordering) — so permuting a
 * display list cannot change a grade, and print answer keys keep rendering
 * `printableAnswer` / `displayAnswer` from the ORIGINAL question.
 *
 * Seed rule: pass a `seed` for static/print surfaces — `seededShuffle` is
 * deterministic, so the same seed always yields the same order and a
 * re-exported worksheet prints identically. Omit the seed for interactive
 * surfaces — each call then does one fresh Math.random Fisher–Yates shuffle.
 *
 * Non-identity rule (`shuffleDisplayList`): a shuffle that comes back in
 * stored order gives the answer away — the stored order IS the answer for
 * ordering items, and the stored word-bank pool lists the blanks first.
 * Any display list that shuffles back to its stored order is therefore
 * reversed, so a displayed list always differs from the stored one (for
 * 2+ items). MC/MS options keep their existing behaviour (no guard) —
 * `shuffleQuestionChoices` is shared with the interactive surfaces.
 *
 * `shuffleQuestionChoices` never mutates its input: shuffled questions are
 * new objects; non-shuffled types are returned as the SAME reference
 * (nothing changed, so there is nothing to copy).
 */
import { shuffleArray } from "./answers";
import { wordBankPool } from "./interactive";
import type { Question } from "./types";

/**
 * Deterministic shuffle: the same seed always yields the same order, so a
 * re-exported worksheet shuffles its ordering/matching/word-bank items the
 * same way instead of leaking the stored (correct) order or changing on
 * every export. FNV-1a hash of the seed feeds a mulberry32 PRNG.
 *
 * Moved here from `docx-utils.ts` (verbatim — algorithm and output
 * unchanged); `docx-utils.ts` re-exports it so existing imports keep
 * working and docx-export output stays byte-identical for the same seeds.
 */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const copy = [...items];
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let state = hash >>> 0;
  const random = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Question types whose `options` may be shuffled for display. */
const SHUFFLEABLE_TYPES: Question["type"][] = [
  "multiple-choice",
  "multiple-select",
  "table-interpretation",
  "chart-reading",
  // NOT error-spotting: its options are sentence segments in order.
  "odd-one-out",
  "two-tier",
  "confidence-mc",
];

/**
 * Shuffle one display list, guaranteeing the result differs from the stored
 * order for 2+ items: a shuffle that lands back in stored order is reversed
 * (the same guard `OrderingQuestion` applies). Single-item and empty lists
 * come back as a fresh copy. The input is never mutated.
 */
export function shuffleDisplayList<T>(items: readonly T[], seed?: string): T[] {
  if (items.length < 2) return [...items];
  const shuffled = seed === undefined ? shuffleArray([...items]) : seededShuffle(items, seed);
  if (shuffled.every((value, index) => value === items[index])) return [...shuffled].reverse();
  return shuffled;
}

/**
 * Return a question with EVERY display list shuffled: MC/MS options,
 * ordering items, matching lefts AND rights (each with its own seed), and
 * the word-bank pool (blanks + distractors, as the interactive widget
 * shows it). Print/static surfaces pass a seed (the question id); the
 * per-list seed suffixes match `flashcardDisplay` in
 * `deck-flashcards.tsx`, so every paper shuffles a question the same way.
 * The input is never mutated; `answer`, `correctOptions`, `items`' canonical
 * order, `pairs`' canonical mapping and `blanks` are all preserved on the
 * returned copy — only the display order changes, and grading (by text, set,
 * map or sequence) cannot tell the difference. Types with nothing to shuffle
 * come back as the SAME reference.
 */
export function shuffleQuestionDisplay(question: Question, seed?: string): Question {
  const id = seed ?? question.id;
  switch (question.type) {
    case "multiple-choice":
    case "multiple-select":
    case "table-interpretation":
    case "chart-reading":
    case "odd-one-out":
    case "confidence-mc":
      return shuffleQuestionChoices(question, seed);
    case "two-tier": {
      const tier1 = shuffleQuestionChoices(question, seed);
      if (!question.tier2 || question.tier2.options.length < 2) return tier1;
      return {
        ...tier1,
        tier2: {
          ...question.tier2,
          options: shuffleDisplayList(
            question.tier2.options,
            seed === undefined ? undefined : `${id}-tier2`,
          ),
        },
      };
    }
    case "passage-set":
    case "case-set":
    case "source-analysis":
    case "multi-part": {
      if (!question.parts?.some((part) => (part.options?.length ?? 0) >= 2)) return question;
      return {
        ...question,
        parts: question.parts.map((part, pi) =>
          part.options && part.options.length >= 2
            ? {
                ...part,
                options: shuffleDisplayList(
                  part.options,
                  seed === undefined ? undefined : `${id}-part-${pi}`,
                ),
              }
            : part,
        ),
      };
    }
    case "ranking":
    case "ordering": {
      const items = question.items ?? [];
      if (items.length < 2) return question;
      return {
        ...question,
        items: shuffleDisplayList(items, seed === undefined ? undefined : `${id}-order`),
      };
    }
    case "matching": {
      const pairs = question.pairs ?? [];
      if (pairs.length < 2) return question;
      const lefts = shuffleDisplayList(
        pairs.map((pair) => pair.left),
        seed === undefined ? undefined : `${id}-match-left`,
      );
      const rights = shuffleDisplayList(
        pairs.map((pair) => pair.right),
        seed === undefined ? undefined : `${id}-match`,
      );
      return {
        ...question,
        pairs: pairs.map((pair, index) => ({
          left: lefts[index] ?? pair.left,
          right: rights[index] ?? pair.right,
        })),
      };
    }
    case "word-bank": {
      const pool = wordBankPool(question);
      if (pool.length < 2) return question;
      return {
        ...question,
        wordBank: shuffleDisplayList(pool, seed === undefined ? undefined : `${id}-bank`),
      };
    }
    default:
      return question;
  }
}

/**
 * Return a question with its `options` shuffled for display. Only
 * multiple-choice and multiple-select are shuffled; every other type is
 * returned unchanged (same reference). The input is never mutated: a
 * shuffled question is a new object whose `options` is a fresh permuted
 * array — duplicate option texts are permuted by INDEX, never deduped.
 *
 * @param question the question to display
 * @param seed when provided, the shuffle is deterministic via
 *   `seededShuffle` (print/static surfaces); when omitted, one fresh
 *   Math.random Fisher–Yates shuffle per call (interactive surfaces)
 */
export function shuffleQuestionChoices(question: Question, seed?: string): Question {
  if (!SHUFFLEABLE_TYPES.includes(question.type)) return question;
  const options = question.options;
  if (!options || options.length < 2) return question;
  const shuffled = seed === undefined ? shuffleArray(options) : seededShuffle(options, seed);
  return { ...question, options: shuffled };
}

/**
 * Interactive-surface counterpart of `shuffleQuestionDisplay`: shuffles
 * every option list the widget renders in stored order — top-level options,
 * two-tier tier 2, and multi-part part options — while leaving matching
 * pairs, ordering items and the word-bank pool canonical, because
 * `InteractiveQuestion` shuffles those lists itself and derives grading
 * from the canonical stored order/mapping. Feeding it the print display
 * copy (lefts/rights permuted independently) would corrupt that mapping.
 */
export function shuffleInteractiveDisplay(question: Question): Question {
  switch (question.type) {
    case "two-tier":
    case "passage-set":
    case "case-set":
    case "source-analysis":
    case "multi-part":
      return shuffleQuestionDisplay(question);
    default:
      return shuffleQuestionChoices(question);
  }
}

/**
 * Options a Hint may strike through (#21). Only multiple-choice questions
 * support elimination: their `answer` is a single option text, so every
 * other option is genuinely wrong. For multiple-select the stored `answer`
 * is the JSON serialisation of `correctOptions`, never equal to any single
 * option — filtering against it used to put every option, correct ones
 * included, in the "wrong" pool. Multiple-select therefore returns no
 * eliminable options and the hint shows the text hint only, mirroring
 * the quiz engine's multiple-choice-only 50/50.
 */
export function hintEliminableOptions(question: Question, eliminated: string[]): string[] {
  if (question.type !== "multiple-choice" || !question.options) return [];
  return question.options.filter(
    (option) => option !== question.answer && !eliminated.includes(option),
  );
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The letter (A/B/C/…) of the correct option in a DISPLAY copy of a
 * question — what print answer keys use so the key letter matches the
 * printed order. Only multiple-choice has a single correct option:
 * returns `undefined` for multiple-select and every other type, and when
 * the answer text is not found among the display options (compared by
 * trimmed, case-insensitive text).
 *
 * @param question the original question (source of the correct `answer`)
 * @param display the shuffled copy actually shown (source of the option order)
 */
export function displayAnswerLetter(question: Question, display: Question): string | undefined {
  if (question.type !== "multiple-choice") return undefined;
  const options = display.options;
  if (!options) return undefined;
  const answer = question.answer.trim().toLowerCase();
  const index = options.findIndex((option) => option.trim().toLowerCase() === answer);
  if (index === -1 || index >= LETTERS.length) return undefined;
  return LETTERS[index];
}
