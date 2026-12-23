/**
 * Pure markdown helpers, split out of `module-markdown.tsx`
 * (Phase 9 perf): the URL allowlist, the image inventory and the
 * line-break remark plugin need no React and no renderer, so callers
 * that only inventory or transform markdown (print-parity, the print
 * papers' image preload) must not statically import the component
 * module — that pulled react-markdown + remark/rehype-katex into
 * their chunks and defeated `module-markdown-lazy.tsx`'s dynamic
 * import (Vite: INEFFECTIVE_DYNAMIC_IMPORT). `module-markdown.tsx`
 * re-exports these for existing callers/tests.
 */

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

const NO_BREAK_PARENTS = new Set(["code", "inlineCode", "math", "inlineMath", "html"]);

// Only block-level parents get stray edge breaks trimmed. Inline
// containers (link, strong, emphasis, ...) keep their edge whitespace:
// "Read[ **this** ](/guide)now" must stay "Read this now", not collapse
// to "Readthisnow" when the spaces around the formatted content go.
const BLOCK_PARENTS = new Set([
  "root",
  "paragraph",
  "heading",
  "blockquote",
  "listItem",
  "tableCell",
  "footnoteDefinition",
]);

/**
 * Single newlines in lesson prose are intentional line breaks (the prompt
 * presets tell the LLM to write them), but CommonMark collapses them to
 * spaces. Convert them to mdast `break` nodes — the remark-breaks
 * behaviour, without a new dependency. Code, inline code, maths and raw
 * HTML keep their literal newlines; paragraph breaks (blank lines) are
 * already separate paragraphs and untouched.
 */
export function remarkLineBreaks() {
  return (tree: MdastNode) => {
    const visit = (node: MdastNode) => {
      if (!node.children || NO_BREAK_PARENTS.has(node.type)) return;
      node.children = node.children.flatMap((child) => {
        if (
          child.type === "text" &&
          typeof child.value === "string" &&
          child.value.includes("\n")
        ) {
          const parts = child.value.split("\n");
          const output: MdastNode[] = [];
          parts.forEach((part, index) => {
            if (index > 0) output.push({ type: "break" });
            if (part) output.push({ type: "text", value: part });
          });
          return output;
        }
        visit(child);
        return [child];
      });
      // A text node that starts/ends with a newline (e.g. "\nhello\n"
      // from an LLM block) would otherwise emit stray leading/trailing
      // <br> — blank space the author never asked for. Trim breaks (and
      // whitespace-only text) at the edges of each parent.
      if (BLOCK_PARENTS.has(node.type)) {
        const isStrayEdge = (child: MdastNode) =>
          child.type === "break" ||
          (child.type === "text" &&
            (child.value ?? "").includes("\n") &&
            !(child.value ?? "").trim());
        while (node.children.length && isStrayEdge(node.children[0]!)) node.children.shift();
        while (node.children.length && isStrayEdge(node.children[node.children.length - 1]!))
          node.children.pop();
      }
    };
    visit(tree);
  };
}

/**
 * URL allowlist for markdown href/src.
 *
 * Links: https, mailto, tel, in-document anchors and same-site relative
 * paths only — plain http is dropped (downgrade / mixed content), and any
 * backslash is rejected outright: browsers normalise "/\\evil.example"
 * and "\\/evil.example" to protocol-relative URLs, so a leading-slash
 * check alone is bypassable.
 *
 * Images: external images are blocked entirely (tracking pixels, IP/UA
 * leakage to whoever authored the imported course). Only same-site
 * relative paths, blob: and raster data: images (the app's own embedded
 * uploads) may load.
 *
 * Blocked URLs return "" and the link/image components below render a
 * span / nothing instead of href=""/src="".
 */
export function markdownUrlTransform(url: string, key?: string): string {
  const trimmed = url.trim();
  // Character-code check, not a control-character regex (no-control-regex).
  const hasForbiddenChar = [...trimmed].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return char === "\\" || /\s/.test(char) || code <= 0x1f || code === 0x7f;
  });
  // The markdown parser percent-encodes a backslash before this transform
  // sees it ("/\\evil.example" arrives as "/%5Cevil.example"), so the
  // literal check above never fires on that path. Reject the encoded form
  // of backslash and control characters too.
  const hasEncodedForbidden = /%(?:5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(trimmed);
  if (!trimmed || hasForbiddenChar || hasEncodedForbidden) return "";
  // Relative references: rooted (/x), explicit (./x, ../x), query-only
  // (?page=2) and bare (guide.md, images/cell.png — what authors wrote
  // before this allowlist existed). Anything scheme-shaped that is not
  // explicitly allowed below is rejected, as is protocol-relative //.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  const relative = !hasScheme && !trimmed.startsWith("//") && !trimmed.startsWith("#");
  if (key === "src") {
    if (relative) return trimmed;
    if (/^blob:/i.test(trimmed)) return trimmed;
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/i.test(trimmed)) return trimmed;
    return "";
  }
  if (/^(?:https:|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("#") || relative) return trimmed;
  return "";
}

/**
 * Markdown images that will actually render (allowlist applied), with
 * their alt text. Print preload and the print-parity inventory use this
 * so a blocked external image is never waited on or counted present
 * just because its alt text survives as prose.
 */
export function markdownImages(markdown: string): Array<{ alt: string; url: string }> {
  const images: Array<{ alt: string; url: string }> = [];
  for (const match of markdown.matchAll(
    /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
  )) {
    const url = markdownUrlTransform(match[2] ?? "", "src");
    if (url) images.push({ alt: (match[1] ?? "").trim(), url });
  }
  return images;
}

export function markdownImageUrls(markdown: string): string[] {
  return markdownImages(markdown).map((image) => image.url);
}
