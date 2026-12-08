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
 */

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
  "--document-body-font",
  "--document-heading-font",
  "--font-sans-family",
] as const;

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

const VOID_ELEMENTS =
  "area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr";

/**
 * Turn HTML serialization into well-formed XHTML for the foreignObject:
 * self-close void elements (`<br>` → `<br/>`) and escape bare `&`
 * characters (entity references are left alone). The browser half passes
 * `XMLSerializer` output, which is already well-formed — this is the
 * backstop for plain `outerHTML`, which is not.
 */
export function toXhtmlFragment(html: string): string {
  const escaped = html.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
  return escaped.replace(
    new RegExp(`<(${VOID_ELEMENTS})((?:\\s[^>]*?)?)(/?)>`, "gi"),
    (_match, tag: string, attrs: string, slash: string) =>
      slash === "/" ? `<${tag}${attrs}/>` : `<${tag}${attrs}/>`,
  );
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
  const openTag = html.match(/<([a-zA-Z][\w-]*)((?:\s[^>]*?)?)>/);
  if (!openTag || openTag.index === undefined) return html;
  const [full, tag, attrsRaw] = openTag;
  const attrs = attrsRaw ?? "";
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
    openTag.index + full.length,
  )}`;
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
}

/**
 * Build the standalone SVG string for one sheet. Stylesheets (plus any
 * `<style>` blocks already inside the serialized sheet subtree, e.g. the
 * `printStylesheet(dims)` block the paper component injects) are inlined
 * in a single CDATA `<style>`; the sheet root carries the XHTML
 * namespace and the copied custom properties inline.
 */
export function buildPrintSheetSvg(input: BuildPrintSheetSvgInput): string {
  const { widthPx, heightPx } = input;
  const { html: sheetWithoutStyles, styleTexts } = extractStyleTexts(input.sheetHtml);
  const css = [
    ...input.stylesheetCss.map((text) => absolutizeCssUrls(text, input.baseUrl)),
    ...styleTexts.map((text) => absolutizeCssUrls(text, input.baseUrl)),
  ]
    .map((text) => text.trim())
    .filter(Boolean)
    .join("\n");
  const properties = { ...input.customProperties, ...PRINT_PINNED_CUSTOM_PROPERTIES };
  const root = withRootInlineVars(toXhtmlFragment(sheetWithoutStyles), properties);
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
  });
  const { image, url } = await loadSvgImage(svg);
  try {
    const scale = dpi / 96;
    const canvas = doc.createElement("canvas");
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
  }
}

/**
 * Rasterize every sheet. A sheet that throws or comes out blank resolves
 * to `{ dataUrl: null }` — the caller prints that sheet as HTML instead.
 * The whole print never fails because one sheet did.
 */
export async function rasterizeSheetElements(
  sheets: readonly HTMLElement[],
  skin: HTMLElement,
  dims: { width: number; height: number },
  dpi: PrintImageDpi,
): Promise<RasterizedSheet[]> {
  return Promise.all(
    sheets.map(async (sheet) => {
      try {
        return await rasterizeSheetElement(sheet, skin, dims, dpi);
      } catch {
        return { dataUrl: null, blank: true };
      }
    }),
  );
}
