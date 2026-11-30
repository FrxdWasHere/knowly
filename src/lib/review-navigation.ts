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

/** A `deck` query param that names no local deck (shared decks exempt). */
export function isUnknownReviewDeck(
  deckFilter: string | undefined,
  deckIds: readonly string[],
): boolean {
  return Boolean(deckFilter && !deckFilter.startsWith("shared-") && !deckIds.includes(deckFilter));
}
