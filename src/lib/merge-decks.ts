/**
 * Deck merging — pure data merge, so it can be unit-tested without the
 * route. Merging used to concatenate questions with no dedup, drop the
 * `srs` map and `suspended` entirely, and build no learning path: merged
 * decks restarted every card as brand new and could hold the same question
 * id twice. This keeps review history, mastery, bookmarks, pauses and
 * per-question notes, and dedupes every id list. (Phase 7: notes were
 * still dropped — merging silently deleted every note on every card.)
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

/**
 * A scheduling card is usable for a merge only when every field is a
 * finite number: a NaN `due` (typeof "number") used to pass, and a card
 * with a NaN due date is never due again — it silently leaves rotation.
 */
function isSrsCardLike(value: unknown): value is SrsCard {
  if (!value || typeof value !== "object") return false;
  const card = value as SrsCard;
  return [
    card.ease,
    card.interval,
    card.due,
    card.reps,
    card.lapses,
    card.lastReviewed,
    card.streak,
  ].every((field) => typeof field === "number" && Number.isFinite(field));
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
 * that survived the merge; `notes` carry across the same way (first
 * deck's note wins for a shared question, matching first-wins questions). The result carries no `learningPath` — the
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

  const noteEntries = new Map<string, string>();
  for (const deck of decks) {
    for (const [id, note] of Object.entries(deck.notes ?? {})) {
      if (!seen.has(id) || typeof note !== "string" || noteEntries.has(id)) continue;
      noteEntries.set(id, note);
    }
  }
  const notes: Record<string, string> = Object.fromEntries(noteEntries);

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
    notes,
  };
}

export interface MergeImpact {
  deckCount: number;
  /** Cards across all source decks, counting shared ids once per deck. */
  sourceCards: number;
  /** Cards the merged deck will hold (shared ids de-duplicated). */
  mergedCards: number;
  /** Duplicate copies removed by the de-duplication. */
  duplicatesRemoved: number;
  masteredKept: number;
  bookmarksKept: number;
  suspendedKept: number;
  notesKept: number;
}

/** What a merge will do, computed before anything is changed. */
export function mergeImpact(decks: Deck[]): MergeImpact {
  const ids = new Set<string>();
  let sourceCards = 0;
  for (const deck of decks) {
    sourceCards += deck.questions.length;
    for (const q of deck.questions) ids.add(q.id);
  }
  const keptCount = (lists: (string[] | undefined)[]) =>
    new Set(lists.flatMap((list) => list ?? []).filter((id) => ids.has(id))).size;
  return {
    deckCount: decks.length,
    sourceCards,
    mergedCards: ids.size,
    duplicatesRemoved: sourceCards - ids.size,
    masteredKept: keptCount(decks.map((d) => d.masteredIds)),
    bookmarksKept: keptCount(decks.map((d) => d.bookmarks)),
    suspendedKept: keptCount(decks.map((d) => d.suspended)),
    notesKept: new Set(
      decks.flatMap((d) =>
        Object.entries(d.notes ?? {})
          .filter(([id, note]) => ids.has(id) && typeof note === "string")
          .map(([id]) => id),
      ),
    ).size,
  };
}
