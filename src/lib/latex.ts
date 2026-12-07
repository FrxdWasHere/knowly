import katex from "katex";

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
        output: "html",
      });
    } catch {
      html = source.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    if (latexCache.size > 4000) latexCache.clear();
    latexCache.set(key, html);
  }
  return html;
}
