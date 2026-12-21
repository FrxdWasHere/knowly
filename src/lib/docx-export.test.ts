import { inflateRawSync } from "node:zlib";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { defaultExamOptions } from "@/lib/exam-print";
import { seededShuffle } from "@/lib/question-display";
import type { Course, Module, Question } from "@/lib/types";
import { describe, expect, it } from "vitest";
import {
  courseDocxBlob,
  deckFlashcardsDocxBlob,
  DocxExportWarnings,
  examDocxBlob,
  moduleDocxBlob,
} from "./docx-export";
import { defaultDeckFlashcardsOptions } from "@/components/print/deck-flashcards";

function readZipText(buffer: ArrayBuffer, target: string): string {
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
      const data = method === 0 ? compressed : inflateRawSync(compressed);

      return new TextDecoder().decode(data);
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error(`DOCX entry not found: ${target}`);
}

describe("DOCX answer key equations", () => {
  const question = {
    id: "equation",
    type: "short-answer",
    question: "Solve $x^2$.",
    answer: "$\\frac{1}{2}$",
    explanation: "Use $y_1$.",
    difficulty: "easy",
  } satisfies Question;

  it("writes question, answer, and explanation math as native Word equations", async () => {
    const options = {
      ...defaultExamOptions("Math quiz $z^3$"),
      subject: "$a_1$",
      instructions: "Use $b^2$.",
      headerText: "Quiz header $q^4$",
      footerText: "Footnote $t_2$",
      showNameLines: false,
      printStyle: "friendly" as const,
    };
    const blob = await examDocxBlob("Math quiz", [question], options, defaultCoursePrintOptions);

    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const headerXml = readZipText(await blob.arrayBuffer(), "word/header1.xml");
    const footerXml = readZipText(await blob.arrayBuffer(), "word/footer1.xml");

    expect(documentXml.match(/<m:oMath>/g)).toHaveLength(6);
    expect(headerXml.match(/<m:oMath>/g)).toHaveLength(1);
    expect(footerXml.match(/<m:oMath>/g)).toHaveLength(1);
    expect(documentXml).toContain("<m:f>");
    expect(documentXml).toContain("<m:sSup>");
    expect(documentXml).toContain("<m:sSub>");
    expect(documentXml).not.toContain("[LaTeX:");
  });

  it("writes course and module answer-key math as native Word equations", async () => {
    const courseModule = {
      id: "unit",
      title: "Unit",
      objectives: [],
      lessons: [
        {
          id: "lesson",
          title: "Lesson",
          objectives: [],
          blocks: [],
          questions: [question],
          linkedDeckIds: [],
        },
      ],
      linkedDeckIds: [],
    } satisfies Course["modules"][number];
    const course = {
      id: "course",
      title: "Course",
      subject: "Math",
      color: "#123456",
      tags: [],
      objectives: [],
      sources: [],
      modules: [courseModule],
      linkedDeckIds: [],
      createdAt: 0,
      updatedAt: 0,
    } satisfies Course;
    const module = {
      id: "module",
      title: "Module",
      subject: "Math",
      color: "#123456",
      emoji: "📘",
      tags: [],
      isSTEM: true,
      needsEquations: true,
      needsGraphs: false,
      objectives: [],
      blocks: [],
      questions: [question],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 0,
      updatedAt: 0,
    } satisfies Module;
    const courseOptions = {
      ...defaultCoursePrintOptions,
      includeCover: false,
      includeToc: false,
      includeNotes: false,
      printStyle: "friendly" as const,
    };
    const moduleOptions = {
      ...defaultCoursePrintOptions,
      includeTitlePage: false,
      includeNotes: false,
      printStyle: "friendly" as const,
    };

    const courseBlob = await courseDocxBlob(course, undefined, [], courseOptions);
    const moduleBlob = await moduleDocxBlob(module, [], undefined, moduleOptions);
    const courseXml = readZipText(await courseBlob.arrayBuffer(), "word/document.xml");
    const moduleXml = readZipText(await moduleBlob.arrayBuffer(), "word/document.xml");

    expect(courseXml.match(/<m:oMath>/g)).toHaveLength(3);
    expect(moduleXml.match(/<m:oMath>/g)).toHaveLength(3);
    expect(courseXml).not.toContain("[LaTeX:");
    expect(moduleXml).not.toContain("[LaTeX:");
  });

  it("writes AI-selected module passages as document-theme highlights", async () => {
    const module = {
      id: "module-highlight",
      title: "Membranes",
      subject: "Biology",
      color: "#123456",
      emoji: "📘",
      tags: [],
      isSTEM: false,
      needsEquations: false,
      needsGraphs: false,
      objectives: [],
      blocks: [
        {
          id: "block-highlight",
          type: "markdown",
          markdown: "The plasma membrane contains a **phospholipid bilayer**.",
          highlightedText: ["phospholipid bilayer"],
        },
      ],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 0,
      updatedAt: 0,
    } satisfies Module;
    const blob = await moduleDocxBlob(module, [], undefined, {
      ...defaultCoursePrintOptions,
      includeTitlePage: false,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");

    expect(documentXml).toContain("phospholipid bilayer");
    expect(documentXml).toMatch(/<w:shd[^>]*w:fill=/);
  });
});

/** Visible text of a Word XML part, with all tags stripped. */
function plainText(xml: string): string {
  return xml.replace(/<[^>]+>/g, "");
}

function makeCourse(overrides: Partial<Course> = {}): Course {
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

describe("classic cover — contents strip (fix 57) and +N more objectives (fix 58)", () => {
  const lessonsCourse = makeCourse({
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
          {
            id: "l2",
            title: "Beta lesson",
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

  it("classic cover lists the lessons as a numbered contents strip, like print", async () => {
    const blob = await courseDocxBlob(lessonsCourse, undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "classic",
      theme: "classic",
      includeCover: true,
      includeToc: true,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    // The strip numbers lessons 01-based, without the "Lesson N ·" prefix
    // the Contents page uses — so the strip is distinguishable from it.
    expect(text).toContain("01  Alpha lesson");
    expect(text).toContain("02  Beta lesson");
  });

  it("book cover has no contents strip on the cover", async () => {
    const blob = await courseDocxBlob(lessonsCourse, undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "book",
      theme: "classic",
      includeCover: true,
      includeToc: true,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    expect(text).not.toContain("01  Alpha lesson");
    // The Contents page still lists the lesson, with its own format.
    expect(text).toContain("Lesson 1 · Alpha lesson");
  });

  it("classic cover says how many objectives were cut", async () => {
    const blob = await courseDocxBlob(lessonsCourse, undefined, [], {
      ...defaultCoursePrintOptions,
      coverStyle: "classic",
      theme: "classic",
      includeCover: true,
      includeToc: false,
      includeAnswerKey: false,
      printStyle: "friendly",
    });
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    expect(text).toContain("Objective 5");
    expect(text).not.toContain("Objective 6");
    expect(text).toContain("+3 more objectives inside");
  });

  it("a course with five objectives gets no +N more line", async () => {
    const blob = await courseDocxBlob(
      makeCourse({ objectives: ["One", "Two", "Three", "Four", "Five"] }),
      undefined,
      [],
      {
        ...defaultCoursePrintOptions,
        coverStyle: "classic",
        theme: "classic",
        includeCover: true,
        includeToc: false,
        includeAnswerKey: false,
        printStyle: "friendly",
      },
    );
    const text = plainText(readZipText(await blob.arrayBuffer(), "word/document.xml"));
    expect(text).toContain("Five");
    expect(text).not.toContain("more objectives inside");
  });
});

describe("TIFF images in DOCX export (fix 60)", () => {
  it("warns, naming the image, instead of silently dropping a TIFF", async () => {
    // Minimal TIFF bytes: the II*\0 magic is enough for the detector;
    // createImageBitmap cannot decode TIFF in this environment either way.
    const tiffDataUrl = `data:image/tiff;base64,${Buffer.from([0x49, 0x49, 0x2a, 0x00]).toString("base64")}`;
    const module: Module = {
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
      blocks: [
        {
          id: "block-tiff",
          type: "image",
          url: tiffDataUrl,
          caption: "Scanned diagram",
        },
      ],
      questions: [],
      linkedDeckIds: [],
      estimatedMinutes: 10,
      difficulty: 1,
      createdAt: 0,
      updatedAt: 0,
    };
    const warnings = new DocxExportWarnings();
    const blob = await moduleDocxBlob(
      module,
      [],
      undefined,
      {
        ...defaultCoursePrintOptions,
        includeTitlePage: false,
        includeNotes: false,
        printStyle: "friendly",
      },
      undefined,
      warnings,
    );
    const documentXml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(warnings.list).toContainEqual({
      field: 'Image "Scanned diagram"',
      source: "TIFF images can't be embedded — convert to PNG and try again",
    });
    expect(documentXml).toContain("TIFF, convert to PNG to embed");
  });
});

describe("deck flashcards DOCX export (#129)", () => {
  it("lays cards out as a front/back table with cut guides", async () => {
    const deck = {
      id: "deck-flash",
      title: "Cells",
      subject: "Biology",
      color: "#3b5bdb",
      tags: [],
      createdAt: 0,
      favorite: false,
      questions: [
        {
          id: "q1",
          type: "flashcard",
          question: "What organelle makes energy?",
          answer: "Mitochondrion",
          difficulty: "easy",
          concept: "Cells",
          explanation: "It produces ATP.",
        },
        {
          id: "q2",
          type: "multiple-choice",
          question: "Which is the powerhouse?",
          answer: "Mitochondrion",
          options: ["Nucleus", "Mitochondrion", "Ribosome"],
          difficulty: "medium",
          concept: "Cells",
        },
      ],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    } satisfies Parameters<typeof deckFlashcardsDocxBlob>[0];
    const blob = await deckFlashcardsDocxBlob(deck, defaultDeckFlashcardsOptions);
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("What organelle makes energy?");
    expect(xml).toContain("Mitochondrion");
    expect(xml).toContain("Cut along the dashed lines");
    expect(xml).toContain("Which is the powerhouse?");
    // The back of the MC card names the correct letter.
    expect(xml).toContain("B");
  });

  it("front-only export leaves the back cell empty", async () => {
    const deck = {
      id: "deck-flash",
      title: "Cells",
      subject: "Biology",
      color: "#3b5bdb",
      tags: [],
      createdAt: 0,
      favorite: false,
      questions: [
        {
          id: "q1",
          type: "flashcard",
          question: "Front only question?",
          answer: "Hidden answer",
          difficulty: "easy",
        },
      ],
      masteredIds: [],
      bookmarks: [],
      notes: {},
    } satisfies Parameters<typeof deckFlashcardsDocxBlob>[0];
    const blob = await deckFlashcardsDocxBlob(deck, {
      ...defaultDeckFlashcardsOptions,
      sides: "front",
    });
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("Front only question?");
    expect(xml).not.toContain("Hidden answer");
  });
});

describe("DOCX matching lefts are shuffled (course + exam)", () => {
  const matching = {
    id: "q-match-docx",
    type: "matching",
    question: "Match the country to its capital.",
    pairs: [
      { left: "France", right: "Paris" },
      { left: "Japan", right: "Tokyo" },
      { left: "Italy", right: "Rome" },
      { left: "Spain", right: "Madrid" },
    ],
    difficulty: "medium",
    answer: "",
  } satisfies Question;

  // The seeded order the export must print: lefts under
  // `${id}:matching-left`, rights under `${id}:matching`. The question
  // lists come first in the document, so each left's FIRST occurrence
  // is its question line — the answer key (stored pairs, "left → right")
  // comes later and must not move.
  const expectedLefts = seededShuffle(
    matching.pairs.map((p) => p.left),
    `${matching.id}:matching-left`,
  );
  const expectedRights = seededShuffle(
    matching.pairs.map((p) => p.right),
    `${matching.id}:matching`,
  );

  function expectShuffledLists(xml: string) {
    expect(expectedLefts).not.toEqual(["France", "Japan", "Italy", "Spain"]);
    expect(expectedRights).not.toEqual(["Paris", "Tokyo", "Rome", "Madrid"]);
    let cursor = 0;
    for (const left of expectedLefts) {
      const pos = xml.indexOf(left, cursor);
      expect(pos).toBeGreaterThan(-1);
      cursor = pos + left.length;
    }
    cursor = 0;
    for (const right of expectedRights) {
      const pos = xml.indexOf(right, cursor);
      expect(pos).toBeGreaterThan(-1);
      cursor = pos + right.length;
    }
    // The key still lists the true mapping in stored order.
    expect(xml).toContain("France → Paris; Japan → Tokyo; Italy → Rome; Spain → Madrid");
  }

  it("course DOCX (questionChildren) shuffles both matching lists", async () => {
    const course = {
      id: "course",
      title: "Course",
      subject: "Geography",
      color: "#123456",
      tags: [],
      objectives: [],
      sources: [],
      modules: [
        {
          id: "unit",
          title: "Unit",
          objectives: [],
          lessons: [
            {
              id: "lesson",
              title: "Lesson",
              objectives: [],
              blocks: [],
              questions: [matching],
              linkedDeckIds: [],
            },
          ],
          linkedDeckIds: [],
        },
      ],
      linkedDeckIds: [],
      createdAt: 0,
      updatedAt: 0,
    } satisfies Course;
    const blob = await courseDocxBlob(course, undefined, [], {
      ...defaultCoursePrintOptions,
      includeCover: false,
      includeToc: false,
      includeNotes: false,
    });
    expectShuffledLists(readZipText(await blob.arrayBuffer(), "word/document.xml"));
  });

  it("exam DOCX shuffles both matching lists", async () => {
    const blob = await examDocxBlob(
      "Geography quiz",
      [matching],
      { ...defaultExamOptions("Geography quiz"), showNameLines: false },
      defaultCoursePrintOptions,
    );
    expectShuffledLists(readZipText(await blob.arrayBuffer(), "word/document.xml"));
  });
});
