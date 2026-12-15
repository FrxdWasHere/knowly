import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentBlockView } from "./content-block-view";
import { CONTENT_BLOCK_LABELS, CONTENT_BLOCK_TYPES, defaultContentFor } from "@/lib/content-blocks";
import type { CourseBlock } from "@/lib/types";

function blockFor(type: (typeof CONTENT_BLOCK_TYPES)[number]): CourseBlock {
  return { id: `b-${type}`, type, title: `${type} heading`, content: defaultContentFor(type) };
}

describe("ContentBlockView", () => {
  it("renders every type on screen with its label and title", () => {
    for (const type of CONTENT_BLOCK_TYPES) {
      const html = renderToStaticMarkup(<ContentBlockView block={blockFor(type)} />);
      expect(html).toContain(CONTENT_BLOCK_LABELS[type]);
      expect(html).toContain(`${type} heading`);
    }
  });

  it("renders every type for print", () => {
    for (const type of CONTENT_BLOCK_TYPES) {
      const html = renderToStaticMarkup(
        <ContentBlockView block={blockFor(type)} variant="print" />,
      );
      expect(html).toContain(`${type} heading`);
    }
  });

  it("print reveals worked-problem steps and the answer; screen hides them first", () => {
    const block = blockFor("worked-problem");
    const screen = renderToStaticMarkup(<ContentBlockView block={block} />);
    expect(screen).toContain("Reveal step 1");
    expect(screen).not.toContain("First move, and why.");
    const print = renderToStaticMarkup(<ContentBlockView block={block} variant="print" />);
    expect(print).toContain("First move, and why.");
    expect(print).toContain("The final answer.");
    expect(print).not.toContain("Reveal step");
  });

  it("chart questions shuffle options away from stored order and mark the answer in print", () => {
    const block: CourseBlock = {
      id: "b-chart-q",
      type: "chart",
      title: "Data",
      content: {
        chartType: "bar",
        labels: ["A", "B"],
        values: [1, 2],
        questions: [
          {
            question: "Which is bigger?",
            options: ["Correct choice", "Wrong one", "Wrong two"],
            answer: "Correct choice",
            explanation: "B is 2, A is 1.",
          },
        ],
      },
    };
    const print = renderToStaticMarkup(<ContentBlockView block={block} variant="print" />);
    expect(print).toContain("Which is bigger?");
    expect(print).toContain("Correct choice");
    expect(print).toContain("B is 2, A is 1.");
    // shuffled: the stored-first option is not rendered first
    expect(print.indexOf("Correct choice")).toBeGreaterThan(print.indexOf("Wrong"));
  });

  it("scenario print shows every outcome with verdicts; screen waits for a pick", () => {
    const block = blockFor("scenario");
    const screen = renderToStaticMarkup(<ContentBlockView block={block} />);
    expect(screen).not.toContain("What happens if they pick this.");
    const print = renderToStaticMarkup(<ContentBlockView block={block} variant="print" />);
    expect(print).toContain("What happens if they pick this.");
    expect(print).toContain("(best)");
  });

  it("signed bars extend opposite directions around zero; zero is zero width", () => {
    const block: CourseBlock = {
      id: "b-signed",
      type: "chart",
      content: { chartType: "bar", labels: ["Loss", "Gain", "Flat"], values: [-5, 5, 0] },
    };
    const html = renderToStaticMarkup(<ContentBlockView block={block} />);
    // zero baseline at 50%: loss bar 0%->50%, gain 50%->100%, flat 50% width 0
    expect(html).toContain("left:0%;width:50%");
    expect(html).toContain("left:50%;width:50%");
    expect(html).toContain("left:50%;width:0%");
  });

  it("print marks the correct option in accessible text, not colour alone", () => {
    const block: CourseBlock = {
      id: "b-a11y",
      type: "chart",
      content: {
        chartType: "bar",
        labels: ["A", "B"],
        values: [1, 2],
        questions: [{ question: "Q?", options: ["yes", "no"], answer: "yes" }],
      },
    };
    const html = renderToStaticMarkup(<ContentBlockView block={block} variant="print" />);
    expect(html).toContain("(correct answer)");
  });

  it("unknown or payload-less blocks render nothing instead of crashing", () => {
    expect(
      renderToStaticMarkup(
        <ContentBlockView block={{ id: "x", type: "timeline", title: "Empty" }} />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <ContentBlockView block={{ id: "y", type: "markdown", markdown: "hi" }} />,
      ),
    ).toBe("");
  });
});
