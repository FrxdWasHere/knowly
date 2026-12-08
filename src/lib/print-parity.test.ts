/**
 * Feature 135 — print / DOCX parity dashboard.
 *
 * The inventory extraction and the diff are pure; the DOCX leg is
 * exercised end-to-end against a real courseDocxBlob so the check proves
 * the Word file actually carries the units, not just that the diff math
 * works.
 */
import { describe, expect, it } from "vitest";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { courseDocxBlob } from "./docx-export";
import {
  courseUnitInventory,
  diffParityReport,
  docxBlobText,
  normalizeParityLabel,
  stripMarkup,
} from "./print-parity";
import type { Course, Deck, Question } from "./types";

const question = (id: string, text: string): Question => ({
  id,
  type: "flashcard",
  question: text,
  answer: "An answer",
  difficulty: "medium",
  concept: "Cells",
});

const deck = (id: string, title: string): Deck => ({
  id,
  title,
  subject: "Biology",
  description: "",
  tags: [],
  color: "#3b5bdb",
  questions: [],
  createdAt: 0,
  favorite: false,
  masteredIds: [],
  bookmarks: [],
  notes: {},
});

const course = (): Course => ({
  id: "course",
  title: "Cell Biology",
  subject: "Biology",
  color: "#3b5bdb",
  tags: [],
  objectives: ["Explain how cells make energy"],
  sources: [],
  modules: [
    {
      id: "unit",
      title: "Energy in cells",
      objectives: ["Name the organelle that makes ATP"],
      lessons: [
        {
          id: "lesson",
          title: "Mitochondria",
          objectives: [],
          blocks: [
            { id: "b1", type: "markdown", markdown: "The powerhouse. ![Cell diagram](cell.png)" },
            { id: "b2", type: "image", alt: "Mitochondrion cross-section", url: "mito.png" },
          ],
          questions: [question("q1", "Where is ATP made in the cell?")],
          linkedDeckIds: ["deck-1"],
        },
      ],
      linkedDeckIds: [],
      quiz: {
        id: "quiz",
        title: "Energy quiz",
        questions: [question("q2", "What makes ATP?")],
        passingScore: 70,
      },
    },
  ],
  finalExam: {
    id: "exam",
    title: "Cell Biology final",
    questions: [question("q3", "Final question?")],
    passingScore: 70,
  },
  linkedDeckIds: [],
  createdAt: 0,
  updatedAt: 0,
});

describe("courseUnitInventory", () => {
  it("collects objectives, lessons, checkpoints, decks, images and assessments", () => {
    const inventory = courseUnitInventory(course(), [deck("deck-1", "Cell parts deck")]);
    const kinds = inventory.units.map((unit) => unit.kind);
    expect(kinds).toContain("objective");
    expect(kinds).toContain("module");
    expect(kinds).toContain("lesson");
    expect(kinds).toContain("checkpoint");
    expect(kinds).toContain("activity-deck");
    expect(kinds).toContain("image");
    expect(kinds).toContain("assessment");
    const labels = inventory.units.map((unit) => unit.label);
    expect(labels).toContain("Mitochondria");
    expect(labels).toContain("Where is ATP made in the cell?");
    expect(labels).toContain("Cell parts deck");
    expect(labels).toContain("Cell diagram");
    expect(labels).toContain("Mitochondrion cross-section");
    expect(labels).toContain("Cell Biology final");
  });

  it("skips decks it does not know instead of inventing a label", () => {
    const inventory = courseUnitInventory(course(), []);
    expect(inventory.units.some((unit) => unit.kind === "activity-deck")).toBe(false);
  });
});

describe("diffParityReport", () => {
  it("flags a unit present in one output and missing in another", () => {
    const inventory = courseUnitInventory(course(), [deck("deck-1", "Cell parts deck")]);
    const fullText = inventory.units.map((unit) => unit.label).join(" ");
    const report = diffParityReport(inventory, {
      "Course print": fullText,
      DOCX: fullText.replace("Mitochondria", ""),
    });
    expect(report.inSync).toBe(false);
    const docx = report.outputs.find((output) => output.output === "DOCX")!;
    expect(docx.missing.map((unit) => unit.label)).toContain("Mitochondria");
    const print = report.outputs.find((output) => output.output === "Course print")!;
    expect(print.missing).toEqual([]);
  });

  it("is in sync when every output carries every unit", () => {
    const inventory = courseUnitInventory(course(), [deck("deck-1", "Cell parts deck")]);
    const fullText = inventory.units.map((unit) => unit.label).join(" ");
    const report = diffParityReport(inventory, {
      "Course print": fullText,
      DOCX: fullText,
    });
    expect(report.inSync).toBe(true);
  });

  it("matches through markdown and HTML markup", () => {
    const inventory = courseUnitInventory(course(), []);
    const report = diffParityReport(inventory, {
      "Course print": "<h1>**Mitochondria**</h1><p>Where is ATP made in the cell?</p>",
    });
    expect(report.outputs[0].present.map((unit) => unit.label)).toContain("Mitochondria");
  });
});

describe("docxBlobText + real course DOCX", () => {
  it("extracts text that contains the course's units", async () => {
    const blob = await courseDocxBlob(course(), undefined, [], defaultCoursePrintOptions);
    const text = await docxBlobText(blob);
    const inventory = courseUnitInventory(course(), []);
    const report = diffParityReport(inventory, { DOCX: text });
    const present = report.outputs[0].present.map((unit) => unit.label);
    const missing = report.outputs[0].missing.map((unit) => unit.label);
    // The DOCX builder must carry the lesson, the checkpoint question and
    // the final exam title — the exact class of unit print used to drop.
    expect(present).toContain("Mitochondria");
    expect(present).toContain("Where is ATP made in the cell?");
    expect(present).toContain("Cell Biology final");
    expect(present).toContain("Energy quiz");
    // Feature #135, fixed: the course DOCX used to drop the course-level
    // objectives (they only appeared on a plain, unthemed cover, while the
    // default "design" cover is themed). They now ride on the Contents page
    // as "What you'll learn", so they belong in the present list, not the
    // missing one. The one unit still missing here is the
    // "Mitochondrion cross-section" image — images embed as pictures, not
    // text, so text extraction never sees them.
    expect(present).toContain("Explain how cells make energy");
    expect(missing).toEqual(["Mitochondrion cross-section"]);
  }, 60_000);
});

describe("normalizeParityLabel / stripMarkup", () => {
  it("normalises case, whitespace and markdown", () => {
    expect(normalizeParityLabel("  **Mitochondria**  ")).toBe("mitochondria");
    expect(stripMarkup("<p>Hello <b>world</b></p>")).toContain("Hello");
    expect(stripMarkup("<p>Hello <b>world</b></p>")).not.toContain("<");
  });
});
