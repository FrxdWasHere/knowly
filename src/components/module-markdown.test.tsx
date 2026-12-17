import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createReadingHighlightPlugin,
  markdownImages,
  markdownUrlTransform,
  remarkLineBreaks,
} from "@/components/module-markdown";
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

/**
 * Outline anchor contract: the module page's "In this module" outline links
 * to `#${heading.id}` where the ids come from extractModuleHeadings, and the
 * document renders headings through ModuleMarkdownText, which assigns ids
 * via nextHeadingId. The two sequences must agree exactly — a heading the
 * renderer emits but the extractor misses (or vice versa) makes an outline
 * link point at an id that is not in the DOM, so the click does nothing.
 * Regression: the renderer used to drop its `components` overrides, so no
 * heading ever got an id and every outline link was dead.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { ModuleMarkdownText } from "@/components/module-markdown";
import { extractModuleHeadings } from "@/lib/module-headings";

const OUTLINE_PREFIX = "module-m1-block-b1";

function renderedHeadingIds(markdown: string): string[] {
  const html = renderToStaticMarkup(
    <ModuleMarkdownText markdown={markdown} headingPrefix={OUTLINE_PREFIX} />,
  );
  return [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
}

describe("Module Markdown: outline ids match rendered heading ids", () => {
  const cases: Array<[string, string]> = [
    ["ATX headings", "# Title\n\nSome text.\n\n## Section one\n\nMore text.\n\n### Detail\n\nEnd."],
    ["setext headings", "Title\n=====\n\nSome text.\n\nSection one\n------------\n\nEnd."],
    [
      "headings inside blockquotes",
      "# Title\n\n> ## Quoted heading\n\n> Some quote.\n\n## After\n\nEnd.",
    ],
    [
      "headings inside list items",
      "# Title\n\n- # Listed heading\n\n1. ## Numbered heading\n\n## After",
    ],
    [
      "headings after a fenced code block",
      "# Title\n\n```\n# Not a heading\n```\n\n## After code\n\nEnd.",
    ],
    ["duplicate headings", "# Intro\n\nText.\n\n## Intro\n\nText.\n\n## Intro\n\nEnd."],
    [
      "headings with inline formatting",
      "# The **cell** and its `parts`\n\nText.\n\n## A [link](https://example.com) heading\n\nEnd.",
    ],
    [
      "mixed document",
      "Title\n=====\n\nIntro.\n\n## First section\n\n> ## A quoted aside\n\nText.\n\n---\n\n## Second section\n\nEnd.",
    ],
    ["bare hash lines", "# Title\n\n#\n\n## After"],
    [
      "ATX headings h4–h6",
      "# Title\n\n## Section\n\n### Detail\n\n#### Deep\n\n##### Deeper\n\n###### Deepest\n\nEnd.",
    ],
    [
      "h4–h6 headings (feature 134: full hierarchy)",
      "# Title\n\nText.\n\n## Section one\n\n#### Deep detail\n\n##### Deeper\n\n###### Deepest\n\n## After",
    ],
    // Drift regressions: the old hand-rolled line scanner counted these
    // differently from the renderer, so every later outline id was wrong
    // and its link pointed at a missing id (click did nothing) or the
    // wrong section. The extractor now parses with the same remark
    // pipeline as the renderer, so these must agree too.
    ["indented setext underline", "Title\n  ===\n\nText.\n\n## After"],
    ["blockquote setext without space after >", "> Foo\n>===\n\n## After"],
    [
      "four-backtick fence containing triple backticks",
      "# Title\n\n````\n```\n# Not a heading\n```\n````\n\n## After",
    ],
    ["raw HTML block swallowing a heading", "# Title\n\n<div>\n## Inside HTML\n</div>\n\n## After"],
    ["HTML comment containing a heading", "# Title\n\n<!-- ## Not a heading -->\n\n## After"],
  ];
  for (const [name, markdown] of cases) {
    it(name, () => {
      const outline = extractModuleHeadings(markdown, OUTLINE_PREFIX).map((h) => h.id);
      expect(outline.length).toBeGreaterThan(0);
      expect(renderedHeadingIds(markdown)).toEqual(outline);
    });
  }
});

describe("Module Markdown: links", () => {
  function renderedLinks(markdown: string): string[] {
    const html = renderToStaticMarkup(
      <ModuleMarkdownText markdown={markdown} headingPrefix={OUTLINE_PREFIX} />,
    );
    return [...html.matchAll(/<a[^>]*>/g)].map((m) => m[0]);
  }

  it("opens https links in a new tab, with screen-reader warning", () => {
    const html = renderToStaticMarkup(
      <ModuleMarkdownText
        markdown="See [the docs](https://example.com/guide)."
        headingPrefix={OUTLINE_PREFIX}
      />,
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer noopener"');
    expect(html).toContain("(opens in new tab)");
  });

  it("does not open mailto/tel links in a new tab", () => {
    const links = renderedLinks(
      "[mail us](mailto:teacher@example.com) or [call](tel:+15551234567).",
    );
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).not.toContain("target=");
  });

  it('renders blocked links as plain text, never href=""', () => {
    const html = renderToStaticMarkup(
      <ModuleMarkdownText
        markdown="[old](http://example.com) [sneaky](/\\evil.example) [script](javascript:alert(1))"
        headingPrefix={OUTLINE_PREFIX}
      />,
    );
    expect(html).not.toContain('href=""');
    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("http://example.com");
    expect(html).toContain("old");
    expect(html).toContain("sneaky");
    expect(html).not.toContain("<span>old</span>");
  });

  it("blocks external images (tracking pixels), keeps alt text", () => {
    const html = renderToStaticMarkup(
      <ModuleMarkdownText
        markdown="![diagram](https://tracker.example/pixel.gif) ![local](/images/cell.png)"
        headingPrefix={OUTLINE_PREFIX}
      />,
    );
    expect(html).not.toContain("tracker.example");
    expect(html).not.toContain('src=""');
    expect(html).toContain("diagram");
    expect(html).toContain('src="/images/cell.png"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain("no-referrer");
  });

  it("makes wide tables keyboard-scrollable labelled regions", () => {
    const html = renderToStaticMarkup(
      <ModuleMarkdownText
        markdown={"| A | B |\n| --- | --- |\n| 1 | 2 |"}
        headingPrefix={OUTLINE_PREFIX}
      />,
    );
    expect(html.toLowerCase()).toContain('tabindex="0"');
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Scrollable table"');
  });

  it("keeps same-document anchors in the same tab", () => {
    const links = renderedLinks(
      "# Section\n\nJump to [the section](#section) or [the docs](https://example.com).",
    );
    expect(links).toHaveLength(2);
    const [anchor, external] = links;
    expect(anchor).not.toContain("target=");
    expect(external).toContain('target="_blank"');
  });
});

describe("Module Markdown line breaks", () => {
  it("turns single newlines into break nodes, leaving code and maths alone", () => {
    const tree = {
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [{ type: "text", value: "line one\nline two" }],
        },
        { type: "code", value: "const a = 1;\nconst b = 2;" },
        {
          type: "paragraph",
          children: [{ type: "inlineMath", value: "x\ny" }],
        },
      ],
    };
    remarkLineBreaks()(tree as never);
    expect(tree.children[0]!.children).toEqual([
      { type: "text", value: "line one" },
      { type: "break" },
      { type: "text", value: "line two" },
    ]);
    expect(tree.children[1]).toEqual({ type: "code", value: "const a = 1;\nconst b = 2;" });
    expect(tree.children[2]!.children).toEqual([{ type: "inlineMath", value: "x\ny" }]);
  });

  it("trims stray leading/trailing breaks", () => {
    const tree = {
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [{ type: "text", value: "\nline one\nline two\n" }],
        },
      ],
    };
    remarkLineBreaks()(tree as never);
    expect(tree.children[0]!.children).toEqual([
      { type: "text", value: "line one" },
      { type: "break" },
      { type: "text", value: "line two" },
    ]);
  });

  it("only allows https, mail, phone, anchor and relative link urls", () => {
    expect(markdownUrlTransform("https://example.com")).toBe("https://example.com");
    expect(markdownUrlTransform("mailto:a@b.example")).toBe("mailto:a@b.example");
    expect(markdownUrlTransform("tel:+15551234567")).toBe("tel:+15551234567");
    expect(markdownUrlTransform("#section")).toBe("#section");
    expect(markdownUrlTransform("/courses/1")).toBe("/courses/1");
    // Bare relative references authors wrote before the allowlist.
    expect(markdownUrlTransform("guide.md")).toBe("guide.md");
    expect(markdownUrlTransform("images/cell.png")).toBe("images/cell.png");
    expect(markdownUrlTransform("?page=2")).toBe("?page=2");
    // http downgrade, protocol-relative, and the backslash bypasses
    // browsers normalise into protocol-relative URLs.
    expect(markdownUrlTransform("http://example.com")).toBe("");
    expect(markdownUrlTransform("//evil.example")).toBe("");
    expect(markdownUrlTransform("/\\evil.example")).toBe("");
    expect(markdownUrlTransform("\\/evil.example")).toBe("");
    expect(markdownUrlTransform("\\\\evil.example")).toBe("");
    expect(markdownUrlTransform("https:\\\\evil.example")).toBe("");
    expect(markdownUrlTransform("javascript:alert(1)")).toBe("");
    expect(markdownUrlTransform("data:text/html;base64,PHNjcmlwdD4=")).toBe("");
  });

  it("blocks external image src, allows relative/blob/raster-data", () => {
    expect(markdownUrlTransform("https://tracker.example/p.gif", "src")).toBe("");
    expect(markdownUrlTransform("http://tracker.example/p.gif", "src")).toBe("");
    expect(markdownUrlTransform("//tracker.example/p.gif", "src")).toBe("");
    expect(markdownUrlTransform("/\\tracker.example/p.gif", "src")).toBe("");
    expect(markdownUrlTransform("data:image/svg+xml;base64,PHN2Zz4=", "src")).toBe("");
    expect(markdownUrlTransform("/images/cell.png", "src")).toBe("/images/cell.png");
    expect(markdownUrlTransform("./cell.png", "src")).toBe("./cell.png");
    expect(markdownUrlTransform("images/cell.png", "src")).toBe("images/cell.png");
    expect(markdownUrlTransform("blob:https://app.example/123", "src")).toBe(
      "blob:https://app.example/123",
    );
    expect(markdownUrlTransform("data:image/png;base64,iVBORw0KGgo=", "src")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
  });

  it("preserves whitespace at inline-container edges", () => {
    const tree = {
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [
            { type: "text", value: "Read" },
            {
              type: "link",
              children: [
                { type: "text", value: " " },
                { type: "strong", children: [{ type: "text", value: "this" }] },
                { type: "text", value: " " },
              ],
            },
            { type: "text", value: "now" },
          ],
        },
      ],
    };
    remarkLineBreaks()(tree as never);
    const link = (tree.children[0]!.children as Array<Record<string, unknown>>)[1]!;
    expect(link.children).toEqual([
      { type: "text", value: " " },
      { type: "strong", children: [{ type: "text", value: "this" }] },
      { type: "text", value: " " },
    ]);
  });

  it("lists only renderable markdown images, for print preload/parity", () => {
    expect(
      markdownImages(
        "![cell](images/cell.png) ![tracker](https://tracker.example/p.gif) ![local](/a.png)",
      ),
    ).toEqual([
      { alt: "cell", url: "images/cell.png" },
      { alt: "local", url: "/a.png" },
    ]);
  });

  it("loads paper images eagerly and screen images lazily", () => {
    const paper = renderToStaticMarkup(
      <ModuleMarkdownText markdown="![cell](/cell.png)" variant="paper" />,
    );
    expect(paper).toContain('loading="eager"');
    const screen = renderToStaticMarkup(<ModuleMarkdownText markdown="![cell](/cell.png)" />);
    expect(screen).toContain('loading="lazy"');
  });
});
