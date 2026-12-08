import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

export interface ModuleHeading {
  id: string;
  level: number;
  text: string;
}

/**
 * Headings for the "In this module" outline, the print contents strip and
 * the shared-view outline — from ONE parse, not a second counting rule.
 *
 * The outline links point at `#${prefix}-heading-${n}` and the document
 * renders headings through ModuleMarkdownText, which assigns ids in the
 * order remark emits h1–h6. The old line scanner re-implemented that
 * counting by hand and drifted on real CommonMark the renderer handles
 * fine: an indented setext underline (`Title\n  ===`), a setext underline
 * in a blockquote without a space (`> Foo\n>===`), and a ` ``` ` run
 * inside a ```` ```` ```` fence each shifted every later outline id, so
 * the link pointed at a missing id (click did nothing) or at the wrong
 * section. Parsing with the same remark pipeline the renderer uses
 * (remark-parse + remark-gfm + remark-math) makes the two sequences agree
 * by construction — a heading the renderer emits is a heading node here,
 * and a line the renderer treats as text (code, raw HTML block) is not.
 */

/** Minimal shape of the mdast nodes the heading walk touches. */
interface MdastNode {
  type: string;
  value?: string;
  alt?: string;
  depth?: number;
  children?: MdastNode[];
}

/** Same remark pipeline as ModuleMarkdownText's ReactMarkdown render. */
const markdownParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** Plain text of a heading, from its inline children — the label the outline shows. */
function headingLabel(node: MdastNode): string {
  switch (node.type) {
    // Text-like leaves: raw inline HTML renders as literal text
    // (no rehype-raw), so it stays in the label exactly as the reader
    // shows it; math renders as its source, matching the old strip-`$` rule.
    case "text":
    case "inlineCode":
    case "html":
    case "inlineMath":
    case "math":
      return node.value ?? "";
    case "image":
    case "imageReference":
      return node.alt ?? "";
    // A hard break renders as a line break; a soft break is already "\n"
    // inside a text node — both collapse to one space below.
    case "break":
      return " ";
    case "footnoteReference":
      return "";
    default:
      return (node.children ?? []).map(headingLabel).join("");
  }
}

export function extractModuleHeadings(markdown: string, prefix: string) {
  const tree = markdownParser.parse(markdown) as unknown as MdastNode;
  const headings: { id: string; level: number; text: string }[] = [];
  let index = 0;
  const visit = (node: MdastNode) => {
    if (node.type === "heading") {
      const headingIndex = index++;
      headings.push({
        id: `${prefix}-heading-${headingIndex}`,
        level: node.depth ?? 1,
        // Multi-line setext text ("Foo\nbar") renders as one line.
        text: headingLabel(node).replace(/\s+/g, " ").trim(),
      });
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return headings;
}

/* ------------------------------------------------------------------ */
/* Per-section reading progress (feature 134)                          */
/* ------------------------------------------------------------------ */

/** One heading's document geometry, as the module page measures it. */
export interface HeadingSpan {
  id: string;
  /** Document offsetTop of the heading element, in px. */
  top: number;
  /** Height of the heading's section (to the next heading), in px. */
  height: number;
}

/**
 * Per-heading read fractions for the outline: how far the reader has
 * got through each section, from the viewport's bottom edge. A section
 * counts from its heading to the next heading (the last section runs to
 * the end of the document), so the outline's "you are here" bar moves
 * section by section instead of only tracking the whole page. Pure
 * geometry — the page measures the DOM and passes the spans in; the
 * fractions come out bucketed to 5% steps so the outline does not
 * re-render on every pixel.
 *
 * @param viewportBottom - window.scrollY + window.innerHeight
 * @param spans - headings in document order, each with their section height
 * @returns id -> fraction read (0–1, bucketed to 0.05)
 */
export function computeHeadingFractions(
  viewportBottom: number,
  spans: HeadingSpan[],
): Record<string, number> {
  const fractions: Record<string, number> = {};
  for (const span of spans) {
    const raw =
      span.height <= 0 ? 0 : Math.min(1, Math.max(0, (viewportBottom - span.top) / span.height));
    fractions[span.id] = Math.floor(raw * 20) / 20;
  }
  return fractions;
}
