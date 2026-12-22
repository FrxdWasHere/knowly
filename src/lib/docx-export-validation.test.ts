/**
 * DOCX export validation layer (bug bash 3).
 *
 * These tests unzip the generated .docx packages and validate them as OOXML
 * — XML well-formedness, table grid/row consistency, style references —
 * plus golden tests per question type and block type. They were written
 * against the export audit's findings and confirmed to fail on the unfixed
 * code first (see the coordinator's report for the fail-before list).
 */
import { inflateRawSync } from "node:zlib";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { defaultExamOptions, type ExamOptions } from "@/lib/exam-print";
import { createCheatSheet } from "@/lib/cheat-sheets";
import { defaultDeckFlashcardsOptions } from "@/components/print/deck-flashcards";
import type { Course, CourseBlock, Deck, Module, Question } from "@/lib/types";
import {
  containsRtl,
  DocxImageBudget,
  estimateDocxBytes,
  estimateDocxExport,
  fitImageDimensions,
  footerTextBudget,
  sanitizeDocxFilename,
  seededShuffle,
  truncateWithEllipsis,
  yieldToEventLoop,
} from "./docx-utils";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  cheatSheetDocxBlob,
  courseDocxBlob,
  courseDocxSplitZip,
  deckFlashcardsDocxBlob,
  DocxExportAbortedError,
  DocxExportWarnings,
  estimateCourseDocx,
  estimateExamDocx,
  estimateModuleDocx,
  examDocxBlob,
  moduleDocxBlob,
} from "./docx-export";
import {
  courseUnitInventory,
  diffParityOutput,
  docxBlobText,
  moduleUnitInventory,
} from "./print-parity";

/* ------------------------------------------------------------------ *
 * Zip + XML helpers
 * ------------------------------------------------------------------ */

function listEntries(buffer: ArrayBuffer): string[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names: string[] = [];
  for (let offset = 0; offset + 46 <= bytes.length;) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      offset++;
      continue;
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    names.push(new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength)));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

function readZipBytes(buffer: ArrayBuffer, target: string): Uint8Array {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset + 46 <= bytes.length;) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      offset++;
      continue;
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (name === target) {
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const localOffset = view.getUint32(offset + 42, true);
      const dataOffset =
        localOffset +
        30 +
        view.getUint16(localOffset + 26, true) +
        view.getUint16(localOffset + 28, true);
      const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
      return method === 0 ? compressed : inflateRawSync(compressed);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`DOCX entry not found: ${target}`);
}

function readZipText(buffer: ArrayBuffer, target: string): string {
  return new TextDecoder().decode(readZipBytes(buffer, target));
}

/** Visible text of a Word XML part, with all tags stripped. */
function plainText(xml: string): string {
  return xml.replace(/<[^>]+>/g, "");
}

/**
 * Minimal XML well-formedness check: balanced tags, quoted attributes,
 * no stray `<` in text. The test environment is Node with no DOMParser and
 * no XML parser dependency, so this stack parser is the validator.
 */
function assertWellFormed(xml: string, label: string): void {
  const stripped = xml
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack: string[] = [];
  let match: RegExpExecArray | null;
  let lastEnd = 0;
  while ((match = tagPattern.exec(stripped))) {
    const textBetween = stripped.slice(lastEnd, match.index);
    expect(textBetween, `${label}: stray "<" in text`).not.toContain("<");
    lastEnd = tagPattern.lastIndex;
    const [, closing, name, , selfClosing] = match;
    if (closing) {
      expect(stack.length, `${label}: closing </${name}> with empty stack`).toBeGreaterThan(0);
      expect(stack.pop(), `${label}: mismatched close </${name}>`).toBe(name);
    } else if (!selfClosing) {
      stack.push(name);
    }
  }
  expect(stack, `${label}: unclosed tags ${stack.join(", ")}`).toHaveLength(0);
}

/** For every table in the XML: [grid column count, ...cell counts per row]. */
function tableGrids(xml: string): { grid: number; rows: number[] }[] {
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  return tables.map((table) => {
    const grid = (table.match(/<w:gridCol[\s/>]/g) ?? []).length;
    const rows = (table.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) ?? []).map(
      (row) => (row.match(/<w:tc[\s>]/g) ?? []).length,
    );
    return { grid, rows };
  });
}

function assertPackageValid(buffer: ArrayBuffer, label: string): void {
  const entries = listEntries(buffer);
  expect(entries).toContain("word/document.xml");
  expect(entries).toContain("word/styles.xml");
  for (const entry of entries.filter((e) => e.endsWith(".xml") || e.endsWith(".rels"))) {
    assertWellFormed(readZipText(buffer, entry), `${label}:${entry}`);
  }
  // Every paragraph/character style reference must resolve to a defined style.
  const stylesXml = readZipText(buffer, "word/styles.xml");
  const defined = new Set(
    [...stylesXml.matchAll(/<w:style[^>]*w:styleId="([^"]+)"/g)].map((m) => m[1]),
  );
  const documentXml = readZipText(buffer, "word/document.xml");
  for (const [, style] of documentXml.matchAll(/<w:(?:pStyle|rStyle) w:val="([^"]+)"/g)) {
    expect(defined.has(style), `${label}: style "${style}" referenced but not defined`).toBe(true);
  }
  // Every table's grid must match its rows.
  for (const { grid, rows } of tableGrids(documentXml)) {
    for (const cells of rows) {
      expect(cells, `${label}: row has ${cells} cells but grid has ${grid}`).toBe(grid);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

function q(overrides: Partial<Question> & { id: string }): Question {
  return {
    type: "short-answer",
    question: "Question?",
    answer: "Answer",
    difficulty: "easy",
    ...overrides,
  } satisfies Question;
}

function testModule(overrides: Partial<Module> = {}): Module {
  return {
    id: "module",
    title: "Module",
    subject: "Math",
    color: "#123456",
    emoji: "📘",
    tags: [],
    isSTEM: false,
    needsEquations: false,
    needsGraphs: false,
    objectives: [],
    blocks: [],
    questions: [],
    linkedDeckIds: [],
    estimatedMinutes: 10,
    difficulty: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Module;
}

function testCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Course;
}

const courseOptions = {
  ...defaultCoursePrintOptions,
  includeCover: false,
  includeToc: false,
  includeNotes: false,
  includeAnswerKey: true,
  printStyle: "friendly" as const,
};

const moduleOptions = {
  ...defaultCoursePrintOptions,
  includeTitlePage: false,
  includeNotes: false,
  includeAnswerKey: true,
  printStyle: "friendly" as const,
};

function examOptions(overrides: Partial<ExamOptions> = {}): ExamOptions {
  return {
    ...defaultExamOptions("Exam"),
    showNameLines: false,
    printStyle: "friendly",
    ...overrides,
  };
}

const PNG_1X1 = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("docx-utils export helpers", () => {
  it("seededShuffle is deterministic, preserves elements, and actually shuffles", () => {
    const items = ["a", "b", "c", "d", "e", "f"];
    expect(seededShuffle(items, "seed-1")).toEqual(seededShuffle(items, "seed-1"));
    expect([...seededShuffle(items, "seed-1")].sort()).toEqual([...items].sort());
    expect(seededShuffle(items, "seed-1")).not.toEqual(items);
    expect(seededShuffle(items, "seed-2")).not.toEqual(seededShuffle(items, "seed-1"));
  });

  it("sanitizeDocxFilename replaces illegal characters and caps length", () => {
    expect(sanitizeDocxFilename("Bio 101: Midterm")).toBe("Bio 101- Midterm");
    expect(sanitizeDocxFilename('a/b\\c*d?e"f<g>h|i')).toBe("a-b-c-d-e-f-g-h-i");
    expect(sanitizeDocxFilename("x".repeat(150))).toHaveLength(100);
    expect(sanitizeDocxFilename("   ")).toBe("document");
    expect(sanitizeDocxFilename("///")).toBe("document");
  });

  it("truncateWithEllipsis and footerTextBudget bound the footer", () => {
    expect(truncateWithEllipsis("short", 10)).toBe("short");
    expect(truncateWithEllipsis("abcdefghij", 5)).toBe("abcd…");
    expect(footerTextBudget(10470, 24)).toBeGreaterThan(40);
    expect(footerTextBudget(10470, 24)).toBeLessThan(120);
  });

  it("containsRtl detects Hebrew/Arabic and ignores Latin", () => {
    expect(containsRtl("ما هي العاصمة؟")).toBe(true);
    expect(containsRtl("מה שלומך")).toBe(true);
    expect(containsRtl("What is the capital?")).toBe(false);
  });

  it("fitImageDimensions caps the long side at 1200 px", () => {
    expect(fitImageDimensions(4000, 3000)).toEqual({ width: 1200, height: 900 });
    expect(fitImageDimensions(460, 3000)).toEqual({ width: 184, height: 1200 });
    expect(fitImageDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitImageDimensions(0, 0)).toEqual({ width: 0, height: 0 });
  });

  it("estimateDocxBytes grows with questions, text and images", () => {
    const small = estimateDocxBytes({ questionCount: 1 });
    const big = estimateDocxBytes({
      questionCount: 500,
      imageBytes: 5_000_000,
      textChars: 100_000,
    });
    expect(big).toBeGreaterThan(small);
    expect(big).toBeGreaterThan(5_000_000);
  });
});

describe("H1 — one bad LaTeX snippet must not kill the export", () => {
  const badQuestion = q({
    id: "q-bad-math",
    question: "What is $\\frca{x}$ in lowest terms?",
    answer: "x",
    explanation: "Bad math $\\begin{aligned}x\\end{aligned}$ here.",
  });

  it("exports with the bad equation as plain text instead of throwing", async () => {
    const blob = await moduleDocxBlob(testModule({ questions: [badQuestion] }), [], undefined, {
      ...moduleOptions,
      includeAnswerKey: true,
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(plainText(documentXml)).toContain("\\frca{x}");
    expect(plainText(documentXml)).toContain("What is");
  });

  it("collects the offending question/field into a warnings list", async () => {
    const mod = await import("./docx-export");
    expect(mod.DocxExportWarnings).toBeDefined();
    const warnings = new mod.DocxExportWarnings();
    await moduleDocxBlob(
      testModule({ questions: [badQuestion] }),
      [],
      undefined,
      { ...moduleOptions, includeAnswerKey: true },
      undefined,
      warnings,
    );
    expect(warnings.list.length).toBeGreaterThanOrEqual(1);
    expect(warnings.list.some((w: { source: string }) => w.source.includes("frca"))).toBe(true);
  });

  it("still writes valid math as native equations alongside the fallback", async () => {
    const good = q({ id: "q-good-math", question: "Solve $x^2$.", answer: "$\\frac{1}{2}$" });
    const blob = await moduleDocxBlob(
      testModule({ questions: [badQuestion, good] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).toContain("<m:oMath>");
    expect(documentXml).toContain("<m:sSup>");
  });
});

describe("H2 — ordering/matching/word-bank must not print their answers", () => {
  it("shuffles ordering items but keeps the answer key in stored order", async () => {
    const ordering = q({
      id: "q-order",
      type: "ordering",
      question: "Put the steps in order.",
      answer: "",
      items: ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"],
    });
    const blob = await moduleDocxBlob(
      testModule({ questions: [ordering] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const text = plainText(documentXml);
    const keyAt = text.indexOf("Answer key");
    const body = text.slice(0, keyAt);
    const positions = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"].map((item) =>
      body.indexOf(item),
    );
    expect(positions.every((p) => p >= 0)).toBe(true);
    const inStoredOrder = positions.every((p, i) => i === 0 || p > positions[i - 1]!);
    expect(inStoredOrder).toBe(false);
    const key = text.slice(keyAt);
    const keyPositions = ["1. First", "2. Second", "3. Third"].map((s) => key.indexOf(s));
    expect(keyPositions.every((p) => p >= 0)).toBe(true);
    expect(keyPositions[0]).toBeLessThan(keyPositions[1]!);
    expect(keyPositions[1]).toBeLessThan(keyPositions[2]!);
  });

  it("shuffles matching right-hand options in the exam", async () => {
    const matching = q({
      id: "q-match",
      type: "matching",
      question: "Match each term.",
      answer: "",
      pairs: [
        { left: "Apple", right: "Fruit one" },
        { left: "Carrot", right: "Veg two" },
        { left: "Salmon", right: "Fish three" },
        { left: "Bread", right: "Grain four" },
        { left: "Cheese", right: "Dairy five" },
        { left: "Rice", right: "Grain six" },
      ],
    });
    const blob = await examDocxBlob(
      "Exam",
      [matching],
      examOptions({ includeAnswerKey: false }),
      defaultCoursePrintOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const text = plainText(documentXml);
    const positions = [
      "Fruit one",
      "Veg two",
      "Fish three",
      "Grain four",
      "Dairy five",
      "Grain six",
    ].map((right) => text.indexOf(right));
    expect(positions.every((p) => p >= 0)).toBe(true);
    const inStoredOrder = positions.every((p, i) => i === 0 || p > positions[i - 1]!);
    expect(inStoredOrder).toBe(false);
  });
});

describe("H3 — activity blocks render and their decks are exported", () => {
  it("renders an activity as a Practice callout with the deck title", async () => {
    const deck = {
      id: "deck-1",
      title: "Photosynthesis deck",
      subject: "Biology",
      questions: [q({ id: "dq1", question: "Deck question?", answer: "Deck answer" })],
    };
    const module = testModule({
      blocks: [
        { id: "b1", type: "activity", markdown: "deck-1", title: "Photosynthesis practice" },
      ],
    });
    const blob = await moduleDocxBlob(module, [deck as never], undefined, moduleOptions);
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const text = plainText(documentXml);
    expect(text).toContain("Practice");
    expect(text).toContain("Photosynthesis deck");
    expect(text).toContain("Deck question?");
  });

  it("exports an activity-linked deck even when it is not in linkedDeckIds", async () => {
    const deck = {
      id: "deck-2",
      title: "Activity only deck",
      subject: "Biology",
      questions: [q({ id: "dq2", question: "Activity deck question?", answer: "Yes" })],
    };
    const module = testModule({
      blocks: [{ id: "b1", type: "activity", markdown: "deck-2" }],
      linkedDeckIds: [],
    });
    const blob = await moduleDocxBlob(module, [deck as never], undefined, moduleOptions);
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    expect(text).toContain("Activity deck question?");
  });
});

describe("H4 — no double page breaks", () => {
  it("has no pageBreakBefore in the Heading 1 style", async () => {
    const blob = await moduleDocxBlob(testModule(), [], undefined, moduleOptions);
    const stylesXml = readZipText(await blob.arrayBuffer(), "word/styles.xml");
    expect(stylesXml).not.toContain("pageBreakBefore");
  });

  it("module export without a title page has no explicit page breaks", async () => {
    const blob = await moduleDocxBlob(
      testModule({ questions: [q({ id: "q1" })] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).not.toContain('<w:br w:type="page"/>');
  });

  it("exam export with an answer key has no explicit page break before it", async () => {
    const blob = await examDocxBlob(
      "Exam",
      [q({ id: "q1" })],
      examOptions({ includeAnswerKey: true }),
      defaultCoursePrintOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).not.toContain('<w:br w:type="page"/>');
    expect(plainText(documentXml)).toContain("Answer key");
  });

  it("course export with cover + TOC has exactly the cover and TOC breaks", async () => {
    const course = testCourse({
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "First lesson",
              objectives: [],
              blocks: [],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...courseOptions,
      includeCover: true,
      includeToc: true,
      breaks: "modules",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const breaks = documentXml.match(/<w:br w:type="page"\/>/g) ?? [];
    expect(breaks).toHaveLength(2);
  });

  it("with breaks lessons, the first module still breaks after the TOC", async () => {
    const course = testCourse({
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "First lesson",
              objectives: [],
              blocks: [],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...courseOptions,
      includeCover: true,
      includeToc: true,
      breaks: "lessons",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    // Three breaks: module heading, lesson heading, answer-key heading —
    // the cover break must not suppress the module's own break.
    expect(documentXml.match(/pageBreakBefore/g)).toHaveLength(3);
    // And no explicit page-break paragraph sits right before a heading.
    expect(documentXml).not.toMatch(
      /<w:br w:type="page"\/><\/w:r><\/w:p><w:p><w:pPr><w:pStyle w:val="Heading1"/,
    );
  });
});

describe("H5 — ragged markdown tables are normalized", () => {
  it("pads short rows, merges extra cells, and keeps escaped pipes in one cell", async () => {
    const module = testModule({
      blocks: [
        {
          id: "b1",
          type: "markdown",
          markdown:
            "| A | B | C |\n|---|---|---|\n| 1 | 2 |\n| 1 | 2 | 3 | 4 |\n| 1 | 2 \\| 3 | 3 |",
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    for (const { grid, rows } of tableGrids(documentXml)) {
      expect(rows.length).toBeGreaterThan(0);
      for (const cells of rows) expect(cells).toBe(grid);
    }
    expect(plainText(documentXml)).toContain("2 | 3");
  });
});

describe("M1 — images", () => {
  it("fetches a remote image, downscales it, and embeds it", async () => {
    let canvasWidth = 0;
    let canvasHeight = 0;
    vi.stubGlobal(
      "fetch",
      async () => new Response(PNG_1X1, { headers: { "content-type": "image/png" } }),
    );
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 4000,
      height: 3000,
      close() {},
    }));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        width: number;
        height: number;
        constructor(width: number, height: number) {
          canvasWidth = width;
          canvasHeight = height;
          this.width = width;
          this.height = height;
        }
        getContext() {
          return { drawImage() {} };
        }
        convertToBlob() {
          return Promise.resolve(new Blob([PNG_1X1], { type: "image/png" }));
        }
      },
    );
    const module = testModule({
      blocks: [
        { id: "b1", type: "image", url: "https://example.com/photo.png", caption: "Remote photo" },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    const entries = listEntries(buffer);
    expect(entries.some((e) => e.startsWith("word/media/"))).toBe(true);
    expect(plainText(readZipText(buffer, "word/document.xml"))).not.toContain("[Image");
    expect(canvasWidth).toBe(1200);
    expect(canvasHeight).toBe(900);
  });

  it("rasterizes a WebP data URL to PNG instead of dropping it", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 800, height: 600, close() {} }));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return { drawImage() {} };
        }
        convertToBlob() {
          return Promise.resolve(new Blob([PNG_1X1], { type: "image/png" }));
        }
      },
    );
    const dataUrl = `data:image/webp;base64,${btoa(String.fromCharCode(...PNG_1X1))}`;
    const module = testModule({
      blocks: [{ id: "b1", type: "image", url: dataUrl, caption: "WebP photo" }],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    expect(listEntries(buffer).some((e) => e.startsWith("word/media/"))).toBe(true);
    expect(plainText(readZipText(buffer, "word/document.xml"))).not.toContain("[Image");
  });

  it("falls back to the placeholder when the image cannot be fetched or decoded", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("CORS blocked");
    });
    const module = testModule({
      blocks: [{ id: "b1", type: "image", url: "https://example.com/nope.png" }],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    expect(plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"))).toContain(
      "[Image]",
    );
  });
});

describe("M2 — questions do not split across pages", () => {
  it("keeps the stem with its options", async () => {
    const mc = q({
      id: "q-mc",
      type: "multiple-choice",
      question: "Which one?",
      answer: "B",
      options: ["A", "B", "C"],
    });
    const blob = await moduleDocxBlob(
      testModule({ questions: [mc] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).toContain("<w:keepNext/>");
    expect(documentXml).toContain("<w:keepLines/>");
  });
});

describe("M3 — checkpoints keep their inline position", () => {
  it("renders a checkpoint marker at the block's position", async () => {
    const checkpointQ = q({ id: "q1", question: "Checkpoint question?", answer: "Yes" });
    const course = testCourse({
      modules: [
        {
          id: "m1",
          title: "Module",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "Lesson",
              objectives: [],
              blocks: [{ id: "b1", type: "checkpoint", questionId: "q1" }],
              questions: [checkpointQ],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], courseOptions);
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    expect(text).toContain("Checkpoint");
    expect(text.indexOf("Checkpoint")).toBeLessThan(text.indexOf("Check your understanding"));
  });
});

describe("M4 — links are real hyperlinks", () => {
  it("emits an ExternalHyperlink and does not dump the URL inline", async () => {
    const module = testModule({
      blocks: [
        {
          id: "b1",
          type: "markdown",
          markdown: "Read [the guide](https://example.com/a/very/long/guide/url) for details.",
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    const documentXml = readZipText(buffer, "word/document.xml");
    expect(documentXml).toContain("<w:hyperlink");
    expect(plainText(documentXml)).not.toContain("https://example.com");
    expect(plainText(documentXml)).toContain("the guide");
    const rels = readZipText(buffer, "word/_rels/document.xml.rels");
    expect(rels).toContain("https://example.com/a/very/long/guide/url");
  });
});

describe("M5 — breaks: flow is honoured for modules", () => {
  it("puts no page break before a module when breaks is flow", async () => {
    const course = testCourse({
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: [],
          lessons: [],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...courseOptions,
      includeAnswerKey: false,
      breaks: "flow",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).not.toContain("pageBreakBefore");
    expect(documentXml).not.toContain('<w:br w:type="page"/>');
  });
});

describe("M6 — exam spacing reaches the document", () => {
  it("roomy exams get wider line spacing than compact exams", async () => {
    const lineOf = async (spacing: "compact" | "roomy") => {
      const blob = await examDocxBlob(
        "Exam",
        [q({ id: "q1" })],
        examOptions({ spacing }),
        defaultCoursePrintOptions,
      );
      const stylesXml = readZipText(await blob.arrayBuffer(), "word/styles.xml");
      const match = stylesXml.match(/w:line="(\d+)"/);
      expect(match).not.toBeNull();
      return Number(match![1]);
    };
    expect(await lineOf("roomy")).toBeGreaterThan(await lineOf("compact"));
  });
});

describe("M7 — markdown parser gaps", () => {
  const markdown = [
    "##### Deep heading",
    "###### Deeper still",
    "- one",
    "  - nested one",
    "  - nested two",
    "- two",
    "1. first",
    "1. second",
    "1. third",
    "<p>Raw <b>html</b> text</p>",
    "Escaped \\*star\\* and \\$dollar here",
    "The plasma membrane is here. The plasma membrane is there.",
  ].join("\n");

  it("renders h5/h6, nested lists, renumbered lists, stripped HTML, escapes, and all highlights", async () => {
    const module = testModule({
      blocks: [
        {
          id: "b1",
          type: "markdown",
          markdown,
          highlightedText: ["plasma membrane"],
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    const documentXml = readZipText(buffer, "word/document.xml");
    const text = plainText(documentXml);
    expect(text).not.toContain("#####");
    expect(text).not.toContain("######");
    expect(text).toContain("Deep heading");
    expect(text).toContain("Deeper still");
    expect(documentXml).toContain('<w:ilvl w:val="1"/>');
    expect(text.indexOf("1. first")).toBeLessThan(text.indexOf("2. second"));
    expect(text.indexOf("2. second")).toBeLessThan(text.indexOf("3. third"));
    expect(documentXml).not.toContain("&lt;b&gt;");
    expect(documentXml).not.toContain("&lt;p&gt;");
    expect(text).toContain("Raw html text");
    expect(text).toContain("*star*");
    expect(text).toContain("$dollar");
    expect(text).not.toContain("\\*star");
    const highlights = documentXml.match(/<w:shd[^>]*w:fill="[0-9A-Fa-f]+"/g) ?? [];
    expect(highlights.length).toBeGreaterThanOrEqual(2);
  });
});

describe("M8 — newlines and tabs survive in question text", () => {
  it("turns newlines into breaks and keeps tabs", async () => {
    const multi = q({
      id: "q-multi",
      question: "line one\nline two\tTabbed",
      answer: "x",
    });
    const blob = await moduleDocxBlob(
      testModule({ questions: [multi] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).toContain("<w:br/>");
    expect(documentXml).not.toContain("line one\nline two");
    expect(documentXml).toContain("\t");
  });
});

describe("M10 — fill-blank and word-bank", () => {
  it("gives fill-blank no extra ruled lines but short-answer three", async () => {
    const fillBlank = q({
      id: "q-fill",
      type: "fill-blank",
      question: "The capital is ___.",
      answer: "Paris",
    });
    const short = q({
      id: "q-short",
      type: "short-answer",
      question: "Explain.",
      answer: "Because.",
    });
    const blob = await moduleDocxBlob(
      testModule({ questions: [fillBlank, short] }),
      [],
      undefined,
      moduleOptions,
    );
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    const fillAt = text.indexOf("The capital is");
    const shortAt = text.indexOf("Explain.");
    const between = text.slice(fillAt, shortAt);
    expect(between).not.toContain("____________________");
    const after = text.slice(shortAt);
    expect(after.match(/____________________/g)).toHaveLength(3);
  });

  it("shuffles the word bank but keeps the answer key in blank order", async () => {
    const bank = q({
      id: "q-bank",
      type: "word-bank",
      question: "Fill each blank.",
      answer: "",
      blanks: ["water", "ATP", "NADPH", "oxygen"],
      wordBank: ["water", "ATP", "NADPH", "oxygen", "glucose", "carbon dioxide", "chlorophyll"],
    });
    const blob = await moduleDocxBlob(
      testModule({ questions: [bank] }),
      [],
      undefined,
      moduleOptions,
    );
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    const keyAt = text.indexOf("Answer key");
    const body = text.slice(0, keyAt);
    const words = ["water", "ATP", "NADPH", "oxygen", "glucose", "carbon dioxide", "chlorophyll"];
    const positions = words.map((w) => body.indexOf(w));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions.every((p, i) => i === 0 || p > positions[i - 1]!)).toBe(false);
    const key = text.slice(keyAt);
    expect(key.indexOf("water")).toBeLessThan(key.indexOf("ATP"));
    expect(key.indexOf("ATP")).toBeLessThan(key.indexOf("NADPH"));
  });
});

describe("M11 — table of contents is static and does not list itself", () => {
  it("lists modules and lessons as static text with no live TOC field", async () => {
    const course = testCourse({
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "First lesson",
              objectives: [],
              blocks: [],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...courseOptions,
      includeToc: true,
      includeAnswerKey: false,
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const text = plainText(documentXml);
    expect(text).toContain("Contents");
    expect(text).toContain("First module");
    expect(text).toContain("First lesson");
    expect(documentXml).not.toMatch(/TOC \\o/);
    // The "Contents" title is a styled paragraph, not a Heading 1.
    const contentsPara = (
      documentXml.match(/<w:p[\s>][\s\S]*?Contents[\s\S]*?<\/w:p>/g) ?? []
    ).find((p) => plainText(p).includes("Contents"));
    expect(contentsPara).toBeDefined();
    expect(contentsPara).not.toContain('<w:pStyle w:val="Heading1"/>');
  });
});

describe("M12 — footer truncates long titles", () => {
  it("ellipsizes a very long title in the footer", async () => {
    const longTitle = "Introduction to Advanced Topics in Biology ".repeat(5).trim();
    const blob = await moduleDocxBlob(
      testModule({ title: longTitle }),
      [],
      undefined,
      moduleOptions,
    );
    const buffer = await blob.arrayBuffer();
    const footerXml = readZipText(buffer, "word/footer1.xml");
    const footerText = plainText(footerXml);
    expect(footerText).toContain("…");
    expect(footerText.length).toBeLessThan(longTitle.length);
  });
});

describe("L4 — RTL content", () => {
  it("marks Arabic question paragraphs bidirectional", async () => {
    const arabic = q({ id: "q-ar", question: "ما هي عاصمة فرنسا؟", answer: "Paris" });
    const blob = await moduleDocxBlob(
      testModule({ questions: [arabic] }),
      [],
      undefined,
      moduleOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).toContain("<w:bidi/>");
  });
});

describe("L5 — two-column exams do not split questions", () => {
  it("sets cantSplit on two-column rows", async () => {
    const blob = await examDocxBlob(
      "Exam",
      [q({ id: "q1" }), q({ id: "q2" }), q({ id: "q3" })],
      examOptions({ columns: 2, includeAnswerKey: false }),
      defaultCoursePrintOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).toContain("<w:tbl>");
    expect(documentXml).toContain("<w:cantSplit/>");
  });

  it("falls back to a single column when a question is very long", async () => {
    const longQ = q({ id: "q-long", question: `Long stem. ${"word ".repeat(200)}`, answer: "x" });
    const blob = await examDocxBlob(
      "Exam",
      [longQ, q({ id: "q2" })],
      examOptions({ columns: 2, includeAnswerKey: false }),
      defaultCoursePrintOptions,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(documentXml).not.toContain("<w:tbl>");
  });

  it("pairs similar-length questions, so no row wastes half its width (fix 56)", async () => {
    // Two long stems and two short ones, in mixed order: positional
    // pairing would put a long question next to a short one twice.
    const questions = [
      q({ id: "q-alpha", question: `STEM-ALPHA ${"word ".repeat(135)}`, answer: "x" }),
      q({ id: "q-bravo", question: "STEM-BRAVO short", answer: "x" }),
      q({ id: "q-charlie", question: `STEM-CHARLIE ${"word ".repeat(120)}`, answer: "x" }),
      q({ id: "q-delta", question: "STEM-DELTA short", answer: "x" }),
    ];
    const blob = await examDocxBlob(
      "Exam",
      questions,
      examOptions({ columns: 2, includeAnswerKey: false }),
      defaultCoursePrintOptions,
    );
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    // Longest with longest, shortest with shortest — not positional.
    const alpha = text.indexOf("STEM-ALPHA");
    const bravo = text.indexOf("STEM-BRAVO");
    const charlie = text.indexOf("STEM-CHARLIE");
    const delta = text.indexOf("STEM-DELTA");
    expect(alpha).toBeGreaterThanOrEqual(0);
    expect(charlie).toBeGreaterThanOrEqual(0);
    expect(bravo).toBeGreaterThanOrEqual(0);
    expect(delta).toBeGreaterThanOrEqual(0);
    expect(alpha).toBeLessThan(charlie);
    expect(charlie).toBeLessThan(bravo);
    expect(bravo).toBeLessThan(delta);
  });
});

describe("structural validation — golden packages", () => {
  it("a module with every question type and block type is valid OOXML", async () => {
    const allTypes: Question[] = [
      q({ id: "q-flash", type: "flashcard", question: "Flash?", answer: "Card" }),
      q({
        id: "q-mc",
        type: "multiple-choice",
        question: "Pick one?",
        answer: "B",
        options: ["A", "B", "C"],
      }),
      q({
        id: "q-ms",
        type: "multiple-select",
        question: "Pick all?",
        answer: "A",
        options: ["A", "B"],
        correctOptions: ["A", "B"],
      }),
      q({ id: "q-tf", type: "true-false", question: "True?", answer: "true" }),
      q({ id: "q-fill", type: "fill-blank", question: "The ___ is here.", answer: "cat" }),
      q({ id: "q-short", type: "short-answer", question: "Why?", answer: "Because" }),
      q({
        id: "q-order",
        type: "ordering",
        question: "Order them.",
        answer: "",
        items: ["One", "Two", "Three"],
      }),
      q({
        id: "q-match",
        type: "matching",
        question: "Match them.",
        answer: "",
        pairs: [
          { left: "A", right: "1" },
          { left: "B", right: "2" },
        ],
      }),
      q({
        id: "q-bank",
        type: "word-bank",
        question: "Fill the blanks.",
        answer: "",
        blanks: ["sun"],
        wordBank: ["sun", "moon"],
      }),
    ];
    const module = testModule({
      questions: allTypes,
      blocks: [
        { id: "b-md", type: "markdown", markdown: "## Heading\n\nSome **bold** text." },
        {
          id: "b-table",
          type: "markdown",
          markdown: "| A | B |\n|---|---|\n| 1 | 2 |\n| 3 |",
        },
        { id: "b-call", type: "callout", tone: "tip", title: "Tip", markdown: "Remember this." },
        { id: "b-img", type: "image", url: "https://example.com/missing.png" },
        { id: "b-div", type: "divider" },
        { id: "b-check", type: "checkpoint", questionId: "q-short" },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "golden-module");
    const text = plainText(readZipText(buffer, "word/document.xml"));
    for (const needle of [
      "Flash?",
      "Pick one?",
      "Pick all?",
      "True?",
      "The ___ is here.",
      "Why?",
      "Order them.",
      "Match them.",
      "Fill the blanks.",
    ]) {
      expect(text).toContain(needle);
    }
    expect(text).toContain("Checkpoint");
    expect(text).toContain("[Image]");
  });

  it("a course with cover, TOC, headers and footers is valid OOXML", async () => {
    const course = testCourse({
      title: "Golden course",
      modules: [
        {
          id: "m1",
          title: "Module one",
          objectives: ["Learn things"],
          lessons: [
            {
              id: "l1",
              title: "Lesson one",
              objectives: [],
              blocks: [{ id: "b1", type: "markdown", markdown: "Lesson text." }],
              questions: [q({ id: "q1", question: "Q?", answer: "A" })],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...courseOptions,
      includeCover: true,
      includeToc: true,
      runningHeader: true,
    });
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "golden-course");
    const entries = listEntries(buffer);
    expect(entries).toContain("word/footer1.xml");
    const footerText = plainText(readZipText(buffer, "word/footer1.xml"));
    expect(footerText).toContain("Golden course");
  });

  it("a two-column exam with an answer key is valid OOXML", async () => {
    const blob = await examDocxBlob(
      "Exam",
      [
        q({
          id: "q1",
          type: "multiple-choice",
          question: "One?",
          answer: "A",
          options: ["A", "B"],
        }),
        q({ id: "q2", type: "true-false", question: "Two?", answer: "false" }),
        q({ id: "q3", type: "ordering", question: "Three?", answer: "", items: ["a", "b", "c"] }),
      ],
      examOptions({ columns: 2, includeAnswerKey: true }),
      defaultCoursePrintOptions,
    );
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "golden-exam");
  });
});

/* ------------------------------------------------------------------ *
 * Heavy-document robustness (bug bash 3, follow-up)
 *
 * Fail-first evidence: before these fixes, the probe cases below threw
 * on the unpatched tree — "blocks is not iterable", "Cannot read
 * properties of undefined (reading 'length')", "(q.options ?? []).forEach
 * is not a function", "pairs.forEach is not a function", "Cannot read
 * properties of null (reading 'question'/'type')" — each killing the
 * whole export. The chunked loop had no macrotask yield between lessons,
 * so a `setTimeout(0)` tick could only fire after the entire content
 * build, and there was no cancel path at all.
 * ------------------------------------------------------------------ */

function bigCourse(modules: number, lessonsPerModule: number, questionsPerLesson: number): Course {
  // High-entropy filler: seeded random words, so DEFLATE cannot collapse
  // the document the way repeated lorem ipsum or patterned tokens do. (A
  // first version of this fixture used one repeated paragraph and the
  // 960-question export compressed to 31 KB; patterned tokens like
  // `token0x0x1x0` still compressed 25×. The byte estimate is a
  // pre-compression bound, not the packed size.)
  const rng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const randWords = (seed: number, count: number) => {
    const next = rng(seed);
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from({ length: count }, () =>
      Array.from({ length: 8 }, () => alphabet[Math.floor(next() * 36)]).join(""),
    ).join(" ");
  };
  const uniquePara = (mi: number, li: number, k: number) =>
    `Lesson ${mi + 1}.${li + 1} section ${k} — ${randWords(mi * 10000 + li * 100 + k, 60)}`;
  const uniqueExplanation = (mi: number, li: number, qi: number) =>
    `Explanation ${mi}-${li}-${qi} ${randWords(mi * 10000 + li * 100 + qi + 5000, 30)}`;
  return testCourse({
    title: "Heavy course",
    modules: Array.from({ length: modules }, (_, mi) => ({
      id: `m${mi}`,
      title: `Module ${mi + 1}`,
      objectives: [`Objective ${mi + 1}`],
      lessons: Array.from({ length: lessonsPerModule }, (_, li) => ({
        id: `m${mi}l${li}`,
        title: `Lesson ${li + 1}`,
        objectives: [],
        blocks: [
          {
            id: `b${mi}-${li}-1`,
            type: "markdown",
            markdown: `## Lesson ${li + 1}\n\n${uniquePara(mi, li, 1)}`,
          },
          { id: `b${mi}-${li}-2`, type: "markdown", markdown: uniquePara(mi, li, 2) },
        ],
        questions: Array.from({ length: questionsPerLesson }, (_, qi) =>
          q({
            id: `q-${mi}-${li}-${qi}`,
            type: "multiple-choice",
            question: `Question ${qi + 1} of lesson ${li + 1}?`,
            answer: "B",
            options: ["A", "B", "C", "D"],
            explanation: uniqueExplanation(mi, li, qi),
          }),
        ),
        linkedDeckIds: [],
      })),
      linkedDeckIds: [],
    })),
  });
}

describe("heavy documents — per-question / per-block isolation", () => {
  it("a course full of poisoned input still produces a valid package with placeholders + warnings", async () => {
    const poisoned = testCourse({
      title: "Poisoned course",
      modules: [
        {
          id: "m1",
          title: "Module one",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "Lesson one",
              objectives: [],
              blocks: [
                { id: "b1", type: "markdown", markdown: "Good content." },
                null as unknown as CourseBlock,
              ],
              questions: [
                q({ id: "q1", question: "Good?", answer: "Yes" }),
                null as unknown as Question,
                q({
                  id: "q3",
                  type: "multiple-choice",
                  question: "Options are a string?",
                  answer: "A",
                  options: "not-an-array",
                } as unknown as Partial<Question> & { id: string }),
                q({
                  id: "q4",
                  type: "matching",
                  question: "Pairs are a string?",
                  answer: "",
                  pairs: "xx",
                } as unknown as Partial<Question> & { id: string }),
              ],
              linkedDeckIds: [],
            },
            {
              id: "l2",
              title: "Lesson two",
              objectives: [],
              blocks: undefined,
              questions: undefined,
              linkedDeckIds: [],
            } as unknown as never,
          ],
          linkedDeckIds: [],
        },
        {
          id: "m2",
          title: "Module two",
          objectives: [],
          lessons: undefined,
          linkedDeckIds: [],
        } as unknown as never,
      ],
    });
    const warnings = new DocxExportWarnings();
    const blob = await courseDocxBlob(
      poisoned,
      undefined,
      [],
      { ...courseOptions, includeAnswerKey: true },
      undefined,
      warnings,
    );
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "poisoned-course");
    const text = plainText(readZipText(buffer, "word/document.xml"));
    expect(text).toContain("Good content.");
    expect(text).toContain("Good?");
    expect(text).toContain("[Question 2 could not be rendered]");
    expect(text).toContain("[Answer 2 could not be rendered]");
    expect(text).toContain("[Block 2 could not be rendered]");
    expect(warnings.size).toBeGreaterThanOrEqual(3);
  });

  it("a poisoned exam still produces a valid package with placeholders + warnings", async () => {
    const warnings = new DocxExportWarnings();
    const blob = await examDocxBlob(
      "Exam",
      [
        q({
          id: "q1",
          type: "multiple-choice",
          question: "Good?",
          answer: "A",
          options: ["A", "B"],
        }),
        null as unknown as Question,
        q({
          id: "q3",
          type: "multiple-choice",
          question: "Options are a string?",
          answer: "A",
          options: "not-an-array",
        } as unknown as Partial<Question> & { id: string }),
      ],
      examOptions({ includeAnswerKey: true }),
      defaultCoursePrintOptions,
      undefined,
      undefined,
      warnings,
    );
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "poisoned-exam");
    const text = plainText(readZipText(buffer, "word/document.xml"));
    expect(text).toContain("Good?");
    expect(text).toContain("[Exam question 2 could not be rendered]");
    expect(text).toContain("[Exam answer 2 could not be rendered]");
    expect(warnings.size).toBeGreaterThanOrEqual(2);
  });

  it("a module with undefined blocks/questions still exports", async () => {
    const module = testModule({
      blocks: undefined,
      questions: undefined,
    } as unknown as Partial<Module>);
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "poisoned-module");
  });
});

describe("heavy documents — chunked generation, progress, cancel", () => {
  it("yieldToEventLoop is a real macrotask yield: a pending timer runs first", async () => {
    let ran = false;
    setTimeout(() => {
      ran = true;
    }, 0);
    await yieldToEventLoop();
    expect(ran).toBe(true);
  });

  it("the chunked course build yields mid-export: a timer fires before later modules report", async () => {
    const events: string[] = [];
    setTimeout(() => events.push("tick"), 0);
    const course = bigCourse(8, 1, 1);
    const blob = await courseDocxBlob(
      course,
      undefined,
      [],
      { ...courseOptions, includeAnswerKey: false },
      (message) => events.push(message),
    );
    expect(blob.size).toBeGreaterThan(0);
    const tickAt = events.indexOf("tick");
    expect(tickAt).toBeGreaterThanOrEqual(0);
    const module5At = events.findIndex((m) => m.includes("Module 5/"));
    expect(module5At).toBeGreaterThan(0);
    // The tick must land while modules are still being built, not after
    // the whole content loop finished.
    expect(tickAt).toBeLessThan(module5At);
    // Progress reports real section counts.
    expect(events.some((m) => /Module \d+\/\d+ · Lesson \d+\/\d+ · \d+ questions/.test(m))).toBe(
      true,
    );
  });

  it("the chunked exam build yields every 25 questions with real counts", async () => {
    const messages: string[] = [];
    const questions = Array.from({ length: 60 }, (_, i) =>
      q({ id: `q${i}`, type: "short-answer", question: `Q${i}?`, answer: "A" }),
    );
    await examDocxBlob(
      "Exam",
      questions,
      examOptions({ includeAnswerKey: false }),
      defaultCoursePrintOptions,
      undefined,
      (message) => messages.push(message),
    );
    expect(messages).toContain("Formatting questions: 25 of 60");
    expect(messages).toContain("Formatting questions: 50 of 60");
  });

  it("an already-aborted signal rejects immediately with DocxExportAbortedError", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      courseDocxBlob(bigCourse(2, 1, 1), undefined, [], courseOptions, undefined, undefined, {
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(DocxExportAbortedError);
    await expect(
      examDocxBlob(
        "Exam",
        [q({ id: "q1" })],
        examOptions(),
        defaultCoursePrintOptions,
        undefined,
        undefined,
        undefined,
        {
          signal: controller.signal,
        },
      ),
    ).rejects.toBeInstanceOf(DocxExportAbortedError);
  });

  it("aborting mid-export rejects with DocxExportAbortedError instead of finishing", async () => {
    const controller = new AbortController();
    await expect(
      courseDocxBlob(
        bigCourse(8, 2, 2),
        undefined,
        [],
        { ...courseOptions, includeAnswerKey: false },
        (message) => {
          if (message.includes("Module 3/")) controller.abort();
        },
        undefined,
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(DocxExportAbortedError);
  });
});

describe("heavy documents — images and preflight", () => {
  it("DocxImageBudget spends and refuses in order", () => {
    const budget = new DocxImageBudget(1000);
    expect(budget.tryReserve(600)).toBe(true);
    expect(budget.used).toBe(600);
    expect(budget.remaining).toBe(400);
    expect(budget.tryReserve(401)).toBe(false);
    expect(budget.tryReserve(400)).toBe(true);
    expect(budget.tryReserve(1)).toBe(false);
  });

  it("estimateDocxExport flags split-recommended only for huge exports", () => {
    expect(estimateDocxExport({ questionCount: 10 }).splitRecommended).toBe(false);
    expect(estimateDocxExport({ questionCount: 20_000 }).splitRecommended).toBe(true);
    expect(estimateDocxExport({ questionCount: 20_000 }).bytes).toBeGreaterThan(25_000_000);
  });

  it("estimateCourseDocx / estimateModuleDocx / estimateExamDocx count real content", () => {
    const course = bigCourse(2, 2, 3);
    const estimate = estimateCourseDocx(course);
    expect(estimate.questionCount).toBe(12);
    expect(estimate.blockCount).toBe(8);
    expect(estimate.bytes).toBeGreaterThan(0);
    expect(estimate.splitRecommended).toBe(false);
    expect(estimateModuleDocx(testModule({ questions: [q({ id: "q1" })] })).questionCount).toBe(1);
    expect(estimateExamDocx([q({ id: "q1" }), q({ id: "q2" })]).questionCount).toBe(2);
  });

  it("an image over the decode limit becomes a placeholder + warning, never a failed export", async () => {
    const warnings = new DocxExportWarnings();
    const module = testModule({
      blocks: [
        {
          id: "b-huge",
          type: "image",
          caption: "Monster photo",
          // ~33 MB of image bytes — over the 32 MB decode limit.
          url: `data:image/png;base64,${"A".repeat(44_000_000)}`,
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, moduleOptions, undefined, warnings);
    const buffer = await blob.arrayBuffer();
    assertPackageValid(buffer, "oversize-image-module");
    const text = plainText(readZipText(buffer, "word/document.xml"));
    expect(text).toContain("[Image: Monster photo]");
    expect(warnings.size).toBe(1);
    expect(warnings.list[0]?.source).toContain("too large to process");
  });
});

describe("heavy documents — split export", () => {
  it("courseDocxSplitZip produces a zip of one valid .docx per module", async () => {
    const course = bigCourse(3, 1, 2);
    const warnings = new DocxExportWarnings();
    const blob = await courseDocxSplitZip(
      course,
      undefined,
      [],
      { ...courseOptions, includeAnswerKey: true },
      undefined,
      warnings,
    );
    const buffer = await blob.arrayBuffer();
    const entries = listEntries(buffer);
    expect(entries).toHaveLength(3);
    expect(entries).toEqual(["01 - Module 1.docx", "02 - Module 2.docx", "03 - Module 3.docx"]);
    // Every part is itself a valid .docx package. (Copy each entry into a
    // fresh ArrayBuffer first: the raw slice may share a pooled buffer.)
    for (const entry of entries) {
      const part = readZipBytes(buffer, entry);
      const partBuffer = part.buffer.slice(
        part.byteOffset,
        part.byteOffset + part.byteLength,
      ) as ArrayBuffer;
      assertPackageValid(partBuffer, `split-part:${entry}`);
      expect(plainText(readZipText(partBuffer, "word/document.xml"))).toContain(
        "Question 1 of lesson 1?",
      );
    }
  });

  it("splitting a single-module course rejects with a useful message", async () => {
    await expect(
      courseDocxSplitZip(bigCourse(1, 1, 1), undefined, [], courseOptions),
    ).rejects.toThrow("at least two modules");
  });

  it("an aborted split export rejects with DocxExportAbortedError", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      courseDocxSplitZip(bigCourse(3, 1, 1), undefined, [], courseOptions, undefined, undefined, {
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(DocxExportAbortedError);
  });
});

describe("heavy documents — large document round-trip", () => {
  it("a 30-module, 300-lesson, 4500-question course generates and validates", async () => {
    const course = bigCourse(30, 10, 15);
    const estimate = estimateCourseDocx(course);
    expect(estimate.questionCount).toBe(4500);
    expect(estimate.blockCount).toBe(600);
    const messages: string[] = [];
    const warnings = new DocxExportWarnings();
    const blob = await courseDocxBlob(
      course,
      undefined,
      [],
      { ...courseOptions, includeAnswerKey: true },
      (message) => messages.push(message),
      warnings,
    );
    const buffer = await blob.arrayBuffer();
    // Headline limit, reported to the coordinator: the largest document
    // generated and validated in this suite.
    console.log(
      `HEAVY-DOC: ${course.modules.length} modules, 300 lessons, 4500 questions, ` +
        `600 blocks, answer key on — ${(buffer.byteLength / 1_000_000).toFixed(2)} MB, ` +
        `estimate was ${(estimate.bytes / 1_000_000).toFixed(2)} MB, warnings ${warnings.size}`,
    );
    expect(buffer.byteLength).toBeGreaterThan(1_000_000);
    expect(warnings.size).toBe(0);
    assertPackageValid(buffer, "heavy-course");
    const text = plainText(readZipText(buffer, "word/document.xml"));
    expect(text).toContain("Question 15 of lesson 10?");
    expect(text).toContain("Module 30");
    expect(messages.some((m) => m.includes("Module 30/30"))).toBe(true);
  }, 120_000);
});

/* ------------------------------------------------------------------ *
 * Item 7 — every DOCX export uses Calibri, whatever font the paper
 * preview used. Word files carry no embedded fonts, so a saved
 * typeface (serif, handwritten…) or a theme's body/heading font
 * (manuscript → Georgia, chalkboard → Comic Sans) must never reach the
 * .docx. The manuscript theme is the sharpest probe: its body and
 * heading fonts are both Georgia.
 * ------------------------------------------------------------------ */

/** Fonts that must never appear in a generated .docx, body or headings. */
const FORBIDDEN_DOCX_FONTS = [
  "Georgia",
  "Times New Roman",
  "Comic Sans MS",
  "Courier New",
  "Trebuchet MS",
  "Arial",
  "var(--font-sans-family)",
];

function assertCalibriOnly(stylesXml: string, documentXml: string, label: string) {
  expect(stylesXml, `${label}: default font`).toContain('w:ascii="Calibri"');
  for (const font of FORBIDDEN_DOCX_FONTS) {
    expect(stylesXml, `${label}: styles.xml must not name ${font}`).not.toContain(font);
    expect(documentXml, `${label}: document.xml must not name ${font}`).not.toContain(font);
  }
}

describe("DOCX export uses Calibri throughout", () => {
  it("module export with the manuscript theme and a theme typeface is Calibri-only", async () => {
    const blob = await moduleDocxBlob(
      testModule({
        blocks: [{ id: "b1", type: "callout", title: "Key idea", markdown: "Body text." }],
      }),
      [],
      undefined,
      { ...moduleOptions, theme: "manuscript" },
    );
    const buffer = await blob.arrayBuffer();
    assertCalibriOnly(
      readZipText(buffer, "word/styles.xml"),
      readZipText(buffer, "word/document.xml"),
      "module/manuscript",
    );
  });

  it("exam export with a handwritten font choice is Calibri-only", async () => {
    const blob = await examDocxBlob(
      "Exam",
      [q({ id: "q1" })],
      examOptions({ fontFamily: "handwritten" }),
      defaultCoursePrintOptions,
    );
    const buffer = await blob.arrayBuffer();
    assertCalibriOnly(
      readZipText(buffer, "word/styles.xml"),
      readZipText(buffer, "word/document.xml"),
      "exam/handwritten",
    );
  });

  it("cheat-sheet export with the manuscript theme is Calibri-only", async () => {
    const sheet = createCheatSheet("Cell membranes", "Biology", "#6d8cff");
    sheet.sections = [
      {
        id: "s1",
        title: "Fluid mosaic model",
        points: [{ id: "p1", text: "The membrane is a **phospholipid bilayer**." }],
      },
    ];
    const blob = await cheatSheetDocxBlob(sheet, {
      paper: defaultCoursePrintOptions.paper,
      orientation: defaultCoursePrintOptions.orientation,
      fontScale: defaultCoursePrintOptions.fontScale,
      typeface: defaultCoursePrintOptions.typeface,
      spacing: defaultCoursePrintOptions.spacing,
      footerStyle: defaultCoursePrintOptions.footerStyle,
      theme: "manuscript",
      palette: "theme",
      printStyle: "design",
    });
    const buffer = await blob.arrayBuffer();
    assertCalibriOnly(
      readZipText(buffer, "word/styles.xml"),
      readZipText(buffer, "word/document.xml"),
      "cheat-sheet/manuscript",
    );
  });

  it("flashcards export with the manuscript theme is Calibri-only", async () => {
    const deck = {
      id: "deck-test",
      title: "Test Deck",
      subject: "Test",
      color: "#3b5bdb",
      tags: [],
      createdAt: 0,
      favorite: false,
      questions: [
        {
          id: "q1",
          type: "flashcard",
          question: "Front?",
          answer: "Back",
          difficulty: "easy",
        } as Question,
      ],
      masteredIds: [],
      bookmarks: [],
      notes: {},
      suspended: [],
    } satisfies Deck;
    const blob = await deckFlashcardsDocxBlob(deck, {
      ...defaultDeckFlashcardsOptions,
      theme: "manuscript",
    });
    const buffer = await blob.arrayBuffer();
    assertCalibriOnly(
      readZipText(buffer, "word/styles.xml"),
      readZipText(buffer, "word/document.xml"),
      "flashcards/manuscript",
    );
  });
});

/* ------------------------------------------------------------------ *
 * Item 8 — block titles in the module DOCX are label-sized, not 22pt.
 * The callout/example title and the activity "Practice · …" line used
 * to be a flat 22pt — bigger than the H1 (18pt at the normal text
 * size) and nearly three times the print preview's 0.74em small-caps
 * label. Now the callout title is a small bold label (0.8× body) and
 * the activity line is body-sized and bold.
 * ------------------------------------------------------------------ */

describe("block titles in the module DOCX are label-sized", () => {
  /** The <w:r>…</w:r> run holding a given text run. */
  function runForText(xml: string, text: string): string {
    const chunks = xml.split("<w:r>");
    const chunk = chunks.find((c) => c.includes(`>${text}</w:t>`));
    expect(chunk, `no run found for "${text}"`).toBeDefined();
    return `<w:r>${chunk!.split("</w:r>")[0]}</w:r>`;
  }

  it("callout title is a small caps label and the activity line is body-sized", async () => {
    const deck = {
      id: "deck-1",
      title: "Photosynthesis deck",
      subject: "Biology",
      questions: [q({ id: "dq1", question: "Deck question?", answer: "Deck answer" })],
    };
    const module = testModule({
      blocks: [
        {
          id: "b1",
          type: "callout",
          title: "Key idea",
          markdown: "The mitochondria is the powerhouse.",
        },
        { id: "b2", type: "activity", markdown: "deck-1", title: "Photosynthesis practice" },
      ],
    });
    const blob = await moduleDocxBlob(module, [deck as never], undefined, moduleOptions);
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");

    // The old flat 22pt (44 half-points) is gone entirely.
    expect(documentXml).not.toContain('w:val="44"');
    // Callout title: 0.8 × the 20 half-point body = 16, small caps.
    const calloutRun = runForText(documentXml, "Key idea");
    expect(calloutRun).toContain('w:val="16"');
    expect(calloutRun).toContain("<w:caps/>");
    // Activity line: body-sized (20 half-points) and bold.
    const activityRun = runForText(documentXml, "Practice · Photosynthesis practice");
    expect(activityRun).toContain('w:val="20"');
    expect(activityRun).toContain("<w:b/>");
  });
});

/* ------------------------------------------------------------------ *
 * DOCX audit — typography scale.
 *
 * The reported bug: a question number was hard-coded 24pt (48
 * half-points) in the same paragraph as a 10pt stem. The fix is one
 * shared scale (`docxTypeScale` in docx-paper-design.ts) keyed off the
 * body size: the number is body-sized (bold + accent is the emphasis),
 * small labels are 0.8×, captions 0.9×, headings 1.0–1.8×, and only the
 * cover keeps display sizes — all of them moving with the font-size
 * option instead of being flat point sizes.
 * ------------------------------------------------------------------ */

/** Size (half-points) of the run holding `text`, or undefined when the run inherits the document default. */
function runSizeForText(xml: string, text: string): number | undefined {
  const chunks = xml.split("<w:r>");
  const chunk = chunks.find((c) => c.includes(`>${text}</w:t>`));
  expect(chunk, `no run found for "${text}"`).toBeDefined();
  const run = `<w:r>${chunk!.split("</w:r>")[0]}</w:r>`;
  const size = /<w:sz w:val="(\d+)"\/>/.exec(run);
  return size ? Number(size[1]) : undefined;
}

describe("DOCX typography scale — question numbers share the stem size", () => {
  const stem = "What is the powerhouse organelle?";
  const stemQuestion = q({
    id: "q-typo",
    type: "multiple-choice",
    question: stem,
    answer: "Mitochondrion",
    options: ["Nucleus", "Mitochondrion", "Ribosome"],
  });

  it("course/module question number is body-sized at the normal scale", async () => {
    const blob = await moduleDocxBlob(testModule({ questions: [stemQuestion] }), [], undefined, {
      ...moduleOptions,
      includeAnswerKey: false,
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    // The old flat 24pt (48 half-points) is gone entirely from a
    // coverless export — no run may carry it any more.
    expect(documentXml).not.toContain('w:val="48"');
    // Number run: explicit and equal to the body size (20 half-points).
    expect(runSizeForText(documentXml, "1. ")).toBe(20);
    // Stem run: inherits the document default, which is the same 20.
    const stemSize = runSizeForText(documentXml, stem);
    expect(stemSize === undefined || stemSize === 20).toBe(true);
  });

  it("question number scales with the font-size option (large = 22)", async () => {
    const blob = await moduleDocxBlob(testModule({ questions: [stemQuestion] }), [], undefined, {
      ...moduleOptions,
      includeAnswerKey: false,
      fontScale: "large",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(runSizeForText(documentXml, "1. ")).toBe(22);
    // The meta line next to the stem is the small size (0.8 × 22 = 18).
    expect(documentXml).toContain('w:val="18"');
    expect(documentXml).not.toContain('w:val="48"');
  });

  it("exam question number is body-sized too, at both scales", async () => {
    const normal = await examDocxBlob(
      "Exam",
      [stemQuestion],
      examOptions({ includeAnswerKey: false }),
      defaultCoursePrintOptions,
    );
    const normalXml = readZipText(await normal.arrayBuffer(), "word/document.xml");
    expect(runSizeForText(normalXml, "1. ")).toBe(20);
    expect(normalXml).not.toContain('w:val="48"');

    const large = await examDocxBlob(
      "Exam",
      [stemQuestion],
      examOptions({ includeAnswerKey: false, fontSize: "large" }),
      defaultCoursePrintOptions,
    );
    const largeXml = readZipText(await large.arrayBuffer(), "word/document.xml");
    expect(runSizeForText(largeXml, "1. ")).toBe(22);
  });

  it("cover display sizes come from the scale (title 128, subject 44)", async () => {
    const course = testCourse({
      title: "Biology Study Pack",
      subject: "Biology",
      description: "A pack about cells.",
      tags: ["cells"],
      objectives: ["Name the organelles"],
      modules: [],
    });
    const blob = await courseDocxBlob(course, undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "book",
      includeCover: true,
      includeToc: false,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(runSizeForText(documentXml, "Biology Study Pack")).toBe(128);
    expect(runSizeForText(documentXml, "Biology")).toBe(44);
    expect(runSizeForText(documentXml, "Knowly study pack")).toBe(36);
  });

  it("code blocks are body-sized and scale with the font-size option", async () => {
    const module = testModule({
      blocks: [
        {
          id: "b-code",
          type: "markdown",
          markdown: "```\nconst answer = 42;\n```",
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, {
      ...moduleOptions,
      includeAnswerKey: false,
      fontScale: "large",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(runSizeForText(documentXml, "const answer = 42;")).toBe(22);
  });
});

describe("M7 — nested ordered lists keep their own counter per level", () => {
  it("a sub-list restarts at 1 instead of continuing the parent count", async () => {
    const module = testModule({
      blocks: [
        {
          id: "b-nested",
          type: "markdown",
          markdown: ["1. First step", "  1. Sub one", "  2. Sub two", "2. Second step"].join("\n"),
        },
      ],
    });
    const blob = await moduleDocxBlob(module, [], undefined, {
      ...moduleOptions,
      includeAnswerKey: false,
    });
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    const first = text.indexOf("1. First step");
    const subOne = text.indexOf("1. Sub one");
    const subTwo = text.indexOf("2. Sub two");
    const second = text.indexOf("2. Second step");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(subOne).toBeGreaterThan(first);
    expect(subTwo).toBeGreaterThan(subOne);
    expect(second).toBeGreaterThan(subTwo);
  });
});

describe("feature #135 — course objectives reach the DOCX under the default book cover", () => {
  const objectivesCourse = (overrides: Partial<Course> = {}) =>
    testCourse({
      title: "Course",
      objectives: Array.from({ length: 8 }, (_, i) => `Objective ${i + 1}`),
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: [],
          lessons: [
            {
              id: "l1",
              title: "Alpha lesson",
              objectives: [],
              blocks: [],
              questions: [],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
      ...overrides,
    });

  it("book cover + contents page lists every objective, like print", async () => {
    const blob = await courseDocxBlob(objectivesCourse(), undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "book",
      includeCover: true,
      includeToc: true,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    // The docx library escapes the apostrophe as &apos; in document.xml;
    // plainText only strips tags, so decode it before matching.
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml")).replace(
      /&apos;/g,
      "'",
    );
    expect(text).toContain("What you'll learn");
    for (let i = 1; i <= 8; i++) expect(text).toContain(`Objective ${i}`);
  });

  it("no cover and no contents page still lists every objective", async () => {
    const blob = await courseDocxBlob(objectivesCourse(), undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "book",
      includeCover: false,
      includeToc: false,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml")).replace(
      /&apos;/g,
      "'",
    );
    expect(text).toContain("What you'll learn");
    expect(text).toContain("Objective 8");
  });
});

describe("print parity — the DOCX contains every unit the print view shows", () => {
  const deck = {
    id: "deck-1",
    title: "Practice deck alpha",
    subject: "Biology",
    questions: [q({ id: "dq1", question: "Deck question?", answer: "Deck answer" })],
  } as Deck;

  function parityCourse(): Course {
    return testCourse({
      title: "Parity course",
      objectives: ["Course goal alpha", "Course goal beta"],
      modules: [
        {
          id: "m1",
          title: "First module",
          objectives: ["Module goal"],
          lessons: [
            {
              id: "l1",
              title: "Alpha lesson",
              objectives: ["Lesson goal"],
              blocks: [
                { id: "b-check", type: "checkpoint", questionId: "lq1" },
                { id: "b-act", type: "activity", markdown: "deck-1", title: "Practice time" },
                { id: "b-img", type: "image", caption: "Cell diagram" },
                { id: "b-md", type: "markdown", markdown: "Read the **key idea** first." },
              ],
              questions: [q({ id: "lq1", question: "Checkpoint question text?", answer: "Yes" })],
              linkedDeckIds: [],
            },
          ],
          quiz: {
            id: "quiz-1",
            title: "Module quiz",
            questions: [q({ id: "mq1", question: "Quiz question?", answer: "Quiz answer" })],
            passingScore: 70,
          },
          linkedDeckIds: ["deck-1"],
        },
      ],
      finalExam: {
        id: "final-1",
        title: "Final exam",
        questions: [q({ id: "fq1", question: "Final question?", answer: "Final answer" })],
        passingScore: 70,
      },
      linkedDeckIds: [],
    });
  }

  function parityModule(): Module {
    return testModule({
      title: "Parity module",
      objectives: ["Module goal"],
      blocks: [
        { id: "b-check", type: "checkpoint", questionId: "mq1" },
        { id: "b-act", type: "activity", markdown: "deck-1", title: "Practice time" },
        { id: "b-img", type: "image", caption: "Cell diagram" },
      ],
      questions: [q({ id: "mq1", question: "Module question text?", answer: "Module answer" })],
      linkedDeckIds: ["deck-1"],
    });
  }

  it("course DOCX drops nothing from the print inventory, in order", async () => {
    const course = parityCourse();
    const blob = await courseDocxBlob(course, undefined, [deck], {
      ...defaultCoursePrintOptions,
      includeCover: true,
      includeToc: true,
      includeAnswerKey: true,
      printStyle: "friendly",
    });
    const text = await docxBlobText(blob);
    const inventory = courseUnitInventory(course, [deck]);
    const diff = diffParityOutput(inventory, "course DOCX", text);
    expect(diff.missing).toEqual([]);
    expect(diff.present.length).toBe(inventory.units.length);
  });

  it("module DOCX drops nothing from the print inventory", async () => {
    const module = parityModule();
    const blob = await moduleDocxBlob(module, [deck], undefined, {
      ...moduleOptions,
      includeTitlePage: false,
      includeAnswerKey: true,
    });
    const text = await docxBlobText(blob);
    const inventory = moduleUnitInventory(module, [deck]);
    const diff = diffParityOutput(inventory, "module DOCX", text);
    expect(diff.missing).toEqual([]);
    expect(diff.present.length).toBe(inventory.units.length);
  });

  it("exam DOCX carries every question stem and the answer key", async () => {
    const questions = [
      q({
        id: "e1",
        type: "multiple-choice",
        question: "Exam stem one?",
        answer: "A",
        options: ["A", "B"],
      }),
      q({
        id: "e2",
        type: "ordering",
        question: "Exam stem two?",
        answer: "",
        items: ["One", "Two"],
      }),
      q({
        id: "e3",
        type: "matching",
        question: "Exam stem three?",
        answer: "",
        pairs: [{ left: "L", right: "R" }],
      }),
      q({ id: "e4", type: "fill-blank", question: "Exam stem four ___?", answer: "four" }),
    ];
    const blob = await examDocxBlob(
      "Exam",
      questions,
      examOptions({ includeAnswerKey: true }),
      defaultCoursePrintOptions,
    );
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    for (const stem of ["Exam stem one?", "Exam stem two?", "Exam stem three?", "Exam stem four"]) {
      expect(text).toContain(stem);
    }
    expect(text).toContain("Answer key");
  });
});
