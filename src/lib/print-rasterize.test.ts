/**
 * Print-as-image — unit tests for the pure SVG builder and helpers in
 * print-rasterize.ts.
 *
 * The browser half (`rasterizeSheetElement`, which needs `Image`,
 * canvas and image loading) cannot run in vitest's node env and is not
 * tested here — that is stated, not faked. The DOM collectors are
 * exercised with fake document/style objects instead of a real DOM.
 */
import { describe, expect, it } from "vitest";

import {
  applyPrintInkFlip,
  buildPrintSheetSvg,
  collectCustomProperties,
  collectSameOriginStylesheetCss,
  extractStyleTexts,
  hasExternalInlineStyleUrl,
  hasUnflattenableResources,
  isBlankPixelData,
  isValidPngDataUrl,
  MAX_RASTER_PIXELS,
  MAX_RASTER_SIDE_PX,
  planRasterCanvas,
  stripExternalCssUrls,
  stripInvalidXmlChars,
  svgToDataUrl,
  normalizePrintImageDpi,
  PRINT_PINNED_CUSTOM_PROPERTIES,
  PRINT_SHEET_CUSTOM_PROPERTIES,
  rasterizeSheetElements,
  resolveColorMixInInlineStyles,
  resolveColorMixInStylesheet,
  resolveRuntimeColorMix,
  toXhtmlFragment,
  withPaperSkinWrapper,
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
    expect(svg).toContain(
      `<svg xmlns="http://www.w3.org/2000/svg" width="396" height="559" viewBox="0 0 396 559">`,
    );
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
      sheetHtml: `<div class="print-page" style="width: 100px; height: 100px; box-shadow: 0 24px 60px -34px rgba(0, 0, 0, 0.42); border: 1px solid rgba(0, 0, 0, 0.12);">x</div>`,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).not.toContain("box-shadow");
    expect(svg).not.toContain("rgba(0, 0, 0, 0.12)");
    expect(svg).toContain("width: 100px; height: 100px");
  });

  it("strips external font/image URLs instead of absolutizing them", () => {
    // External refs cannot load inside an SVG image and risk canvas
    // taint; the builder must not put live URLs into the SVG.
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [
        `@font-face { src: url(/fonts/katex.woff2); } .a { background: url(img/bg.png); }` +
          ` .b { background: url(https://cdn.test/x.png); }` +
          ` .c { background: url(data:image/png;base64,AAA); } .d { fill: url(#grad); }`,
      ],
      customProperties: { "--document-page": "url(https://cdn.test/paper.png)" },
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).not.toContain("katex.woff2");
    expect(svg).not.toContain("img/bg.png");
    expect(svg).not.toContain("cdn.test");
    expect(svg).toContain("url(data:image/png;base64,AAA)");
    expect(svg).toContain("url(#grad)");
  });

  it("wraps the clone in the paper-skin ancestor so wash and bar selectors match", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [
        ".paper-skin .print-page { background-image: var(--paper-wash, none); }",
        ".paper-skin.paper-theme-classic .print-page { --paper-wash: linear-gradient(180deg, var(--exam-soft), #fff 175px); }",
      ],
      customProperties: { "--exam-accent-print": "#3b5bdb", "--exam-soft": "#eef2ff" },
      widthPx: 396,
      heightPx: 559,
      skin: { themeId: "classic" },
    });
    // The ancestor the ancestor selectors need, sized exactly to the sheet…
    expect(svg).toContain(
      `<div xmlns="http://www.w3.org/1999/xhtml" class="paper-skin paper-theme-classic" data-document-theme="classic" style="width: 396px; height: 559px"><div class="print-page deck-flashcards"`,
    );
    // …with the wash rule inlined for it to match against.
    expect(svg).toContain("--paper-wash: linear-gradient(180deg, var(--exam-soft), #fff 175px)");
  });

  it("carries print-friendly onto the wrapper so the wash stays stripped", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon", friendly: true },
    });
    expect(svg).toContain(`class="paper-skin paper-theme-neon print-friendly"`);
  });

  it("resolves color-mix over the copied accent so Chromium 109 keeps the bar and wash", () => {
    const tileHtml =
      `<div class="print-page deck-flashcards multi-card-sheet">` +
      `<div class="deck-flashcard-tile" style="background-image: var(--paper-wash, none);">` +
      `<div class="deck-flashcard-tile-bar" style="background: linear-gradient(90deg, var(--exam-accent), color-mix(in srgb, var(--exam-accent) 28%, transparent));"></div>` +
      `</div></div>`;
    const svg = buildPrintSheetSvg({
      sheetHtml: tileHtml,
      stylesheetCss: [
        ".paper-skin .print-page::before { background: linear-gradient(90deg, var(--exam-accent), color-mix(in srgb, var(--exam-accent) 28%, transparent)); }",
        ".paper-skin.paper-theme-module .print-page { --paper-wash: radial-gradient(ellipse at 100% 0, color-mix(in srgb, var(--exam-accent) 9%, transparent), transparent 44%); }",
      ],
      customProperties: {
        "--exam-accent-print": "#3b5bdb",
        // No palette: soft/border arrive as raw mixes and must not poison
        // the gradients that reference them.
        "--exam-soft": "color-mix(in srgb, #3b5bdb 8%, #ffffff)",
      },
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "module" },
    });
    // Sheet bar, tile bar and wash all reach the picture as rgba().
    expect(svg).not.toContain("color-mix(");
    expect(svg).toContain("rgba(59, 91, 219, 0.28)");
    expect(svg).toContain("rgba(59, 91, 219, 0.09)");
    expect(svg).toMatch(/--exam-soft: #[0-9a-f]{6}/);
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

  it("rewrites named entities to numeric form XML accepts", () => {
    expect(toXhtmlFragment(`<p>A&nbsp;B &copy; C &mdash; D</p>`)).toBe(
      `<p>A&#160;B &#169; C &#8212; D</p>`,
    );
    // An unknown name stays valid XML (and prints literally) rather than
    // breaking the whole image.
    expect(toXhtmlFragment(`<p>&nosuchentity;</p>`)).toBe(`<p>&amp;nosuchentity;</p>`);
  });

  it("does not end a void tag at a > inside an attribute value", () => {
    expect(toXhtmlFragment(`<p><img alt="a > b" src="x.png"><br></p>`)).toBe(
      `<p><img alt="a > b" src="x.png"/><br/></p>`,
    );
    expect(toXhtmlFragment(`<!-- <br> --><hr>`)).toBe(`<!-- <br> --><hr/>`);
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
      "--foreground": "#f1f5f9",
      "--card-foreground": "#f1f5f9",
      "--muted": "color-mix(in srgb, #f1f5f9 12%, transparent)",
      "--muted-foreground": "#cbd5e1",
    });
    expect(applyPrintInkFlip(base, "sunset", false)["--document-ink"]).toBe("#f1f5f9");
    expect(applyPrintInkFlip(base, "neon", true)).toEqual({
      "--document-ink": "#1f2937",
      "--document-muted": "#6b7280",
      "--foreground": "#1f2937",
      "--card-foreground": "#1f2937",
      "--muted": "#eef1f5",
      "--muted-foreground": "#6b7280",
    });
    expect(applyPrintInkFlip(base, "classic", false)).toEqual({
      ...base,
      "--foreground": "#291b2e",
      "--card-foreground": "#291b2e",
      "--muted": "color-mix(in srgb, #291b2e 12%, transparent)",
      "--muted-foreground": "#596273",
    });
    expect(applyPrintInkFlip(base, undefined, false)["--foreground"]).toBe("#291b2e");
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

describe("withPaperSkinWrapper", () => {
  it("drops a theme id that is not a plain class suffix", () => {
    const out = withPaperSkinWrapper(`<div>x</div>`, { themeId: `a" onload="b` }, 10, 20);
    expect(out).toContain(`class="paper-skin"`);
    expect(out).not.toContain("onload");
    expect(out).not.toContain("data-document-theme");
  });
});

describe("scoped color-mix resolution", () => {
  const vars = { "--exam-accent": "#336699" };
  const literal = "color-mix(in srgb, #336699 50%, transparent)";

  it("preserves text and unrelated attributes while resolving inline styles", () => {
    const html = `<div title="${literal}" style="color: ${literal}"><p>${literal}</p></div>`;
    const out = resolveColorMixInInlineStyles(html, vars);
    expect(out).toContain(`title="${literal}"`);
    expect(out).toContain(`<p>${literal}</p>`);
    expect(out).toContain('style="color: rgba(51, 102, 153, 0.5)"');
  });

  it("preserves stylesheet strings and selectors while resolving declarations", () => {
    const css = `.x { content: "${literal}"; color: ${literal}; }`;
    const out = resolveColorMixInStylesheet(css, vars);
    expect(out).toContain(`content: "${literal}"`);
    expect(out).toContain("color: rgba(51, 102, 153, 0.5)");
  });

  it("buildPrintSheetSvg does not rewrite visible card text", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page" style="color: ${literal}"><p>${literal}</p></div>`,
      stylesheetCss: [`.x { content: "${literal}"; color: ${literal}; }`],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).toContain(`<p>${literal}</p>`);
    expect(svg).toContain(`content: "${literal}"`);
    expect(svg).toContain("rgba(51, 102, 153, 0.5)");
  });
});

describe("effective raster ink palette", () => {
  it("derives foreground and muted utilities from dark-wash document ink", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: {
        "--document-ink": "#f1f5f9",
        "--document-muted": "#cbd5e1",
      },
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon" },
    });
    expect(svg).toContain("--foreground: #f1f5f9");
    expect(svg).toContain("--card-foreground: #f1f5f9");
    expect(svg).toContain("--muted-foreground: #cbd5e1");
    expect(svg).toContain("--muted: rgba(241, 245, 249, 0.12)");
  });

  it("keeps dark ink in friendly mode even if collected ink is light", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: {
        "--document-ink": "#f1f5f9",
        "--document-muted": "#cbd5e1",
      },
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon", friendly: true },
    });
    expect(svg).toContain("--document-ink: #1f2937");
    expect(svg).toContain("--foreground: #1f2937");
    expect(svg).toContain("--card-foreground: #1f2937");
    expect(svg).toContain("--muted-foreground: #6b7280");
    expect(svg).toContain("--muted: #eef1f5");
  });
});

describe("resolveRuntimeColorMix", () => {
  it("resolves through variable chains and leaves the unresolvable alone", () => {
    const vars = {
      "--exam-accent": "var(--exam-accent-print, #3b5bdb)",
      "--exam-accent-print": "#3b5bdb",
    };
    expect(
      resolveRuntimeColorMix("color-mix(in srgb, var(--exam-accent) 28%, transparent)", vars),
    ).toBe("rgba(59, 91, 219, 0.28)");
    expect(
      resolveRuntimeColorMix("color-mix(in srgb, var(--missing) 28%, transparent)", vars),
    ).toBe("color-mix(in srgb, var(--missing) 28%, transparent)");
    // Other colour spaces are the build pipeline's job, not this one's.
    expect(
      resolveRuntimeColorMix("color-mix(in oklab, var(--exam-accent) 28%, transparent)", vars),
    ).toBe("color-mix(in oklab, var(--exam-accent) 28%, transparent)");
    // A self-mixing variable terminates instead of recursing forever.
    expect(
      resolveRuntimeColorMix("color-mix(in srgb, var(--loop) 28%, transparent)", {
        "--loop": "color-mix(in srgb, var(--loop) 50%, #ffffff)",
      }),
    ).toBe("color-mix(in srgb, var(--loop) 28%, transparent)");
  });
});

describe("PRINT_SHEET_CUSTOM_PROPERTIES", () => {
  it("copies the document vars the skin sets inline, not the sheet-set wash", () => {
    expect(PRINT_SHEET_CUSTOM_PROPERTIES).toContain("--document-accent");
    expect(PRINT_SHEET_CUSTOM_PROPERTIES).toContain("--document-highlight");
    expect(PRINT_SHEET_CUSTOM_PROPERTIES).toContain("--document-brand-lemon");
    expect(PRINT_SHEET_CUSTOM_PROPERTIES).toContain("--document-brand-stripe");
    // Set on the sheet by the theme rules, never on the wrapper this
    // list is read from — the recreated ancestor supplies it instead.
    expect(PRINT_SHEET_CUSTOM_PROPERTIES).not.toContain("--paper-wash");
  });
});

describe("rasterizeSheetElements", () => {
  it("runs one sheet at a time, keeps order, and falls back per sheet", async () => {
    let inFlight = 0;
    let peak = 0;
    const sheets = [0, 1, 2, 3].map((index) => ({ index }) as unknown as HTMLElement);
    const results = await rasterizeSheetElements(
      sheets,
      {} as HTMLElement,
      { width: 100, height: 100 },
      200,
      async (sheet) => {
        const index = (sheet as unknown as { index: number }).index;
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        // Later sheets finish faster: order must still be sheet order,
        // and no two may overlap however fast they would complete.
        await new Promise((resolve) => setTimeout(resolve, (4 - index) * 2));
        inFlight -= 1;
        if (index === 2) throw new Error("Flattening failed");
        return { dataUrl: `data:image/png;sheet-${index}`, blank: false };
      },
    );
    expect(peak).toBe(1);
    expect(results.map((result) => result.dataUrl)).toEqual([
      "data:image/png;sheet-0",
      "data:image/png;sheet-1",
      null,
      "data:image/png;sheet-3",
    ]);
    expect(results[2]?.blank).toBe(true);
  });

  it("stops before the next sheet when superseded", async () => {
    const controller = new AbortController();
    const sheets = [0, 1, 2].map((index) => ({ index }) as unknown as HTMLElement);
    const seen: number[] = [];
    await expect(
      rasterizeSheetElements(
        sheets,
        {} as HTMLElement,
        { width: 100, height: 100 },
        200,
        async (sheet, _skin, _dims, _dpi, signal) => {
          const index = (sheet as unknown as { index: number }).index;
          seen.push(index);
          expect(signal).toBe(controller.signal);
          controller.abort();
          return { dataUrl: `data:image/png;sheet-${index}`, blank: false };
        },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual([0]);
  });
});

describe("robustness guards (plant-tested)", () => {
  it("caps canvas side and area, stepping DPI down", () => {
    const a4 = planRasterCanvas({ width: 794, height: 1123 }, 300);
    expect(a4.downscaled).toBe(false);
    expect(a4.width).toBe(Math.floor(794 * 3.125));
    // 1200x1200mm custom paper at 300 DPI would be ~200MP uncapped.
    const huge = planRasterCanvas({ width: 4535, height: 4535 }, 300);
    expect(huge.downscaled).toBe(true);
    expect(huge.width).toBeLessThanOrEqual(MAX_RASTER_SIDE_PX);
    expect(huge.width * huge.height).toBeLessThanOrEqual(MAX_RASTER_PIXELS);
    expect(huge.effectiveDpi).toBeLessThan(300);
    expect(() => planRasterCanvas({ width: 0, height: 10 }, 200)).toThrow();
    expect(() => planRasterCanvas({ width: NaN, height: 10 }, 200)).toThrow();
  });

  it("rejects empty/oversized-canvas data URLs", () => {
    expect(isValidPngDataUrl("data:,")).toBe(false);
    expect(isValidPngDataUrl("")).toBe(false);
    expect(isValidPngDataUrl(null)).toBe(false);
    expect(isValidPngDataUrl("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")).toBe(true);
  });

  it("detects resources an SVG image cannot carry", () => {
    expect(hasUnflattenableResources(`<img src="data:image/png;base64,x">`)).toBe(false);
    expect(hasUnflattenableResources(`<img src="https://x.test/a.png">`)).toBe(true);
    expect(hasUnflattenableResources(`<img src="blob:abc">`)).toBe(true);
    expect(hasUnflattenableResources(`<canvas width="4"></canvas>`)).toBe(true);
    expect(hasUnflattenableResources(`<svg><use href="#icon"/></svg>`)).toBe(false);
    expect(hasUnflattenableResources(`<svg><use href="sprite.svg#i"/></svg>`)).toBe(true);
    expect(hasUnflattenableResources(`<p>plain card</p>`)).toBe(false);
    // Literal card text mentioning a style attribute is text, not a
    // resource: the serializer leaves quotes unescaped in text nodes,
    // so this must not false-positive into the HTML fallback.
    expect(hasUnflattenableResources(`<p>style="background:url(x)"</p>`)).toBe(false);
    expect(hasUnflattenableResources(`<svg><image href="https://x.test/a.png"/></svg>`)).toBe(true);
    expect(hasUnflattenableResources(`<link rel="stylesheet" href="x.css">`)).toBe(true);
  });

  it("detects external URLs in actual style attribute values", () => {
    expect(hasExternalInlineStyleUrl(["background-image: url(https://x.test/bg.png)"])).toBe(true);
    expect(hasExternalInlineStyleUrl(["background-image: url(data:image/png;base64,AAA)"])).toBe(
      false,
    );
    expect(hasExternalInlineStyleUrl(["fill: url(#grad)", null, undefined, ""])).toBe(false);
    expect(hasExternalInlineStyleUrl([])).toBe(false);
  });

  it("encodes the sheet SVG as a data URL, never a blob URL", () => {
    // Blob-URL foreignObject SVGs taint the canvas in Chrome
    // ("Tainted canvases may not be exported" on every sheet).
    const svg = `<svg><foreignObject><div>Card · café #1</div></foreignObject></svg>`;
    const url = svgToDataUrl(svg);
    expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(url.startsWith("blob:")).toBe(false);
    expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toBe(svg);
  });

  it("stripExternalCssUrls keeps data/fragment and drops the rest", () => {
    const css =
      `.a{background:url(bg.png)} .b{background:url("https://x.test/a.png")} ` +
      `.c{background:url(data:image/png;base64,AAA)} .d{fill:url(#frag)} ` +
      `.e{background:url(//cdn.test/a.png)}`;
    const out = stripExternalCssUrls(css);
    expect(out).not.toContain("bg.png");
    expect(out).not.toContain("x.test");
    expect(out).not.toContain("cdn.test");
    expect(out).toContain("url(data:image/png;base64,AAA)");
    expect(out).toContain("url(#frag)");
    // Case-insensitive, @import string form, uppercase DATA: kept.
    const tricky = stripExternalCssUrls(
      `@import "https://x.test/a.css"; .f{background:URL(/x.png)} ` +
        `.g{background:url(DATA:image/png;base64,AAA)}`,
    );
    expect(tricky).not.toContain("x.test");
    expect(tricky).not.toContain("/x.png");
    expect(tricky).toContain("DATA:image/png");
  });

  it("strips invalid XML chars and escapes < in var values", () => {
    expect(stripInvalidXmlChars("a\u0001b\uD800c")).toBe("abc");
    const svg = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: { "--document-ink": "a<b" },
      widthPx: 100,
      heightPx: 100,
    });
    expect(svg).toContain("a&lt;b");
    expect(() =>
      buildPrintSheetSvg({
        sheetHtml: "<div/>",
        stylesheetCss: [],
        customProperties: {},
        widthPx: 0,
        heightPx: 100,
      }),
    ).toThrow();
  });

  it("neon builder is self-contained: dark pins and light ink", () => {
    const svg = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: { "--document-ink": "#1f2937" },
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon" },
    });
    expect(svg).toContain("--card: #1e293b");
    expect(svg).toContain("--primary: #93c5fd");
    expect(svg).toContain("--document-ink: #f1f5f9");
    const friendly = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: {},
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon", friendly: true },
    });
    expect(friendly).toContain("--card: #ffffff");
    // Friendly neon must not leak the skin's dark surfaces.
    const friendlyDark = buildPrintSheetSvg({
      sheetHtml: `<div class="print-page">x</div>`,
      stylesheetCss: [],
      customProperties: { "--surface": "#1e293b", "--background": "#1e293b" },
      widthPx: 100,
      heightPx: 100,
      skin: { themeId: "neon", friendly: true },
    });
    expect(friendlyDark).toContain("--surface: #ffffff");
    expect(friendlyDark).toContain("--background: #ffffff");
  });

  it("retries a failed sheet once at lower DPI and reports progress", async () => {
    const sheets = [{}, {}] as HTMLElement[];
    const progress: number[] = [];
    const seenDpi: number[] = [];
    const results = await rasterizeSheetElements(
      sheets,
      {} as HTMLElement,
      { width: 100, height: 100 },
      300,
      async (_sheet, _skin, _dims, dpi) => {
        seenDpi.push(dpi);
        if (dpi === 300) throw new Error("OOM");
        return { dataUrl: "data:image/png;base64,ok", blank: false, dpiUsed: dpi };
      },
      undefined,
      { onProgress: (p) => progress.push(p.done) },
    );
    expect(seenDpi).toEqual([300, 200, 300, 200]);
    expect(results.every((r) => r.dataUrl && r.attempts === 2)).toBe(true);
    expect(progress).toEqual([1, 2]);
  });

  it("does not retry a tainted-canvas failure at lower DPI", async () => {
    let calls = 0;
    const results = await rasterizeSheetElements(
      [{}] as HTMLElement[],
      {} as HTMLElement,
      { width: 100, height: 100 },
      300,
      async () => {
        calls += 1;
        return {
          dataUrl: null,
          blank: true,
          error: "Browser blocked exporting the flattened sheet (tainted canvas)",
          attempts: 1,
        };
      },
    );
    expect(calls).toBe(1);
    expect(results[0]?.attempts).toBe(1);
  });

  it("keeps the failure reason when retry also fails", async () => {
    const results = await rasterizeSheetElements(
      [{}] as HTMLElement[],
      {} as HTMLElement,
      { width: 100, height: 100 },
      200,
      async () => {
        throw new Error("svg load failed");
      },
    );
    expect(results[0]?.dataUrl).toBeNull();
    expect(results[0]?.error).toBe("svg load failed");
    expect(results[0]?.attempts).toBe(2);
  });
});
