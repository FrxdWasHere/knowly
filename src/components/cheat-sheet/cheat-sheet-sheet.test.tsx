import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import {
  CheatSheetPointText,
  CheatSheetSheet,
  CHEAT_SHEET_AUTO_SCALE_MAX,
  CHEAT_SHEET_AUTO_SCALE_MIN,
  cheatSheetAutoScaleFactor,
  cheatSheetDocxSpacing,
  cheatSheetFontPx,
  cheatSheetPaperColors,
  cheatSheetRootStyle,
  DEFAULT_CHEAT_SHEET_PRINT_OPTIONS,
  legacyCheatSheetMarginMm,
  loadStoredCheatSheetPrint,
} from "./cheat-sheet-sheet";
import { getPaperDims } from "@/lib/print-options";
import { createCheatSheet } from "@/lib/cheat-sheets";

function filledSheet() {
  const sheet = createCheatSheet("Cell membranes", "Biology", "#6d8cff");
  sheet.sections = [
    {
      id: "s1",
      title: "Fluid mosaic model",
      points: [
        { id: "p1", text: "The membrane is a **phospholipid bilayer**." },
        { id: "p2", text: "Proteins drift sideways." },
      ],
    },
    {
      id: "s2",
      title: "Transport",
      points: [{ id: "p3", text: "Diffusion needs no energy." }],
    },
  ];
  return sheet;
}

describe("CheatSheetSheet — the printable card", () => {
  it("renders every section title and point", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("Cell membranes");
    expect(html).toContain("Biology");
    expect(html).toContain("Fluid mosaic model");
    expect(html).toContain("Transport");
    expect(html).toContain("Proteins drift sideways.");
    expect(html).toContain("Diffusion needs no energy.");
  });

  it("bolds the **key term** in a point", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("<strong>phospholipid bilayer</strong>");
  });

  it("lays sections out as a grid and keeps each section unbroken in print", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("cheat-sheet-grid");
    expect(html).toContain("break-inside: avoid");
    // Default columns is 2 — cheat sheets keep their dense two-column
    // default (exam print's is 1).
    expect(html).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });

  it("pins light paper in the print stylesheet", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("@media print");
    // Classic Paper & Ink print page is white (screen paper stays warm
    // #fcf9f3; document-themes.test pins paperPage #ffffff) with espresso
    // ink — light paper in print, never dark.
    expect(html).toContain("background: #ffffff !important");
    expect(html).toContain("color: #1b1610 !important");
  });

  it("shows an empty state instead of crashing on a blank sheet", () => {
    const html = renderToStaticMarkup(
      <CheatSheetSheet sheet={{ ...createCheatSheet("Blank"), sections: [] }} />,
    );
    expect(html).toContain("No sections yet");
  });
});

describe("CheatSheetSheet — creative default layout", () => {
  it("numbers sections and shows the subject as a chip plus a footer strip", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("01");
    expect(html).toContain("02");
    expect(html).toContain("Knowly cheat sheet");
    // Subject pill and footer both carry the subject.
    expect(html.match(/Biology/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("classic brand accent by default; a picked palette wins over it", () => {
    const sheet = filledSheet(); // sheet colour #6d8cff
    const themed = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} palette="theme" />);
    // Classic with no picked palette uses the Knowly brand accent
    // (#c1282e, deepened to AA on paper as #ae2429), not the sheet colour
    // (paperThemeVars: classic brand ink by default, palettes still win).
    expect(themed).toContain("#ae2429");
    expect(themed).not.toContain("#475ca7");
    const burgundy = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} palette="burgundy" />);
    expect(burgundy).toContain("#8c1d2f");
    expect(burgundy).not.toContain("#ae2429");
  });

  it("keeps the grid and the unbroken-section print rules", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("cheat-sheet-grid");
    expect(html).toContain("break-inside: avoid");
    expect(html).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });
});

describe("CheatSheetPointText", () => {
  it("leaves plain text alone and bolds only **spans**", () => {
    const html = renderToStaticMarkup(
      <CheatSheetPointText text="Plain start, **key term**, plain end." />,
    );
    expect(html).toContain("Plain start, ");
    expect(html).toContain("<strong>key term</strong>");
    expect(html).toContain(", plain end.");
  });

  it("keeps an unmatched ** literal", () => {
    const html = renderToStaticMarkup(<CheatSheetPointText text="2 ** 3 is eight" />);
    expect(html).toContain("2 ** 3 is eight");
    expect(html).not.toContain("<strong>");
  });

  async function renderResolved(element: ReactElement): Promise<string> {
    const { prelude } = await prerender(element);
    const reader = prelude.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  it("does not split a math span at a ** inside it (PR #78)", async () => {
    // The old split paired the math-internal ** with the bold opener,
    // slicing $a ** b$ in half so KaTeX never ran on it.
    const html = await renderResolved(
      <CheatSheetPointText text="Power $a ** b$ and **bold term** end." />,
    );
    expect(html).toContain("katex");
    expect(html).not.toContain("$a");
    expect(html).toContain("<strong>bold term</strong>");
  });

  it("keeps ** literal when a bare star follows astral characters and math (CodeRabbit, PR #78)", async () => {
    // The bare-star scan counted code points while mathRanges uses
    // UTF-16 offsets: the outside `*` was misread as inside $x$, the
    // delimiters were stripped and invalid content was bolded.
    const html = await renderResolved(<CheatSheetPointText text="**😀😀$x$ * b**" />);
    expect(html).toContain("**");
    expect(html).not.toContain("<strong>");
    expect(html).toContain("katex");
  });

  it("still bolds astral characters with math when there is no bare star", async () => {
    const html = await renderResolved(<CheatSheetPointText text="**😀😀$x$ b**" />);
    expect(html).toContain("<strong>");
    expect(html).not.toContain("**");
    expect(html).toContain("katex");
  });

  it("bolds math inside a bold span, span intact", async () => {
    const html = await renderResolved(
      <CheatSheetPointText text="The **energy $E = mc^2$** relation." />,
    );
    expect(html).toContain("katex");
    expect(html).toContain("<strong>");
    expect(html).not.toContain("**");
    expect(html).not.toContain("$E");
  });
});

describe("CheatSheetSheet — LaTeX", () => {
  // Item 106: MathText loads KaTeX behind a Suspense boundary, so a plain
  // renderToStaticMarkup only ever sees the raw-source fallback. These
  // tests prerender instead — it awaits the boundary — so they assert the
  // typeset output users actually get.
  async function renderResolved(element: ReactElement): Promise<string> {
    const { prelude } = await prerender(element);
    const reader = prelude.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  function mathSheet() {
    const sheet = createCheatSheet("Physics", "Science", "#6d8cff");
    sheet.sections = [
      {
        id: "s1",
        title: "Energy $E = mc^2$",
        points: [
          { id: "p1", text: "The famous relation is $E = mc^2$." },
          { id: "p2", text: "$$\\frac{1}{2}mv^2$$ is kinetic energy." },
          { id: "p3", text: "The **energy $E$** term is bold and math." },
        ],
      },
    ];
    return sheet;
  }

  it("typesets inline $...$ instead of showing raw dollars", async () => {
    const html = await renderResolved(<CheatSheetSheet sheet={mathSheet()} />);
    expect(html).toContain("katex");
    expect(html).not.toContain("$E = mc^2$");
  });

  it("typesets display $$...$$ and math in section titles", async () => {
    const html = await renderResolved(<CheatSheetSheet sheet={mathSheet()} />);
    expect(html).toContain("katex-display");
    expect(html).toContain("Energy");
  });

  it("keeps bold working when a point mixes **bold** and math", async () => {
    const html = await renderResolved(<CheatSheetSheet sheet={mathSheet()} />);
    expect(html).toContain("<strong>");
    expect(html).toContain("katex");
  });

  it("uses the same rendering in print — the print path is this component", async () => {
    const html = await renderResolved(<CheatSheetSheet sheet={mathSheet()} />);
    expect(html).toContain("@media print");
    expect(html).toContain("katex");
    expect(html).toContain("break-inside: avoid");
  });
});

describe("CheatSheetSheet — document themes and print options", () => {
  it("applies the chosen theme's paper colours on screen and in print", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} theme="manuscript" />);
    // Manuscript paper: warm page, dark brown ink.
    expect(html).toContain("#f8f1e2");
    expect(html).toContain("#392c1b");
    expect(html).not.toContain("#f7f7f5");
  });

  it("a dark screen theme still prints light paper with dark ink", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} theme="terminal" />);
    // Terminal's paper mode is light; its dark screen page must never appear.
    expect(html).toContain("#f6fbf7");
    expect(html).toContain("#172b20");
    expect(html).not.toContain("#0d1712");
  });

  it("print-friendly strips the pattern and uses white paper", () => {
    const design = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} theme="field-notes" printStyle="design" />,
    );
    expect(design).toContain("repeating-linear-gradient");
    const friendly = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} theme="field-notes" printStyle="friendly" />,
    );
    expect(friendly).not.toContain("repeating-linear-gradient");
    expect(friendly).toContain("background: #ffffff !important");
  });

  it("LaTeX stays visible under a theme — KaTeX inherits the paper ink", () => {
    const sheet = createCheatSheet("Physics", "Science");
    sheet.sections = [
      {
        id: "s1",
        title: "Motion",
        points: [{ id: "p1", text: "Speed is $v = d/t$." }],
      },
    ];
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} theme="manuscript" />);
    expect(html).toContain("katex");
    expect(html).toContain("#392c1b");
  });

  it("margin settings reach the sheet as content padding, and @page is size-only", () => {
    const def = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(def).toContain("@page { size: 794px 1123px; margin: 0; }");
    // Small (6 mm) is the default: 6 mm is 23 px at 96 dpi.
    expect(def).toContain("padding-left:23px");
    const large = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} marginMm={19} />);
    expect(large).toContain("padding-left:72px");
    expect(large).not.toContain("padding-left:23px");
  });
});

describe("CheatSheetSheet — one default font for every theme", () => {
  it("pins the default font for a serif theme (manuscript)", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} theme="manuscript" />);
    expect(html).toContain("--document-body-font:var(--font-sans-family)");
    expect(html).toContain("--document-heading-font:var(--font-sans-family)");
    // Manuscript's own body/heading font is a book serif — it must not appear.
    expect(html).not.toContain("Georgia, Cambria");
    // The title and section numbers used to take the app's display face.
    expect(html).not.toContain("font-display");
  });

  it("pins the default font for a handwritten theme (comic)", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} theme="comic" />);
    expect(html).toContain("--document-body-font:var(--font-sans-family)");
    expect(html).toContain("--document-heading-font:var(--font-sans-family)");
    // Comic's own fonts are rounded body + handwritten headings.
    expect(html).not.toContain("Trebuchet MS");
    expect(html).not.toContain("Comic Sans MS");
    expect(html).not.toContain("font-display");
  });

  it("keeps the theme's colours while the font is pinned", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} theme="manuscript" />);
    // Manuscript paper colours still show — only the typeface is pinned.
    expect(html).toContain("#f8f1e2");
    expect(html).toContain("#392c1b");
  });
});

describe("CheatSheetSheet — preview follows the paper size", () => {
  it("defaults to A4 portrait, the exam-print size", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain("width:794px");
    expect(html).toContain("min-height:1123px");
    expect(html).toContain("@page { size: 794px 1123px; margin: 0; }");
    expect(getPaperDims("a4", "portrait")).toEqual({ width: 794, height: 1123 });
  });

  it("renders A7 at 280×397 and swaps in landscape", () => {
    const small = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} paper="a7" />);
    expect(small).toContain("width:280px");
    expect(small).toContain("min-height:397px");
    expect(small).toContain("@page { size: 280px 397px; margin: 0; }");
    const wide = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} paper="a4" orientation="landscape" />,
    );
    expect(wide).toContain("width:1123px");
    expect(wide).toContain("min-height:794px");
    expect(wide).toContain("@page { size: 1123px 794px; margin: 0; }");
  });

  it("the print stylesheet undoes the preview scale and flattens the preview column", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).toContain(".preview-scale { transform: none !important; }");
    expect(html).toContain(".preview-scale-wrap { width: auto !important;");
    expect(html).toContain(
      ".cheat-sheet-preview { overflow: visible !important; max-height: none !important;",
    );
    expect(html).toContain(".preview-stage { padding: 0 !important;");
  });
});

describe("CheatSheetSheet — ported exam options reach the sheet", () => {
  it("columns: two columns by default, one when chosen", () => {
    const two = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(two).toContain("sm:grid-cols-2");
    expect(two).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    const one = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} columns={1} />);
    expect(one).toContain("grid-cols-1");
    expect(one).not.toContain("sm:grid-cols-2");
    expect(one).toContain("grid-template-columns: repeat(1, minmax(0, 1fr))");
  });

  it("spacing: roomy by default, compact tightens the grid gap", () => {
    const roomy = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(roomy).toContain("cheat-sheet-grid grid gap-3");
    expect(roomy).not.toContain("cheat-sheet-grid grid gap-2");
    const compact = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} spacing="compact" />,
    );
    expect(compact).toContain("cheat-sheet-grid grid gap-2");
    expect(compact).not.toContain("cheat-sheet-grid grid gap-3");
  });

  it("text size: normal is 13px, small 12px, large 15px — exam print's sizes", () => {
    expect(cheatSheetFontPx("normal")).toBe(13);
    expect(cheatSheetFontPx("small")).toBe(12);
    expect(cheatSheetFontPx("large")).toBe(15);
    const small = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} fontSize="small" />);
    expect(small).toContain("font-size:12px");
    const large = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} fontSize="large" />);
    expect(large).toContain("font-size:15px");
    const normal = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(normal).toContain("font-size:13px");
  });

  it("defaults: A4 portrait, 2 columns, roomy, normal text, 6 mm margin", () => {
    expect(DEFAULT_CHEAT_SHEET_PRINT_OPTIONS).toMatchObject({
      paper: "a4",
      orientation: "portrait",
      columns: 2,
      spacing: "roomy",
      fontSize: "normal",
      marginMm: 6,
      theme: "classic",
      palette: "theme",
      printStyle: "design",
    });
    // No stored options (node has no window): the loader returns the
    // fallback, with the caller's theme.
    expect(loadStoredCheatSheetPrint("manuscript")).toMatchObject({
      theme: "manuscript",
      paper: "a4",
      orientation: "portrait",
      columns: 2,
      spacing: "roomy",
      fontSize: "normal",
      marginMm: 6,
    });
  });

  it("legacy margin ids map to millimetres", () => {
    expect(legacyCheatSheetMarginMm("narrow")).toBe(6);
    expect(legacyCheatSheetMarginMm("standard")).toBe(12);
    expect(legacyCheatSheetMarginMm("wide")).toBe(19);
    expect(legacyCheatSheetMarginMm(undefined)).toBe(12);
  });

  it("text size: a chosen point size wins over the preset, in px", () => {
    // 12pt is 16px at 96dpi; the preset mapping is untouched without one.
    expect(cheatSheetFontPx("normal", 12)).toBe(16);
    expect(cheatSheetFontPx("small", 12)).toBe(16);
    expect(cheatSheetFontPx("large", 9)).toBe(12);
    expect(cheatSheetFontPx("normal")).toBe(13);
    const sized = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} fontSizePt={12} />);
    expect(sized).toContain("font-size:16px");
    // Static renders never run the auto-scale loop, so the factor is 1
    // and a pt size renders at exactly its px value.
    const normal = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(normal).toContain("font-size:13px");
  });

  it("defaults: auto-scale is on, no point size chosen", () => {
    expect(DEFAULT_CHEAT_SHEET_PRINT_OPTIONS.autoScale).toBe(true);
    expect(DEFAULT_CHEAT_SHEET_PRINT_OPTIONS.fontSizePt).toBeUndefined();
    const loaded = loadStoredCheatSheetPrint("manuscript");
    expect(loaded.autoScale).toBe(true);
    expect(loaded.fontSizePt).toBeUndefined();
  });

  it("exam spacing maps to the DOCX density scale", () => {
    expect(cheatSheetDocxSpacing("compact")).toBe(90);
    expect(cheatSheetDocxSpacing("roomy")).toBe(100);
  });
});

describe("cheatSheetAutoScaleFactor — fill the page, stay readable", () => {
  it("clamps to 0.7×–1.5×", () => {
    expect(CHEAT_SHEET_AUTO_SCALE_MIN).toBe(0.7);
    expect(CHEAT_SHEET_AUTO_SCALE_MAX).toBe(1.5);
  });

  it("is 1 when the content already fills the page", () => {
    expect(cheatSheetAutoScaleFactor(1123, 1123)).toBe(1);
    expect(cheatSheetAutoScaleFactor(1122, 1123)).toBe(1);
    expect(cheatSheetAutoScaleFactor(1124, 1123)).toBe(1);
  });

  it("scales short content UP to fill the dead space", () => {
    // Half a page of content → 2×, clamped to the 1.5× ceiling.
    expect(cheatSheetAutoScaleFactor(561, 1123)).toBe(1.5);
    // Three quarters full → 1.33×.
    expect(cheatSheetAutoScaleFactor(842, 1123)).toBe(1.33);
  });

  it("scales long content DOWN to fit on one page", () => {
    // 10% over → 0.91×; a fifth over → 0.83×.
    expect(cheatSheetAutoScaleFactor(1235, 1123)).toBe(0.91);
    expect(cheatSheetAutoScaleFactor(1348, 1123)).toBe(0.83);
  });

  it("never shrinks below 0.7× — an overflowing sheet paginates instead", () => {
    // Twice the page → 0.5× asked, 0.7× given; the sheet still overflows
    // and prints across pages rather than shrinking to unreadable.
    expect(cheatSheetAutoScaleFactor(2246, 1123)).toBe(0.7);
    expect(cheatSheetAutoScaleFactor(5000, 1123)).toBe(0.7);
  });

  it("is 1 for unusable heights", () => {
    expect(cheatSheetAutoScaleFactor(0, 1123)).toBe(1);
    expect(cheatSheetAutoScaleFactor(500, 0)).toBe(1);
    expect(cheatSheetAutoScaleFactor(Number.NaN, 1123)).toBe(1);
  });

  it("converges when the step is multiplied into the current factor", () => {
    // The sheet's loop multiplies each step into the absolute factor in
    // state (it does NOT assign the step outright — that oscillates
    // 1× → 1.33× → 1× … and settles back at 1×, switching auto-scale
    // off). Linear model: content height scales with the factor.
    let factor = 1;
    let content = 842; // three quarters of an A4 page at 1×
    for (let i = 0; i < 3; i++) {
      const step = cheatSheetAutoScaleFactor(content, 1123);
      factor =
        Math.round(
          Math.min(
            CHEAT_SHEET_AUTO_SCALE_MAX,
            Math.max(CHEAT_SHEET_AUTO_SCALE_MIN, factor * step),
          ) * 100,
        ) / 100;
      content = Math.round(842 * factor);
    }
    expect(factor).toBeCloseTo(1.33, 2);
  });

  it("respects the paper size: the same content scales differently on A5", () => {
    // A5 portrait is 794px tall: content that fills A4 (1123px) is 41%
    // over on A5, so it scales down instead of staying put.
    expect(cheatSheetAutoScaleFactor(1123, 794)).toBe(0.71);
    // And short content on a small custom sheet scales up to its ceiling.
    expect(cheatSheetAutoScaleFactor(200, 400)).toBe(1.5);
  });
});

describe("CheatSheetSheet — paper in both app modes (PR #78)", () => {
  it("root style pins every app token to paper colours", () => {
    const colors = cheatSheetPaperColors("classic", "theme", "#6d8cff", "design");
    const style = cheatSheetRootStyle(colors, "classic") as unknown as Record<string, string>;
    for (const key of [
      "--surface",
      "--surface-2",
      "--surface-hover",
      "--card",
      "--popover",
      "--secondary",
      "--muted",
      "--accent",
      "--input",
      "--success",
      "--warning",
      "--destructive",
      "--color-surface-hover",
      "--color-accent",
    ]) {
      expect(style[key], key).toBeTruthy();
      expect(style[key], key).not.toContain("oklch(0.2");
    }
    expect(style["--surface"]).toBe(colors.surface);
    expect(style.colorScheme).toBe("light");
  });

  it("sections, headers and pills use solid paper fills, not opacity utilities", () => {
    const html = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(html).not.toContain("bg-surface/50");
    expect(html).not.toContain("bg-surface-2/60");
    expect(html).not.toContain("bg-surface-2/70");
    expect(html).toContain("cheat-sheet-section");
  });
});
