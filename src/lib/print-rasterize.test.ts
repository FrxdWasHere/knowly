/**
 * Print-as-image — unit tests for the pure SVG builder and helpers in
 * print-rasterize.ts.
 *
 * The browser half (`rasterizeSheetElement`, which needs `Image`,
 * canvas and blob URLs) cannot run in vitest's node env and is not
 * tested here — that is stated, not faked. The DOM collectors are
 * exercised with fake document/style objects instead of a real DOM.
 */
import { describe, expect, it } from "vitest";

import {
  absolutizeCssUrls,
  applyPrintInkFlip,
  buildPrintSheetSvg,
  collectCustomProperties,
  collectSameOriginStylesheetCss,
  extractStyleTexts,
  isBlankPixelData,
  normalizePrintImageDpi,
  PRINT_PINNED_CUSTOM_PROPERTIES,
  toXhtmlFragment,
  withRootInlineVars,
} from "./print-rasterize";

describe("buildPrintSheetSvg", () => {
  const sheetHtml =
    `<div class="print-page deck-flashcards" style="width: 396px; height: 559px;">` +
    `<p style="color: var(--exam-accent)">Card 1 of 2 · Front</p></div>`;

  it("sizes the SVG and foreignObject to the sheet dims with the right namespaces", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 396,
      heightPx: 559,
    });
    expect(svg).toContain(`<svg xmlns="http://www.w3.org/2000/svg" width="396" height="559" viewBox="0 0 396 559">`);
    expect(svg).toContain(`<foreignObject x="0" y="0" width="396" height="559">`);
    // The content root carries the XHTML namespace foreignObject needs.
    expect(svg).toContain(`<div class="print-page deck-flashcards"`);
    expect(svg).toContain(`xmlns="http://www.w3.org/1999/xhtml"`);
    expect(svg).toContain("Card 1 of 2 · Front");
  });

  it("inlines same-origin stylesheet CSS into a CDATA style block", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [".print-page { background: #fff; }", ".text-foreground { color: #1f2937; }"],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).toContain("<style><![CDATA[.print-page { background: #fff; }");
    expect(svg).toContain(".text-foreground { color: #1f2937; }");
    expect(svg).toContain("]]></style>");
  });

  it("keeps a <style> block from inside the serialized sheet subtree", () => {
    const withStyle =
      `<div class="print-page"><style>@media print { @page { size: 396px 559px; margin: 0; } }</style>` +
      `<p>Hello</p></div>`;
    const svg = buildPrintSheetSvg({
      sheetHtml: withStyle,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 396,
      heightPx: 559,
    });
    // The injected printStylesheet(dims) block survives serialization.
    expect(svg).toContain("@page { size: 396px 559px; margin: 0; }");
    // …and is hoisted into the SVG-level style, not left inside the body.
    expect(svg).not.toContain(`<div class="print-page"><style>`);
  });

  it("copies ancestor custom properties onto the cloned sheet root", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [],
      customProperties: {
        "--exam-accent": "#3b5bdb",
        "--document-ink": "#1f2937",
        "--document-body-font": '"DM Sans", sans-serif',
      },
      widthPx: 100,
      heightPx: 100,
    });
    // Merged into the existing inline style, keeping width/height. The
    // collected --exam-accent is overridden by the pinned var() reference
    // (it resolves through --exam-accent-print, as in printStylesheet).
    expect(svg).toContain(
      `style="width: 396px; height: 559px; --exam-accent: var(--exam-accent-print, #3b5bdb); --document-ink: #1f2937;`,
    );
    // A font stack with double quotes is attribute-escaped, not broken.
    expect(svg).toContain(`--document-body-font: &quot;DM Sans&quot;, sans-serif`);
  });

  it("pins the print palette over collected values, like printStylesheet does", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [],
      customProperties: { "--card": "#111827", "--exam-accent-print": "#5b7cfa" },
      widthPx: 100,
      heightPx: 100,
    });
    // The collected dark --card loses to the light print pin…
    expect(svg).toContain("--card: #ffffff");
    expect(svg).not.toContain("--card: #111827");
    // …while --exam-accent resolves through the collected print accent.
    expect(svg).toContain("--exam-accent: var(--exam-accent-print, #3b5bdb)");
    expect(svg).toContain("--exam-accent-print: #5b7cfa");
  });

  it("drops the preview's box-shadow and border from the sheet root", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml:
        `<div class="print-page" style="width: 100px; height: 100px; box-shadow: 0 24px 60px -34px rgba(0, 0, 0, 0.42); border: 1px solid rgba(0, 0, 0, 0.12);">x</div>`,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).not.toContain("box-shadow");
    expect(svg).not.toContain("rgba(0, 0, 0, 0.12)");
    expect(svg).toContain("width: 100px; height: 100px");
  });

  it("absolutizes relative font/image URLs against the base URL", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [`@font-face { src: url(/fonts/katex.woff2); } .a { background: url(img/bg.png); }`],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
      baseUrl: "https://example.test/decks/1/flashcards",
    });
    expect(svg).toContain("url(https://example.test/fonts/katex.woff2)");
    expect(svg).toContain("url(https://example.test/decks/1/img/bg.png)");
  });

  it("omits the style block when there is no CSS at all", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: ["  "],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).not.toContain("<style>");
  });
});

describe("toXhtmlFragment", () => {
  it("self-closes void elements and escapes bare ampersands", () => {
    const out = toXhtmlFragment(`<p>Fish &amp; Chips & Salsa<br><img src="a.png"></p>`);
    expect(out).toBe(`<p>Fish &amp; Chips &amp; Salsa<br/><img src="a.png"/></p>`);
  });

  it("leaves already self-closed tags and entities alone", () => {
    const out = toXhtmlFragment(`<p>A &lt; B<br/>C &#65;</p>`);
    expect(out).toBe(`<p>A &lt; B<br/>C &#65;</p>`);
  });
});

describe("extractStyleTexts", () => {
  it("hoists style blocks out of the markup", () => {
    const { html, styleTexts } = extractStyleTexts(
      `<div><style>.a { color: red; }</style><p>x</p><style>.b{}</style></div>`,
    );
    expect(html).toBe(`<div><p>x</p></div>`);
    expect(styleTexts).toEqual([".a { color: red; }", ".b{}"]);
  });
});

describe("withRootInlineVars", () => {
  it("adds xmlns and a style attribute to a bare root", () => {
    const out = withRootInlineVars(`<div class="print-page">x</div>`, {
      "--exam-accent": "#3b5bdb",
    });
    expect(out).toBe(
      `<div class="print-page" xmlns="http://www.w3.org/1999/xhtml" style="--exam-accent: #3b5bdb">x</div>`,
    );
  });

  it("keeps an existing xmlns and merges into an existing style", () => {
    const out = withRootInlineVars(
      `<div xmlns="http://www.w3.org/1999/xhtml" style="width: 10px">x</div>`,
      { "--card": "#fff" },
    );
    expect(out).toBe(
      `<div xmlns="http://www.w3.org/1999/xhtml" style="width: 10px; --card: #fff">x</div>`,
    );
    expect(out.match(/xmlns=/g)).toHaveLength(1);
  });

  it("skips empty values", () => {
    expect(withRootInlineVars(`<div>x</div>`, { "--exam-accent": "" })).toBe(
      `<div xmlns="http://www.w3.org/1999/xhtml">x</div>`,
    );
  });
});

describe("absolutizeCssUrls", () => {
  it("rewrites relative URLs and leaves absolute/data/fragment URLs alone", () => {
    const css = `.a{background:url(bg.png)} .b{background:url("fonts/a.woff2")} ` +
      `.c{background:url(data:image/png;base64,AAA)} .d{background:url(https://x.test/a.png)} ` +
      `.e{background:url(//cdn.test/a.png)} .f{background:url(#frag)}`;
    const out = absolutizeCssUrls(css, "https://example.test/app/page");
    expect(out).toContain("url(https://example.test/app/bg.png)");
    expect(out).toContain(`url("https://example.test/app/fonts/a.woff2")`);
    expect(out).toContain("url(data:image/png;base64,AAA)");
    expect(out).toContain("url(https://x.test/a.png)");
    expect(out).toContain("url(//cdn.test/a.png)");
    expect(out).toContain("url(#frag)");
  });

  it("returns CSS unchanged without a base URL", () => {
    expect(absolutizeCssUrls(`.a{url(x.png)}`, undefined)).toBe(`.a{url(x.png)}`);
  });
});

describe("collectSameOriginStylesheetCss", () => {
  it("includes readable sheets and skips sheets whose cssRules throw", () => {
    const fakeDoc = {
      styleSheets: [
        { cssRules: [{ cssText: ".a { color: red; }" }, { cssText: ".b {}" }] },
        {
          get cssRules(): never {
            throw new Error("SecurityError: cross-origin");
          },
        },
        { cssRules: [{ cssText: ".c { color: blue; }" }] },
      ],
    } as unknown as Document;
    const out = collectSameOriginStylesheetCss(fakeDoc);
    expect(out).toEqual([".a { color: red; }\n.b {}", ".c { color: blue; }"]);
  });
});

describe("collectCustomProperties", () => {
  it("reads the listed vars and skips empty ones", () => {
    const fakeComputed = {
      getPropertyValue: (name: string) =>
        name === "--exam-accent" ? "  #3b5bdb " : name === "--document-ink" ? "#1f2937" : "",
    } as unknown as CSSStyleDeclaration;
    expect(
      collectCustomProperties(fakeComputed, ["--exam-accent", "--document-ink", "--missing"]),
    ).toEqual({ "--exam-accent": "#3b5bdb", "--document-ink": "#1f2937" });
  });
});

describe("applyPrintInkFlip", () => {
  it("flips ink light for neon/sunset in design mode only", () => {
    const base = { "--document-ink": "#291b2e", "--document-muted": "#596273" };
    expect(applyPrintInkFlip(base, "neon", false)).toEqual({
      "--document-ink": "#f1f5f9",
      "--document-muted": "#cbd5e1",
    });
    expect(applyPrintInkFlip(base, "sunset", false)["--document-ink"]).toBe("#f1f5f9");
    expect(applyPrintInkFlip(base, "neon", true)).toEqual(base);
    expect(applyPrintInkFlip(base, "classic", false)).toEqual(base);
    expect(applyPrintInkFlip(base, undefined, false)).toEqual(base);
  });
});

describe("isBlankPixelData", () => {
  it("treats all-white and all-transparent as blank, one dark pixel as not", () => {
    const white = new Uint8ClampedArray([255, 255, 255, 255, 250, 250, 250, 255]);
    expect(isBlankPixelData(white, 2, 1)).toBe(true);
    const transparent = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(isBlankPixelData(transparent, 2, 1)).toBe(true);
    const mixed = new Uint8ClampedArray([255, 255, 255, 255, 10, 20, 30, 255]);
    expect(isBlankPixelData(mixed, 2, 1)).toBe(false);
    expect(isBlankPixelData(new Uint8ClampedArray(0), 0, 0)).toBe(true);
  });

  it("samples a large canvas instead of scanning every pixel", () => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    expect(isBlankPixelData(data, 100, 100)).toBe(true);
    // A single dark pixel on the sampled stride (index 5052, a multiple
    // of the step 4) is caught; the stride is what keeps this cheap.
    data[5052 * 4] = 0;
    expect(isBlankPixelData(data, 100, 100)).toBe(false);
  });
});

describe("normalizePrintImageDpi", () => {
  it("keeps 150/200/300 and falls back to 200 otherwise", () => {
    expect(normalizePrintImageDpi(150)).toBe(150);
    expect(normalizePrintImageDpi(300)).toBe(300);
    expect(normalizePrintImageDpi(96)).toBe(200);
    expect(normalizePrintImageDpi(undefined)).toBe(200);
    expect(normalizePrintImageDpi("200")).toBe(200);
  });
});

describe("PRINT_PINNED_CUSTOM_PROPERTIES", () => {
  it("pins the sheet palette to the light paper values printStylesheet uses", () => {
    expect(PRINT_PINNED_CUSTOM_PROPERTIES["--card"]).toBe("#ffffff");
    expect(PRINT_PINNED_CUSTOM_PROPERTIES["--foreground"]).toBe("#1f2937");
    expect(PRINT_PINNED_CUSTOM_PROPERTIES["--exam-accent"]).toBe(
      "var(--exam-accent-print, #3b5bdb)",
    );
  });
});
