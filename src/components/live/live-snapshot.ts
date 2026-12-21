/**
 * Live-room deck snapshots (Knowly 5.1, worker 3).
 *
 * THE SNAPSHOT QUESTION — solved by reuse, not by a new format.
 *
 * The 5.1 migration has NO `deck_snapshots` table: `live_rooms
 * .deck_snapshot_id` is opaque text. The share flow already solves the
 * exact problem — "every player faces the same questions" — by storing a
 * full deck snapshot as JSON in `share_links.payload` and reading it back
 * through the `read_shared_resource` RPC (`src/lib/share-links.ts`).
 *
 * So a live room's snapshot IS a share link:
 *  - Create: `buildDeckShareSnapshot(deck)` → `saveShareLink(...)` with
 *    visibility "anyone"; the returned token is stored as the room's
 *    `deck_snapshot_id`. The token is only ever visible to room
 *    participants (the room row is RLS participant-only), so the snapshot
 *    is not publicly discoverable — the link only works for someone who
 *    already knows the token.
 *  - Load: `readSharedResource(token)` → `createViewerDeckCopy(...)`
 *    (the exact path a shared deck takes) → the deck's questions, from
 *    which every client derives the same room list with the room seed
 *    (`selectRoomQuestions` in live-room-logic.ts).
 *
 * Security (SEC-08): the snapshot uses a scoped, one-off resource id
 * (`live-room:<random>`), never the deck's own id. `saveShareLink`
 * upserts on (owner, resource_type, resource_id), so reusing the deck
 * id silently downgraded the host's existing restricted share link to
 * "anyone", wiped its slug/emails and rotated its token. The scoped
 * row is anyone-with-the-token (unguessable, participant-visible only)
 * and expires after 7 days via the security migration's expires_at.
 */
import { createId } from "@/lib/id";
import { buildDeckShareSnapshot, createViewerDeckCopy } from "@/lib/share-content";
import { readSharedResource, saveShareLink } from "@/lib/share-links";
import type { Deck, Question } from "@/lib/types";
import { liveRoomEligibleQuestions, selectRoomQuestions } from "./live-room-logic";

/**
 * Store a deck snapshot for a new room and return its id (a share-link
 * token). Throws with a human-readable message when Supabase cannot
 * save it; callers show the message and do not create the room.
 */
export async function createRoomSnapshot(deck: Deck, ownerId: string): Promise<string> {
  // Strip the snapshot itself to the live-room eligible pool (A2): the
  // sequence is derived locally from snapshot + seed + count, and older
  // clients drop exam-grade types when reading it. If the snapshot only
  // ever contains types every version retains, all participants derive
  // the identical sequence. The learning path goes too — it references
  // question ids that may have been stripped, and a room never uses it.
  const snapshot = buildDeckShareSnapshot({
    ...deck,
    questions: liveRoomEligibleQuestions(deck.questions),
    learningPath: undefined,
  });
  const settings = await saveShareLink({
    ownerId,
    resourceType: "deck",
    resourceId: `live-room:${createId("room-snapshot")}`,
    title: deck.title,
    payload: snapshot,
    visibility: "anyone",
    allowedEmails: [],
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  });
  return settings.token;
}

export type LoadRoomQuestionsResult =
  | {
      ok: true;
      questions: Question[];
      excludedFlashcardCount: number;
    }
  | { ok: false; error: string };

/**
 * Load a room's questions from its snapshot id (share-link token) and
 * derive the room's question list with the room seed. Every client that
 * calls this with the same snapshot id + seed gets the identical list.
 * Never throws — failures come back as `{ ok: false, error }`.
 */
export async function loadRoomQuestions(
  snapshotId: string,
  seed: string,
  questionCount: number,
): Promise<LoadRoomQuestionsResult> {
  try {
    const result = await readSharedResource(snapshotId);
    if (result.status === "unavailable" && result.reason === "unconfigured") {
      return {
        ok: false,
        error: "Sharing isn't set up on this device, so this room's deck can't be loaded.",
      };
    }
    if (result.status !== "ready") {
      return { ok: false, error: "This room's deck could not be loaded." };
    }
    const copy = createViewerDeckCopy(result.resource, createId("live-room"));
    if (!copy.ok) {
      return { ok: false, error: copy.error };
    }
    const selected = selectRoomQuestions(copy.deck.questions, seed, questionCount);
    if (selected.questions.length === 0) {
      return {
        ok: false,
        error:
          "This room's deck has no questions that can be raced (flashcards, self-marked rubric questions and exam-grade types can't be raced).",
      };
    }
    return {
      ok: true,
      questions: selected.questions,
      excludedFlashcardCount: selected.excludedFlashcardCount,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "This room's deck could not be loaded.",
    };
  }
}
