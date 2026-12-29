/**
 * Multi-card flashcard sheets — grid math, duplex mirroring, cut lines,
 * sheet counts, the single-card-size face, the A7/A6 gate bug fix, cut
 * guides as a cosmetic-only overlay, margins as a per-card inset, and
 * the matching lefts+rights shuffle (print and DOCX agreeing).
 *
 * Pure-helper assertions where possible; renderToStaticMarkup where the
 * paper itself is the contract (footer numbering, cut-line attributes,
 * face font size). A static render doesn't run the preview's overflow
 * measurement, so it checks what the printer gets at the starting size.
 */
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STATE } from "@/lib/defaults";
import { EXAM_THEMES } from "@/lib/exam-print";

import {
  availableMultiCardCounts,
  buildFlashcardSheets,
  DeckFlashcardsPaper,
  defaultDeckFlashcardsOptions,
  defaultDuplexFlipFor,
  effectiveCardsPerPage,
  flashcardDisplay,
  flashcardSheetCount,
  isMultiCard,
  matchingRightLetter,
  multiCardCountWasClamped,
  multiCardFaceFontScale,
  multiCardFooterFits,
  resolveDuplexFlip,
  resolveMultiCardLayout,
  resolveMultiCardMargins,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1,
  type DeckFlashcardsOptions,
} from "./deck-flashcards";
import {
  computeSheetLayout,
  cutLinePositions,
  mirrorCell,
  mirrorCellIndex,
  mirrorCutLines,
  packGrid,
  paperDimsMm,
} from "@/lib/flashcard-sheet-layout";
import {
  DeckFlashcardsStudio,
  parseDeckFlashcardsOptions,
  readDeckFlashcardsOptionsRaw,
} from "./deck-flashcards-studio";
import { deckFlashcardsDocxBlob } from "@/lib/docx-export";
import { displayAnswerLetter } from "@/lib/question-display";
import type { Deck, Question, QuestionType } from "@/lib/types";

vi.mock("@/store/knowly", () => ({
  useKnowly: () => ({
    state: { ...DEFAULT_STATE, onboardingComplete: true },
    hydrated: true,
    updateSettings: vi.fn(),
  }),
}));

function makeQuestion(
  partial: Partial<Question> & { id: string; type: QuestionType; question: string },
): Question {
  return { difficulty: "medium", answer: "", ...partial };
}

function makeDeck(questions: Question[]): Deck {
  return {
    id: "deck-test",
    title: "Test Deck",
    subject: "Test",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions,
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

function flashcardDeck(count: number): Deck {
  return makeDeck(
    Array.from({ length: count }, (_, i) =>
      makeQuestion({
        id: `q-${i + 1}`,
        type: "flashcard",
        question: `Question ${i + 1}?`,
        answer: `Answer ${i + 1}`,
      }),
    ),
  );
}

// Derived N-up by default (no cardSizeMode): A4 landscape, 4-up, so
// each card is exactly half the sheet each way — 148.5×105mm.
const MULTI: DeckFlashcardsOptions = {
  ...defaultDeckFlashcardsOptions,
  multiCard: true,
  sheetPaper: "a4",
  orientation: "landscape",
  cardPaper: "a6",
  cardOrientation: "landscape",
  cardsPerPage: 4,
  duplexFlip: "long",
  margins: { top: 0, right: 0, bottom: 0, left: 0 },
};

async function documentXml(blob: Blob): Promise<string> {
  const zip = await new JSZip().loadAsync(await blob.arrayBuffer());
  const entry = zip.file("word/document.xml");
  expect(entry).not.toBeNull();
  return entry!.async("string");
}

describe("grid math — derived N-up divides the sheet; custom sizes are independent", () => {
  it("A4 landscape 4-up tiles exactly: 2×2 cards of 148.5×105, no slack", () => {
    const layout = resolveMultiCardLayout(MULTI)!;
    expect(layout.maxCols).toBe(2);
    expect(layout.maxRows).toBe(2);
    expect(layout.maxFit).toBe(4);
    expect(layout.cardsPerPage).toBe(4);
    expect(layout.gridCols).toBe(2);
    expect(layout.gridRows).toBe(2);
    // The grid IS the sheet — derived cards leave no leftover strip.
    expect(layout.gridWmm).toBe(297);
    expect(layout.gridHmm).toBe(210);
    expect(layout.sheetWmm).toBe(297);
    expect(layout.sheetHmm).toBe(210);
    expect(layout.scale).toBe(1);
    expect(layout.renderedCardWmm).toBe(148.5);
    expect(layout.renderedCardHmm).toBe(105);
    expect(layout.offsetXmm).toBe(0);
    expect(layout.offsetYmm).toBe(0);
  });

  it("custom mode keeps the old independent geometry: A4 + 4× A6 landscape is 296×210, centred", () => {
    const layout = resolveMultiCardLayout({ ...MULTI, cardSizeMode: "custom" })!;
    expect(layout.maxFit).toBe(4);
    expect(layout.cardsPerPage).toBe(4);
    expect(layout.gridWmm).toBe(296);
    expect(layout.gridHmm).toBe(210);
    expect(layout.renderedCardWmm).toBe(148);
    expect(layout.renderedCardHmm).toBe(105);
    // Centred in the 1mm of slack.
    expect(layout.offsetXmm).toBe(0.5);
    expect(layout.offsetYmm).toBe(0);
  });

  it("paperDimsMm is nominal, not px-rounded — A6 landscape is 148×105", () => {
    expect(paperDimsMm("a6", "landscape")).toEqual({ widthMm: 148, heightMm: 105 });
    expect(paperDimsMm("a4", "portrait")).toEqual({ widthMm: 210, heightMm: 297 });
  });

  it("packGrid picks the least-wasteful grid that holds the count", () => {
    expect(packGrid(4, 2, 2)).toEqual({ cols: 2, rows: 2 });
    // Waste wins first: a full grid with no empty cells beats a
    // squarer grid that strands some — 6 cards pack 3×2, not 3×3,
    // and 2 cards pack 2×1, not 2×2. Squareness only breaks waste
    // ties (8 in a 3×3 wastes one cell however it packs).
    expect(packGrid(6, 3, 3)).toEqual({ cols: 3, rows: 2 });
    expect(packGrid(2, 2, 2)).toEqual({ cols: 2, rows: 1 });
    expect(packGrid(1, 2, 2)).toEqual({ cols: 1, rows: 1 });
    expect(packGrid(9, 3, 3)).toEqual({ cols: 3, rows: 3 });
    expect(packGrid(8, 3, 3)).toEqual({ cols: 3, rows: 3 });
  });

  it("custom mode clamps a count above maxFit and reports it", () => {
    const clamped = { ...MULTI, cardSizeMode: "custom" as const, cardsPerPage: 12 };
    const layout = resolveMultiCardLayout(clamped)!;
    expect(layout.cardsPerPage).toBe(4);
    expect(multiCardCountWasClamped(clamped)).toBe(true);
    expect(multiCardCountWasClamped({ ...MULTI, cardSizeMode: "custom" })).toBe(false);
    expect(availableMultiCardCounts({ ...MULTI, cardSizeMode: "custom" })).toEqual([1, 2, 4]);
  });

  it("derived mode normalises the count onto the sheet's counts and never reports a clamp", () => {
    // A4 offers 4 or 6; a saved 12 lands on the nearest, 6 — the card
    // size absorbs it, so nothing was clamped to fit.
    const over = { ...MULTI, cardsPerPage: 12 };
    expect(resolveMultiCardLayout(over)!.cardsPerPage).toBe(6);
    expect(multiCardCountWasClamped(over)).toBe(false);
    expect(availableMultiCardCounts(MULTI)).toEqual([4, 6]);
    // Nearest wins, ties go larger: 5 → 6, 3 → 4, 1 → 4.
    expect(effectiveCardsPerPage({ ...MULTI, cardsPerPage: 5 })).toBe(6);
    expect(effectiveCardsPerPage({ ...MULTI, cardsPerPage: 3 })).toBe(4);
    expect(effectiveCardsPerPage({ ...MULTI, cardsPerPage: 1 })).toBe(4);
    expect(effectiveCardsPerPage({ ...MULTI, cardsPerPage: undefined })).toBe(4);
  });

  it("custom count mode divides the sheet by the requested count and leaves empty cells", () => {
    const options = { ...MULTI, cardCountMode: "custom" as const, cardsPerPage: 5 };
    const layout = resolveMultiCardLayout(options)!;
    expect(layout).toMatchObject({
      cardsPerPage: 5,
      gridCols: 3,
      gridRows: 2,
      renderedCardWmm: 99,
      renderedCardHmm: 105,
    });
    // Custom counts run to the sheet ceiling (A4: 23), not the
    // largest preset — a typed 12 is honoured, 99 clamps and reports.
    expect(availableMultiCardCounts(options)).toEqual(
      Array.from({ length: 23 }, (_, index) => index + 1),
    );
    expect(multiCardCountWasClamped({ ...options, cardsPerPage: 12 })).toBe(false);
    expect(multiCardCountWasClamped({ ...options, cardsPerPage: 99 })).toBe(true);

    const smallSheet = { ...options, sheetPaper: "a6" as const, cardsPerPage: 5 };
    expect(resolveMultiCardLayout(smallSheet)?.cardsPerPage).toBe(1);
    expect(availableMultiCardCounts(smallSheet)).toEqual([1]);
    expect(multiCardCountWasClamped(smallSheet)).toBe(true);

    const [frontSheet] = buildFlashcardSheets(flashcardDeck(5), options);
    expect(frontSheet?.cells).toHaveLength(6);
    expect(frontSheet?.cells.filter(Boolean)).toHaveLength(5);
    expect(frontSheet?.cells[5]).toBeNull();
  });

  it("margins never move the grid or shrink the cards — the layout is identical with or without them", () => {
    const plain = resolveMultiCardLayout(MULTI)!;
    const margined = resolveMultiCardLayout({
      ...MULTI,
      margins: { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 },
    })!;
    // The margins are a per-card inset, not a sheet inset: every
    // geometry number is identical either way.
    expect(margined.gridWmm).toBe(plain.gridWmm);
    expect(margined.gridHmm).toBe(plain.gridHmm);
    expect(margined.offsetXmm).toBe(plain.offsetXmm);
    expect(margined.offsetYmm).toBe(plain.offsetYmm);
    expect(margined.renderedCardWmm).toBe(plain.renderedCardWmm);
    expect(margined.renderedCardHmm).toBe(plain.renderedCardHmm);
    expect(margined.scale).toBe(1);
    // …and the margins are still resolved — they just live inside each
    // card instead of on the sheet (see the per-card zone tests below).
    expect(
      resolveMultiCardMargins({
        ...MULTI,
        margins: { top: 6, right: 6, bottom: 6, left: 6 },
      }),
    ).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
  });

  it("a card larger than the sheet still prints 1-up, scaled down (derived A7 falls back to custom)", () => {
    const layout = resolveMultiCardLayout({
      ...MULTI,
      sheetPaper: "a7",
      cardPaper: "a4",
      cardOrientation: "portrait",
      cardsPerPage: 4,
    })!;
    expect(layout.maxFit).toBe(1);
    expect(layout.cardsPerPage).toBe(1);
    expect(layout.scale).toBeLessThan(1);
  });
});

describe("the A7/A6 gate bug — per-page is available on every sheet size in multi-card mode", () => {
  it("effectiveCardsPerPage is 4 on A4 in multi-card mode", () => {
    expect(isMultiCard(MULTI)).toBe(true);
    expect(effectiveCardsPerPage(MULTI)).toBe(4);
    // Derived Letter offers 4 or 6 like A4 — the sheet divides, so
    // the old 1×2 fit-clamp to 2 is gone in derived mode…
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "letter" })).toEqual([4, 6]);
    expect(effectiveCardsPerPage({ ...MULTI, sheetPaper: "letter" })).toBe(4);
    // …and a saved 8 on A3 normalises to the nearest preset, 6, in
    // preset mode — while custom count mode honours it as typed.
    expect(
      effectiveCardsPerPage({
        ...MULTI,
        sheetPaper: "a3",
        orientation: "portrait",
        cardsPerPage: 8,
      }),
    ).toBe(6);
    expect(
      effectiveCardsPerPage({
        ...MULTI,
        cardCountMode: "custom",
        sheetPaper: "a3",
        orientation: "portrait",
        cardsPerPage: 8,
      }),
    ).toBe(8);
    // Custom mode keeps the fit-clamped answers: Letter landscape
    // holds 1×2 A6-landscape cards, A3 portrait holds 2×4.
    expect(effectiveCardsPerPage({ ...MULTI, cardSizeMode: "custom", sheetPaper: "letter" })).toBe(
      2,
    );
    expect(
      effectiveCardsPerPage({
        ...MULTI,
        cardSizeMode: "custom",
        sheetPaper: "a3",
        orientation: "portrait",
        cardsPerPage: 8,
      }),
    ).toBe(8);
  });

  it("single-card mode is always 1-up, on every paper size", () => {
    // No per-page gate anymore: a non-multi save prints one face per
    // sheet whatever the paper, so the old A7/A6-only tiling can never
    // come back through a paper-size check.
    for (const paper of [
      "a7",
      "a6",
      "a5",
      "a4",
      "a3",
      "letter",
      "legal",
      "b5",
      "custom",
    ] as const) {
      expect(effectiveCardsPerPage({ ...defaultDeckFlashcardsOptions, paper })).toBe(1);
    }
    expect(isMultiCard(defaultDeckFlashcardsOptions)).toBe(false);
  });

  it("an old save with the legacy per-sheet flag loads as single-card", () => {
    const legacySave = {
      ...defaultDeckFlashcardsOptions,
      paper: "a6" as const,
      // The old flag: nothing reads it anymore, so the save falls back
      // to one face per sheet instead of breaking.
      cardsPerSheet: 4 as const,
    };
    delete (legacySave as Partial<DeckFlashcardsOptions>).multiCard;
    expect(isMultiCard(legacySave)).toBe(false);
    expect(resolveMultiCardLayout(legacySave)).toBeNull();
    const plans = buildFlashcardSheets(flashcardDeck(4), legacySave);
    expect(plans).toHaveLength(8);
    expect(plans.every((plan) => plan.cells.length === 1)).toBe(true);
    expect(plans.map((plan) => plan.kind)).toEqual([
      "front",
      "back",
      "front",
      "back",
      "front",
      "back",
      "front",
      "back",
    ]);
    expect(flashcardSheetCount(flashcardDeck(4), legacySave)).toEqual({ cards: 4, sheets: 8 });
  });
});

describe("duplex pagination — (front sheet, back sheet) pairs, mirrored cells", () => {
  it("mirrorCell swaps rows or columns by flip AND orientation", () => {
    // Landscape: long edge is the horizontal axis, so rows swap;
    // short edge swaps columns. (The pre-fix behaviour, kept.)
    expect(mirrorCell(0, 0, 2, 2, "long", "landscape")).toEqual({ col: 0, row: 1 });
    expect(mirrorCell(1, 0, 2, 2, "long", "landscape")).toEqual({ col: 1, row: 1 });
    expect(mirrorCell(0, 0, 2, 2, "short", "landscape")).toEqual({ col: 1, row: 0 });
    expect(mirrorCell(0, 1, 2, 2, "short", "landscape")).toEqual({ col: 1, row: 1 });
    expect(mirrorCellIndex(0, 2, 2, "long", "landscape")).toBe(2);
    expect(mirrorCellIndex(0, 2, 2, "short", "landscape")).toBe(1);
    expect(mirrorCellIndex(3, 2, 2, "long", "landscape")).toBe(1);
    expect(mirrorCellIndex(3, 2, 2, "short", "landscape")).toBe(2);
    // Portrait: the long edge is vertical, so a long-edge flip swaps
    // COLUMNS and a short-edge flip swaps rows — the exact opposite.
    // Ignoring this put every portrait back behind the wrong front.
    expect(mirrorCell(0, 0, 2, 2, "long", "portrait")).toEqual({ col: 1, row: 0 });
    expect(mirrorCell(0, 1, 2, 2, "long", "portrait")).toEqual({ col: 1, row: 1 });
    expect(mirrorCell(0, 0, 2, 2, "short", "portrait")).toEqual({ col: 0, row: 1 });
    expect(mirrorCell(1, 0, 2, 2, "short", "portrait")).toEqual({ col: 1, row: 1 });
    expect(mirrorCellIndex(0, 2, 2, "long", "portrait")).toBe(1);
    expect(mirrorCellIndex(0, 2, 2, "short", "portrait")).toBe(2);
    expect(mirrorCellIndex(3, 2, 2, "long", "portrait")).toBe(2);
    expect(mirrorCellIndex(3, 2, 2, "short", "portrait")).toBe(1);
  });

  it("emits front/back pairs in order, backs mirrored onto their fronts", () => {
    const plans = buildFlashcardSheets(flashcardDeck(5), MULTI);
    expect(plans.map((p) => p.kind)).toEqual(["front", "back", "front", "back"]);
    expect(plans.map((p) => p.sheetNumber)).toEqual([1, 2, 3, 4]);
    expect(plans.every((p) => p.totalSheets === 4)).toBe(true);
    // Front sheet 1 holds cards 1–4 in reading order; its back holds the
    // same cards at the long-edge mirror (row 0 ↔ row 1).
    const frontIds = plans[0]!.cells.map((c) => c?.question.id);
    expect(frontIds).toEqual(["q-1", "q-2", "q-3", "q-4"]);
    const backIds = plans[1]!.cells.map((c) => c?.question.id);
    // Front cell 0 (q-1) mirrors to cell 2; cell 1 (q-2) to cell 3, etc.
    expect(backIds).toEqual(["q-3", "q-4", "q-1", "q-2"]);
    // Back content is not mirrored text — the same card's back face.
    expect(plans[1]!.cells[2]?.kind).toBe("back");
    expect(plans[1]!.cells[2]?.question.id).toBe("q-1");
  });

  it("short-edge flip mirrors columns instead", () => {
    const plans = buildFlashcardSheets(flashcardDeck(4), { ...MULTI, duplexFlip: "short" });
    expect(plans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-2", "q-1", "q-4", "q-3"]);
  });

  it("partial last sheets mirror only their occupied cells", () => {
    const plans = buildFlashcardSheets(flashcardDeck(5), MULTI);
    // Pair 2 has one card: front at cell 0, back at its long-edge mirror.
    const ids = (cells: (typeof plans)[number]["cells"]) =>
      cells.map((c) => (c ? c.question.id : null));
    expect(ids(plans[2]!.cells)).toEqual(["q-5", null, null, null]);
    expect(ids(plans[3]!.cells)).toEqual([null, null, "q-5", null]);
  });

  it("1-per-sheet (custom mode) behaves exactly as today: front then back per card", () => {
    const plans = buildFlashcardSheets(flashcardDeck(3), {
      ...MULTI,
      cardSizeMode: "custom",
      cardsPerPage: 1,
    });
    expect(plans.map((p) => p.kind)).toEqual(["front", "back", "front", "back", "front", "back"]);
    expect(plans[0]!.cells.map((c) => c?.question.id)).toEqual(["q-1"]);
    expect(plans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-1"]);
  });

  it("fronts-only and backs-only keep mirrored positions, so separate runs align", () => {
    const ids = (cells: ReturnType<typeof buildFlashcardSheets>[number]["cells"]) =>
      cells.map((c) => (c ? c.question.id : null));
    const fronts = buildFlashcardSheets(flashcardDeck(5), { ...MULTI, sides: "front" });
    expect(fronts.map((p) => p.kind)).toEqual(["front", "front"]);
    expect(ids(fronts[0]!.cells)).toEqual(["q-1", "q-2", "q-3", "q-4"]);
    const backs = buildFlashcardSheets(flashcardDeck(5), { ...MULTI, sides: "back" });
    expect(backs.map((p) => p.kind)).toEqual(["back", "back"]);
    // Backs-only sheet 1 is the mirror of fronts-only sheet 1, and the
    // partial sheet 2 mirrors its single occupied cell.
    expect(ids(backs[0]!.cells)).toEqual(["q-3", "q-4", "q-1", "q-2"]);
    expect(ids(backs[1]!.cells)).toEqual([null, null, "q-5", null]);
  });

  it("duplex flip defaults to long edge in both orientations (the printer default)", () => {
    expect(defaultDuplexFlipFor("portrait")).toBe("long");
    expect(defaultDuplexFlipFor("landscape")).toBe("long");
    expect(resolveDuplexFlip({ ...MULTI, orientation: "portrait", duplexFlip: undefined })).toBe(
      "long",
    );
    expect(resolveDuplexFlip({ ...MULTI, orientation: "landscape", duplexFlip: undefined })).toBe(
      "long",
    );
    // An explicit pick still wins.
    expect(resolveDuplexFlip({ ...MULTI, orientation: "portrait", duplexFlip: "short" })).toBe(
      "short",
    );
  });

  it("portrait 2×2: backs land behind their fronts for both flips", () => {
    const portrait = { ...MULTI, orientation: "portrait" as const };
    // Long edge on portrait swaps columns…
    const longPlans = buildFlashcardSheets(flashcardDeck(5), {
      ...portrait,
      duplexFlip: "long",
    });
    expect(longPlans[0]!.cells.map((c) => c?.question.id)).toEqual(["q-1", "q-2", "q-3", "q-4"]);
    expect(longPlans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-2", "q-1", "q-4", "q-3"]);
    // …including the partial sheet: q-5's front at cell 0, its back at
    // the column mirror, cell 1.
    const ids = (cells: (typeof longPlans)[number]["cells"]) =>
      cells.map((c) => (c ? c.question.id : null));
    expect(ids(longPlans[2]!.cells)).toEqual(["q-5", null, null, null]);
    expect(ids(longPlans[3]!.cells)).toEqual([null, "q-5", null, null]);
    // Short edge on portrait swaps rows.
    const shortPlans = buildFlashcardSheets(flashcardDeck(4), {
      ...portrait,
      duplexFlip: "short",
    });
    expect(shortPlans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-3", "q-4", "q-1", "q-2"]);
    // Every back sits at the mirror of its front cell, either flip.
    for (const [plans, flip] of [
      [longPlans, "long"],
      [shortPlans, "short"],
    ] as const) {
      plans[0]!.cells.forEach((front, i) => {
        const mirrored = mirrorCellIndex(i, 2, 2, flip, "portrait");
        expect(plans[1]!.cells[mirrored]?.question.id).toBe(front?.question.id);
        expect(plans[1]!.cells[mirrored]?.kind).toBe("back");
      });
    }
    // Fronts-only / backs-only portrait runs align the same way.
    const backsOnly = buildFlashcardSheets(flashcardDeck(5), {
      ...portrait,
      duplexFlip: "long",
      sides: "back",
    });
    expect(ids(backsOnly[0]!.cells)).toEqual(["q-2", "q-1", "q-4", "q-3"]);
    expect(ids(backsOnly[1]!.cells)).toEqual([null, "q-5", null, null]);
  });

  it("portrait 1×2 (A5 2-up): long edge keeps the column, short edge swaps the rows", () => {
    const a5 = {
      ...MULTI,
      sheetPaper: "a5" as const,
      orientation: "portrait" as const,
      cardsPerPage: 2,
    };
    const layout = resolveMultiCardLayout(a5)!;
    expect(layout.gridCols).toBe(1);
    expect(layout.gridRows).toBe(2);
    // Long edge flips around the vertical axis: a 1-column grid maps
    // onto itself, so each back stays in its front's row.
    const longPlans = buildFlashcardSheets(flashcardDeck(3), { ...a5, duplexFlip: "long" });
    expect(longPlans.map((p) => p.kind)).toEqual(["front", "back", "front", "back"]);
    expect(longPlans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-1", "q-2"]);
    // Partial sheet: the lone front's back stays in the top cell.
    expect(longPlans[3]!.cells.map((c) => (c ? c.question.id : null))).toEqual(["q-3", null]);
    // Short edge flips around the horizontal axis: rows swap.
    const shortPlans = buildFlashcardSheets(flashcardDeck(3), { ...a5, duplexFlip: "short" });
    expect(shortPlans[1]!.cells.map((c) => c?.question.id)).toEqual(["q-2", "q-1"]);
    expect(shortPlans[3]!.cells.map((c) => (c ? c.question.id : null))).toEqual([null, "q-3"]);
  });

  it("sheet counts count (front, back) pairs", () => {
    expect(flashcardSheetCount(flashcardDeck(5), MULTI)).toEqual({ cards: 5, sheets: 4 });
    expect(flashcardSheetCount(flashcardDeck(5), { ...MULTI, sides: "front" })).toEqual({
      cards: 5,
      sheets: 2,
    });
    expect(flashcardSheetCount(flashcardDeck(4), MULTI)).toEqual({ cards: 4, sheets: 2 });
    expect(flashcardSheetCount(flashcardDeck(0), MULTI)).toEqual({ cards: 0, sheets: 0 });
  });
});

describe("old saves — the legacy per-sheet flag falls back to single-card", () => {
  it("one face per sheet, front and back on consecutive sheets, nothing lost", () => {
    const legacy = {
      ...defaultDeckFlashcardsOptions,
      paper: "a6" as const,
      cardsPerSheet: 4 as const,
    };
    const plans = buildFlashcardSheets(flashcardDeck(4), legacy);
    expect(plans).toHaveLength(8);
    expect(plans.map((p) => p.kind)).toEqual([
      "front",
      "back",
      "front",
      "back",
      "front",
      "back",
      "front",
      "back",
    ]);
    expect(plans[0]!.cells.map((c) => `${c?.question.id}-${c?.kind}`)).toEqual(["q-1-front"]);
    expect(plans[1]!.cells.map((c) => `${c?.question.id}-${c?.kind}`)).toEqual(["q-1-back"]);
    expect(flashcardSheetCount(flashcardDeck(4), legacy)).toEqual({ cards: 4, sheets: 8 });
    // And the 5-card case is one face per sheet too.
    expect(flashcardSheetCount(flashcardDeck(5), legacy)).toEqual({ cards: 5, sheets: 10 });
  });
});

describe("cut lines — front and back coincide under the flip", () => {
  it("full sheets get dividers at every interior cell boundary", () => {
    const layout = resolveMultiCardLayout(MULTI)!;
    const lines = cutLinePositions([true, true, true, true], layout);
    expect(lines.verticalMm).toEqual([148.5]);
    expect(lines.horizontalMm).toEqual([105]);
  });

  it("partial sheets draw lines only for occupied-cell boundaries", () => {
    const layout = resolveMultiCardLayout(MULTI)!;
    // A lone top-left cell still has its right and bottom edges as
    // occupied-cell boundaries — those lines are drawn.
    expect(cutLinePositions([true, false, false, false], layout)).toEqual({
      verticalMm: [148.5],
      horizontalMm: [105],
    });
    // Top row occupied: the vertical divider and the row's bottom edge.
    expect(cutLinePositions([true, true, false, false], layout)).toEqual({
      verticalMm: [148.5],
      horizontalMm: [105],
    });
    // A boundary no occupied cell touches is skipped: on a 3×3 grid
    // with only the top-left cell occupied, the far dividers stay out.
    const wide = computeSheetLayout({
      sheetWmm: 450,
      sheetHmm: 320,
      cardWmm: 148,
      cardHmm: 105,
      cardsPerPage: 9,
    });
    expect(wide.gridCols).toBe(3);
    // Grid is centred (3mm / 2.5mm offsets), so the near dividers sit
    // at 3+148 and 2.5+105; the far dividers (c=2, r=2) stay out.
    expect(
      cutLinePositions([true, false, false, false, false, false, false, false, false], wide),
    ).toEqual({ verticalMm: [151], horizontalMm: [107.5] });
  });

  it("back cut lines are the front lines under the flip transform", () => {
    const plans = buildFlashcardSheets(flashcardDeck(5), MULTI);
    const layout = resolveMultiCardLayout(MULTI)!;
    const frontLines = plans[2]!.cutLines!;
    const backLines = plans[3]!.cutLines!;
    // Partial pair: front has one occupied cell (top-left), back has
    // its mirror (bottom-left) — each draws its own right and bottom
    // edges, and the landscape long-edge mirror of the front's lines
    // is the back's: vertical unchanged, horizontal 105 → 210−105 = 105.
    expect(frontLines).toEqual({ verticalMm: [148.5], horizontalMm: [105] });
    expect(backLines).toEqual({ verticalMm: [148.5], horizontalMm: [105] });
    expect(
      mirrorCutLines(frontLines, layout.sheetWmm, layout.sheetHmm, "long", "landscape"),
    ).toEqual(backLines);
    // Full pair: mirror the front lines and compare with the back's.
    const fullFront = plans[0]!.cutLines!;
    const fullBack = plans[1]!.cutLines!;
    expect(
      mirrorCutLines(fullFront, layout.sheetWmm, layout.sheetHmm, "long", "landscape"),
    ).toEqual(fullBack);
    // Short-edge: vertical lines mirror left↔right, horizontal stay.
    const shortPlans = buildFlashcardSheets(flashcardDeck(5), { ...MULTI, duplexFlip: "short" });
    expect(
      mirrorCutLines(
        shortPlans[0]!.cutLines!,
        layout.sheetWmm,
        layout.sheetHmm,
        "short",
        "landscape",
      ),
    ).toEqual(shortPlans[1]!.cutLines!);
  });
});

describe("font — a tile reads at the single-card size, never a grid scale", () => {
  it("a full-size A6 face on A4 reads at full size, not 70%", () => {
    const layout = resolveMultiCardLayout(MULTI)!;
    expect(multiCardFaceFontScale(layout)).toBe(1);
  });

  it("margins never shrink the type — a face always reads at the single-card size", () => {
    const layout = resolveMultiCardLayout({
      ...MULTI,
      margins: { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 },
    })!;
    // The grid stays true size (scale 1) and the margins inset the
    // content instead — the old margin-driven shrink is gone.
    expect(layout.scale).toBe(1);
    expect(multiCardFaceFontScale(layout)).toBe(1);
  });

  it("single-card faces always read at full size — no count-based shrink", () => {
    const plans = buildFlashcardSheets(flashcardDeck(4), defaultDeckFlashcardsOptions);
    expect(plans).toHaveLength(8);
    expect(plans.every((plan) => plan.faceFontScale === 1)).toBe(true);
    // The old 2-up 85% / 4-up 70% factors are gone with the tiling.
    expect(plans.every((plan) => plan.cells.length === 1)).toBe(true);
  });

  it("the rendered 4-up sheet uses the full base size (11.5px for A6)", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(4)} options={{ ...MULTI, cutGuides: true }} />,
    );
    // 11.5px base, scale 1 — not 11.5 × 0.7 = 8.05px.
    expect(markup).toContain("font-size:11.5px");
    expect(markup).not.toContain("font-size:8.05px");
  });

  it("the rendered 4-up sheet keeps the full base size with margins set", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{
          ...MULTI,
          cutGuides: true,
          margins: { top: 6, right: 6, bottom: 6, left: 6 },
        }}
      />,
    );
    // Margins inset the content — they never shrink the type.
    expect(markup).toContain("font-size:11.5px");
    expect(markup).not.toContain("font-size:8.05px");
  });

  it("custom counts size type from their derived card dimensions", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(2)}
        options={{ ...MULTI, cardCountMode: "custom", cardsPerPage: 2 }}
      />,
    );
    expect(markup).toContain("font-size:12.5px");
  });
});

describe("rendered sheets — footer numbering, cut lines, true-size grid", () => {
  it("a 1-up multi-card run (custom mode) numbers its footers across the pairs", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(2)}
        options={{ ...MULTI, cardSizeMode: "custom", cardsPerPage: 1 }}
      />,
    );
    // 2 cards × (front + back) = 4 sheets; the 1-up grid leaves room
    // above the footer band, so every sheet carries its footer.
    for (const n of [1, 2, 3, 4]) {
      expect(markup).toContain(`page ${n} of 4`);
    }
  });

  it("a full-bleed 4-up sheet omits the footer instead of overprinting the cards", () => {
    const layout = resolveMultiCardLayout(MULTI)!;
    expect(multiCardFooterFits(layout, 0)).toBe(false);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(4)} options={MULTI} />,
    );
    expect(markup).not.toContain("page 1 of 2");
    // …but the 1-up grid above the footer band keeps its footer.
    const oneUp = resolveMultiCardLayout({ ...MULTI, cardSizeMode: "custom", cardsPerPage: 1 })!;
    expect(multiCardFooterFits(oneUp, 0)).toBe(true);
  });

  it("cut guides draw full-bleed dashed dividers at the grid joins", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(4)} options={{ ...MULTI, cutGuides: true }} />,
    );
    expect(markup).toContain('data-cut-line="vertical"');
    expect(markup).toContain('data-cut-line="horizontal"');
    expect(markup).toContain("✂");
    // Vertical divider at the derived 148.5mm join.
    expect(markup).toContain('data-cut-mm="148.5"');
    expect(markup).toContain('data-cut-mm="105"');
  });

  it("the @page size is the sheet paper (A4 landscape), not the card paper", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(1)} options={MULTI} />,
    );
    expect(markup).toContain("@page { size: 1123px 794px; margin: 0; }");
  });
});

describe("cut guides are cosmetic only — toggling them changes no geometry", () => {
  /** Strip every node that exists only to draw a cut guide. */
  function stripCutGuides(markup: string): string {
    return markup
      .replace(/<div[^>]*data-cut-line[^>]*><\/div>/g, "")
      .replace(/<div[^>]*data-cut-guide-overlay[^>]*><\/div>/g, "")
      .replace(/<span[^>]*>✂<\/span>/g, "");
  }

  it("guides on vs off in multi-card mode: identical cells, faces and fonts", () => {
    const deck = flashcardDeck(4);
    const on = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...MULTI, cutGuides: true }} />,
    );
    const off = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...MULTI, cutGuides: false }} />,
    );
    // The guides still draw when on…
    expect(on).toContain('data-cut-line="vertical"');
    expect(on).toContain('data-cut-line="horizontal"');
    expect(on).toContain("data-cut-guide-overlay");
    expect(on).toContain("✂");
    // …and nothing at all when off…
    expect(off).not.toContain("data-cut-line");
    expect(off).not.toContain("data-cut-guide-overlay");
    expect(off).not.toContain("✂");
    // …but with the guide-only nodes stripped, the two renders are
    // byte-identical: same grid offsets, same cell sizes, same face
    // fonts, same content — toggling the guides moved nothing.
    expect(stripCutGuides(on)).toBe(stripCutGuides(off));
  });

  it("guides on vs off in legacy mode: identical faces too", () => {
    const deck = flashcardDeck(2);
    const single = {
      ...defaultDeckFlashcardsOptions,
      paper: "a6" as const,
    };
    const on = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...single, cutGuides: true }} />,
    );
    const off = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...single, cutGuides: false }} />,
    );
    expect(on).toContain("data-cut-guide-overlay");
    expect(off).not.toContain("data-cut-guide-overlay");
    expect(stripCutGuides(on)).toBe(stripCutGuides(off));
  });
});

describe("a tile is the single-card face, tiled", () => {
  /** Extract the nth `[data-flashcard-face]` div (balanced) from static markup. */
  function extractFace(markup: string, occurrence = 0): string {
    let start = -1;
    let seen = -1;
    let from = 0;
    while (seen < occurrence) {
      start = markup.indexOf("<div data-flashcard-face", from);
      if (start === -1) throw new Error("face not found");
      seen++;
      from = start + 1;
    }
    const tag = /<\/?div\b[^>]*>/g;
    tag.lastIndex = start;
    let depth = 0;
    let match: RegExpExecArray | null;
    while ((match = tag.exec(markup)) !== null) {
      if (match[0].startsWith("</")) {
        depth--;
        if (depth === 0) return markup.slice(start, tag.lastIndex);
      } else {
        depth++;
      }
    }
    throw new Error("unbalanced face div");
  }

  it("a multi-card tile's face is byte-identical to the single-card face", () => {
    const deck = flashcardDeck(1);
    const single = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...defaultDeckFlashcardsOptions,
          paper: "a6",
          orientation: "landscape",
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
          marginMm: 0,
          cutGuides: false,
        }}
      />,
    );
    const tiled = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...MULTI, cutGuides: false }} />,
    );
    // Same component, same font, same internal spacing — the tile is
    // the single-card face, just repeated in a grid.
    expect(extractFace(tiled, 0)).toBe(extractFace(single, 0));
    // …and the back face matches too.
    expect(extractFace(tiled, 1)).toBe(extractFace(single, 1));
  });

  it("a tile's face still matches the single-card face with margins set", () => {
    const deck = flashcardDeck(1);
    const single = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...defaultDeckFlashcardsOptions,
          paper: "a6",
          orientation: "landscape",
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
          marginMm: 0,
          cutGuides: false,
        }}
      />,
    );
    const tiled = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...MULTI,
          cutGuides: false,
          margins: { top: 6, right: 6, bottom: 6, left: 6 },
        }}
      />,
    );
    // The margin lives in the tile's wrapper, not in the face.
    expect(extractFace(tiled, 0)).toBe(extractFace(single, 0));
  });
});

describe("margins apply per card zone", () => {
  it("with a 6mm margin, every card's content is inset 6mm inside its own cell — and the sheet has no margin", () => {
    const deck = flashcardDeck(4);
    const margined = { ...MULTI, margins: { top: 6, right: 6, bottom: 6, left: 6 } };
    const markup = renderToStaticMarkup(<DeckFlashcardsPaper deck={deck} options={margined} />);
    // 6mm at 96dpi rounds to 23px; each of the 8 faces (4 fronts +
    // 4 backs) sits in its own wrapper with that padding.
    const wrappers = markup.match(/padding:23px 23px 23px/g) ?? [];
    expect(wrappers).toHaveLength(8);
    // The grid itself never moved: same offsets as the 0-margin run.
    const plain = renderToStaticMarkup(<DeckFlashcardsPaper deck={deck} options={MULTI} />);
    const gridStyle = /class="absolute grid" style="([^"]*)"/;
    expect(markup.match(gridStyle)?.[1]).toBe(plain.match(gridStyle)?.[1]);
    // …and no sheet-level padding was added anywhere: the only 23px
    // padding in the whole run is the eight cell wrappers.
    expect(markup.match(/padding:23px/g)?.length).toBe(8);
  });

  it("asymmetric margins inset each side of each card by its own amount", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(1)}
        options={{
          ...MULTI,
          margins: { top: 6, right: 3, bottom: 9, left: 0 },
        }}
      />,
    );
    // 6mm→23px, 3mm→11px, 9mm→34px, 0mm→0px; left≠right so the
    // four-value shorthand is used.
    expect(markup).toContain("padding:23px 11px 34px 0px");
  });
});

describe("matching shuffle — lefts AND rights, front/back/DOCX agreeing", () => {
  const matchingDeck = () =>
    makeDeck([
      makeQuestion({
        id: "q-match-1",
        type: "matching",
        question: "Match the country to its capital.",
        pairs: [
          { left: "France", right: "Paris" },
          { left: "Japan", right: "Tokyo" },
          { left: "Italy", right: "Rome" },
          { left: "Spain", right: "Madrid" },
        ],
      }),
    ]);

  it("shuffles both lists, deterministically, as two independent lists", () => {
    const question = matchingDeck().questions[0]!;
    const display = flashcardDisplay(question);
    const lefts = (display.pairs ?? []).map((p) => p.left);
    const rights = (display.pairs ?? []).map((p) => p.right);
    expect(lefts).not.toEqual(["France", "Japan", "Italy", "Spain"]);
    expect(rights).not.toEqual(["Paris", "Tokyo", "Rome", "Madrid"]);
    expect([...lefts].sort()).toEqual(["France", "Italy", "Japan", "Spain"]);
    expect([...rights].sort()).toEqual(["Madrid", "Paris", "Rome", "Tokyo"]);
    // The two lists are independent: a display "pair" is just the two
    // lists zipped for layout, NOT the true mapping — so no left is
    // asserted to sit next to its own right. What must survive is the
    // true mapping, via the display letter of each true right.
    for (const pair of question.pairs!) {
      const letter = matchingRightLetter(pair.right, display);
      expect(letter).not.toBe("?");
      expect((display.pairs ?? []).map((p) => p.right)[letter.charCodeAt(0) - 65]).toBe(pair.right);
    }
    // Same seed, same order on a re-print.
    expect(flashcardDisplay(question).pairs).toEqual(display.pairs);
    // The input is never mutated.
    expect(question.pairs!.map((p) => p.left)).toEqual(["France", "Japan", "Italy", "Spain"]);
  });

  it("front and back agree: the back shows each true left with its true right's display letter", () => {
    const deck = matchingDeck();
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    const question = deck.questions[0]!;
    const display = flashcardDisplay(question);
    // Front section (before the first back badge): the lefts run in
    // shuffled display order. Match ">Answer<" — the badge text — not
    // a bare "Answer", which also occurs in the stylesheet comments.
    const backStart = markup.indexOf(">Answer<");
    expect(backStart).toBeGreaterThan(-1);
    const front = markup.slice(0, backStart);
    let cursor = 0;
    for (const pair of display.pairs!) {
      const pos = front.indexOf(pair.left, cursor);
      expect(pos).toBeGreaterThan(-1);
      cursor = pos + pair.left.length;
    }
    // Back section: the ORIGINAL pairs, in stored order, each true left
    // with the letter its true right carries in the shuffled display.
    // (MathText wraps each text in a <span>, so match the rendered
    // line shape rather than the plain-text line.)
    const back = markup.slice(backStart);
    cursor = 0;
    for (const pair of question.pairs!) {
      const letter = matchingRightLetter(pair.right, display);
      const line = new RegExp(
        `<span[^>]*>${pair.left}</span>\\s+→\\s+<span[^>]*>${letter}\\.</span>\\s+<span[^>]*>${pair.right}</span>`,
      );
      const pos = back.search(line);
      expect(pos).toBeGreaterThan(-1);
      expect(pos).toBeGreaterThanOrEqual(cursor);
      cursor = pos + pair.left.length;
    }
  });

  it("print and DOCX agree on the shuffled order and the correct letters", async () => {
    const deck = matchingDeck();
    const question = deck.questions[0]!;
    const display = flashcardDisplay(question);
    const xml = await documentXml(await deckFlashcardsDocxBlob(deck, defaultDeckFlashcardsOptions));
    // Front lines run in display order: the lefts appear in that order
    // before the back's "→" lines do.
    const frontEnd = xml.indexOf("→");
    const front = xml.slice(0, frontEnd);
    let cursor = 0;
    for (const pair of display.pairs!) {
      const pos = front.indexOf(pair.left, cursor);
      expect(pos).toBeGreaterThan(-1);
      cursor = pos + pair.left.length;
    }
    // Back lines pair each ORIGINAL left with its true right's display
    // letter — the same letter print shows for that right.
    for (const pair of question.pairs!) {
      const letter = matchingRightLetter(pair.right, display);
      expect(xml).toContain(`${pair.left} → ${letter}. ${pair.right}`);
    }
  });

  it("the other shuffled types still shuffle, and the unshuffled backs stay correct", () => {
    const mc = makeQuestion({
      id: "q-mc-1",
      type: "multiple-choice",
      question: "Pick one.",
      answer: "B",
      options: ["A", "B", "C", "D"],
    });
    const mcDisplay = flashcardDisplay(mc);
    expect(mcDisplay.options).not.toEqual(["A", "B", "C", "D"]);
    expect([...(mcDisplay.options ?? [])].sort()).toEqual(["A", "B", "C", "D"]);
    // The back letter follows the shuffled display.
    const letter = displayAnswerLetter(mc, mcDisplay)!;
    expect(mcDisplay.options![letter.charCodeAt(0) - 65]).toBe("B");

    const ord = makeQuestion({
      id: "q-ord-1",
      type: "ordering",
      question: "Order these.",
      items: ["one", "two", "three", "four", "five"],
      answer: "one",
    });
    const ordDisplay = flashcardDisplay(ord);
    expect(ordDisplay.items).not.toEqual(["one", "two", "three", "four", "five"]);
    // …but the back is the stored (correct) order, not the shuffle.
    expect(ord.items).toEqual(["one", "two", "three", "four", "five"]);

    const wb = makeQuestion({
      id: "q-wb-1",
      type: "word-bank",
      question: "The ___ is here.",
      answer: "x",
      blanks: ["x"],
      wordBank: ["a", "b", "c", "d"],
    });
    const wbDisplay = flashcardDisplay(wb);
    expect(wbDisplay.wordBank).not.toEqual(["a", "b", "c", "d"]);
  });
});

/** Count non-overlapping occurrences of a literal needle. */
function count(markup: string, needle: string): number {
  return markup.split(needle).length - 1;
}

/** Count matches of a pattern (global regex). */
function countMatches(markup: string, pattern: RegExp): number {
  return markup.match(pattern)?.length ?? 0;
}

/** Split static markup into per-sheet sections (by data-sheet-index). */
function sheetSections(markup: string): string[] {
  return markup.split(/data-sheet-index="\d+"/).slice(1);
}

describe("tiled design — every tile keeps the single-card design", () => {
  /** Extract the nth `[data-flashcard-face]` div (balanced) from static markup. */
  function extractFace(markup: string, occurrence = 0): string {
    let start = -1;
    let seen = -1;
    let from = 0;
    while (seen < occurrence) {
      start = markup.indexOf("<div data-flashcard-face", from);
      if (start === -1) throw new Error("face not found");
      seen++;
      from = start + 1;
    }
    const tag = /<\/?div\b[^>]*>/g;
    tag.lastIndex = start;
    let depth = 0;
    let match: RegExpExecArray | null;
    while ((match = tag.exec(markup)) !== null) {
      if (match[0].startsWith("</")) {
        depth--;
        if (depth === 0) return markup.slice(start, tag.lastIndex);
      } else {
        depth++;
      }
    }
    throw new Error("unbalanced face div");
  }

  /** Single-card reference render for a 4-card deck (one face per sheet). */
  function singleCardMarkup(deck: Deck, theme?: string): string {
    return renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...defaultDeckFlashcardsOptions,
          paper: "a6",
          orientation: "landscape",
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
          marginMm: 0,
          cutGuides: false,
          ...(theme ? { theme: theme as never } : {}),
        }}
      />,
    );
  }

  /**
   * Tiled face index → single-card face index, for a 4-card deck.
   * Tiled order is front sheet [F1 F2 F3 F4] then back sheet [B3 B4 B1 B2]
   * (long-edge mirror); single order is interleaved [F1 B1 F2 B2 …].
   */
  const TILED_TO_SINGLE: [number, number][] = [
    [0, 0],
    [1, 2],
    [2, 4],
    [3, 6],
    [4, 5],
    [5, 7],
    [6, 1],
    [7, 3],
  ];

  it("every tile carries the sheet design: an accent bar and the theme wash", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(4)} options={{ ...MULTI, cutGuides: false }} />,
    );
    // 4 cards × (front + back) = 8 faces on 2 sheets. Each tile is a
    // card, so each one carries the design a single-card sheet has: the
    // accent bar across its top and the theme wash behind it.
    expect(count(markup, "data-tile-bar")).toBe(8);
    expect(countMatches(markup, /background-image:var\(--paper-wash,\s*none\)/g)).toBe(8);
    expect(countMatches(markup, /background-size:var\(--paper-wash-size,\s*auto\)/g)).toBe(8);
    // …and the sheet itself stops painting it, or the top row would get
    // the design twice (once from the sheet, once from the tile).
    expect(count(markup, "multi-card-sheet")).toBe(2);
    // Top row and bottom row alike: every sheet's four tiles have it.
    const sections = sheetSections(markup);
    expect(sections).toHaveLength(2);
    for (const sheet of sections) {
      expect(count(sheet, "data-tile-bar")).toBe(4);
      expect(countMatches(sheet, /background-image:var\(--paper-wash,\s*none\)/g)).toBe(4);
    }
  });

  it("classic tiles use the same landing color stripe on every tile", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(4)} options={{ ...MULTI, cutGuides: false }} />,
    );
    expect(countMatches(markup, /background:var\(--document-brand-stripe\)/g)).toBe(8);
  });

  it("alternate themes keep the accent gradient on every tile", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{ ...MULTI, theme: "module", cutGuides: false }}
      />,
    );
    expect(countMatches(markup, /linear-gradient\(90deg, var\(--exam-accent\)/g)).toBe(8);
  });

  it("every tile's face still equals the single-card face, top row and bottom row alike", () => {
    const deck = flashcardDeck(4);
    const tiled = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={{ ...MULTI, cutGuides: false }} />,
    );
    const single = singleCardMarkup(deck);
    for (const [tiledIdx, singleIdx] of TILED_TO_SINGLE) {
      expect(extractFace(tiled, tiledIdx)).toBe(extractFace(single, singleIdx));
    }
  });

  // Renders every theme (35+): explicit budget so load flakes do not
  // time it out at the 5s default (baseline: 6.6s under load).
  it("the tiled design is there in every theme", () => {
    expect(EXAM_THEMES.length).toBeGreaterThanOrEqual(35);
    for (const theme of EXAM_THEMES) {
      const deck = flashcardDeck(4);
      const markup = renderToStaticMarkup(
        <DeckFlashcardsPaper
          deck={deck}
          options={{ ...MULTI, theme: theme.id, cutGuides: false }}
        />,
      );
      expect(markup).toContain(`paper-theme-${theme.id}`);
      expect(count(markup, "data-tile-bar")).toBe(8);
      expect(countMatches(markup, /background-image:var\(--paper-wash,\s*none\)/g)).toBe(8);
      for (const sheet of sheetSections(markup)) {
        expect(count(sheet, "data-tile-bar")).toBe(4);
      }
      // …and every tile's face still matches the single-card face in
      // that theme, so no theme re-lays out or restyles the tiles.
      const single = singleCardMarkup(deck, theme.id);
      for (const [tiledIdx, singleIdx] of TILED_TO_SINGLE) {
        expect(extractFace(markup, tiledIdx)).toBe(extractFace(single, singleIdx));
      }
    }
  }, 30_000);

  it("print-friendly keeps the bar on every tile", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{ ...MULTI, printStyle: "friendly", cutGuides: false }}
      />,
    );
    expect(markup).toContain("print-friendly");
    // Friendly strips the wash (by CSS, like the sheet) but keeps the
    // accent bar — the same as a single-card sheet in friendly mode.
    expect(count(markup, "data-tile-bar")).toBe(8);
  });

  it("the stylesheet carries the multi-card sheet suppression and tile rules", () => {
    const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
    // The sheet stops painting its own bar and wash in multi-card mode…
    expect(css).toMatch(
      /\.paper-skin \.print-page\.multi-card-sheet\s*\{\s*background-image:\s*none;/,
    );
    expect(css).toMatch(
      /\.paper-skin \.print-page\.multi-card-sheet::before\s*\{\s*display:\s*none;/,
    );
    // …the tile bar is the sheet bar's height (3px on terminal)…
    expect(css).toMatch(/\.paper-skin \.deck-flashcard-tile-bar\s*\{\s*height:\s*5px;/);
    expect(css).toMatch(
      /\.paper-skin\.paper-theme-terminal \.deck-flashcard-tile-bar\s*\{\s*height:\s*3px;/,
    );
    // …and friendly strips the tile wash like it strips the sheet's.
    expect(css).toMatch(
      /\.print-friendly\.paper-skin \.deck-flashcard-tile\s*\{\s*background-image:\s*none !important;/,
    );
  });
});

describe("multi-card on every paper size — never gated, never broken", () => {
  const SHEETS = ["a7", "a6", "a5", "a4", "a3", "letter", "legal", "b5", "custom"] as const;
  const CARDS = ["a7", "a6", "a5", "a4", "a3", "letter", "legal", "b5", "custom"] as const;

  it("the layout resolves for every sheet × card × orientation combination", () => {
    for (const sheetPaper of SHEETS) {
      for (const cardPaper of CARDS) {
        for (const orientation of ["portrait", "landscape"] as const) {
          for (const cardOrientation of ["portrait", "landscape"] as const) {
            const options: DeckFlashcardsOptions = {
              ...MULTI,
              // Independent sheet/card sizes are the custom escape
              // hatch now; derived mode ignores the card size.
              cardSizeMode: "custom",
              sheetPaper,
              cardPaper,
              orientation,
              cardOrientation,
              ...(sheetPaper === "custom"
                ? { customPaper: { width: 210, height: 297, unit: "mm" as const } }
                : {}),
              ...(cardPaper === "custom"
                ? { customCardPaper: { width: 105, height: 148, unit: "mm" as const } }
                : {}),
            };
            const layout = resolveMultiCardLayout(options);
            expect(layout).not.toBeNull();
            expect(layout!.maxFit).toBeGreaterThanOrEqual(1);
            expect(availableMultiCardCounts(options).length).toBeGreaterThan(0);
            expect(effectiveCardsPerPage(options)).toBeGreaterThanOrEqual(1);
            // A 4-card deck prints as (front, back) pairs at the clamped count.
            const plans = buildFlashcardSheets(flashcardDeck(4), options);
            expect(plans).toHaveLength(2 * Math.ceil(4 / layout!.cardsPerPage));
          }
        }
      }
    }
  });

  it("a multi-card sheet renders on every sheet size, 8 tiles for 4 cards", () => {
    for (const sheetPaper of SHEETS) {
      const markup = renderToStaticMarkup(
        <DeckFlashcardsPaper
          deck={flashcardDeck(4)}
          options={{
            ...MULTI,
            sheetPaper,
            ...(sheetPaper === "custom"
              ? { customPaper: { width: 210, height: 297, unit: "mm" as const } }
              : {}),
          }}
        />,
      );
      expect(markup).toContain("multi-card-sheet");
      expect(count(markup, "data-tile-bar")).toBe(8);
    }
  });
});

describe("custom card size — the card has its own dims", () => {
  it("uses customCardPaper, never the sheet's custom dims", () => {
    const custom = {
      ...MULTI,
      cardSizeMode: "custom" as const,
      sheetPaper: "a4" as const,
      orientation: "portrait" as const,
      cardPaper: "custom" as const,
      customCardPaper: { width: 100, height: 140, unit: "mm" as const },
      cardOrientation: "portrait" as const,
      // A custom SHEET that must not leak into the card.
      customPaper: { width: 420, height: 297, unit: "mm" as const },
    };
    const layout = resolveMultiCardLayout(custom)!;
    expect(layout.cardWmm).toBe(100);
    expect(layout.cardHmm).toBe(140);
    expect(layout.maxCols).toBe(2);
    expect(layout.maxRows).toBe(2);
    // Even when the sheet itself is custom, the card keeps its own dims.
    const customSheet = resolveMultiCardLayout({ ...custom, sheetPaper: "custom" })!;
    expect(customSheet.sheetWmm).toBe(420);
    expect(customSheet.sheetHmm).toBe(297);
    expect(customSheet.cardWmm).toBe(100);
    expect(customSheet.cardHmm).toBe(140);
  });

  it("renders a custom-size card sheet", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{
          ...MULTI,
          cardSizeMode: "custom",
          cardPaper: "custom",
          customCardPaper: { width: 100, height: 140, unit: "mm" },
          cardOrientation: "portrait",
        }}
      />,
    );
    expect(markup).toContain("multi-card-sheet");
    expect(count(markup, "data-tile-bar")).toBe(8);
  });
});

describe("card gap — space between cards, cut lines down the middle", () => {
  const GAP = {
    ...MULTI,
    // The gap geometry below is the independent-card-size path.
    cardSizeMode: "custom" as const,
    sheetPaper: "a3" as const,
    orientation: "landscape" as const,
    cardGapMm: 5,
  };

  it("the grid grows by the gaps: 2×2 A6 landscape on A3 landscape + 5 mm", () => {
    const layout = resolveMultiCardLayout(GAP)!;
    expect(layout.gapMm).toBe(5);
    expect(layout.renderedGapMm).toBe(5);
    expect(layout.scale).toBe(1);
    expect(layout.maxCols).toBe(2);
    expect(layout.maxRows).toBe(2);
    expect(layout.gridWmm).toBe(301);
    expect(layout.gridHmm).toBe(215);
    expect(layout.offsetXmm).toBe(59.5);
    expect(layout.offsetYmm).toBe(41);
  });

  it("cut lines run down the centre of the gap, and front/back still coincide", () => {
    const layout = resolveMultiCardLayout(GAP)!;
    const lines = cutLinePositions([true, true, true, true], layout);
    expect(lines.verticalMm).toEqual([210]);
    expect(lines.horizontalMm).toEqual([148.5]);
    // Mirroring a centred grid maps every gap centre onto itself.
    expect(mirrorCutLines(lines, 420, 297, "long", "landscape")).toEqual(lines);
    expect(mirrorCutLines(lines, 420, 297, "short", "landscape")).toEqual(lines);
    // And on a partial sheet the printed front/back pairs agree.
    const plans = buildFlashcardSheets(flashcardDeck(3), GAP);
    expect(plans).toHaveLength(2);
    expect(plans[0]!.cutLines).toEqual({ verticalMm: [210], horizontalMm: [148.5] });
    expect(plans[1]!.cutLines).toEqual(plans[0]!.cutLines);
  });

  it("a gap with no room clamps the count instead of shrinking the cards", () => {
    // A4 landscape is exactly 2× A6 landscape (297 = 2×148 + 1 mm slack),
    // so even a 5 mm gap leaves room for only one card across.
    const tight = resolveMultiCardLayout({ ...MULTI, cardSizeMode: "custom", cardGapMm: 5 })!;
    expect(tight.maxFit).toBe(1);
    expect(tight.cardsPerPage).toBe(1);
    expect(tight.scale).toBe(1);
    expect(multiCardCountWasClamped({ ...MULTI, cardSizeMode: "custom", cardGapMm: 5 })).toBe(true);
    // No gap is the old geometry: 296 mm of cards, centred with 0.5 mm spare.
    const none = resolveMultiCardLayout({ ...MULTI, cardSizeMode: "custom", cardGapMm: 0 })!;
    expect(none.gapMm).toBe(0);
    expect(none.renderedGapMm).toBe(0);
    expect(none.gridWmm).toBe(296);
    expect(none.offsetXmm).toBe(0.5);
    // Derived mode takes the gap out of the card instead: the count
    // holds and the sheet still tiles exactly.
    const derived = resolveMultiCardLayout({ ...MULTI, cardGapMm: 5 })!;
    expect(derived.cardsPerPage).toBe(4);
    expect(derived.renderedCardWmm).toBe(146);
    expect(derived.renderedCardHmm).toBe(102.5);
    expect(derived.gridWmm).toBe(297);
    expect(derived.gridHmm).toBe(210);
    expect(multiCardCountWasClamped({ ...MULTI, cardGapMm: 5 })).toBe(false);
  });

  it("renders the gap between tiles and keeps every tile's design", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{
          ...MULTI,
          sheetPaper: "a4",
          cardPaper: "a7",
          cardOrientation: "landscape",
          cardGapMm: 5,
        }}
      />,
    );
    expect(markup).toContain("multi-card-sheet");
    expect(count(markup, "data-tile-bar")).toBe(8);
    const gap = markup.match(/gap:([\d.]+)px/);
    expect(gap).not.toBeNull();
    expect(parseFloat(gap![1]!)).toBeCloseTo(5 * (96 / 25.4), 2);
  });
});

describe("derived N-up resolution — counts by sheet, fallback for small sheets", () => {
  it("A5 offers 2 only; A4 and Letter offer 4 and 6; A6/A7 offer nothing", () => {
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "a5" })).toEqual([2]);
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "a4" })).toEqual([4, 6]);
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "letter" })).toEqual([4, 6]);
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "a3" })).toEqual([4, 6]);
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "a6" })).toEqual([]);
    expect(availableMultiCardCounts({ ...MULTI, sheetPaper: "a7" })).toEqual([]);
    // Preset chips on A5 stay [2] and a preset 4 normalises to 2;
    // a custom typed 4 on A5 is honoured (ceiling 11).
    expect(effectiveCardsPerPage({ ...MULTI, sheetPaper: "a5", cardsPerPage: 4 })).toBe(2);
    expect(
      effectiveCardsPerPage({
        ...MULTI,
        cardCountMode: "custom",
        sheetPaper: "a5",
        cardsPerPage: 4,
      }),
    ).toBe(4);
    const a5 = resolveMultiCardLayout({ ...MULTI, sheetPaper: "a5", cardsPerPage: 4 })!;
    expect(a5.renderedCardWmm).toBe(105);
    expect(a5.renderedCardHmm).toBe(148);
  });

  it("a custom sheet is judged by area: A5-sized earns 2/4/6, smaller earns nothing", () => {
    const big = {
      ...MULTI,
      sheetPaper: "custom" as const,
      customPaper: { width: 210, height: 297, unit: "mm" as const },
    };
    expect(availableMultiCardCounts(big)).toEqual([2, 4, 6]);
    const small = {
      ...MULTI,
      sheetPaper: "custom" as const,
      customPaper: { width: 100, height: 100, unit: "mm" as const },
    };
    expect(availableMultiCardCounts(small)).toEqual([]);
  });

  it("a derived save on an A6 sheet falls back to the custom path, exactly", () => {
    const derived = { ...MULTI, sheetPaper: "a6" as const };
    const custom = { ...derived, cardSizeMode: "custom" as const };
    // Same geometry as the pre-N-up model would have produced…
    expect(resolveMultiCardLayout(derived)).toEqual(resolveMultiCardLayout(custom));
    // …and the same sheets, backs mirrored the same way.
    const ids = (options: DeckFlashcardsOptions) =>
      buildFlashcardSheets(flashcardDeck(3), options).map((plan) =>
        plan.cells.map((c) => (c ? `${c.question.id}-${c.kind}` : null)),
      );
    expect(ids(derived)).toEqual(ids(custom));
    // But no derived counts are offered for the sheet, and no clamp
    // is reported — derived mode has no fit-clamping to report.
    expect(availableMultiCardCounts(derived)).toEqual([]);
    expect(multiCardCountWasClamped({ ...derived, cardsPerPage: 12 })).toBe(false);
  });

  it("6-up divides A4 landscape into 3×2 cards of 99×105", () => {
    const layout = resolveMultiCardLayout({ ...MULTI, cardsPerPage: 6 })!;
    expect(layout.gridCols).toBe(3);
    expect(layout.gridRows).toBe(2);
    expect(layout.renderedCardWmm).toBe(99);
    expect(layout.renderedCardHmm).toBe(105);
    expect(layout.offsetXmm).toBe(0);
    expect(layout.offsetYmm).toBe(0);
  });
});

describe("cut-guide overlay and accent bar — on the card edge, never over the header", () => {
  it("the overlay sits on the tile edge, not inside the margin-inset face", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(4)}
        options={{
          ...MULTI,
          cutGuides: true,
          margins: { top: 6, right: 6, bottom: 6, left: 6 },
        }}
      />,
    );
    expect(count(markup, "data-cut-guide-overlay")).toBe(8);
    // The face itself carries no overlay: with 6mm margins the face is
    // the content box, and the guide belongs 6mm further out, on the
    // tile wrapper that spans the whole card.
    const faceStart = markup.indexOf("<div data-flashcard-face");
    const faceEnd = markup.indexOf("Card 1 of 4", faceStart);
    expect(markup.slice(faceStart, faceEnd)).not.toContain("data-cut-guide-overlay");
    // The overlay precedes its face inside the tile (it is the tile's
    // child, painted over the tile's full box).
    expect(markup.indexOf("data-cut-guide-overlay")).toBeLessThan(faceStart);
  });

  it("every face reserves the accent bar's 5px, single and tile alike", () => {
    const single = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={flashcardDeck(1)}
        options={{
          ...defaultDeckFlashcardsOptions,
          paper: "a6",
          orientation: "landscape",
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
          marginMm: 0,
        }}
      />,
    );
    const tiled = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={flashcardDeck(1)} options={MULTI} />,
    );
    // At 0 margins the header starts below the 5px bar instead of
    // underneath it, in both modes — so the faces stay identical.
    expect(count(single, "padding-top:5px")).toBe(2);
    expect(count(tiled, "padding-top:5px")).toBe(2);
  });
});

describe("studio — Multi-card sheets on every paper size", () => {
  const PAPERS = ["a7", "a6", "a5", "a4", "a3", "letter", "legal", "b5", "custom"] as const;

  /** Render the studio with a saved options object (as localStorage would hold it). */
  function studioMarkup(save: DeckFlashcardsOptions): string {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => JSON.stringify(save),
        setItem: () => {},
        removeItem: () => {},
      },
      location: { search: "" },
    });
    try {
      return renderToStaticMarkup(<DeckFlashcardsStudio deck={flashcardDeck(2)} />);
    } finally {
      vi.unstubAllGlobals();
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Renders the studio on every paper size: same explicit budget.
  it("the Multi-card sheets group renders on every paper size, with all its controls", () => {
    for (const sheetPaper of PAPERS) {
      const markup = studioMarkup({
        ...MULTI,
        // The custom count control remains available across sheet sizes.
        cardSizeMode: "custom",
        cardCountMode: "custom",
        sheetPaper,
        orientation: "landscape",
        ...(sheetPaper === "custom"
          ? { customPaper: { width: 210, height: 297, unit: "mm" as const } }
          : {}),
      });
      // The group itself, and every control in it — never gated by paper.
      expect(markup).toContain("Sheet paper");
      expect(markup).toContain("Multiple cards per sheet");
      expect(markup).toContain("Custom card count");
      expect(markup).toContain("Custom cards per sheet");
      expect(markup).toContain("Gap between cards");
      expect(markup).toContain("Double-sided flip");
      // …and the sheet actually renders behind it.
      expect(markup).toContain("multi-card-sheet");
    }
  }, 30_000);

  it("the toggle stays visible in single-card mode on every paper size", () => {
    for (const paper of PAPERS) {
      const markup = studioMarkup({
        ...defaultDeckFlashcardsOptions,
        paper,
        multiCard: false,
        ...(paper === "custom"
          ? { customPaper: { width: 210, height: 297, unit: "mm" as const } }
          : {}),
      });
      expect(markup).toContain("Multiple cards per sheet");
      // No trace of the removed option, on any paper.
      expect(markup).not.toContain("1 per sheet");
      expect(markup).not.toContain("2 per sheet");
      expect(markup).not.toContain("4 per sheet");
    }
  });

  it("the legacy tiling chips are gone in multi-card mode too", () => {
    const markup = studioMarkup({ ...MULTI, sheetPaper: "a4" });
    expect(markup).toContain("Multiple cards per sheet");
    // Derived N-up legitimately offers "4 per sheet" / "6 per sheet"
    // now — what must stay gone is the old 1-up tiling chip.
    expect(markup).toContain("Cards per sheet");
    expect(markup).toContain("4 per sheet");
    expect(markup).not.toContain("1 per sheet");
    // Preset mode is chips only — the typable custom input lives
    // behind the custom-count toggle, never duplicated beside them.
    expect(markup).not.toContain("Custom cards per sheet");
  });

  it("a custom count shows a numeric count control instead of card-size controls", () => {
    const markup = studioMarkup({
      ...MULTI,
      cardSizeMode: "derived",
      cardCountMode: "custom",
      sheetPaper: "a4",
      cardsPerPage: 5,
    });
    expect(markup).toContain("Custom card count");
    expect(markup.split("Custom cards per sheet")).toHaveLength(2);
    expect(markup).not.toContain("Card size");
    expect(markup).toContain("multi-card-sheet");
  });
});

describe("CodeRabbit review regressions", () => {
  it("migrates a v1 save to derived only when the whole layout already matches", () => {
    const exact = parseDeckFlashcardsOptions(
      JSON.stringify({
        multiCard: true,
        sheetPaper: "a5",
        orientation: "portrait",
        cardPaper: "a6",
        cardOrientation: "landscape",
        cardsPerPage: 2,
        cardGapMm: 0,
      }),
    );
    expect(exact.cardSizeMode).toBe("derived");
    expect(exact.legacyPackGrid).toBe(false);

    const differentCard = parseDeckFlashcardsOptions(
      JSON.stringify({
        multiCard: true,
        sheetPaper: "a4",
        orientation: "landscape",
        cardPaper: "a7",
        cardOrientation: "landscape",
        cardsPerPage: 4,
        cardGapMm: 0,
      }),
    );
    expect(differentCard.cardSizeMode).toBe("custom");
    expect(differentCard.cardCountMode).toBe("custom");
    expect(differentCard.legacyPackGrid).toBe(true);
    expect(resolveMultiCardLayout(differentCard)).toMatchObject({
      cardsPerPage: 4,
      renderedCardWmm: 148.5,
      renderedCardHmm: 105,
    });
  });

  it("migrates legacy custom-size saves to custom count while preserving their count", () => {
    const migrated = parseDeckFlashcardsOptions(
      JSON.stringify({
        multiCard: true,
        sheetPaper: "a4",
        orientation: "portrait",
        cardPaper: "custom",
        customCardPaper: { width: 90, height: 110, unit: "mm" },
        cardOrientation: "portrait",
        cardsPerPage: 2,
        cardGapMm: 0,
      }),
    );
    expect(migrated).toMatchObject({
      cardSizeMode: "custom",
      cardCountMode: "custom",
      cardsPerPage: 2,
      legacyPackGrid: true,
    });
    expect(resolveMultiCardLayout(migrated)).toMatchObject({
      cardsPerPage: 2,
      gridCols: 1,
      gridRows: 2,
      renderedCardWmm: 210,
      renderedCardHmm: 148.5,
    });

    const savedCustomCount = parseDeckFlashcardsOptions(
      JSON.stringify({ ...migrated, cardCountMode: "custom", cardsPerPage: 5 }),
    );
    expect(savedCustomCount.cardsPerPage).toBe(5);
    expect(resolveMultiCardLayout(savedCustomCount)).toMatchObject({
      cardsPerPage: 5,
      gridCols: 2,
      gridRows: 3,
    });

    expect(
      parseDeckFlashcardsOptions(
        JSON.stringify({
          multiCard: true,
          cardCountMode: "custom",
          cardSizeMode: "derived",
          sheetPaper: "a5",
          cardsPerPage: 5,
        }),
      ),
    ).toMatchObject({ cardCountMode: "custom", cardsPerPage: 5 });

    const undersizedPreset = parseDeckFlashcardsOptions(
      JSON.stringify({
        multiCard: true,
        cardCountMode: "preset",
        cardSizeMode: "derived",
        sheetPaper: "a6",
        cardsPerPage: 4,
      }),
    );
    expect(undersizedPreset).toMatchObject({ cardCountMode: "custom", cardsPerPage: 1 });
    expect(resolveMultiCardLayout(undersizedPreset)?.cardsPerPage).toBe(1);
  });

  it("reads an IndexedDB-only v1 record through shared storage, with local fallback", async () => {
    const stored = new Map([[STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1, '{"source":"v1-from-idb"}']]);
    await expect(
      readDeckFlashcardsOptionsRaw(
        async (key) => stored.get(key) ?? null,
        () => null,
      ),
    ).resolves.toBe('{"source":"v1-from-idb"}');

    await expect(
      readDeckFlashcardsOptionsRaw(
        async () => {
          throw new Error("IndexedDB unavailable");
        },
        (key) => (key === STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1 ? '{"source":"v1-local"}' : null),
      ),
    ).resolves.toBe('{"source":"v1-local"}');

    await expect(
      readDeckFlashcardsOptionsRaw(
        async (key) => (key === STORAGE_KEY_DECK_FLASHCARDS_PRINT ? '{"source":"v2"}' : null),
        (key) => (key === STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1 ? '{"source":"v1-local"}' : null),
      ),
    ).resolves.toBe('{"source":"v2"}');

    await expect(
      readDeckFlashcardsOptionsRaw(
        async (key) => (key === STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1 ? '{"source":"v1"}' : null),
        (key) => (key === STORAGE_KEY_DECK_FLASHCARDS_PRINT ? "{broken" : null),
      ),
    ).resolves.toBe('{"source":"v1"}');
  });

  it("mirrors backs by final custom-sheet dimensions, not the orientation label", () => {
    const plans = buildFlashcardSheets(flashcardDeck(4), {
      ...defaultDeckFlashcardsOptions,
      multiCard: true,
      cardSizeMode: "derived",
      sheetPaper: "custom",
      customPaper: { width: 297, height: 210, unit: "mm" },
      orientation: "portrait",
      cardsPerPage: 4,
      duplexFlip: "long",
    });
    expect(plans[0]?.layout).toMatchObject({ sheetWmm: 297, sheetHmm: 210 });
    expect(plans[1]?.cells.map((cell) => cell?.question.id)).toEqual(["q-3", "q-4", "q-1", "q-2"]);
  });
});

describe("typed cards per page + answer-only backs at 6+", () => {
  const explainedDeck = () =>
    makeDeck([
      makeQuestion({
        id: "q-1",
        type: "flashcard",
        question: "Capital of France?",
        answer: "Paris",
        explanation: "Paris has been the capital for centuries.",
      }),
    ]);

  it("backs keep the explanation below 6 per page and drop it at 6+", () => {
    const four = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={explainedDeck()} options={{ ...MULTI, cardsPerPage: 4 }} />,
    );
    expect(four).toContain("Paris has been the capital");
    const six = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={explainedDeck()} options={{ ...MULTI, cardsPerPage: 6 }} />,
    );
    expect(six).toContain("Paris");
    expect(six).not.toContain("Paris has been the capital");
    expect(six).not.toContain("Explanation");
    const eight = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={explainedDeck()}
        options={{ ...MULTI, cardCountMode: "custom", cardsPerPage: 8 }}
      />,
    );
    expect(eight).not.toContain("Paris has been the capital");
  });

  it("sheet plan chunks and mirrors backs at a typed count", () => {
    const plans = buildFlashcardSheets(flashcardDeck(10), {
      ...MULTI,
      cardCountMode: "custom",
      cardsPerPage: 8,
    });
    // 8 + 2 fronts, each with its mirrored back sheet.
    expect(plans.map((plan) => plan.kind)).toEqual(["front", "back", "front", "back"]);
    expect(plans[0]!.cells.filter(Boolean)).toHaveLength(8);
    expect(plans[1]!.cells.filter(Boolean)).toHaveLength(8);
    expect(plans[2]!.cells.filter(Boolean)).toHaveLength(2);
    expect(plans[3]!.cells.filter(Boolean)).toHaveLength(2);
    expect(plans[0]!.gridCols).toBe(4);
    expect(plans[0]!.gridRows).toBe(2);
  });

  it("DOCX backs drop the explanation at 6+ too", async () => {
    const four = await documentXml(
      await deckFlashcardsDocxBlob(explainedDeck(), { ...MULTI, cardsPerPage: 4 }),
    );
    expect(four).toContain("Paris has been the capital");
    const eight = await documentXml(
      await deckFlashcardsDocxBlob(explainedDeck(), {
        ...MULTI,
        cardCountMode: "custom",
        cardsPerPage: 8,
      }),
    );
    expect(eight).toContain("Paris");
    expect(eight).not.toContain("Paris has been the capital");
  });

  it("a saved typed count survives parsing, clamped to the sheet", () => {
    const custom = { ...MULTI, cardCountMode: "custom" as const };
    const saved = JSON.stringify({ ...custom, cardsPerPage: 8 });
    expect(parseDeckFlashcardsOptions(saved).cardsPerPage).toBe(8);
    const over = JSON.stringify({ ...custom, cardsPerPage: 99 });
    expect(parseDeckFlashcardsOptions(over).cardsPerPage).toBe(23);
    // The same count in preset mode still normalises onto the chips.
    const preset = JSON.stringify({ ...MULTI, cardsPerPage: 8 });
    expect(parseDeckFlashcardsOptions(preset).cardsPerPage).toBe(6);
  });

  it("custom mode honours any typed count, clamped to the sheet ceiling", () => {
    // Preset chips stay 4/6 on A4; custom mode takes the typed count.
    expect(availableMultiCardCounts(MULTI)).toEqual([4, 6]);
    const custom = { ...MULTI, cardCountMode: "custom" as const };
    expect(effectiveCardsPerPage({ ...custom, cardsPerPage: 8 })).toBe(8);
    expect(effectiveCardsPerPage({ ...custom, cardsPerPage: 5 })).toBe(5);
    expect(effectiveCardsPerPage({ ...custom, cardsPerPage: 3 })).toBe(3);
    expect(effectiveCardsPerPage({ ...custom, cardsPerPage: 1 })).toBe(1);
    expect(effectiveCardsPerPage({ ...custom, cardsPerPage: undefined })).toBe(4);
    // Past the A4 ceiling (23) the count clamps and reports it.
    const over = { ...custom, cardsPerPage: 99 };
    expect(resolveMultiCardLayout(over)!.cardsPerPage).toBe(23);
    expect(multiCardCountWasClamped(over)).toBe(true);
    const eight = resolveMultiCardLayout({ ...custom, cardsPerPage: 8 })!;
    expect(eight.gridCols).toBe(4);
    expect(eight.gridRows).toBe(2);
  });
});
