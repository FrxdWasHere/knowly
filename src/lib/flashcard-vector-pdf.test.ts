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
    expect(plainText("**bold** `code`")).toBe("bold code");
  });
});
