/**
 * Print-as-image (flattened) for flashcards print — SVG foreignObject
 * rasterization.
 *
 * Fred's printer refuses the standard text HTML, so the studio can
 * flatten each sheet to a PNG and send pictures to the printer instead.
 * No new dependency: html2canvas is out (its color parser chokes on
 * oklch()/color-mix()), and this must work on Chromium 109 (WebView2 on
 * Windows 8.1), where foreignObject → canvas is supported.
 *
 * Two halves, kept separate on purpose:
 *
 * 1. Pure, unit-tested (`buildPrintSheetSvg` and the helpers below) — no
 *    `document`, no canvas, no `Image`. Given a sheet element's serialized
 *    markup, the document's same-origin stylesheet CSS texts, and a map of
 *    CSS custom-property values, it builds the standalone SVG string
 *    (`<svg><foreignObject>…</foreignObject></svg>` with an inlined
 *    `<style>`).
 * 2. Browser-only (`rasterizeSheetElement` / `rasterizeSheetElements`) —
 *    collects the stylesheets and custom properties from the live DOM,
 *    loads the SVG into an `Image` via a data URL, draws it to a canvas
 *    at the chosen DPI, and returns a PNG data URL. This half cannot run
 *    in vitest's node env and is not unit-tested; that is stated plainly,
 *    not faked.
 *
 * Known limits (also surfaced in the studio UI, not hidden):
 * - Rasterized text falls back to system fonts. Google Fonts rules live
 *   in cross-origin stylesheets whose `cssRules` throw on access, so they
 *   are skipped — and even same-origin `@font-face` files cannot load
 *   inside an SVG used as an image (SVG-as-image is self-contained), so
 *   the card font and KaTeX maths fonts never reach the picture.
 * - The inlined CSS keeps its `@media print` rules, but an SVG image is
 *   rendered in a screen-media context, so those rules are inert there.
 *   The custom properties the sheet depends on are therefore copied from
 *   the paper-skin wrapper's computed style onto the cloned sheet root,
 *   and the Tailwind palette variables the print stylesheet pins to light
 *   paper values are pinned the same way here
 *   (`PRINT_PINNED_CUSTOM_PROPERTIES`, mirroring `printStylesheet`).
 * - The theme wash and accent bar hang off ancestor selectors
 *   (`.paper-skin .print-page`, `.paper-skin.paper-theme-* .print-page`
 *   in styles.css), so the clone is wrapped in a recreated paper-skin
 *   ancestor inside the foreignObject — without it a flattened sheet
 *   loses its wash, its sheet bar, and each tile's bar height, while the
 *   HTML print keeps all three.
 * - Those gradients mix the runtime accent with `color-mix()`, which
 *   Chromium 109 (the Windows 8.1 WebView2 floor) drops whole — in the
 *   live preview and in the SVG image alike. The builder therefore
 *   resolves `color-mix(in srgb, …)` over the copied hex variables to
 *   plain `rgba()`/hex before inlining (`resolveRuntimeColorMix`), so
 *   the picture keeps the wash and bar even where the preview cannot
 *   paint them.
 */
import { alphaCssColor, mixCssColors } from "./chromium109-color-mix";
import type { PrintImageDpi } from "./print-image-dpi";

// Re-exported for existing callers/tests; the definitions live in
// print-image-dpi.ts so the studio can normalize a saved DPI without
// statically importing this whole module (see that file).
export {
  PRINT_IMAGE_DPI_OPTIONS,
  DEFAULT_PRINT_IMAGE_DPI,
  normalizePrintImageDpi,
  type PrintImageDpi,
} from "./print-image-dpi";

/**
 * CSS custom properties the flashcards sheet reads from its ancestors —
 * set on the `.paper-skin` wrapper by `DeckFlashcardsPaper` (theme vars
 * from `documentThemeStyle`, identity vars from `paperThemeVars`). They
 * are lost when a single sheet is serialized on its own, so the browser
 * half reads them off the wrapper's computed style and the builder sets
 * them as inline vars on the cloned sheet root inside the SVG.
 */
export const PRINT_SHEET_CUSTOM_PROPERTIES = [
  "--exam-accent-print",
  "--exam-soft",
  "--exam-border",
  "--document-ink",
  "--document-muted",
  "--document-page",
  "--document-surface",
  "--document-accent",
  "--document-body-font",
  "--document-heading-font",
  "--document-line-height",
  "--document-paragraph-gap",
  "--document-title-rule",
  "--document-heading-marker",
  "--document-marker-shape",
  "--document-marker-transform",
  "--document-callout-radius",
  "--document-callout-border",
  "--document-quote-border",
  "--document-quote-style",
  "--document-code-radius",
  "--document-table-style",
  "--document-highlight",
  "--document-highlight-ink",
  "--document-accent-2",
  "--document-brand-lemon",
  "--document-brand-stripe",
  "--document-rule-width",
  "--document-shadow",
  "--document-mono-font",
  "--document-block",
  "--document-block-ink",
  "--document-accent-block",
  "--document-accent-block-ink",
  "--font-display-family",
  "--font-mono-family",
  "--document-ink-85",
  "--document-ink-25",
  "--document-ink-20",
  "--document-ink-16",
  "--document-ink-8",
  "--document-ink-6",
  "--paper-gap",
  "--font-sans-family",
  // Document-theme palette pins set inline on the skin
  // (documentThemeStyle). Without copying these, the raster falls
  // back to generic .paper-skin values and theme tints diverge from
  // preview and HTML print; missing --accent/--surface-2 also left
  // color-mix() over them unresolvable on Chromium 109.
  "--background",
  "--surface",
  "--surface-2",
  "--surface-hover",
  "--popover",
  "--popover-foreground",
  "--secondary",
  "--secondary-foreground",
  "--accent",
  "--accent-foreground",
  "--primary-hover",
  "--success-foreground",
  "--warning-foreground",
  "--destructive-foreground",
  "--destructive-hover",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
] as const;
// `--paper-wash` / `--paper-wash-size` are deliberately absent: the theme
// rules set them on the sheet itself (`.paper-skin.paper-theme-*
// .print-page`), not on the skin wrapper this list is read from, so
// copying them from the wrapper would always come back empty. The
// recreated paper-skin ancestor (see `withPaperSkinWrapper`) lets those
// same rules set them on the cloned sheet, where the tiles inherit them
// exactly as they do live.

/**
 * The palette variables `printStylesheet` pins to light paper values on
 * `.print-page` in print media. Those rules are inert inside an SVG
 * image (screen-media context), so the builder pins the same values as
 * inline vars on the cloned root — otherwise a dark-mode preview would
 * rasterize dark sheets while the real print pins them white. Applied
 * after the collected properties, so they win where they overlap.
 * `--exam-accent` resolves through the collected `--exam-accent-print`,
 * exactly as the print rule does.
 */
export const PRINT_PINNED_CUSTOM_PROPERTIES: Readonly<Record<string, string>> = {
  "--foreground": "#1f2937",
  "--card": "#ffffff",
  "--card-foreground": "#1f2937",
  "--muted": "#eef1f5",
  "--muted-foreground": "#6b7280",
  "--border": "#9ca3af",
  "--input": "#9ca3af",
  "--primary": "#3b5bdb",
  "--primary-foreground": "#ffffff",
  "--success": "#127a4a",
  "--warning": "#a05e0a",
  "--destructive": "#b3261e",
  "--exam-accent": "var(--exam-accent-print, #3b5bdb)",
  // Light values for every newly collected token: friendly neon must
  // not inherit the skin's dark surfaces under dark ink.
  "--background": "#ffffff",
  "--surface": "#ffffff",
  "--surface-2": "#eef1f5",
  "--surface-hover": "#e5e9f0",
  "--popover": "#ffffff",
  "--popover-foreground": "#1f2937",
  "--secondary": "#eef1f5",
  "--secondary-foreground": "#1f2937",
  "--accent": "#e5e9f0",
  "--accent-foreground": "#1f2937",
  "--primary-hover": "#2f4bc4",
  "--success-foreground": "#ffffff",
  "--warning-foreground": "#ffffff",
  "--destructive-foreground": "#ffffff",
  "--destructive-hover": "#8c1d18",
};

/**
 * Dark-wash counterpart of the pins above, mirroring the neon/sunset
 * override in `printStylesheet`. Spreading the light pins over a dark
 * wash defeated the wrapper's dark flip for direct var() uses
 * (primary #3b5bdb on a dark wash instead of print's #93c5fd).
 */
export const PRINT_DARK_PINNED_CUSTOM_PROPERTIES: Readonly<Record<string, string>> = {
  "--foreground": "#f1f5f9",
  "--background": "#1e293b",
  "--card": "#1e293b",
  "--card-foreground": "#f1f5f9",
  "--popover": "#1e293b",
  "--popover-foreground": "#f1f5f9",
  "--muted": "#273549",
  "--muted-foreground": "#cbd5e1",
  "--surface": "#1e293b",
  "--surface-2": "#273549",
  "--surface-hover": "#334155",
  "--secondary": "#273549",
  "--secondary-foreground": "#f1f5f9",
  "--accent": "#334155",
  "--accent-foreground": "#f1f5f9",
  "--border": "#64748b",
  "--input": "#64748b",
  "--primary": "#93c5fd",
  "--primary-foreground": "#0f172a",
  "--success": "#5fd3a5",
  "--warning": "#f2c14e",
  "--destructive": "#ffa198",
  "--exam-accent": "var(--exam-accent-print, #93c5fd)",
};

export function isDarkWashTheme(themeId: string | undefined): boolean {
  return themeId === "neon" || themeId === "sunset";
}

/**
 * The print stylesheet flips the ink light for the dark washes (neon,
 * sunset) — a rule that is likewise inert inside the SVG image. Mirror
 * it here, keyed off the paper-skin's `data-document-theme`, so a neon
 * sheet does not rasterize dark ink on a dark wash. Friendly print
 * strips the wash, so it keeps the dark ink.
 */
export function applyPrintInkFlip(
  properties: Readonly<Record<string, string>>,
  themeId: string | undefined,
  friendly: boolean,
): Record<string, string> {
  const next = { ...properties };
  if (friendly) {
    next["--document-ink"] = "#1f2937";
    next["--document-muted"] = "#6b7280";
  } else if (isDarkWashTheme(themeId)) {
    next["--document-ink"] = "#f1f5f9";
    next["--document-muted"] = "#cbd5e1";
  }
  return withEffectivePrintInk(next, friendly);
}

/**
 * Utility classes such as `text-foreground` do not read
 * `--document-ink`; the print stylesheet maps them onto it in print
 * media, which is inert inside the SVG image. Derive the utility
 * palette from the effective document ink instead. Friendly mode
 * strips the dark wash, so it always keeps the dark palette.
 */
function withEffectivePrintInk(
  properties: Readonly<Record<string, string>>,
  friendly: boolean,
): Record<string, string> {
  const next = { ...properties };
  if (friendly) {
    next["--document-ink"] = "#1f2937";
    next["--document-muted"] = "#6b7280";
    next["--muted"] = "#eef1f5";
  }
  const ink = next["--document-ink"];
  if (ink) {
    next["--foreground"] = ink;
    next["--card-foreground"] = ink;
    if (!friendly) {
      next["--muted"] = `color-mix(in srgb, ${ink} 12%, transparent)`;
    }
  }
  const muted = next["--document-muted"];
  if (muted) next["--muted-foreground"] = muted;
  return next;
}

/* --------------------------------------------------------------------- *
 * Pure helpers
 * --------------------------------------------------------------------- */

/**
 * Remove every non-data, non-fragment `url(...)` from CSS destined for
 * the SVG image. SVG-as-image is self-contained, so external font/image
 * URLs can never load there anyway; leaving them in only risks canvas
 * taint in engines that fetch subresources for foreignObject content.
 * Data URLs (inlined textures) and fragment refs (SVG filters/gradients)
 * are self-contained and stay.
 */
export function stripExternalCssUrls(css: string): string {
  return css
    .replace(/@import\s+(?:url\([^)]*\)|"(?:[^"]*)"|'(?:[^']*)')\s*[^;]*;/gi, "")
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, _quote, raw) => {
      const value = String(raw).trim();
      if (!value || /^data:/i.test(value) || value.startsWith("#")) return match;
      return 'url("data:,")';
    });
}

/**
 * Encode the sheet SVG as a data URL for `Image.src`.
 *
 * NEVER a blob URL: Chrome taints any canvas that draws an SVG image
 * containing `<foreignObject>` when the image came from a blob URL, so
 * `toDataURL` then throws "Tainted canvases may not be exported" for
 * every sheet (verified empirically, Chromium 159: plain-text sheet,
 * blob = tainted, data URL = clean, external CSS/img refs under a
 * data URL do not taint). A data URL keeps the image origin-clean.
 */
/**
 * Remove lone UTF-16 surrogates. Written as a code-unit scan, not a
 * regex: the natural pattern needs lookbehind, which is a parse-time
 * SyntaxError on Safari <16.4 (Monterey WKWebView) and would kill
 * this whole chunk on those machines.
 */
export function stripLoneSurrogates(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i] + text[i + 1];
        i += 1;
      }
      // Lone high surrogate: drop it.
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Lone low surrogate: drop it.
    } else {
      out += text[i];
    }
  }
  return out;
}

export function svgToDataUrl(svg: string): string {
  // encodeURIComponent throws URIError on lone surrogates; stylesheet
  // text is not pre-scrubbed the way sheet HTML is.
  const clean = stripLoneSurrogates(svg);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
}

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

/**
 * Named HTML entities that can reach the backstop below, mapped to their
 * numeric form — XML knows only amp/lt/gt/quot/apos, so a bare `&nbsp;`
 * (which is how `outerHTML` serializes a non-breaking space) is not
 * well-formed XHTML. An unlisted name degrades to `&amp;name;`: valid
 * XML that prints literally, never a broken image.
 */
const NAMED_ENTITIES: Readonly<Record<string, number>> = {
  nbsp: 160,
  iexcl: 161,
  cent: 162,
  pound: 163,
  curren: 164,
  yen: 165,
  brvbar: 166,
  sect: 167,
  uml: 168,
  copy: 169,
  ordf: 170,
  laquo: 171,
  not: 172,
  shy: 173,
  reg: 174,
  macr: 175,
  deg: 176,
  plusmn: 177,
  sup2: 178,
  sup3: 179,
  acute: 180,
  micro: 181,
  para: 182,
  middot: 183,
  cedil: 184,
  sup1: 185,
  ordm: 186,
  raquo: 187,
  frac14: 188,
  frac12: 189,
  frac34: 190,
  iquest: 191,
  times: 215,
  divide: 247,
  ensp: 8194,
  emsp: 8195,
  thinsp: 8201,
  zwnj: 8204,
  zwj: 8205,
  lrm: 8206,
  rlm: 8207,
  ndash: 8211,
  mdash: 8212,
  lsquo: 8216,
  rsquo: 8217,
  sbquo: 8218,
  ldquo: 8220,
  rdquo: 8221,
  bdquo: 8222,
  dagger: 8224,
  Dagger: 8225,
  bull: 8226,
  hellip: 8230,
  permil: 8240,
  prime: 8242,
  Prime: 8243,
  lsaquo: 8249,
  rsaquo: 8250,
  oline: 8254,
  frasl: 8260,
  euro: 8364,
  trade: 8482,
  larr: 8592,
  uarr: 8593,
  rarr: 8594,
  darr: 8595,
  harr: 8596,
  minus: 8722,
  lowast: 8727,
  radic: 8730,
  infin: 8734,
  cap: 8745,
  cup: 8746,
  ne: 8800,
  equiv: 8801,
  le: 8804,
  ge: 8805,
  alpha: 945,
  beta: 946,
  gamma: 947,
  delta: 948,
  epsilon: 949,
  theta: 952,
  lambda: 955,
  mu: 956,
  pi: 960,
  sigma: 963,
  tau: 964,
  phi: 966,
  omega: 969,
  Alpha: 913,
  Beta: 914,
  Gamma: 915,
  Delta: 916,
  Theta: 920,
  Lambda: 923,
  Pi: 928,
  Sigma: 931,
  Phi: 934,
  Omega: 937,
};

interface OpenTag {
  tag: string;
  /** Raw attribute text between the tag name and the closing `>`. */
  attrs: string;
  index: number;
  /** Length of the whole `<…>` span. */
  length: number;
  selfClosed: boolean;
}

/**
 * Find the next start tag at or after `from`, skipping comments and
 * declarations. The scan is quote-aware: a `>` inside an attribute value
 * (`alt="a > b"`) must not end the tag early, which a `[^>]*` regex
 * cannot tell apart from the real end.
 */
function findOpenTag(html: string, from: number): OpenTag | null {
  let i = html.indexOf("<", from);
  while (i !== -1) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      if (end === -1) return null;
      i = html.indexOf("<", end + 3);
      continue;
    }
    const nameMatch = /^<([a-zA-Z][\w-]*)/.exec(html.slice(i, i + 64));
    if (!nameMatch) {
      i = html.indexOf("<", i + 1);
      continue;
    }
    let quote: string | null = null;
    let j = i + nameMatch[0].length;
    for (; j < html.length; j++) {
      const ch = html[j]!;
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
    }
    if (j >= html.length) return null;
    const attrs = html.slice(i + nameMatch[0].length, j);
    return {
      tag: nameMatch[1]!,
      attrs,
      index: i,
      length: j - i + 1,
      selfClosed: /\/\s*$/.test(attrs),
    };
  }
  return null;
}

/**
 * Turn HTML serialization into well-formed XHTML for the foreignObject:
 * self-close void elements (`<br>` → `<br/>`), rewrite named entities to
 * numeric ones, and escape bare `&` characters. The browser half passes
 * `XMLSerializer` output, which is already well-formed — this is the
 * backstop for plain `outerHTML`, which is not.
 */
/** Strip characters XML 1.0 forbids (control chars, lone surrogates
 * from imported deck JSON) — one of them makes the whole SVG image
 * fail to load and every sheet silently falls back. */
export function stripInvalidXmlChars(text: string): string {
  return stripLoneSurrogates(
    // eslint-disable-next-line no-control-regex -- stripping XML-forbidden control chars is the point
    text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ""),
  );
}

export function toXhtmlFragment(html: string): string {
  const entities = stripInvalidXmlChars(html).replace(
    /&([a-zA-Z][a-zA-Z0-9]+);/g,
    (match, name: string) => {
      if (name === "amp" || name === "lt" || name === "gt" || name === "quot" || name === "apos") {
        return match;
      }
      const code = NAMED_ENTITIES[name];
      return code === undefined ? `&amp;${name};` : `&#${code};`;
    },
  );
  const escaped = entities.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
  let out = "";
  let cursor = 0;
  for (;;) {
    const tag = findOpenTag(escaped, cursor);
    if (!tag) break;
    out += escaped.slice(cursor, tag.index);
    const raw = escaped.slice(tag.index, tag.index + tag.length);
    out +=
      VOID_ELEMENTS.has(tag.tag.toLowerCase()) && !tag.selfClosed ? `${raw.slice(0, -1)}/>` : raw;
    cursor = tag.index + tag.length;
  }
  return out + escaped.slice(cursor);
}

/** Split `<style>…</style>` blocks out of serialized markup. */
export function extractStyleTexts(html: string): { html: string; styleTexts: string[] } {
  const styleTexts: string[] = [];
  const stripped = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_match, css: string) => {
    styleTexts.push(css);
    return "";
  });
  return { html: stripped, styleTexts };
}

function escapeStyleAttributeValue(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
}

/**
 * Merge declarations into the root element's inline `style` attribute
 * (creating it when absent), and make sure the root carries the XHTML
 * namespace the foreignObject content needs. Declarations whose property
 * is `box-shadow` or `border` are dropped from the existing style: the
 * print stylesheet removes both from `.print-page` (`box-shadow: none;
 * border: 0`), and the preview's faint ring must not reach the picture.
 */
export function withRootInlineVars(html: string, vars: Readonly<Record<string, string>>): string {
  const entries = Object.entries(vars).filter(([, value]) => value !== "");
  const varDecls = entries.map(([name, value]) => `${name}: ${value}`).join("; ");
  const openTag = findOpenTag(html, 0);
  if (!openTag) return html;
  const { tag, attrs } = openTag;
  let nextAttrs = attrs;
  if (!/\sxmlns\s*=/.test(attrs)) {
    nextAttrs += ` xmlns="http://www.w3.org/1999/xhtml"`;
  }
  const styleMatch = attrs.match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/);
  if (styleMatch) {
    const existing = (styleMatch[1] ?? styleMatch[2] ?? "")
      .split(";")
      .map((decl) => decl.trim())
      .filter(Boolean)
      .filter((decl) => {
        const prop = decl.split(":")[0]?.trim().toLowerCase();
        return prop !== "box-shadow" && prop !== "border";
      });
    const merged = [...existing, ...(varDecls ? [varDecls] : [])].join("; ");
    nextAttrs = nextAttrs.replace(styleMatch[0], ` style="${escapeStyleAttributeValue(merged)}"`);
  } else if (varDecls) {
    nextAttrs += ` style="${escapeStyleAttributeValue(varDecls)}"`;
  }
  return `${html.slice(0, openTag.index)}<${tag}${nextAttrs}>${html.slice(
    openTag.index + openTag.length,
  )}`;
}

/**
 * Resolve `color-mix(in srgb, …)` calls whose colours are known hex
 * values — directly, or through the copied custom properties — to plain
 * `rgba()`/hex that Chromium 109 can paint. The paper wash and accent
 * bar mix the runtime accent (`--exam-accent`, `--exam-border`) this
 * way, and 109 drops a declaration containing `color-mix()` whole, so
 * without this the flattened sheet loses exactly the art the wrapper
 * below restores. Anything unresolvable (an unknown variable, another
 * colour space) is left untouched: modern browsers still render it, and
 * 109 loses no more than it does today.
 */
export function resolveRuntimeColorMix(
  text: string,
  vars: Readonly<Record<string, string>>,
): string {
  return resolveRuntimeColorMixInner(text, vars, new Set());
}

function resolveRuntimeColorMixInner(
  text: string,
  vars: Readonly<Record<string, string>>,
  seen: ReadonlySet<string>,
): string {
  const resolveVar = (name: string, chain: ReadonlySet<string>): string | null => {
    // A variable that (transitively) mixes itself can never resolve;
    // leave the call untouched rather than recursing forever.
    if (chain.has(name)) return null;
    const value = vars[name]?.trim();
    if (!value) return null;
    const next = new Set([...chain, name]);
    const ref = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(value);
    if (ref) return resolveVar(ref[1]!, next);
    // A copied value can itself be a mix (`--exam-soft` falls back to
    // `color-mix(in srgb, <accent> 8%, #ffffff)` with no palette).
    return resolveRuntimeColorMixInner(value, vars, next);
  };
  const colourOf = (token: string): string | null => {
    const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(token);
    return ref ? resolveVar(ref[1]!, seen) : token;
  };
  return text.replace(
    /color-mix\(\s*in\s+srgb\s*,\s*(var\(--[\w-]+\)|#[0-9a-fA-F]{3,8})\s+(\d+(?:\.\d+)?)%\s*,\s*(transparent|var\(--[\w-]+\)|#[0-9a-fA-F]{3,8})(?:\s+(\d+(?:\.\d+)?)%)?\s*\)/g,
    (match, first: string, pct: string, second: string, secondPct?: string) => {
      const firstColour = colourOf(first);
      if (!firstColour) return match;
      if (second === "transparent") {
        return alphaCssColor(firstColour, Number(pct)) ?? match;
      }
      const secondColour = colourOf(second);
      if (!secondColour) return match;
      return (
        mixCssColors(
          firstColour,
          Number(pct),
          secondColour,
          "srgb",
          secondPct === undefined ? undefined : Number(secondPct),
        ) ?? match
      );
    },
  );
}

function mapOutsideCssStringsAndComments(text: string, map: (chunk: string) => string): string {
  let out = "";
  let plainStart = 0;
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    const isComment = char === "/" && text[i + 1] === "*";
    const isString = char === '"' || char === "'";
    if (!isComment && !isString) {
      i += 1;
      continue;
    }
    out += map(text.slice(plainStart, i));
    let end: number;
    if (isComment) {
      const close = text.indexOf("*/", i + 2);
      end = close === -1 ? text.length : close + 2;
    } else {
      end = i + 1;
      while (end < text.length) {
        if (text[end] === "\\") end += 2;
        else if (text[end] === char) {
          end += 1;
          break;
        } else end += 1;
      }
    }
    out += text.slice(i, end);
    i = end;
    plainStart = i;
  }
  return out + map(text.slice(plainStart));
}

function resolveColorMixInCssValue(value: string, vars: Readonly<Record<string, string>>): string {
  return mapOutsideCssStringsAndComments(value, (chunk) => resolveRuntimeColorMix(chunk, vars));
}

function splitCssDeclarations(css: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < css.length) {
    const char = css[i]!;
    if (char === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close === -1 ? css.length : close + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      i += 1;
      while (i < css.length) {
        if (css[i] === "\\") i += 2;
        else if (css[i] === char) {
          i += 1;
          break;
        } else i += 1;
      }
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1);
    else if (char === ";" && depth === 0) {
      parts.push(css.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  parts.push(css.slice(start));
  return parts;
}

function cssDeclarationColon(segment: string): number {
  let depth = 0;
  let i = 0;
  while (i < segment.length) {
    const char = segment[i]!;
    if (char === "/" && segment[i + 1] === "*") {
      const close = segment.indexOf("*/", i + 2);
      i = close === -1 ? segment.length : close + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      i += 1;
      while (i < segment.length) {
        if (segment[i] === "\\") i += 2;
        else if (segment[i] === char) {
          i += 1;
          break;
        } else i += 1;
      }
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1);
    else if (char === ":" && depth === 0) return i;
    i += 1;
  }
  return -1;
}

/**
 * Resolve colour mixes only in CSS declaration values. Selectors,
 * comments, strings, and other CSS text are preserved exactly.
 */
export function resolveColorMixInCssDeclarations(
  css: string,
  vars: Readonly<Record<string, string>>,
): string {
  return splitCssDeclarations(css)
    .map((segment) => {
      const colon = cssDeclarationColon(segment);
      if (colon === -1) return segment;
      return (
        segment.slice(0, colon + 1) + resolveColorMixInCssValue(segment.slice(colon + 1), vars)
      );
    })
    .join(";");
}

function findCssBlock(css: string, openIndex: number): { closeIndex: number; nested: boolean } {
  let depth = 0;
  let nested = false;
  let i = openIndex;
  while (i < css.length) {
    const char = css[i]!;
    if (char === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close === -1 ? css.length : close + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      i += 1;
      while (i < css.length) {
        if (css[i] === "\\") i += 2;
        else if (css[i] === char) {
          i += 1;
          break;
        } else i += 1;
      }
      continue;
    }
    if (char === "{") {
      if (depth > 0) nested = true;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) return { closeIndex: i, nested };
    }
    i += 1;
  }
  return { closeIndex: css.length, nested };
}

export function resolveColorMixInStylesheet(
  css: string,
  vars: Readonly<Record<string, string>>,
): string {
  let out = "";
  let cursor = 0;
  while (cursor < css.length) {
    let openIndex = -1;
    let i = cursor;
    while (i < css.length) {
      const char = css[i]!;
      if (char === "/" && css[i + 1] === "*") {
        const close = css.indexOf("*/", i + 2);
        i = close === -1 ? css.length : close + 2;
        continue;
      }
      if (char === '"' || char === "'") {
        i += 1;
        while (i < css.length) {
          if (css[i] === "\\") i += 2;
          else if (css[i] === char) {
            i += 1;
            break;
          } else i += 1;
        }
        continue;
      }
      if (char === "{") {
        openIndex = i;
        break;
      }
      i += 1;
    }
    if (openIndex === -1) return out + css.slice(cursor);
    const { closeIndex, nested } = findCssBlock(css, openIndex);
    const inner = css.slice(openIndex + 1, closeIndex);
    out += css.slice(cursor, openIndex + 1);
    out += nested
      ? resolveColorMixInStylesheet(inner, vars)
      : resolveColorMixInCssDeclarations(inner, vars);
    if (closeIndex >= css.length) return out;
    out += "}";
    cursor = closeIndex + 1;
  }
  return out;
}

function rewriteStyleAttributes(attrs: string, vars: Readonly<Record<string, string>>): string {
  let out = "";
  let i = 0;
  while (i < attrs.length) {
    const nameMatch = /^[^\s=/>]+/.exec(attrs.slice(i));
    if (!nameMatch) {
      out += attrs[i];
      i += 1;
      continue;
    }
    const name = nameMatch[0];
    let cursor = i + name.length;
    let equals = "";
    while (cursor < attrs.length && /\s/.test(attrs[cursor]!)) cursor += 1;
    if (attrs[cursor] !== "=") {
      out += attrs.slice(i, cursor);
      i = cursor;
      continue;
    }
    equals = attrs.slice(i + name.length, cursor + 1);
    cursor += 1;
    while (cursor < attrs.length && /\s/.test(attrs[cursor]!)) cursor += 1;
    const quote = attrs[cursor] === '"' || attrs[cursor] === "'" ? attrs[cursor]! : "";
    let value: string;
    if (quote) {
      const close = attrs.indexOf(quote, cursor + 1);
      const valueEnd = close === -1 ? attrs.length : close;
      value = attrs.slice(cursor + 1, valueEnd);
      cursor = close === -1 ? attrs.length : close + 1;
    } else {
      const valueMatch = /^[^\s"'=<>`]+/.exec(attrs.slice(cursor));
      value = valueMatch?.[0] ?? "";
      cursor += value.length;
    }
    const nextValue =
      name.toLowerCase() === "style" ? resolveColorMixInCssDeclarations(value, vars) : value;
    const nextQuote = quote || (/\s/.test(nextValue) ? '"' : "");
    out += `${name}${equals}${nextQuote}${nextValue}${nextQuote}`;
    i = cursor;
  }
  return out;
}

/**
 * Resolve colour mixes only in inline `style` attributes (and any
 * embedded stylesheet rules). Text nodes and unrelated attributes
 * that happen to mention `color-mix(...)` are left byte-for-byte.
 */
export function resolveColorMixInInlineStyles(
  html: string,
  vars: Readonly<Record<string, string>>,
): string {
  let out = "";
  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf("<", cursor);
    if (tagStart === -1) return out + html.slice(cursor);
    out += html.slice(cursor, tagStart);
    if (html.startsWith("<!--", tagStart)) {
      const close = html.indexOf("-->", tagStart + 4);
      const end = close === -1 ? html.length : close + 3;
      out += html.slice(tagStart, end);
      cursor = end;
      continue;
    }
    let tagEnd = tagStart + 1;
    let quote = "";
    while (tagEnd < html.length) {
      const char = html[tagEnd]!;
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      tagEnd += 1;
    }
    if (tagEnd >= html.length) return out + html.slice(tagStart);
    const tag = html.slice(tagStart, tagEnd + 1);
    const opening = /^<([A-Za-z][\w:-]*)([\s\S]*?)(\/?)>$/.exec(tag);
    if (!opening) {
      out += tag;
      cursor = tagEnd + 1;
      continue;
    }
    const [, name, attrs, selfClosing] = opening;
    out += `<${name}${rewriteStyleAttributes(attrs!, vars)}${selfClosing}>`;
    cursor = tagEnd + 1;
    if (name!.toLowerCase() === "style" && !selfClosing) {
      const closeMatch = /<\/style\s*>/i.exec(html.slice(cursor));
      if (closeMatch) {
        out += resolveColorMixInStylesheet(html.slice(cursor, cursor + closeMatch.index), vars);
        out += closeMatch[0];
        cursor += closeMatch.index + closeMatch[0].length;
      }
    }
  }
  return out;
}

/** The paper-skin identity a cloned sheet needs around it (see below). */
export interface PrintSheetSkin {
  /** Document theme id, e.g. `classic` — the `paper-theme-*` suffix. */
  themeId?: string;
  /** Print-friendly mode strips the wash but keeps the accent bar. */
  friendly?: boolean;
}

/**
 * Recreate the paper-skin ancestor the sheet was serialized away from.
 * The wash, the sheet accent bar, the multi-card tile bar height, the
 * print-friendly wash strip and the dark-wash ink flip all hang off
 * `.paper-skin` / `.paper-theme-*` ancestor selectors in styles.css, so
 * a bare cloned sheet matches none of them and flattens plainer than it
 * prints. The wrapper is exactly the sheet's size, so it cannot shift
 * the layout it wraps.
 */
export function withPaperSkinWrapper(
  html: string,
  skin: PrintSheetSkin,
  widthPx: number,
  heightPx: number,
): string {
  const themeId = skin.themeId && /^[a-zA-Z0-9-]+$/.test(skin.themeId) ? skin.themeId : undefined;
  const classes = [
    "paper-skin",
    themeId ? `paper-theme-${themeId}` : null,
    skin.friendly ? "print-friendly" : null,
  ]
    .filter(Boolean)
    .join(" ");
  const themeAttr = themeId ? ` data-document-theme="${themeId}"` : "";
  return (
    `<div xmlns="http://www.w3.org/1999/xhtml" class="${classes}"${themeAttr} ` +
    `style="width: ${widthPx}px; height: ${heightPx}px">${html}</div>`
  );
}

export interface BuildPrintSheetSvgInput {
  /** Serialized sheet markup — `XMLSerializer` output preferred. */
  sheetHtml: string;
  /** Same-origin stylesheet CSS texts, in document order. */
  stylesheetCss: readonly string[];
  /** Custom-property values copied from the paper-skin wrapper. */
  customProperties: Readonly<Record<string, string>>;
  /** Sheet size in CSS px (96dpi) — the SVG and foreignObject size. */
  widthPx: number;
  heightPx: number;
  /**
   * The live sheet's paper-skin identity. When present the clone is
   * wrapped in a recreated ancestor so the theme wash and accent bar
   * survive flattening; absent keeps the bare sheet (older callers).
   */
  skin?: PrintSheetSkin;
}

/**
 * Build the standalone SVG string for one sheet. Stylesheets (plus any
 * `<style>` blocks already inside the serialized sheet subtree, e.g. the
 * `printStylesheet(dims)` block the paper component injects) are inlined
 * in a single CDATA `<style>`; the sheet root carries the XHTML
 * namespace and the copied custom properties inline, wrapped in the
 * recreated paper-skin ancestor when the caller supplies one.
 */
export function buildPrintSheetSvg(input: BuildPrintSheetSvgInput): string {
  const { widthPx, heightPx } = input;
  if (!Number.isFinite(widthPx) || !Number.isFinite(heightPx) || widthPx <= 0 || heightPx <= 0) {
    throw new Error(`Invalid sheet size ${widthPx}x${heightPx}`);
  }
  const friendly = input.skin?.friendly === true;
  const darkWash = !friendly && isDarkWashTheme(input.skin?.themeId);
  // Ink flip inside the builder too (idempotent): a neon sheet must
  // never rasterize dark ink on a dark wash just because collection
  // returned empty ink or a caller forgot applyPrintInkFlip.
  const properties = applyPrintInkFlip(
    {
      ...input.customProperties,
      ...(darkWash ? PRINT_DARK_PINNED_CUSTOM_PROPERTIES : PRINT_PINNED_CUSTOM_PROPERTIES),
    },
    input.skin?.themeId,
    friendly,
  );
  // Copied values first: `--exam-soft` / `--exam-border` can arrive as
  // raw `color-mix()` strings, which would poison every gradient that
  // references them on Chromium 109 even after the gradients themselves
  // are resolved below.
  for (const [name, value] of Object.entries(properties)) {
    properties[name] = stripExternalCssUrls(resolveColorMixInCssValue(value, properties));
  }
  const { html: sheetWithoutStyles, styleTexts } = extractStyleTexts(input.sheetHtml);
  // External url()s cannot load inside an SVG image and only risk
  // canvas taint; strip them (data:/fragment refs stay).
  const css = [...input.stylesheetCss, ...styleTexts]
    .map(stripExternalCssUrls)
    .map((text) => resolveColorMixInStylesheet(text, properties).trim())
    .filter(Boolean)
    .join("\n");
  const sheet = withRootInlineVars(
    toXhtmlFragment(resolveColorMixInInlineStyles(sheetWithoutStyles, properties)),
    properties,
  );
  const root = input.skin ? withPaperSkinWrapper(sheet, input.skin, widthPx, heightPx) : sheet;
  const styleBlock = css
    ? `<style><![CDATA[${css.replace(/\]\]>/g, "]]]]><![CDATA[>")}]]></style>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" ` +
    `viewBox="0 0 ${widthPx} ${heightPx}">${styleBlock}` +
    `<foreignObject x="0" y="0" width="${widthPx}" height="${heightPx}">${root}</foreignObject></svg>`
  );
}

/* --------------------------------------------------------------------- *
 * DOM collectors — need a document; not runnable in vitest's node env.
 * --------------------------------------------------------------------- */

/**
 * CSS text of every same-origin stylesheet, in document order. A sheet
 * whose `cssRules` access throws is cross-origin (e.g. Google Fonts) and
 * is skipped — that is the documented system-font fallback, not an error.
 * Inline `<style>` elements are same-origin sheets too, so the paper
 * component's injected `printStylesheet(dims)` block comes along here.
 * Pass a fake `{ styleSheets: [...] }` in tests to exercise the skip.
 */
export function collectSameOriginStylesheetCss(doc: Document): string[] {
  const out: string[] = [];
  const sheets = doc.styleSheets;
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i];
    if (!sheet || sheet.disabled) continue;
    // A media="print" sheet's bare rules would apply in the SVG's
    // screen context — the opposite of print behaviour. Skip sheets
    // that do not match screen/all.
    const media = sheet.media?.mediaText?.trim().toLowerCase();
    if (media && media !== "all" && !/(^|,)\s*(screen|all)\b/.test(media)) {
      continue;
    }
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      const texts: string[] = [];
      for (let j = 0; j < rules.length; j++) {
        texts.push(rules[j]?.cssText ?? "");
      }
      const joined = texts.join("\n").trim();
      if (joined) out.push(joined);
    } catch {
      // Cross-origin stylesheet — skip it.
      continue;
    }
  }
  return out;
}

/**
 * Read the listed custom properties off a computed style (the
 * paper-skin wrapper's), skipping any that resolve empty.
 */
export function collectCustomProperties(
  computed: CSSStyleDeclaration,
  names: readonly string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = computed.getPropertyValue(name).trim();
    if (value) out[name] = value;
  }
  return out;
}

/* --------------------------------------------------------------------- *
 * Browser-only rasterization — needs Image/canvas.
 * --------------------------------------------------------------------- */

/** Hard canvas ceilings: custom paper reaches 1200x1200mm, which at
 * 300 DPI is a ~200MP / ~800MB bitmap — allocation failure, silent
 * clamping, or a dead tab. Cap side and area, stepping the effective
 * DPI down instead; the sheet still prints, just softer. */
export const MAX_RASTER_SIDE_PX = 8192;
export const MAX_RASTER_PIXELS = 32_000_000;

export interface RasterCanvasPlan {
  width: number;
  height: number;
  effectiveDpi: number;
  downscaled: boolean;
}

export function planRasterCanvas(
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
): RasterCanvasPlan {
  if (
    !Number.isFinite(dims.width) ||
    !Number.isFinite(dims.height) ||
    dims.width <= 0 ||
    dims.height <= 0
  ) {
    throw new Error(`Invalid sheet size ${dims.width}x${dims.height}`);
  }
  let scale = dpi / 96;
  const sideScale = Math.min(
    MAX_RASTER_SIDE_PX / (dims.width * scale),
    MAX_RASTER_SIDE_PX / (dims.height * scale),
    1,
  );
  scale *= sideScale;
  const area = dims.width * scale * (dims.height * scale);
  if (area > MAX_RASTER_PIXELS) scale *= Math.sqrt(MAX_RASTER_PIXELS / area);
  const width = Math.max(1, Math.floor(dims.width * scale));
  const height = Math.max(1, Math.floor(dims.height * scale));
  return {
    width,
    height,
    effectiveDpi: Math.round(scale * 96),
    downscaled: scale < dpi / 96 - 1e-9,
  };
}

/** Oversized canvases can yield "data:," — truthy, but a broken page. */
export function isValidPngDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("data:image/png;base64,") &&
    value.length > "data:image/png;base64,".length + 16
  );
}

/**
 * Inline-style background/mask images: a non-data url() cannot load
 * inside the SVG image, so the sheet would silently lose it (and in
 * some engines taint the canvas). Checked against actual `style`
 * attribute values collected from the sheet copy's elements, never
 * against serialized markup: card text can literally contain
 * `style="background:url(x)"`, the serializer leaves quotes unescaped
 * in text nodes, and a markup scan would false-positive that text
 * into the HTML fallback.
 */
export function hasExternalInlineStyleUrl(
  styleValues: Iterable<string | null | undefined>,
): boolean {
  for (const style of styleValues) {
    if (!style) continue;
    for (const url of style.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      const value = (url[2] ?? "").trim();
      if (value && !/^data:/i.test(value) && !value.startsWith("#")) return true;
    }
  }
  return false;
}

/**
 * SVG-as-image is self-contained: non-data <img>, <canvas> bitmaps and
 * external <use> render as nothing, silently. Detect them so the
 * sheet falls back to HTML (which prints them) instead of losing
 * content. Inline SVG and data: images flatten fine. Inline styles
 * are checked separately on the DOM (hasExternalInlineStyleUrl), so
 * literal card text mentioning a style attribute cannot match here.
 */
export function hasUnflattenableResources(html: string): boolean {
  if (/<canvas[\s>]/i.test(html)) return true;
  if (/<(?:iframe|object|embed|video|link)[\s>]/i.test(html)) return true;
  // SVG <image> elements referencing anything but inline data.
  for (const match of html.matchAll(
    /<image\b[^>]*(?:href|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
  )) {
    const href = (match[1] ?? match[2] ?? "").trim();
    if (href && !/^data:/i.test(href)) return true;
  }
  if (/<img\b[^>]*\bsrcset\s*=/i.test(html)) return true;
  for (const match of html.matchAll(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const src = (match[1] ?? match[2] ?? "").trim();
    if (src && !/^data:/i.test(src)) return true;
  }
  for (const match of html.matchAll(
    /<use\b[^>]*(?:href|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
  )) {
    const href = (match[1] ?? match[2] ?? "").trim();
    if (href && !href.startsWith("#")) return true;
  }
  return false;
}

export interface RasterizedSheet {
  /** PNG data URL, or null when this sheet fell back to HTML. */
  dataUrl: string | null;
  /** True when the canvas came out blank (or the sheet failed). */
  blank: boolean;
  /** Why it fell back, when it did — surfaced/logged, never swallowed. */
  error?: string;
  /** DPI actually used (after caps / retry step-down). */
  dpiUsed?: number;
  /** True when the canvas cap softened this sheet below the pick. */
  downscaled?: boolean;
  attempts?: number;
}

export interface RasterizeProgress {
  done: number;
  total: number;
  fallbackCount: number;
}

export interface RasterizeOptions {
  onProgress?: (progress: RasterizeProgress) => void;
  /** Per-sheet SVG load timeout; a hung sheet falls back to HTML. */
  timeoutMs?: number;
}

/**
 * True when every sampled pixel is fully transparent or near-white — a
 * raster that silently produced an empty page. Sampled, not exhaustive,
 * so it stays cheap on a 300 DPI sheet.
 */
export function isBlankPixelData(data: ArrayLike<number>, width: number, height: number): boolean {
  const total = width * height;
  if (total <= 0) return true;
  const step = Math.max(1, Math.floor(total / 2048));
  for (let i = 0; i < total; i += step) {
    const offset = i * 4;
    const alpha = data[offset + 3] ?? 0;
    if (alpha === 0) continue;
    const red = data[offset] ?? 0;
    const green = data[offset + 1] ?? 0;
    const blue = data[offset + 2] ?? 0;
    if (red < 250 || green < 250 || blue < 250) return false;
  }
  return true;
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The operation was aborted", "AbortError");
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError(signal);
}

export const DEFAULT_RASTER_TIMEOUT_MS = 30_000;

function loadSvgImage(
  svg: string,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_RASTER_TIMEOUT_MS,
): Promise<{ image: HTMLImageElement }> {
  throwIfAborted(signal);
  // Data URL, never blob: see svgToDataUrl — blob-URL foreignObject
  // SVGs taint the canvas in Chrome and every sheet fails to export.
  const url = svgToDataUrl(svg);
  const image = new Image();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      image.onload = null;
      image.onerror = null;
      reject(new Error(`Flattening timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      image.onload = null;
      image.onerror = null;
      reject(abortError(signal!));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.onload = () => {
      cleanup();
      resolve({ image });
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("The flattened sheet image failed to load"));
    };
    image.src = url;
  });
}

/** Stylesheet CSS + custom properties, collected once per run.
 * Re-collecting (and re-transforming) the whole app CSS per sheet was
 * O(sheets x CSS) string work and let sheets snapshot different CSS
 * mid-run. */
export interface PreparedRasterSnapshot {
  stylesheetCss: string[];
  customProperties: Record<string, string>;
  themeId?: string;
  friendly: boolean;
}

export function prepareRasterSnapshot(doc: Document, skin: HTMLElement): PreparedRasterSnapshot {
  const themeId = skin.getAttribute("data-document-theme") ?? undefined;
  const friendly = skin.classList.contains("print-friendly");
  return {
    stylesheetCss: collectSameOriginStylesheetCss(doc),
    customProperties: applyPrintInkFlip(
      collectCustomProperties(getComputedStyle(skin), PRINT_SHEET_CUSTOM_PROPERTIES),
      themeId,
      friendly,
    ),
    themeId,
    friendly,
  };
}

/** Blank check on a <=256px downscale, before paying PNG encode.
 * Full-canvas getImageData copied 35-70MB to sample ~2048 pixels. */
function canvasLooksBlank(doc: Document, canvas: HTMLCanvasElement): boolean {
  const scale = Math.min(1, 256 / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * scale));
  const h = Math.max(1, Math.round(canvas.height * scale));
  const sample = doc.createElement("canvas");
  try {
    sample.width = w;
    sample.height = h;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(canvas, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    return isBlankPixelData(pixels.data, w, h);
  } catch {
    return false; // tainted/unreadable: assume rendered, safe direction
  } finally {
    sample.width = 0;
    sample.height = 0;
  }
}

/**
 * Rasterize one rendered sheet element to a PNG data URL at `dpi`
 * (capped by planRasterCanvas). Throws on SVG load failure/timeout or
 * a missing canvas context; returns `{ dataUrl: null, blank: true }`
 * when the canvas comes out blank or the sheet carries resources an
 * SVG image cannot load, so the caller falls back to HTML for that
 * sheet instead of printing an empty or incomplete page.
 */
export async function rasterizeSheetElement(
  sheet: HTMLElement,
  skin: HTMLElement,
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
  signal?: AbortSignal,
  snapshot?: PreparedRasterSnapshot,
  timeoutMs: number = DEFAULT_RASTER_TIMEOUT_MS,
): Promise<RasterizedSheet> {
  throwIfAborted(signal);
  const doc = sheet.ownerDocument;
  const snap = snapshot ?? prepareRasterSnapshot(doc, skin);
  const serializer = new XMLSerializer();
  const sheetCopy = sheet.cloneNode(true) as HTMLElement;
  sheetCopy.querySelectorAll(".print-hide").forEach((node) => node.remove());
  // Actual style attributes only (root included), read before
  // serialization so card text cannot pose as a style attribute.
  const inlineStyles = [sheetCopy, ...sheetCopy.querySelectorAll("*")].map((node) =>
    node.getAttribute("style"),
  );
  const sheetHtml = serializer.serializeToString(sheetCopy);
  if (hasExternalInlineStyleUrl(inlineStyles) || hasUnflattenableResources(sheetHtml)) {
    return {
      dataUrl: null,
      blank: true,
      error: "Sheet contains images an image-print cannot carry",
      dpiUsed: dpi,
      attempts: 1,
    };
  }
  const svg = buildPrintSheetSvg({
    sheetHtml,
    stylesheetCss: snap.stylesheetCss,
    customProperties: snap.customProperties,
    widthPx: dims.width,
    heightPx: dims.height,
    skin: { themeId: snap.themeId, friendly: snap.friendly },
  });
  const { image } = await loadSvgImage(svg, signal, timeoutMs);
  let canvas: HTMLCanvasElement | null = null;
  try {
    throwIfAborted(signal);
    const plan = planRasterCanvas(dims, dpi);
    canvas = doc.createElement("canvas");
    canvas.width = plan.width;
    canvas.height = plan.height;
    // Browsers silently clamp oversized canvases; verify the size we
    // asked for is the size we got, or the sheet prints squashed.
    if (canvas.width !== plan.width || canvas.height !== plan.height) {
      throw new Error(
        `Canvas clamped to ${canvas.width}x${canvas.height} (wanted ${plan.width}x${plan.height})`,
      );
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context is unavailable");
    // Paper is opaque: transparent regions must not reach the printer
    // as transparency (some drivers render it black).
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    throwIfAborted(signal);
    if (canvasLooksBlank(doc, canvas)) {
      return {
        dataUrl: null,
        blank: true,
        error: "Flattened sheet came out blank",
        dpiUsed: plan.effectiveDpi,
        downscaled: plan.downscaled,
        attempts: 1,
      };
    }
    let dataUrl: string;
    try {
      dataUrl = canvas.toDataURL("image/png");
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "SecurityError") {
        throw error; // OOM etc: the lower-DPI retry exists for these
      }
      // SecurityError: tainted canvas (some engines taint on any
      // foreignObject SVG). Deterministic — retrying at lower DPI
      // answers identically, so name it for the no-retry filter and
      // let the caller print this sheet as HTML.
      return {
        dataUrl: null,
        blank: true,
        error: "Browser blocked exporting the flattened sheet (tainted canvas)",
        dpiUsed: plan.effectiveDpi,
        downscaled: plan.downscaled,
        attempts: 1,
      };
    }
    if (!isValidPngDataUrl(dataUrl)) {
      return {
        dataUrl: null,
        blank: true,
        error: "Flattened sheet produced no image data",
        dpiUsed: plan.effectiveDpi,
        downscaled: plan.downscaled,
        attempts: 1,
      };
    }
    return {
      dataUrl,
      blank: false,
      dpiUsed: plan.effectiveDpi,
      downscaled: plan.downscaled,
      attempts: 1,
    };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

const RETRY_DPI: Partial<Record<PrintImageDpi, PrintImageDpi>> = {
  300: 200,
  200: 150,
};

/**
 * Rasterize every sheet, one at a time, with one retry at the next
 * lower DPI when a sheet throws or comes out blank (memory failures
 * are the common case and step-down is the obvious recovery). A sheet
 * that still fails resolves to `{ dataUrl: null, error }` — the
 * caller prints that sheet as HTML and can say why. Order always
 * matches sheet order; progress fires after each sheet and the loop
 * yields so progress/cancel stay responsive on large decks.
 * `rasterizeOne` is injectable for node-env tests.
 */
export async function rasterizeSheetElements(
  sheets: readonly HTMLElement[],
  skin: HTMLElement,
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
  rasterizeOne: typeof rasterizeSheetElement = rasterizeSheetElement,
  signal?: AbortSignal,
  options: RasterizeOptions = {},
): Promise<RasterizedSheet[]> {
  const results: RasterizedSheet[] = [];
  let fallbackCount = 0;
  // One CSS/vars snapshot for the whole run (real worker only; the
  // injected test worker gets undefined and fakes its own world).
  let snapshot: PreparedRasterSnapshot | undefined;
  if (rasterizeOne === rasterizeSheetElement && sheets.length > 0) {
    const doc = sheets[0]!.ownerDocument;
    // Local fonts/KaTeX must be settled before snapshotting, bounded
    // so a stuck font load cannot hang the print.
    try {
      await Promise.race([
        doc.fonts?.ready ?? Promise.resolve(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    } catch {
      // Font readiness is best-effort.
    }
    throwIfAborted(signal);
    snapshot = prepareRasterSnapshot(doc, skin);
  }
  for (const sheet of sheets) {
    throwIfAborted(signal);
    let result: RasterizedSheet;
    try {
      result = await rasterizeOne(sheet, skin, dims, dpi, signal, snapshot, options.timeoutMs);
    } catch (error) {
      if (signal?.aborted) throw error;
      result = {
        dataUrl: null,
        blank: true,
        error: error instanceof Error ? error.message : String(error),
        attempts: 1,
      };
    }
    const retryDpi = RETRY_DPI[dpi];
    // Deterministic failures (timeout, unflattenable resources,
    // invalid size) answer identically at lower DPI — retrying only
    // doubles the stall. Retry is for memory/blank class failures.
    const deterministic =
      result.error !== undefined &&
      /timed out|cannot carry|Invalid sheet size|tainted canvas/i.test(result.error);
    if (!result.dataUrl && retryDpi && !deterministic && !signal?.aborted) {
      try {
        const retried = await rasterizeOne(
          sheet,
          skin,
          dims,
          retryDpi,
          signal,
          snapshot,
          options.timeoutMs,
        );
        if (retried.dataUrl) {
          result = { ...retried, attempts: 2 };
        } else {
          result = { ...result, attempts: 2, error: retried.error ?? result.error };
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        result = {
          ...result,
          attempts: 2,
          error: error instanceof Error ? error.message : result.error,
        };
      }
    }
    if (!result.dataUrl) fallbackCount += 1;
    results.push(result);
    options.onProgress?.({
      done: results.length,
      total: sheets.length,
      fallbackCount,
    });
    // Yield so progress paints and Cancel stays clickable; the sync
    // phases inside a sheet otherwise starve the UI for whole decks.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return results;
}
