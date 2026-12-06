import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { CheatSheetPointText, CheatSheetSheet } from "./cheat-sheet-sheet";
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
    const themed = renderToStaticMarkup(
      <CheatSheetSheet sheet={sheet} palette="theme" />,
    );
    expect(themed).toContain("#6d8cff");
    const burgundy = renderToStaticMarkup(
      <CheatSheetSheet sheet={sheet} palette="burgundy" />,
    );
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
    const html = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} theme="manuscript" />,
    );
    // Manuscript paper: warm page, dark brown ink.
    expect(html).toContain("#f8f1e2");
    expect(html).toContain("#392c1b");
    expect(html).not.toContain("#f7f7f5");
  });

  it("a dark screen theme still prints light paper with dark ink", () => {
    const html = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} theme="terminal" />,
    );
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

  it("margin settings reach the printed sheet via @page", () => {
    const def = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} />);
    expect(def).toContain("@page { margin: 0.5in; }");
    const narrow = renderToStaticMarkup(
      <CheatSheetSheet sheet={filledSheet()} margin="narrow" />,
    );
    expect(narrow).toContain("@page { margin: 0.25in; }");
    const wide = renderToStaticMarkup(<CheatSheetSheet sheet={filledSheet()} margin="wide" />);
    expect(wide).toContain("@page { margin: 0.75in; }");
  });
});
