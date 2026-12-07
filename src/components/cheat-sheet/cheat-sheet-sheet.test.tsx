import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import {
  CheatSheetPointText,
  CheatSheetSheet,
  cheatSheetDocxSpacing,
  cheatSheetFontPx,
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
    // Classic theme paper: #fff page, dark ink — never a dark screen colour.
    expect(html).toContain("background: #fff !important");
    expect(html).toContain("color: #20252b !important");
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

  it("a picked palette wins over the sheet colour for the card accent", () => {
    const sheet = filledSheet(); // sheet colour #6d8cff
    const themed = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} palette="theme" />);
    expect(themed).toContain("#6d8cff");
    const burgundy = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} palette="burgundy" />);
    expect(burgundy).toContain("#8c1d2f");
    expect(burgundy).not.toContain("#6d8cff");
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

  it("exam spacing maps to the DOCX density scale", () => {
    expect(cheatSheetDocxSpacing("compact")).toBe(90);
    expect(cheatSheetDocxSpacing("roomy")).toBe(100);
  });
});
