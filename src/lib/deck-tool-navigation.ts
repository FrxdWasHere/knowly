/**
 * Where a deck-scoped tool (quiz, exam, cram) sends the user when they
 * leave it. The decision is a pure function of whether a deck is locked
 * in — never of the deck id's prefix. A library copy from a share link
 * (`shared-<token>`) is just a deck in the library, so it returns to
 * its deck page exactly like any other deck; a general (unscoped) tool
 * returns home. The caller performs the navigation.
 */
export type DeckToolReturnDestination =
  | { to: "/decks/$deckId"; deckId: string }
  | { to: "/dashboard" };

export function deckToolReturnDestination(deckId?: string): DeckToolReturnDestination {
  if (deckId) return { to: "/decks/$deckId", deckId };
  return { to: "/dashboard" };
}

/**
 * Where a finished quiz goes after save-and-exit. Same rule as
 * deckToolReturnDestination, but the general case returns to the deck
 * list rather than the dashboard.
 */
export type QuizSaveExitDestination =
  | { to: "/decks/$deckId"; deckId: string }
  | { to: "/decks" };

export function quizSaveExitDestination(lockedDeckId?: string): QuizSaveExitDestination {
  if (lockedDeckId) return { to: "/decks/$deckId", deckId: lockedDeckId };
  return { to: "/decks" };
}
