/**
 * Deck merging — pure data merge, so it can be unit-tested without the
 * route. Merging used to concatenate questions with no dedup, drop the
 * `srs` map and `suspended` entirely, and build no learning path: merged
 * decks restarted every card as brand new and could hold the same question
 * id twice. This keeps review history, mastery, bookmarks and pauses, and
 * dedupes every id list.
 */
import { createId } from "./id";
import type { SrsCard } from "./srs";
import type { Deck, Question } from "./types";

export interface MergeDecksOptions {
  title: string;
  subject: string;
  color: string;
  now?: number;
}

/** A scheduling card is usable for a merge when its ordering fields are numbers. */
function isSrsCardLike(value: unknown): value is SrsCard {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as SrsCard).reps === "number" &&
    typeof (value as SrsCard).interval === "number" &&
    typeof (value as SrsCard).due === "number"
  );
}

/**
 * The more advanced of two scheduling cards for the same question: more
 * reviews wins, then the longer interval, then the later due date — the
 * card that is further along the schedule.
 */
export function isMoreAdvancedSrsCard(a: SrsCard, b: SrsCard): boolean {
  if (a.reps !== b.reps) return a.reps > b.reps;
  if (a.interval !== b.interval) return a.interval > b.interval;
  return a.due > b.due;
}

const dedupeIds = (values: (string[] | undefined)[]): string[] => [
  ...new Set(values.flatMap((value) => value ?? [])),
];

/**
 * Fuses two or more decks into one new deck. Questions dedupe by id (first
 * wins, so a deck and its remix contribute each shared card once); the
 * `srs` maps merge per question id keeping the more advanced card;
 * `masteredIds`, `bookmarks` and `suspended` dedupe and are kept to ids
 * that survived the merge. The result carries no `learningPath` — the
 * caller builds one from the merged questions (see `doMerge`).
 */
export function mergeDecks(decks: Deck[], options: MergeDecksOptions): Deck {
  const now = options.now ?? Date.now();

  const seen = new Set<string>();
  const questions: Question[] = [];
  for (const deck of decks) {
    for (const question of deck.questions) {
      if (seen.has(question.id)) continue;
      seen.add(question.id);
      questions.push(question);
    }
  }

  const srs: Record<string, SrsCard> = {};
  for (const deck of decks) {
    for (const [id, card] of Object.entries(deck.srs ?? {})) {
      if (!seen.has(id) || !isSrsCardLike(card)) continue;
      const existing = srs[id];
      if (!existing || isMoreAdvancedSrsCard(card, existing)) srs[id] = card;
    }
  }

  const kept = (ids: string[]): string[] => ids.filter((id) => seen.has(id));

  return {
    id: createId("deck"),
    title: options.title,
    subject: options.subject,
    color: options.color,
    tags: dedupeIds(decks.map((d) => d.tags)),
    createdAt: now,
    favorite: false,
    questions,
    masteredIds: kept(dedupeIds(decks.map((d) => d.masteredIds))),
    bookmarks: kept(dedupeIds(decks.map((d) => d.bookmarks))),
    suspended: kept(dedupeIds(decks.map((d) => d.suspended))),
    srs,
    notes: {},
  };
}
