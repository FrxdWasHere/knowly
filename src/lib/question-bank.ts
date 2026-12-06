/**
 * Question bank — a shared pool across the user's LOCAL decks, plus a
 * seeded random draw for endless fresh mixed-subject mock tests.
 * Local-only: the pool is built from `state.decks` on every read, nothing
 * is stored, and no Supabase call is made.
 *
 * Draw rules (judgment calls):
 * - The draw is reproducible from its seed: `seededShuffle` (FNV-1a +
 *   mulberry32, reused from `question-display.ts` — no new RNG) over
 *   the filtered pool, so the same seed + filters + library always
 *   draws the same questions in the same order.
 * - No duplicate question ids inside one draw: the same question can
 *   sit in two decks (copies), so the shuffled pool is deduped by
 *   question id before slicing. The first shuffled occurrence wins.
 * - Asking for more than the pool holds draws the whole pool — the
 *   caller reports `available < requested` instead of failing.
 * - Drawn questions carry their source `deckId` (the same
 *   `{...q, deckId}` shape the quiz engine builds), so the mock's
 *   result attributes answers to the right decks and the gradebook
 *   picks them up.
 */
import { seededShuffle } from "./question-display";
import { isCardActive } from "./srs";
import type { Deck, Difficulty, Question, QuestionType } from "./types";

export interface BankEntry {
  /** The question, tagged with its source deck id (quiz-engine shape). */
  question: Question & { deckId: string };
  deckId: string;
  deckTitle: string;
  deckColor: string;
  subject: string;
  /** Paused in its source deck — filterBank drops these, so a paused card is never drawn or listed. */
  suspended: boolean;
}

export function buildQuestionBank(decks: Deck[]): BankEntry[] {
  const entries: BankEntry[] = [];
  for (const deck of decks) {
    for (const q of deck.questions) {
      entries.push({
        question: { ...q, deckId: deck.id },
        deckId: deck.id,
        deckTitle: deck.title,
        deckColor: deck.color,
        subject: deck.subject,
        suspended: !isCardActive(deck, q.id),
      });
    }
  }
  return entries;
}

export interface BankFilters {
  subjects?: string[];
  deckIds?: string[];
  types?: QuestionType[];
  difficulties?: Difficulty[];
  /** Case-insensitive substring match over question, answer, concept and tags. */
  search?: string;
}

export function filterBank(entries: BankEntry[], filters: BankFilters): BankEntry[] {
  const needle = filters.search?.trim().toLowerCase();
  return entries.filter((entry) => {
    // Paused cards are out of the bank entirely — they are neither listed
    // nor drawn (drawQuestions filters through here).
    if (entry.suspended) return false;
    if (filters.subjects?.length && !filters.subjects.includes(entry.subject)) return false;
    if (filters.deckIds?.length && !filters.deckIds.includes(entry.deckId)) return false;
    if (filters.types?.length && !filters.types.includes(entry.question.type)) return false;
    if (filters.difficulties?.length && !filters.difficulties.includes(entry.question.difficulty)) {
      return false;
    }
    if (needle) {
      const haystack = [
        entry.question.question,
        entry.question.answer,
        entry.question.concept ?? "",
        (entry.question.tags ?? []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

export interface DrawOptions extends BankFilters {
  /** Number of questions to draw. */
  count: number;
  /** Seed the draw is reproducible from — shown on the mock page. */
  seed: string;
}

export interface DrawResult {
  questions: (Question & { deckId: string })[];
  deckIds: string[];
  /** Questions in the filtered pool before dedup/slicing. */
  available: number;
  requested: number;
  seed: string;
}

export function drawQuestions(entries: BankEntry[], options: DrawOptions): DrawResult {
  const filtered = filterBank(entries, options);
  const shuffled = seededShuffle(filtered, options.seed);
  const seen = new Set<string>();
  const questions: (Question & { deckId: string })[] = [];
  for (const entry of shuffled) {
    if (seen.has(entry.question.id)) continue;
    seen.add(entry.question.id);
    questions.push(entry.question);
    if (questions.length >= options.count) break;
  }
  return {
    questions,
    deckIds: [...new Set(questions.map((q) => q.deckId))],
    available: filtered.length,
    requested: options.count,
    seed: options.seed,
  };
}

/** A fresh, human-readable seed for a new mock (e.g. `mock-m1a2b3c4`). */
export function makeMockSeed(): string {
  return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
