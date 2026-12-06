/**
 * Deck flashcards DOCX export (item 43): every card becomes a bordered
 * two-cell table — front on the left, back on the right — in the same
 * seeded display order as print, with the math fallback and per-card
 * hardening the other exports have.
 */
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { deckFlashcardsDocxBlob } from "./docx-export";
import type { Deck, Question, QuestionType } from "./types";

function makeQuestion(
  partial: Partial<Question> & { id: string; type: QuestionType; question: string },
): Question {
  return { difficulty: "medium", answer: "", ...partial };
}

function makeDeck(questions: Question[], extra: Partial<Deck> = {}): Deck {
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
    suspended: [],
    ...extra,
  };
}

/** One question of every type — the same shape as the print tests. */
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

async function documentXml(blob: Blob): Promise<string> {
  const zip = await new JSZip().loadAsync(await blob.arrayBuffer());
  const entry = zip.file("word/document.xml");
  expect(entry).not.toBeNull();
  return entry!.async("string");
}

describe("deckFlashcardsDocxBlob", () => {
  it("builds a Word document with one front/back table per card", async () => {
    const blob = await deckFlashcardsDocxBlob(allTypesDeck());
    expect(blob.size).toBeGreaterThan(0);
    const xml = await documentXml(blob);
    // 9 cards → 9 tables, each with a front and a back label.
    expect(xml.match(/<w:tbl>/g)).toHaveLength(9);
    expect(xml.match(/Front · Card/g)).toHaveLength(9);
    expect(xml.match(/Back · Card/g)).toHaveLength(9);
    expect(xml).toContain("Test Deck — Flashcards");
    expect(xml).toContain("9 cards");
  });

  it("puts the question on the front and the answer on the back", async () => {
    const blob = await deckFlashcardsDocxBlob(allTypesDeck());
    const xml = await documentXml(blob);
    // Fronts carry the prompts; backs carry the answers + explanations.
    expect(xml).toContain("Capital of France?");
    expect(xml).toContain("Which are prime?");
    expect(xml).toContain("Rayleigh scattering.");
    expect(xml).toContain("Because ");
    expect(xml).toContain("2, 3 and 5 are prime.");
    // Ordering back is in stored order; matching back pairs lefts to rights.
    expect(xml).toContain("Jupiter");
    expect(xml).toContain("France");
    expect(xml).toContain("Tokyo");
  });

  it("excludes paused cards, like print", async () => {
    const deck = allTypesDeck();
    const blob = await deckFlashcardsDocxBlob(
      makeDeck(deck.questions, { suspended: ["q-fc-1", "q-sa-1"] }),
    );
    const xml = await documentXml(blob);
    expect(xml.match(/<w:tbl>/g)).toHaveLength(7);
    expect(xml).not.toContain("Capital of France?");
    expect(xml).not.toContain("Name a planet.");
    expect(xml).toContain("7 cards");
  });

  it("exports an empty deck without throwing", async () => {
    const blob = await deckFlashcardsDocxBlob(makeDeck([]));
    const xml = await documentXml(blob);
    expect(xml).not.toContain("<w:tbl>");
    expect(xml).toContain("No cards yet");
  });

  it("does not abort the whole export on bad math", async () => {
    const deck = makeDeck([
      makeQuestion({
        id: "q-bad-math",
        type: "flashcard",
        question: "Solve $\\frac{1}{$.",
        answer: "$\\badmacro{x}$",
      }),
      makeQuestion({ id: "q-ok", type: "flashcard", question: "Still here?", answer: "Yes" }),
    ]);
    const blob = await deckFlashcardsDocxBlob(deck);
    const xml = await documentXml(blob);
    expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
    expect(xml).toContain("Still here?");
  });

  it("reports progress through onStatus", async () => {
    const messages: string[] = [];
    await deckFlashcardsDocxBlob(allTypesDeck(), {}, (message) => messages.push(message));
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.some((m) => m.includes("Gathering flashcards"))).toBe(true);
  });
});
