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
 *    loads the SVG into an `Image` via a blob URL, draws it to a canvas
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

/** DPI choices for the flattened sheets. */
export const PRINT_IMAGE_DPI_OPTIONS = [150, 200, 300] as const;
export type PrintImageDpi = (typeof PRINT_IMAGE_DPI_OPTIONS)[number];
export const DEFAULT_PRINT_IMAGE_DPI: PrintImageDpi = 200;

/** A saved DPI that is not one of the three choices falls back to 200. */
export function normalizePrintImageDpi(value: unknown): PrintImageDpi {
  return value === 150 || value === 200 || value === 300 ? value : DEFAULT_PRINT_IMAGE_DPI;
}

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
  "--document-ink-85",
  "--document-ink-25",
  "--document-ink-20",
  "--document-ink-16",
  "--document-ink-8",
  "--document-ink-6",
  "--paper-gap",
  "--font-sans-family",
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
};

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
  if (friendly || (themeId !== "neon" && themeId !== "sunset")) return { ...properties };
  return {
    ...properties,
    "--document-ink": "#f1f5f9",
    "--document-muted": "#cbd5e1",
  };
}

/* --------------------------------------------------------------------- *
 * Pure helpers
 * --------------------------------------------------------------------- */

/**
 * Rewrite relative `url(...)` references in CSS text to absolute URLs
 * against `baseUrl`, so they still resolve when the CSS is inlined into
 * an SVG loaded from a blob URL. Absolute, protocol-relative, data: and
 * fragment URLs are left alone.
 */
export function absolutizeCssUrls(css: string, baseUrl: string | undefined): string {
  if (!baseUrl) return css;
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote, raw) => {
    const value = String(raw).trim();
    if (
      !value ||
      value.startsWith("data:") ||
      value.startsWith("#") ||
      value.startsWith("//") ||
      /^[a-z][a-z0-9+.-]*:/i.test(value)
    ) {
      return match;
    }
    try {
      return `url(${quote}${new URL(value, baseUrl).href}${quote})`;
    } catch {
      return match;
    }
  });
}

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);

/**
 * Named HTML entities that can reach the backstop below, mapped to their
 * numeric form — XML knows only amp/lt/gt/quot/apos, so a bare `&nbsp;`
 * (which is how `outerHTML` serializes a non-breaking space) is not
 * well-formed XHTML. An unlisted name degrades to `&amp;name;`: valid
 * XML that prints literally, never a broken image.
 */
const NAMED_ENTITIES: Readonly<Record<string, number>> = {
  nbsp: 160, iexcl: 161, cent: 162, pound: 163, curren: 164, yen: 165,
  brvbar: 166, sect: 167, uml: 168, copy: 169, ordf: 170, laquo: 171,
  not: 172, shy: 173, reg: 174, macr: 175, deg: 176, plusmn: 177,
  sup2: 178, sup3: 179, acute: 180, micro: 181, para: 182, middot: 183,
  cedil: 184, sup1: 185, ordm: 186, raquo: 187, frac14: 188, frac12: 189,
  frac34: 190, iquest: 191, times: 215, divide: 247, ensp: 8194,
  emsp: 8195, thinsp: 8201, zwnj: 8204, zwj: 8205, lrm: 8206, rlm: 8207,
  ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217, sbquo: 8218,
  ldquo: 8220, rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225,
  bull: 8226, hellip: 8230, permil: 8240, prime: 8242, Prime: 8243,
  lsaquo: 8249, rsaquo: 8250, oline: 8254, frasl: 8260, euro: 8364,
  trade: 8482, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595,
  harr: 8596, minus: 8722, lowast: 8727, radic: 8730, infin: 8734,
  cap: 8745, cup: 8746, ne: 8800, equiv: 8801, le: 8804, ge: 8805,
  alpha: 945, beta: 946, gamma: 947, delta: 948, epsilon: 949,
  theta: 952, lambda: 955, mu: 956, pi: 960, sigma: 963, tau: 964,
  phi: 966, omega: 969, Alpha: 913, Beta: 914, Gamma: 915, Delta: 916,
  Theta: 920, Lambda: 923, Pi: 928, Sigma: 931, Phi: 934, Omega: 937,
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
export function toXhtmlFragment(html: string): string {
  const entities = html.replace(
    /&([a-zA-Z][a-zA-Z0-9]+);/g,
    (match, name: string) => {
      if (name === "amp" || name === "lt" || name === "gt" || name === "quot" || name === "apos") {
        return match;
      }
      const code = NAMED_ENTITIES[name];
      return code === undefined ? `&amp;${name};` : `&#${code};`;
    },
  );
  const escaped = entities.replace(
    /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
    "&amp;",
  );
  let out = "";
  let cursor = 0;
  for (;;) {
    const tag = findOpenTag(escaped, cursor);
    if (!tag) break;
    out += escaped.slice(cursor, tag.index);
    const raw = escaped.slice(tag.index, tag.index + tag.length);
    out +=
      VOID_ELEMENTS.has(tag.tag.toLowerCase()) && !tag.selfClosed
        ? `${raw.slice(0, -1)}/>`
        : raw;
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
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/**
 * Merge declarations into the root element's inline `style` attribute
 * (creating it when absent), and make sure the root carries the XHTML
 * namespace the foreignObject content needs. Declarations whose property
 * is `box-shadow` or `border` are dropped from the existing style: the
 * print stylesheet removes both from `.print-page` (`box-shadow: none;
 * border: 0`), and the preview's faint ring must not reach the picture.
 */
export function withRootInlineVars(
  html: string,
  vars: Readonly<Record<string, string>>,
): string {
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
    nextAttrs = nextAttrs.replace(
      styleMatch[0],
      ` style="${escapeStyleAttributeValue(merged)}"`,
    );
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
  const themeId =
    skin.themeId && /^[a-zA-Z0-9-]+$/.test(skin.themeId) ? skin.themeId : undefined;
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
  /** Base URL for absolutizing relative `url(...)` in the CSS. */
  baseUrl?: string;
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
  const properties = { ...input.customProperties, ...PRINT_PINNED_CUSTOM_PROPERTIES };
  // Copied values first: `--exam-soft` / `--exam-border` can arrive as
  // raw `color-mix()` strings, which would poison every gradient that
  // references them on Chromium 109 even after the gradients themselves
  // are resolved below.
  for (const [name, value] of Object.entries(properties)) {
    properties[name] = resolveRuntimeColorMix(value, properties);
  }
  const { html: sheetWithoutStyles, styleTexts } = extractStyleTexts(input.sheetHtml);
  const css = [
    ...input.stylesheetCss.map((text) => absolutizeCssUrls(text, input.baseUrl)),
    ...styleTexts.map((text) => absolutizeCssUrls(text, input.baseUrl)),
  ]
    .map((text) => resolveRuntimeColorMix(text, properties).trim())
    .filter(Boolean)
    .join("\n");
  const sheet = withRootInlineVars(
    toXhtmlFragment(resolveRuntimeColorMix(sheetWithoutStyles, properties)),
    properties,
  );
  const root = input.skin
    ? withPaperSkinWrapper(sheet, input.skin, widthPx, heightPx)
    : sheet;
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
    if (!sheet) continue;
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
 * Browser-only rasterization — needs Image/canvas/blob URLs.
 * --------------------------------------------------------------------- */

export interface RasterizedSheet {
  /** PNG data URL, or null when this sheet fell back to HTML. */
  dataUrl: string | null;
  /** True when the canvas came out blank (or the sheet failed). */
  blank: boolean;
}

/**
 * True when every sampled pixel is fully transparent or near-white — a
 * raster that silently produced an empty page. Sampled, not exhaustive,
 * so it stays cheap on a 300 DPI sheet.
 */
export function isBlankPixelData(
  data: ArrayLike<number>,
  width: number,
  height: number,
): boolean {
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

function loadSvgImage(svg: string): Promise<{ image: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The flattened sheet image failed to load"));
    };
    image.src = url;
  });
}

/**
 * Rasterize one rendered sheet element to a PNG data URL at `dpi`.
 * Throws on SVG load failure or a missing canvas context; returns
 * `{ dataUrl: null, blank: true }` when the canvas comes out blank, so
 * the caller falls back to the HTML sheet for that sheet instead of
 * printing an empty page.
 */
export async function rasterizeSheetElement(
  sheet: HTMLElement,
  skin: HTMLElement,
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
): Promise<RasterizedSheet> {
  const doc = sheet.ownerDocument;
  const serializer = new XMLSerializer();
  const svg = buildPrintSheetSvg({
    sheetHtml: serializer.serializeToString(sheet),
    stylesheetCss: collectSameOriginStylesheetCss(doc),
    customProperties: applyPrintInkFlip(
      collectCustomProperties(getComputedStyle(skin), PRINT_SHEET_CUSTOM_PROPERTIES),
      skin.getAttribute("data-document-theme") ?? undefined,
      skin.classList.contains("print-friendly"),
    ),
    widthPx: dims.width,
    heightPx: dims.height,
    baseUrl: doc.baseURI,
    skin: {
      themeId: skin.getAttribute("data-document-theme") ?? undefined,
      friendly: skin.classList.contains("print-friendly"),
    },
  });
  const { image, url } = await loadSvgImage(svg);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const scale = dpi / 96;
    canvas = doc.createElement("canvas");
    canvas.width = Math.max(1, Math.round(dims.width * scale));
    canvas.height = Math.max(1, Math.round(dims.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context is unavailable");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    let blank = false;
    try {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      blank = isBlankPixelData(pixels.data, canvas.width, canvas.height);
    } catch {
      // A tainted canvas cannot be sampled — assume it is not blank
      // rather than discarding a sheet that may have rendered.
      blank = false;
    }
    return blank ? { dataUrl: null, blank: true } : { dataUrl, blank: false };
  } finally {
    URL.revokeObjectURL(url);
    // Resetting the size frees the bitmap now instead of whenever the
    // collector gets to it — at 300 DPI one sheet's canvas plus its
    // sampled pixels is tens of megabytes, and the next sheet should
    // not have to share the heap with this one.
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Rasterize every sheet, one at a time. A sheet that throws or comes
 * out blank resolves to `{ dataUrl: null }` — the caller prints that
 * sheet as HTML instead. The whole print never fails because one sheet
 * did, and result order always matches sheet order.
 *
 * Sequential on purpose: each sheet in flight holds a full-size canvas,
 * its sampled pixels and its PNG string at once (tens of megabytes at
 * 300 DPI), so flattening a large deck concurrently multiplies that by
 * the sheet count and can take the tab down with it. One at a time
 * bounds the peak to a single sheet plus the finished PNGs the caller
 * is holding anyway; the print takes a little longer and finishes.
 * `rasterizeOne` is injectable so the sequencing is unit-testable in
 * the node environment, where the real worker cannot run.
 */
export async function rasterizeSheetElements(
  sheets: readonly HTMLElement[],
  skin: HTMLElement,
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
  rasterizeOne: typeof rasterizeSheetElement = rasterizeSheetElement,
): Promise<RasterizedSheet[]> {
  const results: RasterizedSheet[] = [];
  for (const sheet of sheets) {
    try {
      results.push(await rasterizeOne(sheet, skin, dims, dpi));
    } catch {
      results.push({ dataUrl: null, blank: true });
    }
  }
  return results;
}
