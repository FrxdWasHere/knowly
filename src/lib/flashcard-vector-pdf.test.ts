import { describe, expect, it } from "vitest";
import {
  isWinAnsiSafe,
  plainText,
  vectorPdfEligibility,
  vectorSideLines,
  type VectorPdfSheet,
} from "@/lib/flashcard-vector-pdf";
import type { Question } from "@/lib/types";

const q = (over: Partial<Question>): Question => ({
  id: "q1",
  type: "multiple-choice",
  question: "Capital of France?",
  answer: "Paris",
  options: ["Paris", "Rome"],
  difficulty: "easy",
  ...over,
});

const sheet = (question: Question): VectorPdfSheet => ({
  kind: "front",
  cells: [{ kind: "front", questionIndex: 0, question, display: question }],
  gridCols: 1,
  gridRows: 1,
  sheetNumber: 1,
  totalSheets: 1,
  multiCard: false,
});

describe("flashcard vector PDF", () => {
  it("accepts WinAnsi text and refuses symbols that would garble", () => {
    expect(isWinAnsiSafe("Señor — café…")).toBe(true);
    expect(isWinAnsiSafe("x ≥ 5, π, ₱100")).toBe(false);
    expect(vectorPdfEligibility([sheet(q({}))]).ok).toBe(true);
    const blocked = vectorPdfEligibility([sheet(q({ question: "What is $\\frac{1}{2}$?" }))]);
    expect(blocked.ok).toBe(false);
    expect(blocked.blockedCards).toBe(1);
  });

  it("front lines keep the shuffled display order with letters", () => {
    const display = q({ options: ["Rome", "Paris"] });
    const lines = vectorSideLines({
      kind: "front",
      questionIndex: 0,
      question: q({}),
      display,
    });
    expect(lines).toContain("A. Rome");
    expect(lines).toContain("B. Paris");
  });

  it("back lines carry answer and explanation, markdown stripped", () => {
    const lines = vectorSideLines({
      kind: "back",
      questionIndex: 0,
      question: q({ explanation: "**Paris** is the capital." }),
      display: q({}),
    });
    expect(lines[0]).toBe("Answer: Paris");
    expect(lines.join("\n")).toContain("Paris is the capital.");
    expect(plainText("**bold** `code`")).toBe("bold code");
  });

  it("back lines are answer-only at 6+ per page, and eligibility ignores the omitted explanation", () => {
    const side = {
      kind: "back" as const,
      questionIndex: 0,
      question: q({ explanation: "π ≈ 3.14159, ₱100" }),
      display: q({}),
    };
    expect(vectorSideLines(side, { cardsPerPage: 4 }).join("\n")).toContain("3.14159");
    const dense = vectorSideLines(side, { cardsPerPage: 6 });
    expect(dense).toEqual(["Answer: Paris"]);
    const denseSheet: VectorPdfSheet = {
      ...sheet(side.question),
      kind: "back",
      cells: [side],
      multiCard: true,
      layout: {
        cardsPerPage: 8,
        sheetWmm: 297,
        sheetHmm: 210,
        renderedCardWmm: 74.25,
        renderedCardHmm: 105,
        renderedGapMm: 0,
        offsetXmm: 0,
        offsetYmm: 0,
      },
    };
    // The non-WinAnsi explanation never reaches the page at 8-up.
    expect(vectorPdfEligibility([denseSheet]).ok).toBe(true);
    expect(vectorPdfEligibility([sheet(side.question)]).ok).toBe(false);
  });
});
