import katex from "katex";
import "katex/dist/katex.min.css";

/**
 * LaTeX typesetting — the KaTeX half of math support.
 *
 * Split out of `./math` (item 106): `math.ts` stays KaTeX-free so every
 * screen can detect maths cheaply, while this module — and KaTeX with it —
 * is loaded on demand by `MathText` only when a page actually renders an
 * equation. Knowly never calls out to the network: KaTeX renders entirely
 * locally.
 */

/** Render a LaTeX snippet to self-contained HTML (KaTeX, no external requests).
 * Results are cached: study screens typeset the same questions over and over
 * during store-driven re-renders. */
const latexCache = new Map<string, string>();

export function latexHtml(source: string, display: boolean): string {
  const key = (display ? "d:" : "i:") + source;
  let html = latexCache.get(key);
  if (html === undefined) {
    try {
      html = katex.renderToString(source, {
        displayMode: display,
        throwOnError: false,
        strict: "ignore",
        trust: false,
        // Imported/shared maths is untrusted: cap size and macro
        // expansion so \rule{100000em}{...} cannot blow up layout.
        maxSize: 20,
        maxExpand: 500,
        // htmlAndMathml (KaTeX default): the MathML layer is visually
        // hidden by KaTeX CSS but gives screen readers real maths
        // semantics; "html" alone reads as garbled positioned spans
        // (accessibility audit A3).
        output: "htmlAndMathml",
      });
    } catch {
      html = source.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    if (latexCache.size > 4000) latexCache.clear();
    latexCache.set(key, html);
  }
  return html;
}
