/**
 * Deck flashcards print — front/back per question type, paper sizes,
 * determinism, LaTeX on both sides, edge cases.
 *
 * Node-env pattern (renderToStaticMarkup + pure-helper assertions, like
 * cover-title.test.tsx). A static render doesn't run the preview's
 * overflow measurement (layout effects), so it checks what the printer
 * gets at the starting font size; the auto-shrink math itself is tested
 * through fitFlashcardFontPx.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  backPrompt,
  buildFlashcardSides,
  DeckFlashcardsPaper,
  defaultDeckFlashcardsOptions,
  displayCorrectLetters,
  filterFlashcardFaces,
  fitFlashcardFontPx,
  flashcardDisplay,
  flashcardFontPx,
  flashcardFontPxForCardMm,
  flashcardImagePrintStylesheet,
  flashcardSheetCount,
  matchingRightLetter,
  normalizeFlashcardsPaper,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1,
  splitFillBlankAnswer,
  type DeckFlashcardsOptions,
} from "./deck-flashcards";
import { getPaperDims, PAPER_SIZE_OPTIONS } from "@/lib/print-options";
import { marginMmToPx, normalizePrintMarginMm } from "./course-paper";
import { displayAnswerLetter } from "@/lib/question-display";
import type { Deck, Question, QuestionType } from "@/lib/types";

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

/** One question of every type — the shared fixture for the side tests. */
function allTypesDeck(): Deck {
  return makeDeck([
    makeQuestion({
      id: "q-mc-1",
      type: "multiple-choice",
      question: "What is $2^2 + 1$?",
      answer: "5",
      options: ["3", "4", "5", "6"],
      explanation: "Because $2^2 + 1 = 5$.",
    }),
    makeQuestion({
      id: "q-ms-1",
      type: "multiple-select",
      question: "Which are prime?",
      answer: '["2", "3", "5"]',
      options: ["2", "3", "4", "5"],
      correctOptions: ["2", "3", "5"],
      explanation: "2, 3 and 5 are prime.",
    }),
    makeQuestion({
      id: "q-tf-1",
      type: "true-false",
      question: "The sky is blue.",
      answer: "true",
      explanation: "Rayleigh scattering.",
    }),
    makeQuestion({
      id: "q-fc-1",
      type: "flashcard",
      question: "Capital of France?",
      answer: "Paris",
    }),
    makeQuestion({
      id: "q-fb-1",
      type: "fill-blank",
      question: "The capital of France is ___.",
      answer: "Paris",
    }),
    makeQuestion({
      id: "q-sa-1",
      type: "short-answer",
      question: "Name a planet.",
      answer: "Mars",
    }),
    makeQuestion({
      id: "q-ord-1",
      type: "ordering",
      question: "Order the planets by size, largest first.",
      items: ["Jupiter", "Saturn", "Neptune", "Earth", "Mars"],
    }),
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
    makeQuestion({
      id: "q-wb-1",
      type: "word-bank",
      question: "The ___ is the largest planet and ___ is the red planet.",
      answer: "Jupiter | Mars",
      blanks: ["Jupiter", "Mars"],
      wordBank: ["Venus", "Jupiter", "Mars", "Saturn"],
    }),
  ]);
}

/** The answer body of a back sheet — everything from its first answer paragraph. */
function answerPart(markup: string): string {
  const start = markup.indexOf("text-[1.05em] leading-snug");
  return start === -1 ? "" : markup.slice(start);
}

/** Render one side (front or back) of one question, on its own. */
function renderSide(deck: Deck, questionIndex: number, kind: "front" | "back"): string {
  // Render the whole paper and slice out this card's sheet by its eyebrow —
  // the next sheet's eyebrow (or the end of the markup) bounds the slice.
  const markup = renderToStaticMarkup(
    <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
  );
  const marker = `Card ${questionIndex + 1} of ${deck.questions.length} · ${kind === "front" ? "Front" : "Back"}`;
  const start = markup.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const next = markup.indexOf("Card ", start + marker.length);
  return markup.slice(start, next === -1 ? undefined : next);
}

describe("paper sizes — A7 is the smallest, A3 the largest", () => {
  it("A7 is 280×397 portrait and swaps in landscape", () => {
    expect(getPaperDims("a7", "portrait")).toEqual({ width: 280, height: 397 });
    expect(getPaperDims("a7", "landscape")).toEqual({ width: 397, height: 280 });
  });

  it("A6 and A3 have the exact spec dims", () => {
    expect(getPaperDims("a6", "portrait")).toEqual({ width: 397, height: 559 });
    expect(getPaperDims("a3", "portrait")).toEqual({ width: 1123, height: 1587 });
  });

  it("the size picker offers A7, A6 and A3 — plus Custom", () => {
    const ids = PAPER_SIZE_OPTIONS.map((size) => size.id);
    expect(ids).toContain("a7");
    expect(ids).toContain("a6");
    expect(ids).toContain("a3");
    expect(ids).toContain("custom");
    expect(ids).toHaveLength(9);
  });

  it("normalizeFlashcardsPaper falls back to A6", () => {
    expect(normalizeFlashcardsPaper("a7")).toBe("a7");
    expect(normalizeFlashcardsPaper("a4")).toBe("a4");
    expect(normalizeFlashcardsPaper("nope")).toBe("a6");
    expect(normalizeFlashcardsPaper(undefined)).toBe("a6");
  });

  it("card type scales with the sheet", () => {
    expect(flashcardFontPx("a7", "normal")).toBe(11);
    expect(flashcardFontPx("a6", "normal")).toBe(11.5);
    expect(flashcardFontPx("a4", "normal")).toBe(12.5);
    expect(flashcardFontPx("a6", "large")).toBe(12.5);
    expect(flashcardFontPx("a6", "small")).toBe(10.5);
  });

  it("a chosen point size wins over the paper base and the preset", () => {
    // 12pt is 16px whatever the paper or preset — and an old save with
    // no point size reads exactly as it always did (see above).
    expect(flashcardFontPx("a7", "small", 12)).toBe(16);
    expect(flashcardFontPx("a6", "normal", 12)).toBe(16);
    expect(flashcardFontPx("a4", "large", 9)).toBe(12);
    expect(flashcardFontPx("a6", "normal", undefined)).toBe(11.5);
    expect(flashcardFontPx("a6", "normal", Number.NaN)).toBe(11.5);
  });

  it("derived card type follows the shorter side, on the named-paper ladder", () => {
    // A7-ish (74mm short side) reads at 11px, A6-ish (105) at 11.5px,
    // A5-ish (148) at 12.5px — whichever way round the card sits.
    expect(flashcardFontPxForCardMm(105, 74)).toBe(11);
    expect(flashcardFontPxForCardMm(148.5, 105)).toBe(11.5);
    expect(flashcardFontPxForCardMm(105, 148.5)).toBe(11.5);
    expect(flashcardFontPxForCardMm(210, 148)).toBe(12.5);
    // The band edges: 80mm is still the small band, 120 the middle.
    expect(flashcardFontPxForCardMm(80, 200)).toBe(11);
    expect(flashcardFontPxForCardMm(81, 200)).toBe(11.5);
    expect(flashcardFontPxForCardMm(120, 200)).toBe(11.5);
    expect(flashcardFontPxForCardMm(121, 200)).toBe(12.5);
    // Font scale nudges a point either way; a point size wins outright.
    expect(flashcardFontPxForCardMm(148.5, 105, "large")).toBe(12.5);
    expect(flashcardFontPxForCardMm(148.5, 105, "small")).toBe(10.5);
    expect(flashcardFontPxForCardMm(148.5, 105, "small", 12)).toBe(16);
    expect(flashcardFontPxForCardMm(148.5, 105, "normal", Number.NaN)).toBe(11.5);
  });

  it("the print save key is v2, with v1 kept for migration reads", () => {
    expect(STORAGE_KEY_DECK_FLASHCARDS_PRINT).toBe("knowly.deck-flashcards-print.v2");
    expect(STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1).toBe("knowly.deck-flashcards-print.v1");
    // Derived card sizing is the default mode; multi-card stays off.
    expect(defaultDeckFlashcardsOptions.cardSizeMode).toBe("derived");
    expect(defaultDeckFlashcardsOptions.multiCard).toBe(false);
  });

  it("the injected stylesheet carries the A7 @page size", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, paper: "a7", orientation: "portrait" }}
      />,
    );
    expect(markup).toContain("@page { size: 280px 397px; margin: 0; }");
  });
});

describe("buildFlashcardSides — two sides per question, front first", () => {
  it("yields front then back for every question, in order", () => {
    const deck = allTypesDeck();
    const sides = buildFlashcardSides(deck);
    expect(sides).toHaveLength(18);
    deck.questions.forEach((question, index) => {
      expect(sides[index * 2]).toMatchObject({
        kind: "front",
        questionIndex: index,
        question,
      });
      expect(sides[index * 2 + 1]).toMatchObject({
        kind: "back",
        questionIndex: index,
        question,
      });
    });
  });

  it("an empty deck yields zero sides", () => {
    expect(buildFlashcardSides(makeDeck([]))).toHaveLength(0);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={makeDeck([])} options={defaultDeckFlashcardsOptions} />,
    );
    // The stylesheet is always injected, but there is no sheet element.
    expect(markup).not.toContain('class="print-page');
  });

  it("paused cards are not printed (#8): no sides, and numbering counts printed cards", () => {
    const deck = allTypesDeck();
    const pausedId = deck.questions[1].id;
    const sides = buildFlashcardSides({ ...deck, suspended: [pausedId] });
    expect(sides).toHaveLength(16);
    expect(sides.map((s) => s.question.id)).not.toContain(pausedId);
    // questionIndex re-numbers over the printed cards, so "Card N of M" and
    // the sheet numbers stay contiguous.
    expect(sides.map((s) => s.questionIndex)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7,
    ]);
  });
});

describe("fronts — the question side", () => {
  it("multiple-choice front lists the shuffled options", () => {
    const deck = allTypesDeck();
    const markup = renderSide(deck, 0, "front");
    const display = flashcardDisplay(deck.questions[0]!);
    const options = display.options ?? [];
    expect(options).toHaveLength(4);
    // Rendered in the shuffled order, not the stored order. The option text
    // sits in its own MathText span, so match that — a bare indexOf would
    // hit the same digit inside the KaTeX question.
    const positions = options.map((option) =>
      markup.indexOf(`class="whitespace-pre-line min-w-0">${option}</span>`),
    );
    positions.forEach((position) => expect(position).toBeGreaterThan(-1));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(options).not.toEqual(["3", "4", "5", "6"]);
  });

  it("ordering front is shuffled, not the stored order", () => {
    const deck = allTypesDeck();
    const display = flashcardDisplay(deck.questions[6]!);
    expect(display.items).not.toEqual(deck.questions[6]!.items);
    expect([...(display.items ?? [])].sort()).toEqual([...(deck.questions[6]!.items ?? [])].sort());
    const markup = renderSide(deck, 6, "front");
    expect(markup).toContain("Put these in the correct order.");
  });

  it("matching front shuffles the lefts and the rights, both seeded on the id", () => {
    const deck = allTypesDeck();
    const display = flashcardDisplay(deck.questions[7]!);
    const lefts = (display.pairs ?? []).map((pair) => pair.left);
    expect(lefts).not.toEqual(["France", "Japan", "Italy", "Spain"]);
    expect([...lefts].sort()).toEqual(["France", "Italy", "Japan", "Spain"]);
    const rights = (display.pairs ?? []).map((pair) => pair.right);
    expect(rights).not.toEqual(["Paris", "Tokyo", "Rome", "Madrid"]);
    expect([...rights].sort()).toEqual(["Madrid", "Paris", "Rome", "Tokyo"]);
    // Same seed, same order: a re-print is identical, and the back
    // pairs each left with its right in this same display order.
    expect(flashcardDisplay(deck.questions[7]!).pairs).toEqual(display.pairs);
  });

  it("word-bank front shows the shuffled pool and ruled lines", () => {
    const deck = allTypesDeck();
    const markup = renderSide(deck, 8, "front");
    for (const word of ["Venus", "Jupiter", "Mars", "Saturn"]) {
      expect(markup).toContain(word);
    }
    expect(markup).toContain("Word bank:");
  });
});

describe("backs — the answer side", () => {
  it("multiple-choice back names the correct letter and the answer text", () => {
    const deck = allTypesDeck();
    const side = buildFlashcardSides(deck)[1]!;
    const letter = displayAnswerLetter(side.question, side.display);
    expect(letter).toBe("D");
    const markup = renderSide(deck, 0, "back");
    expect(markup).toContain(`${letter}.`);
    expect(markup).toContain("5");
    expect(markup).toContain("Because");
  });

  it("multiple-select back lists every correct letter", () => {
    const deck = allTypesDeck();
    const side = buildFlashcardSides(deck)[3]!;
    const correct = displayCorrectLetters(side.question, side.display);
    expect(correct.map((entry) => entry.text).sort()).toEqual(["2", "3", "5"]);
    const markup = renderSide(deck, 1, "back");
    for (const entry of correct) {
      expect(entry.letter).toBeDefined();
      expect(markup).toContain(`${entry.letter}.`);
      expect(markup).toContain(entry.text);
    }
  });

  it("true-false back is the correct value", () => {
    const markup = renderSide(allTypesDeck(), 2, "back");
    expect(markup).toContain("True");
    expect(markup).toContain("Rayleigh scattering.");
  });

  it("ordering back is the stored order", () => {
    const deck = allTypesDeck();
    const markup = renderSide(deck, 6, "back");
    const items = deck.questions[6]!.items ?? [];
    const positions = items.map((item) => markup.indexOf(item));
    positions.forEach((position) => expect(position).toBeGreaterThan(-1));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("matching back pairs each left with its shuffled right letter", () => {
    const deck = allTypesDeck();
    const side = buildFlashcardSides(deck)[15]!;
    const markup = renderSide(deck, 7, "back");
    for (const pair of side.question.pairs ?? []) {
      const letter = matchingRightLetter(pair.right, side.display);
      expect(markup).toContain(pair.left);
      expect(markup).toContain(`${letter}.`);
      expect(markup).toContain(pair.right);
    }
  });

  it("word-bank back fills the blanks in order", () => {
    const markup = renderSide(allTypesDeck(), 8, "back");
    // The sheet header still shows the raw question (with its blanks); the
    // answer body below it must have every blank filled, in bold.
    expect(markup).toContain('<strong><span class="whitespace-pre-line">Jupiter</span></strong>');
    expect(markup).toContain('<strong><span class="whitespace-pre-line">Mars</span></strong>');
    expect(answerPart(markup)).not.toContain("___");
    expect(markup).toContain("largest planet");
  });

  it("fill-blank back puts the answer in place of the blank", () => {
    const markup = renderSide(allTypesDeck(), 4, "back");
    expect(markup).toContain('<strong><span class="whitespace-pre-line">Paris</span></strong>');
    expect(answerPart(markup)).not.toContain("___");
    expect(markup).toContain("capital of France is");
  });

  it("flashcard and short-answer backs show the answer", () => {
    expect(renderSide(allTypesDeck(), 3, "back")).toContain("Paris");
    expect(renderSide(allTypesDeck(), 5, "back")).toContain("Mars");
  });

  it("fill-blank back fills every blank when the answer splits per blank (#37)", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-fb-multi",
        type: "fill-blank",
        question: "The ___ is the powerhouse of the ___.",
        answer: "mitochondria | cell",
      }),
    ]);
    const markup = renderSide(deck, 0, "back");
    expect(markup).toContain(
      '<strong><span class="whitespace-pre-line">mitochondria</span></strong>',
    );
    expect(markup).toContain('<strong><span class="whitespace-pre-line">cell</span></strong>');
    expect(answerPart(markup)).not.toContain("___");
  });

  it("fill-blank back shows the whole answer on its own line when it cannot split per blank (#37)", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-fb-unsplit",
        type: "fill-blank",
        question: "The ___ is the powerhouse of the ___.",
        answer: "mitochondria and the cell",
      }),
    ]);
    const markup = renderSide(deck, 0, "back");
    expect(markup).toContain("Answer:");
    expect(markup).toContain("mitochondria and the cell");
    // The prompt stays unfilled rather than stuffing the whole answer
    // into the first blank and leaving the rest blank.
    expect(answerPart(markup)).toContain("___");
  });

  it("true-false back never defaults an invalid answer to False (#37)", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-tf-bad",
        type: "true-false",
        question: "Is this data valid?",
        answer: "maybe",
      }),
    ]);
    const markup = renderSide(deck, 0, "back");
    expect(markup).toContain("maybe");
  });

  it("backs show a short prompt, not the full question (#37)", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-long",
        type: "short-answer",
        question:
          "Explain in detail the single most important factor that determines the rate at which a chemical reaction proceeds under standard conditions. ZEBRA TAIL",
        answer: "Temperature",
      }),
    ]);
    const markup = renderSide(deck, 0, "back");
    expect(markup).toContain("…");
    expect(markup).not.toContain("ZEBRA TAIL");
    // The front still carries the whole question.
    expect(renderSide(deck, 0, "front")).toContain("ZEBRA TAIL");
  });
});

describe("determinism — a re-print is identical", () => {
  it("building the sides twice gives identical front orders", () => {
    const deck = allTypesDeck();
    const first = buildFlashcardSides(deck);
    const second = buildFlashcardSides(deck);
    expect(JSON.stringify(first.map((side) => side.display))).toBe(
      JSON.stringify(second.map((side) => side.display)),
    );
  });

  it("the multiple-choice back letter matches the front order", () => {
    const deck = allTypesDeck();
    const [front, back] = [buildFlashcardSides(deck)[0]!, buildFlashcardSides(deck)[1]!];
    expect(displayAnswerLetter(back.question, back.display)).toBe(
      displayAnswerLetter(front.question, front.display),
    );
  });
});

describe("LaTeX — typeset on both sides", () => {
  it("a $…$ question and explanation render KaTeX, with no literal $ left", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-mc-1",
        type: "multiple-choice",
        question: "What is $2^2 + 1$?",
        answer: "5",
        options: ["3", "4", "5", "6"],
        explanation: "Because $2^2 + 1 = 5$.",
      }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(markup).toContain("katex");
    expect(markup).not.toContain("$");
  });

  it("a long question whose equation straddles the back-prompt cut still shows no literal $ on the back", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-straddle",
        type: "short-answer",
        // The equation opens before the 140-char prompt limit, has spaces
        // past it and closes after it — the old cut sliced it in half and
        // the back showed a literal `$a + b + …` while the front typeset it.
        question: "A ".repeat(60) + "$a + b + c + d + e + f + g = h$ and more words.",
        answer: "done",
      }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(markup).not.toContain("$");
    // The front still carries the whole question, equation typeset.
    expect(markup).toContain("katex");
  });
});

describe("edge cases — degrade, never crash", () => {
  it("a multiple-choice question with no options renders a note, not a blank sheet", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "multiple-choice", question: "Pick one.", answer: "x" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(markup).toContain("No options provided");
    expect(markup).toContain("Pick one.");
  });

  it("an ordering question with no items falls back to the answer", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "ordering", question: "Order these.", answer: "A then B" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(markup).toContain("A then B");
  });

  it("an empty answer renders a dash", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(markup).toContain("—");
  });

  it("a missing answer renders the fallback on true-false and fill-blank backs, never throws", () => {
    // Imported or hand-edited decks can carry a question with no
    // answer field at all; the backs used to call .trim()/.split() on
    // it unguarded and take the whole print down.
    const deck = makeDeck([
      makeQuestion({
        id: "q-tf-none",
        type: "true-false",
        question: "Is this data complete?",
        answer: undefined as unknown as string,
      }),
      makeQuestion({
        id: "q-fb-none",
        type: "fill-blank",
        question: "The capital of France is ___.",
        answer: undefined as unknown as string,
      }),
    ]);
    expect(splitFillBlankAnswer(deck.questions[1]!)).toBeNull();
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    // Both backs show the em-dash fallback instead of a confident
    // wrong answer — and the fill-blank prompt stays unfilled.
    expect(markup).toContain("—");
    expect(markup).toContain("___");
    // The true-false back itself shows the dash, never a defaulted
    // "False" (the front's checkbox is the only False on that card).
    const back = renderSide(deck, 0, "back");
    expect(back).toContain("—");
    expect(back).not.toContain(">False<");
  });

  it("a deck with no bookmarks field still builds the bookmarked subset (empty)", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
    ]);
    const noBookmarks = { ...deck, bookmarks: undefined as unknown as string[] };
    expect(buildFlashcardSides(noBookmarks, "bookmarked")).toEqual([]);
    expect(buildFlashcardSides(noBookmarks, "all")).toHaveLength(2);
  });

  it("no Content clipped banner is rendered in flashcard print", () => {
    // Fred: the content fits, the warning was noise. Auto-shrink still
    // runs; only the banner (and its clipped flag) is gone.
    const source = readFileSync(new URL("./deck-flashcards.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("Content clipped");
    expect(source).toContain("fitFlashcardFontPx(fontSize");
  });

  it("a multiple-select answer stored as a JSON string still resolves its letters", () => {
    const question = makeQuestion({
      id: "q-1",
      type: "multiple-select",
      question: "Pick the primes.",
      answer: '["2", "5"]',
      options: ["2", "3", "4", "5"],
    });
    const display = flashcardDisplay(question);
    const correct = displayCorrectLetters(question, display);
    expect(correct.map((entry) => entry.text).sort()).toEqual(["2", "5"]);
    expect(correct.every((entry) => entry.letter)).toBe(true);
  });
});

describe("margins — settable, smaller means more room", () => {
  it("normalizePrintMarginMm falls back to 6mm and clamps 0–25", () => {
    expect(normalizePrintMarginMm(undefined)).toBe(6);
    expect(normalizePrintMarginMm("wide")).toBe(6);
    expect(normalizePrintMarginMm(Number.NaN)).toBe(6);
    expect(normalizePrintMarginMm(0)).toBe(0);
    expect(normalizePrintMarginMm(-4)).toBe(0);
    expect(normalizePrintMarginMm(30)).toBe(25);
    expect(normalizePrintMarginMm(12.4)).toBe(12);
  });

  it("marginMmToPx grows with the margin — 6mm is 23px, 19mm is 72px", () => {
    expect(marginMmToPx(6)).toBe(23);
    expect(marginMmToPx(19)).toBe(72);
    expect(marginMmToPx(6)).toBeLessThan(marginMmToPx(19));
    expect(marginMmToPx(0)).toBe(0);
  });

  it("the margin reaches the sheet — and the bottom reserves the footer floor", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
    ]);
    const small = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, marginMm: 6 }}
      />,
    );
    const large = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, marginMm: 19 }}
      />,
    );
    // 6mm is 23px of margin, but the face's bottom padding is the footer
    // floor (70px: 25px keep-clear + 20px footer + 25px keep-clear), so
    // card content ends above the footer band instead of painting over it.
    expect(small).toContain("padding:23px 23px 70px");
    // 19mm (72px) already clears the 70px floor, so it is unchanged.
    expect(large).toContain("padding:72px 72px 72px");
    expect(small).not.toContain("padding:72px 72px 72px");
  });

  it("the default options carry the Small margin (6mm)", () => {
    expect(defaultDeckFlashcardsOptions.marginMm).toBe(6);
  });

  it("every face carries the data hook the overflow shrink measures", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    // Front + back: two faces, each measurable by the #36 shrink loop.
    expect(markup.split("data-flashcard-face").length - 1).toBe(2);
  });

  it("single-card sheets reserve the footer floor too, not just the margin", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
      makeQuestion({ id: "q-2", type: "flashcard", question: "Q?", answer: "B" }),
    ]);
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, paper: "a6" }}
      />,
    );
    expect(markup).toContain("padding:23px 23px 70px");
  });
});

describe("font — every theme prints flashcards in the default font", () => {
  it("pins --document-body-font to the default font for neon, chalkboard and classic", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" }),
    ]);
    // Neon ships a SANS body font and chalkboard a HAND one — both must be
    // overridden, and classic (already the default font) must stay pinned.
    for (const theme of ["neon", "chalkboard", "classic"] as const) {
      const markup = renderToStaticMarkup(
        <DeckFlashcardsPaper deck={deck} options={{ ...defaultDeckFlashcardsOptions, theme }} />,
      );
      expect(markup).toContain("--document-body-font:var(--font-sans-family)");
      // Classic headings keep Space Grotesk (Paper & Ink); others pin DM Sans.
      expect(markup).toContain(
        theme === "classic"
          ? "--document-heading-font:var(--font-display-family)"
          : "--document-heading-font:var(--font-sans-family)",
      );
    }
  });
});

describe("overflow — auto-shrink math (#36)", () => {
  it("fitFlashcardFontPx leaves a fitting sheet alone", () => {
    expect(fitFlashcardFontPx(11, 300, 397)).toBe(11);
    expect(fitFlashcardFontPx(11, 397, 397)).toBe(11);
  });

  it("fitFlashcardFontPx scales the font by the overflow ratio, to a half point", () => {
    expect(fitFlashcardFontPx(12, 500, 400)).toBe(9.5);
  });

  it("fitFlashcardFontPx never shrinks below the floor", () => {
    expect(fitFlashcardFontPx(12, 800, 400)).toBe(8);
    expect(fitFlashcardFontPx(11, 2000, 397)).toBe(8);
  });
});

describe("backPrompt — short prompt for the back (#37)", () => {
  it("keeps a short question whole", () => {
    expect(backPrompt("What is 2 + 2?")).toBe("What is 2 + 2?");
  });

  it("truncates a long question at a word boundary with an ellipsis", () => {
    const long = "word ".repeat(50).trim();
    const prompt = backPrompt(long);
    expect(prompt.endsWith("…")).toBe(true);
    // Cut at a word boundary, not mid-word.
    expect(prompt.slice(0, -1).endsWith("word")).toBe(true);
    expect(prompt.length).toBeLessThanOrEqual(141);
  });

  it("never cuts inside a math span — a straddling equation is dropped whole", () => {
    // Equation opens before the 140-char limit, has spaces past it and
    // closes after it: the old word-boundary cut landed inside the span
    // and the back showed a literal `$…` with no KaTeX.
    const straddle = "A ".repeat(60) + "$a + b + c + d + e + f + g = h$ and more words.";
    const prompt = backPrompt(straddle);
    expect(prompt).not.toContain("$");
    expect(prompt.endsWith("…")).toBe(true);
    expect(prompt).toBe(`${"A ".repeat(60).trimEnd()}…`);
  });

  it("keeps an equation that ends before the cut whole, so it still typesets", () => {
    const kept =
      "Consider the equation $x^2 + y^2 = z^2$ and then some more words to push this prompt past the limit so it truncates after the equation closes.";
    const prompt = backPrompt(kept);
    expect(prompt).toContain("$x^2 + y^2 = z^2$");
    expect(prompt.endsWith("…")).toBe(true);
  });

  it("drops a straddling display-math span whole too", () => {
    const straddle = "B ".repeat(60) + "$$\\int_0^1 x^2 dx + y^2 dy$$ and more words after.";
    expect(backPrompt(straddle)).not.toContain("$");
  });

  it("drops a straddling \\(…\\) span whole too", () => {
    const straddle = "C ".repeat(60) + "\\(a + b + c + d + e\\) and more words after.";
    const prompt = backPrompt(straddle);
    expect(prompt).not.toContain("\\(");
    expect(prompt).not.toContain("\\)");
  });
});

describe("splitFillBlankAnswer — one fill per blank (#37)", () => {
  const fb = (question: string, answer: string) =>
    makeQuestion({ id: "x", type: "fill-blank", question, answer });

  it("splits a serialised multi-blank answer one fill per blank", () => {
    expect(splitFillBlankAnswer(fb("The ___ and the ___.", "a | b"))).toEqual(["a", "b"]);
    expect(splitFillBlankAnswer(fb("The ___ is here.", "a"))).toEqual(["a"]);
  });

  it("returns null when the answer cannot split one fill per blank", () => {
    expect(splitFillBlankAnswer(fb("The ___ and the ___.", "a and b"))).toBeNull();
    expect(splitFillBlankAnswer(fb("The ___ and the ___.", "a | b | c"))).toBeNull();
    expect(splitFillBlankAnswer(fb("No blanks here.", "a"))).toBeNull();
  });
});

describe("flashcard subsets and cut guides (#124)", () => {
  // Dates relative to real time, so the static paper render (which uses
  // Date.now()) agrees with the pure-helper assertions (which pass NOW).
  const NOW = Date.now();
  const DAY = 86_400_000;
  function mixedDeck(): Deck {
    const deck = makeDeck([
      makeQuestion({ id: "q-new", type: "flashcard", question: "New card?", answer: "new" }),
      makeQuestion({ id: "q-due", type: "flashcard", question: "Due card?", answer: "due" }),
      makeQuestion({
        id: "q-missed",
        type: "multiple-choice",
        question: "Missed card?",
        answer: "B",
        options: ["A", "B"],
      }),
      makeQuestion({
        id: "q-marked",
        type: "flashcard",
        question: "Marked card?",
        answer: "marked",
      }),
    ]);
    deck.srs = {
      "q-due": {
        reps: 3,
        interval: 2,
        ease: 2.5,
        due: NOW - DAY,
        lapses: 0,
        streak: 3,
        lastReviewed: NOW - DAY,
      },
      "q-missed": {
        reps: 2,
        interval: 0,
        ease: 2.0,
        due: NOW + DAY,
        lapses: 2,
        streak: 0,
        lastReviewed: NOW - DAY,
      },
      "q-marked": {
        reps: 1,
        interval: 1,
        ease: 2.5,
        due: NOW + DAY,
        lapses: 0,
        streak: 1,
        lastReviewed: NOW - DAY,
      },
    };
    deck.bookmarks = ["q-marked"];
    return deck;
  }

  it("buildFlashcardSides filters by subset", () => {
    const deck = mixedDeck();
    const distinct = (sides: ReturnType<typeof buildFlashcardSides>) => [
      ...new Set(sides.map((s) => s.question.id)),
    ];
    // Two sides (front + back) per question.
    expect(buildFlashcardSides(deck, "all", "all", NOW)).toHaveLength(8);
    expect(distinct(buildFlashcardSides(deck, "all", "all", NOW))).toEqual([
      "q-new",
      "q-due",
      "q-missed",
      "q-marked",
    ]);
    // A card with no SRS record is new, and new cards count as due.
    expect(distinct(buildFlashcardSides(deck, "due", "all", NOW))).toEqual(["q-new", "q-due"]);
    expect(distinct(buildFlashcardSides(deck, "missed", "all", NOW))).toEqual(["q-missed"]);
    expect(distinct(buildFlashcardSides(deck, "bookmarked", "all", NOW))).toEqual(["q-marked"]);
  });

  it("buildFlashcardSides filters by type and drops paused cards", () => {
    const deck = mixedDeck();
    deck.suspended = ["q-new"];
    expect([
      ...new Set(
        buildFlashcardSides(deck, "all", "multiple-choice", NOW).map((s) => s.question.id),
      ),
    ]).toEqual(["q-missed"]);
    expect(buildFlashcardSides(deck, "all", "all", NOW).map((s) => s.question.id)).not.toContain(
      "q-new",
    );
  });

  it("filterFlashcardFaces keeps only the requested faces", () => {
    const deck = mixedDeck();
    const sides = buildFlashcardSides(deck, "all", "all", NOW);
    const fronts = filterFlashcardFaces(sides, "front");
    expect(fronts).toHaveLength(4);
    expect(fronts.every((f) => f.kind === "front")).toBe(true);
    expect(filterFlashcardFaces(sides, "back").every((f) => f.kind === "back")).toBe(true);
    expect(filterFlashcardFaces(sides, "both")).toHaveLength(8);
  });

  it("flashcardSheetCount counts cards and sheets for the filter", () => {
    const deck = mixedDeck();
    const all = flashcardSheetCount(deck, { ...defaultDeckFlashcardsOptions, subset: "all" }, NOW);
    // 4 cards x 2 faces, one face per sheet.
    expect(all).toEqual({ cards: 4, sheets: 8 });
    const due = flashcardSheetCount(deck, { ...defaultDeckFlashcardsOptions, subset: "due" }, NOW);
    expect(due).toEqual({ cards: 2, sheets: 4 });
    // An old save that asked for 2 per sheet falls back to 1-up:
    // same cards, one face per sheet.
    const oldTwoUp = flashcardSheetCount(
      deck,
      // The old flag, cast in: it is not part of the options type
      // anymore, which is exactly the point — nothing reads it.
      {
        ...defaultDeckFlashcardsOptions,
        subset: "all",
        cardsPerSheet: 2,
        paper: "a6",
      } as DeckFlashcardsOptions,
      NOW,
    );
    expect(oldTwoUp).toEqual({ cards: 4, sheets: 8 });
  });

  it("DeckFlashcardsPaper renders cut guides and single-card sheets", () => {
    const deck = mixedDeck();
    const cut = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, cutGuides: true, subset: "due" }}
      />,
    );
    expect(cut).toContain("✂");
    expect(cut).toContain("Due card?");
    // New cards count as due, so the new card prints too.
    expect(cut).toContain("New card?");
    expect(cut).not.toContain("Missed card?");
    expect(cut).not.toContain("Marked card?");
    const single = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, paper: "a6" }}
      />,
    );
    expect(single).toContain("Card 1 of 4");
    expect(single).toContain("Card 4 of 4");
    expect(single).toContain("Missed card?");
  });
});

describe("flashcard recall tracker", () => {
  it("scales labels and the recall legend with the card font-size setting", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-type-scale",
        type: "flashcard",
        question: "Capital of France?",
        answer: "Paris",
      }),
    ]);
    const renderWithScale = (fontScale: "small" | "large") =>
      renderToStaticMarkup(
        <DeckFlashcardsPaper
          deck={deck}
          options={{ ...defaultDeckFlashcardsOptions, fontScale }}
        />,
      );
    const small = renderWithScale("small");
    const large = renderWithScale("large");

    expect(small).toContain("font-size:10.5px");
    expect(large).toContain("font-size:12.5px");
    expect(small).toContain("text-[0.87em]");
    expect(small).toContain("text-[0.7em]");
    expect(small).toContain("text-[0.61em]");
    expect(small).not.toContain("text-[9.5px]");
    expect(small).not.toContain("text-[8px]");
    expect(small).not.toContain("text-[7px]");
  });

  it("prints a compact five-column tracker and code legend on fronts only", () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-tracker",
        type: "flashcard",
        question: "Capital of France?",
        answer: "Paris",
      }),
    ]);
    const front = renderSide(deck, 0, "front");
    const back = renderSide(deck, 0, "back");
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    const faceStart = markup.indexOf("data-flashcard-face");
    const faceMarkup = markup.slice(faceStart);

    expect(faceMarkup).toContain('class="relative flex h-full flex-col overflow-hidden"');
    expect(faceMarkup).toMatch(
      /<section class="min-h-0 flex-1">[\s\S]*?<\/section><section aria-label="Five-attempt recall tracker"/,
    );
    expect(front).toContain(
      'class="mt-2 shrink-0 flex flex-wrap items-center gap-2 border-t border-border pt-1"',
    );
    expect(front).toContain('aria-label="Five-attempt recall tracker"');
    expect(front.match(/scope="col"/g)).toHaveLength(5);
    expect(front.match(/aria-label="Attempt \d rating code"/g)).toHaveLength(5);
    expect(front).toContain("Recall codes:");
    expect(front).toContain("A");
    expect(front).toContain("H");
    expect(front).toContain("G");
    expect(front).toContain("E");
    expect(front).toContain("S");
    expect(back).not.toContain("Recall codes:");
  });
});

describe("print-as-image — flattened sheets", () => {
  it("is off by default at 200 DPI", () => {
    expect(defaultDeckFlashcardsOptions.printAsImage).toBe(false);
    expect(defaultDeckFlashcardsOptions.imageDpi).toBe(200);
  });

  it("flashcardImagePrintStylesheet sizes image pages to the sheet and hides only flattened sheets", () => {
    const css = flashcardImagePrintStylesheet({ width: 396, height: 559 }, [0, 2]);
    expect(css).toContain("width: 396px !important;");
    expect(css).toContain("height: 558.5px !important;");
    expect(css).toContain("break-after: page;");
    // Only an image page that ends the flow drops its trailing break;
    // one followed by a fallback HTML sheet must keep it.
    expect(css).toContain(
      ".paper-flow > .flashcard-image-page:last-child { break-after: auto; page-break-after: auto; }",
    );
    expect(css).not.toContain(".flashcard-image-page:last-of-type");
    expect(css).toContain(
      ".flashcard-image-page img { display: block; width: 100%; height: 100%; }",
    );
    expect(css).toContain(
      `.flashcard-image-print .print-page[data-sheet-index="0"] { display: none !important; }`,
    );
    expect(css).toContain(
      `.flashcard-image-print .print-page[data-sheet-index="2"] { display: none !important; }`,
    );
    // Sheet 1 fell back to HTML — its sheet must NOT be hidden.
    expect(css).not.toContain(`data-sheet-index="1"`);
  });

  it("DeckFlashcardsPaper tags sheets and renders image pages only for flattened sheets", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "One?", answer: "Two." }),
    ]);
    const html = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={defaultDeckFlashcardsOptions}
        printImagePages={["data:image/png;base64,AAA", null]}
      />,
    );
    // Both sheets carry their index, front then back.
    expect(html).toContain(`data-sheet-index="0"`);
    expect(html).toContain(`data-sheet-index="1"`);
    // One <img> page (sheet 0 flattened); sheet 1 fell back to HTML.
    expect(html).toContain("flashcard-image-page");
    expect(html).toContain(`src="data:image/png;base64,AAA"`);
    expect(html.match(/flashcard-image-page/g)?.length).toBeGreaterThanOrEqual(1);
    // Only the flattened sheet is hidden in print.
    expect(html).toContain(`data-sheet-index="0"] { display: none !important; }`);
    expect(html).not.toContain(`data-sheet-index="1"] { display: none !important; }`);
    // The HTML sheet for the fallback still renders its content.
    expect(html).toContain("One?");
  });

  it("image and fallback HTML sheets interleave in plan order", () => {
    // Three front sheets; the middle one fell back to HTML. Printed in
    // plan order the fallback sits BETWEEN the two images — emitting
    // every image after the flow would print it first and break
    // duplex pairing.
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "One?", answer: "1" }),
      makeQuestion({ id: "q-2", type: "flashcard", question: "Two?", answer: "2" }),
      makeQuestion({ id: "q-3", type: "flashcard", question: "Three?", answer: "3" }),
    ]);
    const html = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{ ...defaultDeckFlashcardsOptions, sides: "front" }}
        printImagePages={["data:image/png;base64,AAA", null, "data:image/png;base64,CCC"]}
      />,
    );
    const flowAt = html.indexOf('class="paper-flow');
    // Search from the flow: the injected stylesheet above it also
    // names the flattened sheet indexes.
    const sheet0At = html.indexOf('data-sheet-index="0"', flowAt);
    const image0At = html.indexOf("data:image/png;base64,AAA", flowAt);
    const sheet1At = html.indexOf('data-sheet-index="1"', flowAt);
    const sheet2At = html.indexOf('data-sheet-index="2"', flowAt);
    const image2At = html.indexOf("data:image/png;base64,CCC", flowAt);
    // Everything lives in the one ordered flow…
    expect(flowAt).toBeGreaterThan(-1);
    expect(flowAt).toBeLessThan(sheet0At);
    // …each image right after its own sheet's HTML (the preview), and
    // the fallback sheet between the two images.
    expect(sheet0At).toBeLessThan(image0At);
    expect(image0At).toBeLessThan(sheet1At);
    expect(sheet1At).toBeLessThan(sheet2At);
    expect(sheet2At).toBeLessThan(image2At);
    // The fallback sheet's content is there; the flattened sheets are
    // the ones hidden in print.
    expect(html).toContain("Two?");
    expect(html).toContain('data-sheet-index="0"] { display: none !important; }');
    expect(html).toContain('data-sheet-index="2"] { display: none !important; }');
    expect(html).not.toContain('data-sheet-index="1"] { display: none !important; }');
    // Image pages stay invisible on screen.
    expect(html).toContain("print-only hidden flashcard-image-page");
  });

  it("DeckFlashcardsPaper without printImagePages renders no image view at all", () => {
    const deck = makeDeck([
      makeQuestion({ id: "q-1", type: "flashcard", question: "One?", answer: "Two." }),
    ]);
    const html = renderToStaticMarkup(
      <DeckFlashcardsPaper deck={deck} options={defaultDeckFlashcardsOptions} />,
    );
    expect(html).not.toContain("flashcard-image-page");
    expect(html).not.toContain("flashcard-image-print");
  });
});
