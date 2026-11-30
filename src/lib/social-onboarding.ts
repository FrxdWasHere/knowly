/**
 * Social onboarding helpers (Knowly 5.1).
 *
 * Pure, UI-free rules for the redesigned onboarding flow: username
 * suggestions, the deck a duel/room plays, and which "first social moment"
 * the final step should offer. Everything here is unit-tested in
 * `social-onboarding.test.ts`; the route in
 * `src/routes/_authenticated/onboarding.tsx` calls into the social lib
 * (`src/lib/social/`) for the actual network work and never blocks on it —
 * every social step is skippable and solo offline use works untouched.
 */
import { normalizeUsername, USERNAME_MAX_LENGTH, validateUsername } from "./social/usernames";
import type { SocialErrorCode } from "./social/social-client";

/** A deck as the first-social-moment logic sees it (local deck, by id). */
export interface DuelDeckChoice {
  id: string;
  title: string;
  questionCount: number;
}

/** A friend as the first-social-moment logic sees it. */
export interface SocialFriendChoice {
  id: string;
  displayName: string;
}

/**
 * Suggest a handle from a display name ("Fred De Guzman" -> "fred_de_guzman").
 * Returns "" when no valid handle can be derived (too short, starts with a
 * digit, nothing left after normalisation) — the caller then leaves the
 * field blank instead of suggesting something the DB would reject.
 */
export function suggestUsername(displayName: string): string {
  const normalized = normalizeUsername(displayName);
  if (!normalized) return "";
  const candidate = normalized.slice(0, USERNAME_MAX_LENGTH);
  return validateUsername(candidate).ok ? candidate : "";
}

/** The deck a duel or live room should play: the one with the most questions. */
export function pickDuelDeck(decks: DuelDeckChoice[]): DuelDeckChoice | null {
  let best: DuelDeckChoice | null = null;
  for (const deck of decks) {
    if (deck.questionCount <= 0) continue;
    if (!best || deck.questionCount > best.questionCount) best = deck;
  }
  return best;
}

/**
 * How many questions a duel / room plays from a deck: the whole deck up to
 * 10, so a first duel stays short enough to finish in one sitting.
 */
export function duelQuestionCount(questionCount: number): number {
  return Math.min(10, Math.max(1, questionCount));
}

function randomSuffix(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
}

/**
 * Fresh seed for a duel or room so both sides face the same questions.
 * Format `duel-<base36 time>-<8 hex>`; uniqueness comes from the time +
 * random suffix, and `rematchSeed` in the social lib derives rematches.
 */
export function newDuelSeed(): string {
  return `duel-${Date.now().toString(36)}-${randomSuffix()}`;
}

export type FirstSocialMoment =
  | {
      kind: "duel";
      friendId: string;
      friendName: string;
      deckId: string;
      deckTitle: string;
    }
  | { kind: "room"; deckId: string; deckTitle: string }
  | { kind: "join" }
  | { kind: "invite" }
  | { kind: "solo" };

/**
 * Which single social action the final onboarding step should lead with.
 *
 * Priority is "what can actually happen right now, with the lowest
 * friction": a duel when there is both a friend and a deck (one tap sends
 * it, the friend plays async); a live room when there is a deck but no
 * friend yet (the room code is the invitation — paste it in the class
 * group chat); joining a room when there are friends but no deck (the
 * friend's deck is the game); sharing the invite code when signed in with
 * neither; and plain solo setup when social is off entirely. Join-a-room
 * stays available as a secondary choice whenever signed in — the resolver
 * only picks the lead.
 */
export function resolveFirstSocialMoment(input: {
  signedIn: boolean;
  socialAvailable: boolean;
  friends: SocialFriendChoice[];
  decks: DuelDeckChoice[];
}): FirstSocialMoment {
  if (!input.signedIn || !input.socialAvailable) return { kind: "solo" };
  const deck = pickDuelDeck(input.decks);
  const friend = input.friends[0];
  if (friend && deck) {
    return {
      kind: "duel",
      friendId: friend.id,
      friendName: friend.displayName,
      deckId: deck.id,
      deckTitle: deck.title,
    };
  }
  if (deck) return { kind: "room", deckId: deck.id, deckTitle: deck.title };
  if (friend) return { kind: "join" };
  return { kind: "invite" };
}

/**
 * The short explanation shown on social steps when social is off. Null
 * when social is usable — no explanation needed.
 */
export function socialStepNote(input: {
  signedIn: boolean;
  socialAvailable: boolean;
}): string | null {
  if (!input.socialAvailable) {
    return "Social features need the app's online sync set up — solo study works exactly as before, and you can skip every social step.";
  }
  if (!input.signedIn) {
    return "You're not signed in, so friends, duels and rooms stay off for now — everything here still works solo. Sign in later to claim your handle and add friends.";
  }
  return null;
}

/** Plain-words version of a social error code for onboarding copy. */
export function friendlySocialError(error: SocialErrorCode): string {
  switch (error) {
    case "signed-out":
      return "Sign in to use friends — this step is skippable, and solo study works fine without it.";
    case "unavailable":
      return "Social isn't set up on this device yet — skip this step and add friends later.";
    case "network":
      return "Couldn't reach Knowly right now — check your connection and try again.";
    default:
      return "Something went wrong — try again, or skip this step.";
  }
}
