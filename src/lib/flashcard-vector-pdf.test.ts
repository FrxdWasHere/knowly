import { describe, expect, it } from "vitest";
import {
  exportFlashcardsVectorPdf,
  extractImages,
  isVectorSafe,
  isWinAnsiSafe,
  latexToPlain,
  plainText,
  vectorPdfEligibility,
  vectorSideContent,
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

const sheet = (question: Question, kind: "front" | "back" = "front"): VectorPdfSheet => ({
  kind,
  cells: [{ kind, questionIndex: 0, question, display: question }],
  gridCols: 1,
  gridRows: 1,
  sheetNumber: 1,
  totalSheets: 1,
  multiCard: false,
});

const exportBlob = (sheets: VectorPdfSheet[], extra = {}) =>
  exportFlashcardsVectorPdf({
    deckTitle: "Tést ₱ Deck",
    sheets,
    sheetWmm: 148,
    sheetHmm: 210,
    returnBlob: true,
    ...extra,
  });

describe("flashcard vector PDF edge cases", () => {
  it("classifies WinAnsi, symbol-font, and raster-only text", () => {
    expect(isWinAnsiSafe("Señor — café…")).toBe(true);
    expect(isWinAnsiSafe("x ≥ 5, π")).toBe(false);
    expect(isVectorSafe("x ≥ 5, π, √2, ∑, ✓")).toBe(true);
    expect(isVectorSafe("₱100 中文 😀")).toBe(false);
  });

  it("transliterates LaTeX instead of refusing it", () => {
    expect(latexToPlain("$\\frac{1}{2} + \\sqrt{x} \\leq \\alpha$")).toBe("(1)/(2) + √(x) ≤ α");
    expect(plainText("**bold** `code`")).toBe("bold code");
    expect(vectorPdfEligibility([sheet(q({ question: "What is $\\frac{1}{2}$?" }))]).ok).toBe(true);
  });

  it("plans raster/symbol faces per face, duplicate ids included", () => {
    const plan = vectorPdfEligibility([
      sheet(q({ question: "₱100?" })),
      sheet(q({ question: "π?" })),
      sheet(q({})),
    ]);
    expect(plan).toMatchObject({ ok: true, rasterFaces: 1, symbolFaces: 1, blockedCards: 0 });
    expect(vectorPdfEligibility([]).ok).toBe(false);
  });

  it("front lines keep shuffled display order; payload fields print", () => {
    const display = q({
      options: ["Rome", "Paris"],
      stimulus: "Read this.",
      stimulusTable: { columns: ["A", "B"], rows: [["1", "2"]] },
      stimulusChart: { chartType: "bar", labels: ["x"], values: [3], unit: "kg" },
      assertion: "Sky is blue",
      reason: "Scattering",
      parts: [{ id: "p1", label: "(a)", question: "Why?", answer: "Because" }],
      grid: { rows: ["r1"], columns: ["c1"], correct: ["r1c1"] },
      checklist: [{ step: "Do it", points: 1 }],
      tier2: { question: "Sure?", options: ["Yes"], answer: "Yes" },
    });
    const lines = vectorSideLines({ kind: "front", questionIndex: 0, question: q({}), display });
    const joined = lines.join("\n");
    expect(lines).toContain("A. Rome");
    for (const needle of [
      "Read this.",
      "A | B",
      "1 | 2",
      "bar chart (kg): x = 3",
      "Assertion:",
      "Reason:",
      "(a) Why?",
      "Grid:",
      "[ ] 1. Do it",
      "Sure?",
    ])
      expect(joined).toContain(needle);
    const back = vectorSideLines({
      kind: "back",
      questionIndex: 0,
      question: q({
        explanation: "**Paris** is the capital.",
        rubric: [{ criterion: "Names city", points: 2 }],
        numeric: { value: 42, tolerance: 0.5, unit: "m" },
        blanks: ["Paris"],
      }),
      display: q({}),
    }).join("\n");
    expect(back).toContain("Answer: Paris");
    expect(back).toContain("Names city (2 pts)");
    expect(back).toContain("Numeric answer: 42 m (±0.5)");
    expect(back).toContain("Blanks: Paris");
  });

  it("includes the five-attempt recall tracker on the front", () => {
    const lines = vectorSideLines({
      kind: "front",
      questionIndex: 0,
      question: q({}),
      display: q({}),
    });

    expect(lines).toContain("1 | 2 | 3 | 4 | 5");
    expect(lines).toContain("[  ] | [  ] | [  ] | [  ] | [  ]");
    expect(lines).toContain(
      "Recall codes: A Again (wrong) · H Hard · G Good (right) · E Easy · S Solid (mastered)",
    );
    const back = vectorSideLines({
      kind: "back",
      questionIndex: 0,
      question: q({}),
      display: q({}),
    });
    expect(back.join("\n")).not.toContain("Recall codes:");
  });

  it("uses the brand stripe by default and allows the monochrome variant", async () => {
    const branded = await exportBlob([sheet(q({}))]);
    const monochrome = await exportBlob([sheet(q({}))], { brandStripe: false });

    expect(branded.bytes).toBeGreaterThan(monochrome.bytes);
  });

  it("extracts embeddable images and placeholders the rest", () => {
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";
    const { text, images } = extractImages(`Look ![dot](${png}) and ![web](https://x.test/a.png)`);
    expect(images).toHaveLength(2);
    expect(images[0].dataUrl).toBe(png);
    expect(images[1].dataUrl).toBeNull();
    expect(text).toContain("[Image: web]");
  });

  it("exports a real PDF: unicode raster face, symbol face, image, long face", async () => {
    const rasterizeFace = async () => ({
      dataUrl:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC",
      clipped: false,
    });
    const result = await exportBlob(
      [
        sheet(q({ question: "₱100 中文 😀", answer: "oo" })),
        sheet(q({ id: "q2", question: "π ≥ 3?", answer: "yes" })),
        sheet(q({ id: "q3", question: "word ".repeat(2000), answer: "long" })),
        sheet(q({ id: "q4", question: "", answer: "" })),
      ],
      { rasterizeFace },
    );
    expect(result.pages).toBe(4);
    expect(result.rasterFaces).toBeGreaterThanOrEqual(1);
    expect(result.clippedFaces).toBeGreaterThanOrEqual(1);
    expect(result.notice).toContain("flattened to image");
    const bytes = new Uint8Array(await result.blob!.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(result.bytes).toBeGreaterThan(1000);
  });

  it("rejects empty and invalid geometry loudly; honours cancel", async () => {
    await expect(exportBlob([])).rejects.toThrow(/No sheets/);
    await expect(
      exportFlashcardsVectorPdf({
        deckTitle: "x",
        sheets: [sheet(q({}))],
        sheetWmm: Number.NaN,
        sheetHmm: 210,
        returnBlob: true,
      }),
    ).rejects.toThrow(/Invalid paper/);
    const controller = new AbortController();
    controller.abort();
    await expect(exportBlob([sheet(q({}))], { signal: controller.signal })).rejects.toThrow(
      /cancelled/,
    );
  });

  it("custom paper, landscape, tiny margins, no cut guides, huge deck batches", async () => {
    const sheets = Array.from({ length: 45 }, (_, i) => ({
      ...sheet(q({ id: `q${i}`, question: `Q${i}?` })),
      sheetNumber: i + 1,
      totalSheets: 45,
    }));
    const progress: number[] = [];
    const result = await exportFlashcardsVectorPdf({
      deckTitle: "Huge",
      sheets,
      sheetWmm: 297,
      sheetHmm: 210,
      marginsMm: { top: 0, right: 0, bottom: 0, left: 0 },
      cutGuides: false,
      fontSizePt: 20,
      returnBlob: true,
      onProgress: (done) => progress.push(done),
    });
    expect(result.pages).toBe(45);
    expect(progress).toEqual([20, 40, 45]);
    expect(result.notice).toBe("");
  });

  it("6pt font still draws; currency and environments survive LaTeX", async () => {
    const result = await exportBlob([sheet(q({ question: "Hello six point" }))], {
      fontSizePt: 6,
    });
    expect(result.pages).toBe(1);
    expect(result.notice).toBe("");
    expect(latexToPlain("Costs $5 and $10")).toBe("Costs $5 and $10");
    expect(latexToPlain("$\\left(\\frac{1}{2}\\right)$")).toBe("((1)/(2))");
    expect(latexToPlain("$\\begin{cases}a\\\\b\\end{cases}$")).not.toContain("begin");
  });

  it("payload-field images extract instead of printing raw markdown", () => {
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";
    const { lines, images } = vectorSideContent({
      kind: "front",
      questionIndex: 0,
      question: q({ stimulus: `Look ![dot](${png}) ![web](https://x.test/a.png)` }),
      display: q({ stimulus: `Look ![dot](${png}) ![web](https://x.test/a.png)` }),
    });
    expect(images).toHaveLength(2);
    expect(lines.join("\n")).toContain("[Image: web]");
    expect(lines.join("\n")).not.toContain("![");
  });

  it("blank card content is explicit, control chars stripped", () => {
    expect(
      vectorSideContent({
        kind: "front",
        questionIndex: 0,
        question: q({ question: "", options: [] }),
        display: q({ question: "", options: [] }),
      }).lines,
    ).toEqual([
      "(blank card)",
      "",
      "1 | 2 | 3 | 4 | 5",
      "[  ] | [  ] | [  ] | [  ] | [  ]",
      "Recall codes: A Again (wrong) · H Hard · G Good (right) · E Easy · S Solid (mastered)",
    ]);
    expect(plainText("a\u0000b\u202ec")).toBe("abc");
  });

  it("flattened printer-safe mode: one JPEG per sheet, no fonts", async () => {
    const sheets = [sheet(q({})), sheet(q({ question: "π 中文 😀" }))];
    const result = await exportBlob(sheets, {
      mode: "flattened",
      flattenedDpi: 150,
      rasterizeSheet: async () => ({
        dataUrl:
          "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD7LooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//2Q==",
        clippedFaces: 0,
        placeholderImages: 0,
      }),
    });
    expect(result.mode).toBe("flattened");
    expect(result.pages).toBe(2);
    expect(result.notice).toContain("flattened printer-safe PDF at 150 DPI");
    const text = Buffer.from(await result.blob!.arrayBuffer()).toString("latin1");
    expect(text).not.toContain("/FontFile");
    expect((text.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it("flattened mode cancels and fails loudly without canvas", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      exportBlob([sheet(q({}))], { mode: "flattened", signal: controller.signal }),
    ).rejects.toThrow();
    await expect(exportBlob([sheet(q({}))], { mode: "flattened" })).rejects.toThrow(
      /browser canvas/,
    );
  });

  it("plan names only the symbol fonts actually needed", () => {
    expect(vectorPdfEligibility([sheet(q({ question: "π?" }))]).symbolFontsNeeded).toEqual([
      "KaTeXMath",
    ]);
    expect(vectorPdfEligibility([sheet(q({}))]).symbolFontsNeeded).toEqual([]);
  });

  it("back lines are answer-only at 6+ per page, eligibility ignores omitted explanation", () => {
    const side = {
      kind: "back" as const,
      questionIndex: 0,
      question: q({
        explanation: "Paris is the capital, ₱100.",
        incorrectExplanation: "Rome is in Italy.",
      }),
      display: q({}),
    };
    expect(vectorSideLines(side, { cardsPerPage: 4 }).join("\n")).toContain("Paris is the capital");
    const dense = vectorSideLines(side, { cardsPerPage: 6 });
    expect(dense.join("\n")).toContain("Paris");
    expect(dense.join("\n")).not.toContain("Paris is the capital");
    expect(dense.join("\n")).not.toContain("Rome is in Italy");
    const denseSheet: VectorPdfSheet = {
      kind: "back",
      cells: [side],
      gridCols: 4,
      gridRows: 2,
      sheetNumber: 1,
      totalSheets: 1,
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
    // The peso sign lives only in the omitted explanation, so the
    // face stays pure vector at 8-up.
    expect(vectorPdfEligibility([denseSheet]).rasterFaces).toBe(0);
  });
});
