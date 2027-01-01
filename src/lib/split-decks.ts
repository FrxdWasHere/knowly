/**
 * Deck splitting (#34) — pure builders, exported for tests; the route
 * (`deck-tools.tsx`) only wires them to state.
 *
 * A split builds each piece from scratch: only its own questions, with
 * the SRS map, suspended list, bookmarks, notes and mastered ids filtered
 * to those ids, and a freshly built learning path. The original deck's
 * full path, review history and notes must not ride along into every
 * piece, and a question must land in exactly one piece.
 */
import { createId } from "./id";
import { buildLearningPath } from "./learning-paths";
import type { Deck, Question } from "./types";

export type SplitMode = "tags" | "size";

export interface SplitGroup {
  title: string;
  tags: string[];
  questions: Question[];
}

/**
 * Groups a deck's questions for splitting. Tag splits partition: a
 * question carrying two picked tags goes to its FIRST picked tag only, so
 * it lands in exactly one piece; questions matching none of the picked
 * tags form an "other" group. Size splits chunk the deck in order.
 */
export function splitDeckGroups(
  deck: Deck,
  mode: SplitMode,
  size: number,
  pickedTags: string[],
): SplitGroup[] {
  if (mode === "tags") {
    // Partition by position, not question id: a deck carrying two cards
    // under one id (hand-edited / imported) used to lose the second copy
    // entirely — assigned by id, then excluded from the "other" rest too.
    const assigned = new Set<number>();
    const groups = pickedTags.map((tag) => ({
      title: `${deck.title} — ${tag}`,
      tags: [tag],
      questions: deck.questions.filter((q, index) => {
        if (assigned.has(index) || !(q.tags ?? []).includes(tag)) return false;
        assigned.add(index);
        return true;
      }),
    }));
    const rest = deck.questions.filter((_, index) => !assigned.has(index));
    if (rest.length) {
      groups.push({ title: `${deck.title} — other`, tags: [], questions: rest });
    }
    return groups;
  }
  // Floor before chunking: a fractional size duplicated cards across
  // pieces (slice truncates, the loop step does not), and NaN produced
  // one empty piece holding nothing.
  const perDeck = Number.isFinite(size) ? Math.max(1, Math.min(200, Math.floor(size))) : 1;
  const groups: SplitGroup[] = [];
  for (let i = 0; i < deck.questions.length; i += perDeck) {
    groups.push({
      title: `${deck.title} (${Math.floor(i / perDeck) + 1})`,
      tags: deck.tags ?? [],
      questions: deck.questions.slice(i, i + perDeck),
    });
  }
  return groups;
}

/**
 * Builds one split piece from the original deck: fresh id, its questions
 * only, per-question state filtered to those ids, and a freshly built
 * learning path planned over its own cards.
 */
export function buildSplitDeckPiece(original: Deck, group: SplitGroup, color: string): Deck {
  const ids = new Set(group.questions.map((q) => q.id));
  const piece: Deck = {
    ...original,
    id: createId("deck"),
    title: group.title,
    tags: group.tags,
    color,
    questions: group.questions,
    masteredIds: (original.masteredIds ?? []).filter((id) => ids.has(id)),
    bookmarks: (original.bookmarks ?? []).filter((id) => ids.has(id)),
    notes: Object.fromEntries(Object.entries(original.notes ?? {}).filter(([id]) => ids.has(id))),
    srs: Object.fromEntries(Object.entries(original.srs ?? {}).filter(([id]) => ids.has(id))),
    suspended: (original.suspended ?? []).filter((id) => ids.has(id)),
    learningPath: undefined,
  };
  try {
    return {
      ...piece,
      learningPath: buildLearningPath(piece, {
        source: "auto",
        lengthPreset: "regular",
      }),
    };
  } catch (err) {
    console.warn("[DeckTools] Could not build a learning path for the split deck", err);
    return piece;
  }
}

export interface SplitImpact {
  pieceCount: number;
  /** Card count per piece, in piece order. */
  pieceSizes: number[];
  totalCards: number;
  /** Cards in no piece (0 for a partitioning split; surfaced if it ever isn't). */
  cardsLeftOut: number;
}

/** What a split will do, computed before anything is changed. */
export function splitImpact(deck: Deck, groups: SplitGroup[]): SplitImpact {
  const pieces = groups.filter((g) => g.questions.length > 0);
  const placed = pieces.reduce((n, g) => n + g.questions.length, 0);
  return {
    pieceCount: pieces.length,
    pieceSizes: pieces.map((g) => g.questions.length),
    totalCards: deck.questions.length,
    cardsLeftOut: Math.max(0, deck.questions.length - placed),
  };
}
