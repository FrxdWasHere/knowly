/**
 * Duel deck resolution (Knowly 5.1 worker 4).
 *
 * Turns a duel's `deck_snapshot_id` into a local deck both sides can play.
 * See `social-helpers.ts` for the encoding contract (`share:<token>` primary,
 * `local:<deckId>` fallback, bare ids tolerated).
 *
 * Share path — the existing share machinery, reused verbatim:
 *   `readSharedResource(token)` (share-links RPC) → `createViewerDeckCopy`
 *   (share-content) → `addDeck` into the local library under
 *   `shared-<token>`, exactly as the share viewer does. The snapshot payload
 *   is frozen at challenge time, so later edits to the challenger's deck do
 *   not change what the challenged player faces, and the copy's question
 *   order is the snapshot's stored order — `selectDuelQuestions` then
 *   applies the duel seed identically for both sides.
 *
 * Local path: the deck must already exist in the local library (same
 * imported reviewer on both devices, or a `shared-<token>` copy both sides
 * already hold). If it does not, the caller shows the returned error
 * instead of inventing questions.
 */
import { createViewerDeckCopy } from "./share-content";
import { isValidShareIdentifier, readSharedResource } from "./share-links";
import {
  parseDuelSnapshotId,
  viewerDeckIdForSnapshot,
} from "./social-helpers";
import type { Deck } from "./types";

export type DuelDeckResolution =
  | { ok: true; deck: Deck; fromSnapshot: boolean }
  | { ok: false; error: string };

/**
 * Resolve a duel snapshot to a local deck. `addDeck` is the store's addDeck
 * (used only when a share snapshot needs its local copy created).
 */
export async function ensureDuelDeck(
  snapshotId: string,
  decks: Deck[],
  addDeck: (deck: Deck) => void,
): Promise<DuelDeckResolution> {
  const ref = parseDuelSnapshotId(snapshotId);
  if (!ref) return { ok: false, error: "This duel has no deck attached." };

  if (ref.kind === "local") {
    const local = decks.find((d) => d.id === ref.deckId);
    if (local) return { ok: true, deck: local, fromSnapshot: false };
    // Bare ids may be legacy share tokens: try the share path before giving up.
    if (isValidShareIdentifier(ref.deckId)) {
      return resolveShareSnapshot(ref.deckId, decks, addDeck);
    }
    return {
      ok: false,
      error:
        "This deck isn't in your library yet. Ask the challenger to share it with you, then open the duel again.",
    };
  }

  return resolveShareSnapshot(ref.token, decks, addDeck);
}

async function resolveShareSnapshot(
  token: string,
  decks: Deck[],
  addDeck: (deck: Deck) => void,
): Promise<DuelDeckResolution> {
  const viewerDeckId = viewerDeckIdForSnapshot(token);
  const existing = decks.find((d) => d.id === viewerDeckId);
  if (existing) return { ok: true, deck: existing, fromSnapshot: true };
  // Item #90: `readSharedResource` returns a typed result and never throws
  // for an expected failure, so the unconfigured case gets its own message.
  const result = await readSharedResource(token);
  if (result.status === "unavailable" && result.reason === "unconfigured") {
    return {
      ok: false,
      error: "Sharing isn't set up on this device, so the shared deck can't be loaded.",
    };
  }
  if (result.status === "error") {
    return {
      ok: false,
      error: "Could not load the shared deck. Check your connection and try again.",
    };
  }
  if (result.status !== "ready") {
    return {
      ok: false,
      error: "The shared deck for this duel is no longer available.",
    };
  }
  const resource = result.resource;
  if (resource.resourceType !== "deck") {
    return { ok: false, error: "This duel's shared resource is not a deck." };
  }
  const copy = createViewerDeckCopy(resource, viewerDeckId);
  if (!copy.ok) {
    return {
      ok: false,
      error: `The shared deck couldn't be added to your library: ${copy.error}`,
    };
  }
  addDeck(copy.deck);
  return { ok: true, deck: copy.deck, fromSnapshot: true };
}
