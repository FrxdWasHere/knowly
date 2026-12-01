import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createReadingHighlightPlugin } from "@/components/module-markdown";
import type { ReadingHighlight } from "@/lib/types";

describe("Module Markdown: reading classes never read app tokens", () => {
  it("shared/screen/paper classes use document vars, not app tokens", () => {
    // Live bug, not a dark-mode bug: h4 and code blocks were ~1.3:1 in dark
    // document themes (terminal etc.) because the classes read the app's
    // --foreground/--muted/--border. Document vars track the author's
    // theme on every page, light or dark, in either app theme.
    const source = readFileSync(
      fileURLToPath(new URL("./module-markdown.tsx", import.meta.url)),
      "utf8",
    );
    for (const leaked of [
      "text-foreground",
      "bg-muted",
      "border-border",
      "bg-border",
      "bg-foreground",
      "border-foreground",
      "text-muted-foreground",
    ]) {
      expect(source).not.toContain(leaked);
    }
    // And the document vars the classes must use are actually there.
    expect(source).toContain("var(--document-ink)");
  });
});

describe("Module Markdown highlights", () => {
  it("restores an anchored selection across inline formatting", () => {
    const highlight: ReadingHighlight = {
      id: "highlight-1",
      documentType: "module",
      documentId: "module-1",
      locationId: "block-1",
      quote: "a concept",
      prefix: "Revisit",
      suffix: "slowly.",
      startOffset: 8,
      createdAt: 1,
    };
    const tree = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "p",
          properties: {},
          children: [
            { type: "text", value: "Revisit " },
            {
              type: "element",
              tagName: "em",
              properties: {},
              children: [{ type: "text", value: "a concept" }],
            },
            { type: "text", value: " slowly." },
          ],
        },
      ],
    };

    createReadingHighlightPlugin([highlight])()(tree);

    const serialized = JSON.stringify(tree);
    expect(serialized).toContain('"dataReadingHighlightId":"highlight-1"');
    expect(serialized).toContain('"value":"a concept"');
  });

  it("renders AI-selected exact text as a non-removable key passage", () => {
    const tree = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "p",
          properties: {},
          children: [{ type: "text", value: "The plasma membrane is a phospholipid bilayer." }],
        },
      ],
    };

    createReadingHighlightPlugin([], ["phospholipid bilayer"])()(tree);

    const serialized = JSON.stringify(tree);
    expect(serialized).toContain('"className":["ai-reading-highlight"]');
    expect(serialized).toContain('"value":"phospholipid bilayer"');
    expect(serialized).not.toContain("dataReadingHighlightId");
  });
});
