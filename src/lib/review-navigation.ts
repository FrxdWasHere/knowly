/** Where Review should send the user when they leave a session. */
export type ReviewReturnDestination =
  { to: "/decks/$deckId"; deckId: string } | { to: "/dashboard" };

/**
 * A review launched from a deck (including a shared deck, whose id starts
 * with `shared-`) goes back to that deck; a general review goes home.
 * Previously every non-shared review returned to the dashboard, stranding
 * users who had come from a deck page.
 */
export function reviewReturnDestination(deckFilter?: string): ReviewReturnDestination {
  if (deckFilter) return { to: "/decks/$deckId", deckId: deckFilter };
  return { to: "/dashboard" };
}

export function reviewReturnLabel(deckFilter?: string): string {
  return deckFilter ? "Back to deck" : "Return home";
}

/**
 * The empty-state message for a review with nothing due. A deck-scoped
 * review names that deck whatever its id is — a library copy from a
 * share link (`shared-<token>`) is just a deck in the library, so there
 * is no shared-specific wording here.
 */
export function reviewEmptyStateMessage(
  deckFilter: string | undefined,
  weakMode: boolean,
): string {
  if (weakMode) {
    return deckFilter
      ? "This deck has no review history yet. Study it first, and cards you find difficult will show up here."
      : "Nothing in your library is lapsing or shaky right now. Study more cards and any trouble spots will show up here.";
  }
  return "Nothing is due right now. Come back when the next card is ready, or study a deck ahead of time.";
}

/**
 * A `deck` query param that names no local deck. No exemption for
 * `shared-` ids: the share flow adds the viewer copy to the library
 * before navigating here (see `openDeckTool` in shared-resource-view),
 * so a `shared-<token>` deck that is actually in the library is found
 * by the id check, and one that isn't is genuinely missing — same as
 * any other deleted deck.
 */
export function isUnknownReviewDeck(
  deckFilter: string | undefined,
  deckIds: readonly string[],
): boolean {
  return Boolean(deckFilter && !deckIds.includes(deckFilter));
}
