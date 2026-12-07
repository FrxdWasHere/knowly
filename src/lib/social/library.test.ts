/**
 * Public deck library — data-access degradation tests (Knowly 5.2).
 *
 * This repo has no `.env` with Supabase vars in the test run, so
 * `isSocialConfigured()` is false and every library call must degrade to
 * `{ ok: false, error: "unavailable" }` without throwing and without ever
 * touching the Supabase client. That is the whole point of these tests:
 * the offline solo app keeps working when social is off.
 *
 * Nothing here talks to a live Supabase — no live DB is used anywhere in
 * this file.
 */
import { describe, expect, it } from "vitest";
import {
  getPublishedBySourceDeck,
  getPublishedDeck,
  listPublishedDecks,
  listPublishedSubjects,
  publishDeck,
  remixDeck,
  unpublishDeck,
} from "./library";
import { isSocialConfigured } from "./social-client";
import type { Deck } from "../types";

function makeDeck(overrides: Partial<Deck> = {}): Deck {
  return {
    id: "deck-1",
    title: "AP Biology Review",
    subject: "Science",
    description: "Cells.",
    color: "#5477e8",
    tags: ["ap"],
    createdAt: 1700000000000,
    favorite: false,
    questions: [
      {
        id: "q-1",
        type: "flashcard",
        question: "What is the powerhouse of the cell?",
        answer: "Mitochondria",
        difficulty: "easy",
      },
    ],
    masteredIds: [],
    bookmarks: [],
    notes: {},
    ...overrides,
  };
}

describe("library data access without Supabase configured", () => {
  it("reports social as unconfigured in this environment", () => {
    expect(isSocialConfigured()).toBe(false);
  });

  it("listPublishedDecks degrades to unavailable, never throws", async () => {
    const recent = await listPublishedDecks({ sort: "recent", page: 0 });
    expect(recent).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
    const remixed = await listPublishedDecks({ sort: "most-remixed", subject: "Science" });
    expect(remixed).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
  });

  it("listPublishedDecks with a search term degrades to unavailable, never throws", async () => {
    const searched = await listPublishedDecks({ sort: "recent", q: "biology", page: 0 });
    expect(searched).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
    const quoted = await listPublishedDecks({ q: 'Last, First "quoted" 100%' });
    expect(quoted).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
  });

  it("listPublishedSubjects degrades to unavailable, never throws", async () => {
    expect(await listPublishedSubjects()).toEqual(
      expect.objectContaining({ ok: false, error: "unavailable" }),
    );
  });

  it("getPublishedDeck / getPublishedBySourceDeck degrade to unavailable", async () => {
    expect(await getPublishedDeck("pub-1")).toEqual(
      expect.objectContaining({ ok: false, error: "unavailable" }),
    );
    expect(await getPublishedBySourceDeck("deck-1")).toEqual(
      expect.objectContaining({ ok: false, error: "unavailable" }),
    );
  });

  it("publishDeck validates before auth: bad input fails validation, good input degrades", async () => {
    const empty = await publishDeck(makeDeck({ title: "   " }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe("unknown");

    const good = await publishDeck(makeDeck());
    expect(good).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
    const emptyDeck = await publishDeck(makeDeck({ questions: [] }));
    expect(emptyDeck.ok).toBe(false);
    if (!emptyDeck.ok) expect(emptyDeck.error).toBe("unknown");
  });

  it("unpublishDeck degrades to unavailable", async () => {
    expect(await unpublishDeck("pub-1")).toEqual(
      expect.objectContaining({ ok: false, error: "unavailable" }),
    );
  });

  it("remixDeck degrades to unavailable and never saves a local deck", async () => {
    const added: Deck[] = [];
    const result = await remixDeck("pub-1", (deck) => {
      added.push(deck);
    });
    expect(result).toEqual(expect.objectContaining({ ok: false, error: "unavailable" }));
    expect(added).toEqual([]);
  });
});
