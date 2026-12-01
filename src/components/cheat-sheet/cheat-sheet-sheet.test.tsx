import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
    expect(html).toContain("background: #ffffff !important");
  });

  it("shows an empty state instead of crashing on a blank sheet", () => {
    const html = renderToStaticMarkup(
      <CheatSheetSheet sheet={{ ...createCheatSheet("Blank"), sections: [] }} />,
    );
    expect(html).toContain("No sections yet");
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
