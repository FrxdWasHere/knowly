/**
 * Flashcard print selection — random N and cards N through N, drawn
 * from the subset/type-filtered pool. The draw is seed-stable so the
 * preview, browser print, vector PDF and Word export (all built from
 * these helpers) print the same set.
 */
import { describe, expect, it } from "vitest";

import {
  buildFlashcardSheets,
  buildFlashcardSides,
  defaultDeckFlashcardsOptions,
  flashcardDisplay,
  flashcardSelectionPool,
  flashcardSheetCount,
  normalizeFlashcardSelection,
  selectFlashcardQuestions,
  type DeckFlashcardsOptions,
} from "./deck-flashcards";
import { parseDeckFlashcardsOptions } from "./deck-flashcards-studio";
import type { Deck, Question } from "@/lib/types";

function makeDeck(count: number, patch: Partial<Deck> = {}): Deck {
  const questions: Question[] = Array.from({ length: count }, (_, i) => ({
    id: `q-${i + 1}`,
    type: "flashcard",
    question: `Front ${i + 1}`,
    answer: `Back ${i + 1}`,
    difficulty: "medium",
  }));
  return {
    id: "deck-selection",
    title: "Selection Deck",
    subject: "Test",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions,
    masteredIds: [],
    bookmarks: [],
    notes: {},
    ...patch,
  };
}

const ids = (questions: readonly Question[]) => questions.map((q) => q.id);
const sideIds = (options: DeckFlashcardsOptions, deck = makeDeck(10)) =>
  buildFlashcardSides(deck, options.subset ?? "all", options.typeFilter ?? "all", 0, {
    mode: options.selectionMode,
    count: options.selectionCount,
    start: options.selectionStart,
    end: options.selectionEnd,
    seed: options.selectionSeed,
  })
    .filter((side) => side.kind === "front")
    .map((side) => side.question.id);

describe("selectFlashcardQuestions", () => {
  it("all mode and no selection keep the whole pool in deck order", () => {
    const pool = makeDeck(5).questions;
    expect(ids(selectFlashcardQuestions(pool, undefined))).toEqual(ids(pool));
    expect(ids(selectFlashcardQuestions(pool, { mode: "all" }))).toEqual(ids(pool));
  });

  it("range takes positions start..end inclusive, 1-based", () => {
    const pool = makeDeck(10).questions;
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 3, end: 6 }))).toEqual([
      "q-3",
      "q-4",
      "q-5",
      "q-6",
    ]);
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 1, end: 1 }))).toEqual([
      "q-1",
    ]);
  });

  it("range clamps to the pool and never prints nothing", () => {
    const pool = makeDeck(4).questions;
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 3, end: 99 }))).toEqual([
      "q-3",
      "q-4",
    ]);
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 99, end: 99 }))).toEqual([
      "q-4",
    ]);
    // A backwards range reads as the same span forwards.
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 3, end: 1 }))).toEqual([
      "q-1",
      "q-2",
      "q-3",
    ]);
    expect(ids(selectFlashcardQuestions(pool, { mode: "range", start: 0, end: -2 }))).toEqual([
      "q-1",
    ]);
  });

  it("random draws N distinct cards, stable under the seed", () => {
    const pool = makeDeck(20).questions;
    const draw = selectFlashcardQuestions(pool, { mode: "random", count: 5, seed: "seed-a" });
    expect(draw).toHaveLength(5);
    expect(new Set(ids(draw)).size).toBe(5);
    // Same seed, same draw in the same order — preview equals print.
    expect(
      ids(selectFlashcardQuestions(pool, { mode: "random", count: 5, seed: "seed-a" })),
    ).toEqual(ids(draw));
    // A redraw (new seed) draws a different set/order.
    expect(
      ids(selectFlashcardQuestions(pool, { mode: "random", count: 5, seed: "seed-b" })),
    ).not.toEqual(ids(draw));
  });

  it("random count clamps to the pool; corrupt values fall back", () => {
    const pool = makeDeck(3).questions;
    expect(selectFlashcardQuestions(pool, { mode: "random", count: 99, seed: "s" })).toHaveLength(
      3,
    );
    expect(selectFlashcardQuestions(pool, { mode: "random", count: 0, seed: "s" })).toHaveLength(1);
    expect(
      selectFlashcardQuestions(pool, { mode: "random", count: Number.NaN, seed: "s" }),
    ).toHaveLength(3);
    expect(selectFlashcardQuestions([], { mode: "random", count: 5, seed: "s" })).toEqual([]);
    expect(selectFlashcardQuestions([], { mode: "range", start: 1, end: 5 })).toEqual([]);
  });

  it("does not mutate the pool", () => {
    const pool = makeDeck(10).questions;
    const before = ids(pool);
    selectFlashcardQuestions(pool, { mode: "random", count: 4, seed: "s" });
    expect(ids(pool)).toEqual(before);
  });
});

describe("normalizeFlashcardSelection", () => {
  it("validates mode, numbers and seed against the pool size", () => {
    expect(normalizeFlashcardSelection({ mode: "random", count: 50 }, 8)).toMatchObject({
      mode: "random",
      count: 8,
    });
    expect(normalizeFlashcardSelection({ mode: "range", start: 6, end: 2 }, 8)).toMatchObject({
      start: 2,
      end: 6,
    });
    expect(normalizeFlashcardSelection(undefined, 8).mode).toBe("all");
    expect(normalizeFlashcardSelection({ mode: "random", seed: "" }, 8).seed).toBe(
      "flashcard-print",
    );
  });
});

describe("selection through the sheet builder", () => {
  const options = (patch: Partial<DeckFlashcardsOptions>): DeckFlashcardsOptions => ({
    ...defaultDeckFlashcardsOptions,
    ...patch,
  });

  it("range selection prints only those cards, front/back pairs intact", () => {
    const deck = makeDeck(10);
    const sheets = buildFlashcardSheets(
      deck,
      options({ selectionMode: "range", selectionStart: 4, selectionEnd: 6 }),
    );
    expect(sheets.map((s) => s.cells[0]?.question.id)).toEqual([
      "q-4",
      "q-4",
      "q-5",
      "q-5",
      "q-6",
      "q-6",
    ]);
    expect(sheets.map((s) => s.kind)).toEqual(["front", "back", "front", "back", "front", "back"]);
    expect(
      flashcardSheetCount(
        deck,
        options({ selectionMode: "range", selectionStart: 4, selectionEnd: 6 }),
      ),
    ).toEqual({
      cards: 3,
      sheets: 6,
    });
  });

  it("random selection is the same set in sides, sheets and count", () => {
    const deck = makeDeck(30);
    const opts = options({ selectionMode: "random", selectionCount: 7, selectionSeed: "draw-1" });
    const fromSides = sideIds(opts, deck);
    const fromSheets = buildFlashcardSheets(deck, opts)
      .filter((s) => s.kind === "front")
      .map((s) => s.cells[0]?.question.id);
    expect(fromSheets).toEqual(fromSides);
    expect(flashcardSheetCount(deck, opts)).toEqual({ cards: 7, sheets: 14 });
  });

  it("selection applies after the subset/type filter", () => {
    const deck = makeDeck(10, { bookmarks: ["q-2", "q-5", "q-9"] });
    // Range positions count into the bookmarked pool, not the deck.
    expect(
      sideIds(
        options({
          subset: "bookmarked",
          selectionMode: "range",
          selectionStart: 2,
          selectionEnd: 3,
        }),
        deck,
      ),
    ).toEqual(["q-5", "q-9"]);
    expect(flashcardSelectionPool(deck, "bookmarked")).toHaveLength(3);
  });

  it("multi-card duplex pairing holds for a random subset with a partial sheet", () => {
    const deck = makeDeck(20);
    const opts = options({
      multiCard: true,
      cardSizeMode: "derived",
      sheetPaper: "a4",
      orientation: "landscape",
      cardsPerPage: 4,
      duplexFlip: "long",
      selectionMode: "random",
      selectionCount: 5,
      selectionSeed: "duplex",
    });
    const plans = buildFlashcardSheets(deck, opts);
    expect(plans.map((p) => p.kind)).toEqual(["front", "back", "front", "back"]);
    // Every back sits at the mirror of its front cell: front sheet 1
    // reading order [a,b,c,d] mirrors to [c,d,a,b] on the back sheet.
    const front1 = plans[0]!.cells.map((c) => c?.question.id ?? null);
    const back1 = plans[1]!.cells.map((c) => c?.question.id ?? null);
    expect(back1).toEqual([front1[2], front1[3], front1[0], front1[1]]);
    // Partial sheet: one front, its back at the mirrored cell only.
    const front2 = plans[2]!.cells.map((c) => c?.question.id ?? null);
    const back2 = plans[3]!.cells.map((c) => c?.question.id ?? null);
    expect(front2.filter(Boolean)).toHaveLength(1);
    expect(back2).toEqual([null, null, front2[0], null]);
    expect(new Set([...front1, ...front2].filter(Boolean)).size).toBe(5);
  });

  it("answer shuffling on fronts is preserved for selected cards", () => {
    const mc: Question = {
      id: "mc-1",
      type: "multiple-choice",
      question: "Pick",
      answer: "alpha",
      options: ["alpha", "beta", "gamma", "delta"],
      difficulty: "medium",
    };
    const deck = makeDeck(3);
    deck.questions = [deck.questions[0]!, mc, deck.questions[2]!];
    const sides = buildFlashcardSides(deck, "all", "all", 0, {
      mode: "range",
      start: 2,
      end: 2,
    });
    expect(sides).toHaveLength(2);
    // The display copy is the id-seeded shuffle, exactly as unselected.
    expect(sides[0]!.display.options).toEqual(flashcardDisplay(mc).options);
    expect([...(sides[0]!.display.options ?? [])].sort()).toEqual([
      "alpha",
      "beta",
      "delta",
      "gamma",
    ]);
  });
});

describe("saved selection options", () => {
  it("round-trips through parseDeckFlashcardsOptions", () => {
    const saved = JSON.stringify({
      ...defaultDeckFlashcardsOptions,
      selectionMode: "random",
      selectionCount: 12,
      selectionStart: 3,
      selectionEnd: 9,
      selectionSeed: "draw-xyz",
    });
    const parsed = parseDeckFlashcardsOptions(saved);
    expect(parsed).toMatchObject({
      selectionMode: "random",
      selectionCount: 12,
      selectionStart: 3,
      selectionEnd: 9,
      selectionSeed: "draw-xyz",
    });
  });

  it("corrupt selection fields fall back to defaults", () => {
    const parsed = parseDeckFlashcardsOptions(
      JSON.stringify({
        selectionMode: "bogus",
        selectionCount: "many",
        selectionStart: -4,
        selectionEnd: null,
        selectionSeed: 42,
      }),
    );
    expect(parsed.selectionMode).toBe("all");
    expect(parsed.selectionCount).toBe(defaultDeckFlashcardsOptions.selectionCount);
    expect(parsed.selectionStart).toBe(1);
    expect(parsed.selectionEnd).toBe(defaultDeckFlashcardsOptions.selectionEnd);
    expect(parsed.selectionSeed).toBeUndefined();
  });

  it("old saves without selection fields load as all cards", () => {
    const parsed = parseDeckFlashcardsOptions(JSON.stringify({ paper: "a5" }));
    expect(parsed.selectionMode).toBe("all");
  });
});
