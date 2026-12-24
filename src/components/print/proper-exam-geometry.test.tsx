/**
 * Proper Exam Print geometry ownership: @page carries size only
 * (margin 0), the studio sheet carries the chosen margins as padding,
 * and the article adds no padding of its own in paper mode — preview
 * content width == print content width.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExamPaper } from "@/components/exam/exam-paper";
import type { Exam } from "@/lib/exams";

const exam: Exam = {
  id: "exam-1",
  title: "Geometry check",
  subject: "Math",
  color: "#3b5bdb",
  tags: [],
  instructions: "",
  passingScore: 50,
  theme: "classic",
  sections: [
    {
      id: "s1",
      title: "Section A",
      questions: [
        {
          id: "q1",
          type: "short-answer",
          question: "What is 2 + 2?",
          answer: "4",
          difficulty: "easy",
          points: 1,
        } as Exam["sections"][number]["questions"][number],
      ],
    },
  ],
  createdAt: 0,
  updatedAt: 0,
};

describe("proper exam print geometry", () => {
  it("paper-mode article carries no padding of its own", () => {
    const html = renderToStaticMarkup(
      <ExamPaper exam={exam} answers={{}} mode="paper" seed="print-exam-1-0" />,
    );
    expect(html).toContain("px-0 py-0");
    expect(html).toContain("print:p-0");
    expect(html).not.toContain("sm:px-10");
  });

  it("screen mode keeps its reading padding", () => {
    const html = renderToStaticMarkup(<ExamPaper exam={exam} answers={{}} mode="screen" />);
    expect(html).toContain("sm:px-10");
  });

  it("supports the compact academic layout for printable exams", () => {
    const html = renderToStaticMarkup(
      <ExamPaper exam={exam} answers={{}} mode="paper" layout="academic" columns={2} />,
    );
    expect(html).toContain('data-paper-layout="academic"');
    expect(html).toContain('data-columns="2"');
    expect(html).toContain("exam-sheet-academic");
    expect(html).toContain("exam-questions-two-col");
    expect(html).toContain("--document-heading-font:var(--font-display-family)");
    expect(html).toContain("Knowly · Exam paper");
    expect(html).toContain("[1]");
  });

  it("studio injects @page size with margin 0; sheet padding is the margin", () => {
    const studio = readFileSync(new URL("./proper-exam-studio.tsx", import.meta.url), "utf8");
    expect(studio).toContain("@page { size: ${dims.width}px ${dims.height}px; margin: 0; }");
    expect(studio).toContain('layout="standard"');
    expect(studio).toContain("spacing: 75");
    expect(studio).toContain("scalePt={10}");
    expect(studio).toContain("knowly.exam-print-columns.${exam.id}");
    expect(studio).not.toContain("margin: ${base.margins.top}mm");
    expect(studio).toContain("proper-exam-sheet");
    expect(studio).not.toContain("print:!p-0");
    const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
    expect(css).toContain(".proper-exam-sheet");
    expect(css).toContain(".exam-academic-masthead");
    expect(css).toContain("column-count: 2;");
    expect(css).toContain("box-decoration-break: clone");
  });
});

describe("proper exam two columns", () => {
  it("paper mode columns=2 flows questions and key in two columns, heading full-width", () => {
    const html = renderToStaticMarkup(
      <ExamPaper exam={exam} answers={{}} mode="paper" columns={2} showAnswerKey />,
    );
    expect(html).toContain("exam-questions-two-col");
    expect(html).toContain("[column-count:2]");
    // Section heading is outside the column flow.
    expect(html.indexOf("Section A")).toBeLessThan(html.indexOf("exam-questions-two-col"));
  });
  it("screen mode and columns=1 stay single-column", () => {
    expect(
      renderToStaticMarkup(<ExamPaper exam={exam} answers={{}} mode="screen" columns={2} />),
    ).not.toContain("exam-questions-two-col");
    expect(
      renderToStaticMarkup(<ExamPaper exam={exam} answers={{}} mode="paper" columns={1} />),
    ).not.toContain("exam-questions-two-col");
  });
});
