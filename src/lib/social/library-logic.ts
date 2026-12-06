/**
 * Public deck library — pure rules (Knowly 5.2).
 *
 * No Supabase, no I/O, no store access: everything here is a pure function
 * over plain values, so it is unit-testable in node (see
 * library-logic.test.ts). The data-access half lives in library.ts.
 *
 * Quality guard (deliberately light — see the report for why there is no
 * heavier moderation in v1): a deck only publishes when it has a title
 * inside the DB CHECK (1–200 chars), at least one question, a description
 * within 1000 chars and at most 10 tags. There is no report button or admin
 * takedown in v1 — the schema contract defines no report table — so
 * publishing stays owner-only (RLS) and unpublishing is one tap.
 */

import { parseShareSnapshot, type ShareSnapshot } from "../share-content";
import type { PublishedDeck, PublicProfileSummary } from "./types";

/** Library pages hold 20 decks (contract). */
export const LIBRARY_PAGE_SIZE = 20;

export const MAX_PUBLISH_TITLE_LENGTH = 200;
export const MAX_PUBLISH_DESCRIPTION_LENGTH = 1000;
export const MAX_PUBLISH_TAGS = 10;
export const MIN_PUBLISH_QUESTIONS = 1;

export type PublishValidationResult = { ok: true } | { ok: false; error: string };

/**
 * Client-side publish guard. Mirrors the DB CHECKs on published_decks
 * (title 1–200, question_count >= 0) plus the v1 quality floor: a deck
 * with no questions is not a deck worth listing.
 */
export function validatePublishInput(input: {
  title: string;
  description?: string;
  tags: string[];
  questionCount: number;
}): PublishValidationResult {
  const title = input.title.trim();
  if (title.length === 0) {
    return { ok: false, error: "Give the deck a title before publishing it." };
  }
  if (title.length > MAX_PUBLISH_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Keep the title under ${MAX_PUBLISH_TITLE_LENGTH} characters.`,
    };
  }
  if (input.questionCount < MIN_PUBLISH_QUESTIONS) {
    return { ok: false, error: "A deck needs at least one question before it can be published." };
  }
  if ((input.description ?? "").length > MAX_PUBLISH_DESCRIPTION_LENGTH) {
    return {
      ok: false,
      error: `Keep the description under ${MAX_PUBLISH_DESCRIPTION_LENGTH} characters.`,
    };
  }
  if (input.tags.length > MAX_PUBLISH_TAGS) {
    return { ok: false, error: `Keep it to ${MAX_PUBLISH_TAGS} tags or fewer.` };
  }
  return { ok: true };
}

/**
 * Best-effort owner label for remix attribution. Profiles are only visible
 * to self + friends (RLS), so a stranger's owner usually resolves to null —
 * the caller falls back to the bare "(remix)" title instead of inventing a
 * name.
 */
export function ownerLabelForRemix(
  profile: Pick<PublicProfileSummary, "username" | "display_name"> | null | undefined,
): string | null {
  if (!profile) return null;
  if (profile.username) return `@${profile.username}`;
  if (profile.display_name.trim()) return profile.display_name.trim();
  return null;
}

/**
 * Remix title: `"<title> (remix of <owner>)"` when the owner resolves, else
 * `"<title> (remix)"`. The suffix also keeps a remix from colliding with
 * the original's title in the local library.
 */
export function buildRemixTitle(originalTitle: string, ownerLabel: string | null): string {
  return ownerLabel ? `${originalTitle} (remix of ${ownerLabel})` : `${originalTitle} (remix)`;
}

/** Attribution line prepended to a remixed deck's description. */
export function buildRemixDescription(
  originalTitle: string,
  originalDescription: string,
  ownerLabel: string | null,
): string {
  const attribution = ownerLabel
    ? `Remixed from "${originalTitle}" by ${ownerLabel}.`
    : `Remixed from "${originalTitle}".`;
  const body = originalDescription.trim();
  return body ? `${attribution} ${body}` : attribution;
}

/** Display name for a published deck's owner in the list / preview. */
export function ownerDisplayLabel(
  profile: Pick<PublicProfileSummary, "username" | "display_name"> | null | undefined,
): string {
  const label = ownerLabelForRemix(profile);
  return label ?? "A Knowly student";
}

/**
 * Validate a published row's payload into a ShareSnapshot, or null when it
 * is missing / damaged. Remix and preview must never trust the raw JSON.
 */
export function parsePublishedDeckPayload(payload: unknown): ShareSnapshot | null {
  return parseShareSnapshot(payload);
}

/** First N question prompts of a published deck, for the preview teaser (prompts only, no answers). */
export function samplePublishedQuestions(
  deck: PublishedDeck,
  count = 3,
): { question: string; type: string }[] {
  const snapshot = parsePublishedDeckPayload(deck.payload);
  if (!snapshot?.questions) return [];
  return snapshot.questions.slice(0, count).map((q) => ({ question: q.question, type: q.type }));
}

/** Total pages for a list, so page 0 of an empty library is still 1 page. */
export function libraryPageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}

/** Normalise a subject filter value: blank means "all subjects". */
export function normalizeLibrarySubject(subject: string): string {
  return subject.trim();
}

/**
 * Item 94: public-library text search. The term is trimmed; an empty
 * term means no search filter.
 */
export function normalizeLibrarySearch(query: string): string {
  return query.trim();
}

/**
 * Escape a user term for a PostgREST `ilike` pattern: `%` and `_` are
 * LIKE wildcards and `\` is the LIKE escape, so they are backslash-
 * escaped to match literally. This is the LIKE layer only — the
 * PostgREST `.or()` quoting happens in `buildLibrarySearchOr`.
 */
export function escapeLibrarySearchTerm(term: string): string {
  return term.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * The `.or()` filter for a library text search over the published
 * decks' public text: title and description. Author search is NOT here
 * on purpose — published_decks carries only an owner_id, and profiles
 * are RLS-hidden for strangers, so no client query can match an author
 * name without a server-side change (denormalised owner name or RPC).
 * Returns null when there is nothing to search for.
 */
export function buildLibrarySearchOr(query: string): string | null {
  const term = normalizeLibrarySearch(query);
  if (!term) return null;
  const pattern = `%${escapeLibrarySearchTerm(term)}%`;
  // PostgREST layer: the `.or()` grammar splits on `,` and treats `(`, `)`,
  // `.` and `:` as syntax, so the pattern is wrapped in double quotes (a
  // reserved character inside quotes no longer splits the grammar) and
  // `\` / `"` inside the quotes are backslash-escaped. Raw interpolation
  // into `.or()` breaks silently on a comma in the term — a search for
  // "Last, First" would split into extra conditions and return nothing,
  // with no error surfaced — so the quoting here is load-bearing.
  const quoted = `"${pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return `title.ilike.${quoted},description.ilike.${quoted}`;
}

/**
 * Item 94: the Subject dropdown must list every subject in the library,
 * not just the subjects on the current page. PostgREST has no DISTINCT
 * select, so the subject column is fetched and deduped here — sorted,
 * blanks dropped.
 */
export function distinctLibrarySubjects(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.map((value) => (value ?? "").trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}
