import { describe, expect, it } from "vitest";
import { computeHeadingFractions, extractModuleHeadings } from "@/lib/module-headings";

const PREFIX = "module-m1-block-b1";

describe("extractModuleHeadings", () => {
  it("counts ATX headings h1–h3 in order", () => {
    const headings = extractModuleHeadings(
      "# Title\n\nText.\n\n## Section one\n\n### Detail\n\nEnd.",
      PREFIX,
    );
    expect(headings.map((h) => [h.id, h.level, h.text])).toEqual([
      [`${PREFIX}-heading-0`, 1, "Title"],
      [`${PREFIX}-heading-1`, 2, "Section one"],
      [`${PREFIX}-heading-2`, 3, "Detail"],
    ]);
  });

  it("counts setext headings (=== is h1, --- is h2)", () => {
    const headings = extractModuleHeadings(
      "Title\n=====\n\nText.\n\nSection one\n------------\n\nEnd.",
      PREFIX,
    );
    expect(headings.map((h) => [h.id, h.level, h.text])).toEqual([
      [`${PREFIX}-heading-0`, 1, "Title"],
      [`${PREFIX}-heading-1`, 2, "Section one"],
    ]);
  });

  it("does not count a thematic break as a heading", () => {
    const headings = extractModuleHeadings("# Title\n\nText.\n\n---\n\n## After\n\nEnd.", PREFIX);
    expect(headings.map((h) => h.text)).toEqual(["Title", "After"]);
    // Two thematic breaks in a row are both breaks, not a setext heading.
    expect(
      extractModuleHeadings("Text.\n\n---\n\n---\n\n## After", PREFIX).map((h) => h.text),
    ).toEqual(["After"]);
  });

  it("counts setext headings inside blockquotes", () => {
    const headings = extractModuleHeadings(
      "> Quoted title\n> =============\n\n> Text.\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Quoted title"],
      [2, "After"],
    ]);
  });

  it("counts ATX headings nested in blockquotes and list items", () => {
    const headings = extractModuleHeadings(
      "# Title\n\n> ## Quoted heading\n\n- # Listed heading\n\n1. ## Numbered heading\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Title"],
      [2, "Quoted heading"],
      [1, "Listed heading"],
      [2, "Numbered heading"],
      [2, "After"],
    ]);
  });

  it("skips headings inside fenced code blocks", () => {
    const headings = extractModuleHeadings(
      "# Title\n\n```\n# Not a heading\n```\n\n## After code",
      PREFIX,
    );
    expect(headings.map((h) => h.text)).toEqual(["Title", "After code"]);
  });

  it("an empty ATX heading still consumes an id (the renderer assigns one)", () => {
    const headings = extractModuleHeadings("# Title\n\n#\n\n## After", PREFIX);
    expect(headings.map((h) => h.id)).toEqual([
      `${PREFIX}-heading-0`,
      `${PREFIX}-heading-1`,
      `${PREFIX}-heading-2`,
    ]);
  });

  it("counts h4–h6 in order, like h1–h3", () => {
    const headings = extractModuleHeadings(
      "# Title\n\n## Section\n\n### Detail\n\n#### Deep\n\n##### Deeper\n\n###### Deepest\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Title"],
      [2, "Section"],
      [3, "Detail"],
      [4, "Deep"],
      [5, "Deeper"],
      [6, "Deepest"],
      [2, "After"],
    ]);
  });

  it("counts h4–h6 too (feature 134: the renderer gives them ids now)", () => {
    const headings = extractModuleHeadings(
      "# Title\n\n#### Deep heading\n\n##### Deeper\n\n###### Deepest\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Title"],
      [4, "Deep heading"],
      [5, "Deeper"],
      [6, "Deepest"],
      [2, "After"],
    ]);
    expect(headings.map((h) => h.id)).toEqual([
      `${PREFIX}-heading-0`,
      `${PREFIX}-heading-1`,
      `${PREFIX}-heading-2`,
      `${PREFIX}-heading-3`,
      `${PREFIX}-heading-4`,
    ]);
  });

  it("does not count seven hashes as a heading", () => {
    const headings = extractModuleHeadings("# Title\n\n####### Not a heading\n\n## After", PREFIX);
    expect(headings.map((h) => h.text)).toEqual(["Title", "After"]);
  });

  it("strips inline formatting and links from the outline text", () => {
    const headings = extractModuleHeadings(
      "# The **cell** and its `parts`\n\n## A [link](https://example.com) heading",
      PREFIX,
    );
    expect(headings.map((h) => h.text)).toEqual(["The cell and its parts", "A link heading"]);
  });

  it("counts an indented setext underline (renderer counts it too)", () => {
    const headings = extractModuleHeadings("Title\n  ===\n\nText.\n\n## After", PREFIX);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Title"],
      [2, "After"],
    ]);
  });

  it("counts a blockquote setext underline without a space after >", () => {
    const headings = extractModuleHeadings("> Foo\n>===\n\n## After", PREFIX);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Foo"],
      [2, "After"],
    ]);
  });

  it("does not count a heading-looking line inside a longer fence run", () => {
    const headings = extractModuleHeadings(
      "# Title\n\n````\n```\n# Not a heading\n```\n````\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => h.text)).toEqual(["Title", "After"]);
  });

  it("does not count a heading-looking line inside a raw HTML block", () => {
    // No blank lines inside the <div> — the whole block is one HTML
    // block, so the ## line is text, not a heading.
    const headings = extractModuleHeadings(
      "# Title\n\n<div>\n## Inside HTML\n</div>\n\n## After",
      PREFIX,
    );
    expect(headings.map((h) => h.text)).toEqual(["Title", "After"]);
  });

  it("keeps math source in the label, like the old strip-$ rule", () => {
    const headings = extractModuleHeadings("## Energy $E = mc^2$ in brief", PREFIX);
    expect(headings.map((h) => h.text)).toEqual(["Energy E = mc^2 in brief"]);
  });

  it("joins a multi-line setext heading into one label", () => {
    const headings = extractModuleHeadings("Foo\nbar\n===\n\n## After", PREFIX);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Foo bar"],
      [2, "After"],
    ]);
  });
});

describe("computeHeadingFractions — feature 134, per-section progress", () => {
  const spans = [
    { id: "h0", top: 0, height: 1000 },
    { id: "h1", top: 1000, height: 1000 },
    { id: "h2", top: 2000, height: 500 },
  ];

  it("is 0 before a section is reached and 1 once it has passed", () => {
    expect(computeHeadingFractions(0, spans)).toEqual({ h0: 0, h1: 0, h2: 0 });
    expect(computeHeadingFractions(3000, spans)).toEqual({ h0: 1, h1: 1, h2: 1 });
  });

  it("tracks each section independently", () => {
    // Viewport bottom halfway through the first section.
    expect(computeHeadingFractions(500, spans)).toEqual({ h0: 0.5, h1: 0, h2: 0 });
    // Bottom of the first section, start of the second.
    expect(computeHeadingFractions(1000, spans)).toEqual({ h0: 1, h1: 0, h2: 0 });
    // Halfway through the second section.
    expect(computeHeadingFractions(1500, spans)).toEqual({ h0: 1, h1: 0.5, h2: 0 });
  });

  it("buckets to 5% steps and guards zero-height sections", () => {
    const fractions = computeHeadingFractions(123, [
      { id: "a", top: 0, height: 1000 },
      { id: "b", top: 1000, height: 0 },
    ]);
    expect(fractions).toEqual({ a: 0.1, b: 0 });
  });
});
