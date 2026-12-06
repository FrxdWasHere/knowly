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
 *
 * Why grading stays correct: grading is by option TEXT, not position.
 * `checkAnswer` compares the given text to `question.answer` (multiple-choice)
 * and `checkInteractive` compares SETS of selected texts to `correctOptions`
 * (multiple-select), so permuting `options` cannot change a grade. The
 * `answer` / `correctOptions` fields are never rewritten — only the display
 * order of the options changes.
 *
 * Seed rule: pass a `seed` for static/print surfaces — `seededShuffle` is
 * deterministic, so the same seed always yields the same order and a
 * re-exported worksheet prints identically. Omit the seed for interactive
 * surfaces — each call then does one fresh Math.random Fisher–Yates shuffle.
 *
 * `shuffleQuestionChoices` never mutates its input: shuffled questions are
 * new objects; non-shuffled types are returned as the SAME reference
 * (nothing changed, so there is nothing to copy).
 */
import { shuffleArray } from "./answers";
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
const SHUFFLEABLE_TYPES: Question["type"][] = ["multiple-choice", "multiple-select"];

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
