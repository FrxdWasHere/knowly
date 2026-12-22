import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { defaultExamOptions } from "@/lib/exam-print";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import type { Course, Question } from "@/lib/types";
import { courseDocxBlob, docxPageGeometry, examDocxBlob } from "./docx-export";

async function documentXml(blob: Blob): Promise<string> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return zip.file("word/document.xml")!.async("string");
}

const question = {
  id: "q1",
  type: "short-answer",
  question: "What is 2 + 2?",
  answer: "4",
  difficulty: "easy",
} satisfies Question;

describe("docxPageGeometry", () => {
  it("honours a custom sheet and per-side margins", () => {
    const g = docxPageGeometry({
      paper: "custom",
      orientation: "portrait",
      customPaper: { width: 100, height: 200, unit: "mm" },
      margins: { top: 10, right: 20, bottom: 30, left: 40 },
    });
    expect(g.dims).toEqual({ width: 378, height: 756 });
    // mm -> twips: 10mm = 567, 20mm = 1134, 30mm = 1701, 40mm = 2268
    expect(g.marginTwips).toEqual({ top: 567, right: 1134, bottom: 1701, left: 2268 });
  });

  it("keeps the old A4 / 0.5in default when nothing was picked", () => {
    const g = docxPageGeometry({ paper: "a4", orientation: "portrait" });
    expect(g.marginTwips).toEqual({ top: 720, right: 720, bottom: 720, left: 720 });
  });

  it("legacy uniform margin applies, per-side wins over it", () => {
    expect(
      docxPageGeometry({ paper: "a4", orientation: "portrait", marginMm: 6 }).marginsMm.top,
    ).toBe(6);
    expect(
      docxPageGeometry({
        paper: "a4",
        orientation: "portrait",
        marginMm: 6,
        margins: { top: 25, right: 25, bottom: 25, left: 25 },
      }).marginsMm.top,
    ).toBe(25);
  });
});

describe("DOCX exports carry the chosen geometry into the file", () => {
  it("exam DOCX uses the exam's custom paper + margins, not course defaults", async () => {
    const options = {
      ...defaultExamOptions("Geometry"),
      paper: "custom" as const,
      orientation: "portrait" as const,
      customPaper: { width: 100, height: 200, unit: "mm" as const },
      margins: { top: 10, right: 20, bottom: 30, left: 40 },
    };
    const xml = await documentXml(
      await examDocxBlob("Geometry", [question], options, defaultCoursePrintOptions),
    );
    // 100x200mm in twips (docx lib converts px at 15 twips/px: 378px, 756px)
    expect(xml).toContain('w:w="5670"');
    expect(xml).toContain('w:h="11340"');
    expect(xml).toContain('w:top="567"');
    expect(xml).toContain('w:right="1134"');
    expect(xml).toContain('w:bottom="1701"');
    expect(xml).toContain('w:left="2268"');
  });

  it("course DOCX uses custom paper + margins from course options", async () => {
    const course = {
      id: "c1",
      title: "Geometry course",
      subject: "Math",
      description: "",
      color: "#3b5bdb",
      emoji: "📘",
      tags: [],
      objectives: [],
      estimatedMinutes: 10,
      modules: [],
      linkedDeckIds: [],
      createdAt: 0,
      updatedAt: 0,
    } as unknown as Course;
    const xml = await documentXml(
      await courseDocxBlob(course, undefined, [], {
        ...defaultCoursePrintOptions,
        paper: "custom",
        customPaper: { width: 120, height: 180, unit: "mm" },
        margins: { top: 5, right: 5, bottom: 5, left: 5 },
        includeCover: false,
        includeToc: false,
        includeAnswerKey: false,
      }),
    );
    expect(xml).toContain('w:top="283"'); // 5mm
    expect(xml).not.toContain('w:top="720"');
  });
});
