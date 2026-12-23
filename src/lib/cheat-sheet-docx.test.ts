import { inflateRawSync } from "node:zlib";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { createCheatSheet, type CheatSheet } from "@/lib/cheat-sheets";
import { describe, expect, it } from "vitest";
import { cheatSheetDocxBlob, DocxExportWarnings, estimateCheatSheetDocx } from "./docx-export";

// Same zip reader as docx-export.test.ts: the generated .docx is a zip, so
// the assertions read the real document.xml instead of trusting the build.
function readZipText(buffer: ArrayBuffer, target: string): string {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (let offset = 0; offset + 46 <= bytes.length;) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      offset++;
      continue;
    }

    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));

    if (name === target) {
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const localOffset = view.getUint32(offset + 42, true);
      const dataOffset =
        localOffset +
        30 +
        view.getUint16(localOffset + 26, true) +
        view.getUint16(localOffset + 28, true);
      const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
      const data = method === 0 ? compressed : inflateRawSync(compressed);

      return new TextDecoder().decode(data);
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error(`DOCX entry not found: ${target}`);
}

function filledSheet(): CheatSheet {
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

function cheatSheetOptions() {
  return {
    paper: defaultCoursePrintOptions.paper,
    orientation: defaultCoursePrintOptions.orientation,
    fontScale: defaultCoursePrintOptions.fontScale,
    typeface: defaultCoursePrintOptions.typeface,
    spacing: defaultCoursePrintOptions.spacing,
    footerStyle: defaultCoursePrintOptions.footerStyle,
    theme: "classic" as const,
    palette: "theme" as const,
    printStyle: "design" as const,
  };
}

describe("cheatSheetDocxBlob", () => {
  it("exports title, subject, sections and points — with **bold** kept", async () => {
    const blob = await cheatSheetDocxBlob(filledSheet(), cheatSheetOptions());
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("Cell membranes");
    expect(xml).toContain("Biology");
    expect(xml).toContain("Fluid mosaic model");
    expect(xml).toContain("Transport");
    expect(xml).toContain("Proteins drift sideways.");
    expect(xml).toContain("Diffusion needs no energy.");
    // The bold key term is a bold run, not just plain text.
    expect(xml).toContain("phospholipid bilayer");
    expect(xml).toContain("<w:b/>");
  });

  it("never opens with a blank page — no page break of its own", async () => {
    const blob = await cheatSheetDocxBlob(filledSheet(), cheatSheetOptions());
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    const styles = readZipText(await blob.arrayBuffer(), "word/styles.xml");
    expect(xml).not.toContain('<w:br w:type="page"');
    expect(xml).not.toContain("pageBreakBefore");
    expect(styles).not.toContain("pageBreakBefore");
  });

  it("a bad LaTeX snippet degrades to plain text with a warning — the file still ships", async () => {
    const sheet = filledSheet();
    sheet.sections[0]!.points.push({
      id: "p-bad",
      text: "Broken math $\\notARealLatexCommand{x}$ never ends.",
    });
    const warnings = new DocxExportWarnings();
    const blob = await cheatSheetDocxBlob(sheet, cheatSheetOptions(), undefined, warnings);
    expect(blob.size).toBeGreaterThan(0);
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("Broken math");
    expect(xml).toContain("Fluid mosaic model");
    expect(xml).toContain("Diffusion needs no energy.");
    expect(warnings.size).toBeGreaterThan(0);
    expect(warnings.list[0]!.field).toBe("Section 1");
  });

  it("one unrenderable section becomes a placeholder — the rest of the card survives", async () => {
    const sheet = filledSheet();
    const broken = {
      ...sheet,
      sections: [
        sheet.sections[0]!,
        null as unknown as CheatSheet["sections"][number],
        sheet.sections[1]!,
      ],
    };
    const warnings = new DocxExportWarnings();
    const blob = await cheatSheetDocxBlob(broken, cheatSheetOptions(), undefined, warnings);
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("[Section 2 could not be rendered]");
    expect(xml).toContain("Fluid mosaic model");
    expect(xml).toContain("Transport");
    expect(warnings.list.some((w) => w.field === "Section 2")).toBe(true);
  });

  it("the chosen marketplace theme reaches the file — different themes, different documents", async () => {
    const classic = await cheatSheetDocxBlob(filledSheet(), cheatSheetOptions());
    const manuscript = await cheatSheetDocxBlob(filledSheet(), {
      ...cheatSheetOptions(),
      theme: "manuscript",
    });
    // With palette "theme" the sheet colour wins the accent in both files,
    // so the theme shows up where themes live in Word: the styles (fonts,
    // heading rules), not the body text.
    const classicStyles = readZipText(await classic.arrayBuffer(), "word/styles.xml");
    const manuscriptStyles = readZipText(await manuscript.arrayBuffer(), "word/styles.xml");
    expect(classicStyles).not.toBe(manuscriptStyles);
    const manuscriptXml = readZipText(await manuscript.arrayBuffer(), "word/document.xml");
    expect(manuscriptXml).toContain("Cell membranes");
  });

  it("an empty sheet still exports, with an honest empty state", async () => {
    const sheet = { ...createCheatSheet("Blank"), sections: [] };
    const blob = await cheatSheetDocxBlob(sheet, cheatSheetOptions());
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain("Blank");
    expect(xml).toContain("No sections yet");
  });
});

describe("estimateCheatSheetDocx", () => {
  it("counts sections and filled points", () => {
    const estimate = estimateCheatSheetDocx(filledSheet());
    expect(estimate.blockCount).toBe(2);
    expect(estimate.questionCount).toBe(3);
    expect(estimate.bytes).toBeGreaterThan(0);
    expect(estimate.splitRecommended).toBe(false);
  });
  it("columns=2 writes a continuous two-column section after the title", async () => {
    const blob = await cheatSheetDocxBlob(filledSheet(), { ...cheatSheetOptions(), columns: 2 });
    const xml = readZipText(await blob.arrayBuffer(), "word/document.xml");
    expect(xml).toContain('<w:cols w:space="480" w:num="2"');
    expect(xml).toContain('<w:type w:val="continuous"/>');
    // Title precedes the column section break: it stays full-width.
    expect(xml.indexOf("Cell membranes")).toBeLessThan(xml.indexOf("<w:cols"));
    const single = await cheatSheetDocxBlob(filledSheet(), cheatSheetOptions());
    expect(readZipText(await single.arrayBuffer(), "word/document.xml")).not.toContain("<w:cols");
  });
});
