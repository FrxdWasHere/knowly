import { describe, expect, it } from "vitest";
import { extractModuleHeadings } from "@/lib/module-headings";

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
});
