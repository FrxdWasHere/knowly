import { describe, expect, it } from "vitest";
import {
  clampCardsPerPage,
  computeNUpLayout,
  computeSheetLayout,
  cutLinePositions,
  derivedMaxCardsPerPage,
  flashcardBackOmitsExplanation,
  mirrorCell,
  mirrorCellIndex,
  mirrorCutLines,
  multiCardAllowedCounts,
  multiCardGrid,
  normalizeMultiCardCount,
  packGrid,
  PAPER_MM as PAPER_MM_REEXPORT,
  paperDimsMm,
  sheetOrientationForDims,
  type DuplexFlip,
} from "./flashcard-sheet-layout";
import {
  getPaperDims,
  PAPER_MM,
  PAPER_SIZE_OPTIONS,
  type PaperOrientation,
  type PaperSizeId,
} from "./print-options";

const ORIENTATIONS: PaperOrientation[] = ["portrait", "landscape"];
const FLIPS: DuplexFlip[] = ["long", "short"];

describe("multiCardAllowedCounts", () => {
  it("offers counts by sheet size", () => {
    const expected: Record<Exclude<PaperSizeId, "custom">, number[]> = {
      a7: [],
      a6: [],
      a5: [2],
      a4: [4, 6],
      a3: [4, 6],
      letter: [4, 6],
      legal: [4, 6],
      b5: [4, 6],
    };
    for (const [paper, counts] of Object.entries(expected)) {
      expect(multiCardAllowedCounts(paper as PaperSizeId)).toEqual(counts);
    }
  });

  it("judges a custom sheet by area against A5", () => {
    // Below A5 area (148×210): nothing. At or above: the full 2/4/6.
    expect(multiCardAllowedCounts("custom", { width: 100, height: 100, unit: "mm" })).toEqual([]);
    expect(multiCardAllowedCounts("custom", { width: 148, height: 210, unit: "mm" })).toEqual([
      2, 4, 6,
    ]);
    expect(multiCardAllowedCounts("custom", { width: 210, height: 297, unit: "mm" })).toEqual([
      2, 4, 6,
    ]);
    expect(multiCardAllowedCounts("custom", { width: 8.5, height: 11, unit: "in" })).toEqual([
      2, 4, 6,
    ]);
    // No custom size at all is A4 everywhere else, so it is A4 here too.
    expect(multiCardAllowedCounts("custom")).toEqual([2, 4, 6]);
  });
});

describe("multiCardGrid", () => {
  it("puts the larger share along the long edge", () => {
    // Portrait-like sheet (height >= width).
    expect(multiCardGrid(1, 210, 297)).toEqual({ cols: 1, rows: 1 });
    expect(multiCardGrid(2, 210, 297)).toEqual({ cols: 1, rows: 2 });
    expect(multiCardGrid(3, 210, 297)).toEqual({ cols: 2, rows: 2 });
    expect(multiCardGrid(4, 210, 297)).toEqual({ cols: 2, rows: 2 });
    expect(multiCardGrid(5, 210, 297)).toEqual({ cols: 2, rows: 3 });
    expect(multiCardGrid(6, 210, 297)).toEqual({ cols: 2, rows: 3 });
    // Landscape-like sheet.
    expect(multiCardGrid(1, 297, 210)).toEqual({ cols: 1, rows: 1 });
    expect(multiCardGrid(2, 297, 210)).toEqual({ cols: 2, rows: 1 });
    expect(multiCardGrid(3, 297, 210)).toEqual({ cols: 2, rows: 2 });
    expect(multiCardGrid(4, 297, 210)).toEqual({ cols: 2, rows: 2 });
    expect(multiCardGrid(5, 297, 210)).toEqual({ cols: 3, rows: 2 });
    expect(multiCardGrid(6, 297, 210)).toEqual({ cols: 3, rows: 2 });
    // A square sheet counts as portrait-like.
    expect(multiCardGrid(2, 200, 200)).toEqual({ cols: 1, rows: 2 });
    expect(multiCardGrid(6, 200, 200)).toEqual({ cols: 2, rows: 3 });
  });

  it("grids any typed count, honouring orientation", () => {
    expect(multiCardGrid(8, 210, 297)).toEqual({ cols: 2, rows: 4 });
    expect(multiCardGrid(8, 297, 210)).toEqual({ cols: 4, rows: 2 });
    expect(multiCardGrid(9, 210, 297)).toEqual({ cols: 3, rows: 3 });
    expect(multiCardGrid(12, 297, 210)).toEqual({ cols: 4, rows: 3 });
    // Prime counts pack near-square with an empty cell, never a strip.
    expect(multiCardGrid(5, 210, 297)).toEqual({ cols: 2, rows: 3 });
    expect(multiCardGrid(5, 297, 210)).toEqual({ cols: 3, rows: 2 });
    expect(multiCardGrid(1, 210, 297)).toEqual({ cols: 1, rows: 1 });
    // No strip grids: 22-up is near-square with empty cells, and an
    // extreme-aspect custom sheet keeps a studyable card side.
    expect(multiCardGrid(22, 210, 297)).toEqual({ cols: 4, rows: 6 });
    expect(multiCardGrid(11, 622, 50)).toEqual({ cols: 11, rows: 1 });
    // Corrupt counts clamp instead of inventing geometry.
    expect(multiCardGrid(0, 210, 297)).toEqual({ cols: 1, rows: 1 });
    expect(multiCardGrid(Number.NaN, 210, 297)).toEqual({ cols: 2, rows: 2 });
  });
});

describe("typed cards per page", () => {
  it("clamps into 1..max, defaulting corrupt counts to 4", () => {
    expect(clampCardsPerPage(8)).toBe(8);
    expect(clampCardsPerPage(0)).toBe(1);
    expect(clampCardsPerPage(-3)).toBe(1);
    expect(clampCardsPerPage(999)).toBe(24);
    expect(clampCardsPerPage(8.9)).toBe(8);
    expect(clampCardsPerPage(Number.NaN)).toBe(4);
    expect(clampCardsPerPage(undefined)).toBe(4);
    expect(clampCardsPerPage(20, 11)).toBe(11);
  });

  it("sizes the derived ceiling by sheet area", () => {
    expect(derivedMaxCardsPerPage(148, 210)).toBe(11); // A5
    expect(derivedMaxCardsPerPage(210, 297)).toBe(23); // A4
    expect(derivedMaxCardsPerPage(297, 420)).toBe(24); // A3 hits the cap
    expect(derivedMaxCardsPerPage(0, 0)).toBe(23); // corrupt -> A4
  });

  it("omits explanations at 6 per page and above only", () => {
    expect(flashcardBackOmitsExplanation(1)).toBe(false);
    expect(flashcardBackOmitsExplanation(4)).toBe(false);
    expect(flashcardBackOmitsExplanation(5)).toBe(false);
    expect(flashcardBackOmitsExplanation(6)).toBe(true);
    expect(flashcardBackOmitsExplanation(24)).toBe(true);
    expect(flashcardBackOmitsExplanation(Number.NaN)).toBe(false);
  });

  it("computeNUpLayout honours a typed count and clamps past the sheet ceiling", () => {
    const eight = computeNUpLayout({ sheetWmm: 297, sheetHmm: 210, count: 8 });
    expect(eight.cardsPerPage).toBe(8);
    expect(eight.gridCols).toBe(4);
    expect(eight.gridRows).toBe(2);
    expect(eight.cardWmm).toBe(74.25);
    const over = computeNUpLayout({ sheetWmm: 148, sheetHmm: 210, count: 99 });
    expect(over.cardsPerPage).toBe(11);
  });
});

describe("computeNUpLayout", () => {
  it("tiles every allowed sheet/count/orientation exactly, gap included", () => {
    const sheets = ["a5", "a4", "a3", "letter", "legal", "b5"] as const;
    for (const sheet of sheets) {
      for (const orientation of ORIENTATIONS) {
        const { widthMm, heightMm } = paperDimsMm(sheet, orientation);
        for (const count of multiCardAllowedCounts(sheet)) {
          for (const gapMm of [0, 5]) {
            const layout = computeNUpLayout({
              sheetWmm: widthMm,
              sheetHmm: heightMm,
              count,
              gapMm,
            });
            expect(layout.gridCols * layout.gridRows).toBe(count);
            expect(layout.maxCols).toBe(layout.gridCols);
            expect(layout.maxRows).toBe(layout.gridRows);
            expect(layout.maxFit).toBe(count);
            expect(layout.cardsPerPage).toBe(count);
            expect(layout.scale).toBe(1);
            expect(layout.offsetXmm).toBe(0);
            expect(layout.offsetYmm).toBe(0);
            expect(layout.gapMm).toBe(gapMm);
            expect(layout.renderedGapMm).toBe(gapMm);
            // Cards plus gaps reproduce the sheet on both axes.
            const tiledW = layout.gridCols * layout.cardWmm + (layout.gridCols - 1) * layout.gapMm;
            const tiledH = layout.gridRows * layout.cardHmm + (layout.gridRows - 1) * layout.gapMm;
            expect(Math.abs(tiledW - widthMm)).toBeLessThan(0.01);
            expect(Math.abs(tiledH - heightMm)).toBeLessThan(0.01);
            expect(layout.gridWmm).toBeCloseTo(widthMm, 2);
            expect(layout.gridHmm).toBeCloseTo(heightMm, 2);
            expect(layout.printableWmm).toBeCloseTo(widthMm, 2);
            expect(layout.printableHmm).toBeCloseTo(heightMm, 2);
          }
        }
      }
    }
  });

  it("derives the expected card sizes", () => {
    const a4Landscape4 = computeNUpLayout({ sheetWmm: 297, sheetHmm: 210, count: 4 });
    expect(a4Landscape4.cardWmm).toBe(148.5);
    expect(a4Landscape4.cardHmm).toBe(105);

    const a5Portrait2 = computeNUpLayout({ sheetWmm: 148, sheetHmm: 210, count: 2 });
    expect(a5Portrait2.cardWmm).toBe(148);
    expect(a5Portrait2.cardHmm).toBe(105);

    const a4Portrait6 = computeNUpLayout({ sheetWmm: 210, sheetHmm: 297, count: 6 });
    expect(a4Portrait6.cardWmm).toBe(105);
    expect(a4Portrait6.cardHmm).toBe(99);

    // The gap comes out of the card size, not out of the sheet.
    const gapped = computeNUpLayout({ sheetWmm: 297, sheetHmm: 210, count: 4, gapMm: 5 });
    expect(gapped.cardWmm).toBe(146);
    expect(gapped.cardHmm).toBe(102.5);
  });

  it("supports custom counts with unused grid cells", () => {
    for (const count of [1, 3, 5]) {
      for (const [sheetWmm, sheetHmm] of [
        [297, 210],
        [210, 297],
      ] as const) {
        const layout = computeNUpLayout({ sheetWmm, sheetHmm, count });
        expect(layout.cardsPerPage).toBe(count);
        expect(layout.gridCols * layout.gridRows).toBeGreaterThanOrEqual(count);
        expect(layout.scale).toBe(1);
        expect(layout.gridCols * layout.cardWmm + (layout.gridCols - 1) * layout.gapMm).toBeCloseTo(
          sheetWmm,
          2,
        );
        expect(layout.gridRows * layout.cardHmm + (layout.gridRows - 1) * layout.gapMm).toBeCloseTo(
          sheetHmm,
          2,
        );
      }
    }
  });

  it("clamps the gap so no card side drops below 20mm", () => {
    const layout = computeNUpLayout({ sheetWmm: 148, sheetHmm: 210, count: 2, gapMm: 1000 });
    expect(layout.gapMm).toBe(170);
    expect(layout.renderedGapMm).toBe(170);
    expect(layout.cardHmm).toBe(20);
    expect(layout.cardWmm).toBe(148);

    expect(computeNUpLayout({ sheetWmm: 297, sheetHmm: 210, count: 4, gapMm: -5 }).gapMm).toBe(0);
    expect(
      computeNUpLayout({ sheetWmm: 297, sheetHmm: 210, count: 4, gapMm: Number.NaN }).gapMm,
    ).toBe(0);
  });
});

describe("normalizeMultiCardCount", () => {
  it("picks the nearest allowed count, ties to the larger", () => {
    expect(normalizeMultiCardCount(4, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(6, [4, 6])).toBe(6);
    expect(normalizeMultiCardCount(5, [4, 6])).toBe(6);
    expect(normalizeMultiCardCount(4.4, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(5.6, [4, 6])).toBe(6);
    expect(normalizeMultiCardCount(2, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(12, [4, 6])).toBe(6);
    expect(normalizeMultiCardCount(3, [2, 4, 6])).toBe(4);
    expect(normalizeMultiCardCount(1, [2, 4, 6])).toBe(2);
    expect(normalizeMultiCardCount(6, [2])).toBe(2);
  });

  it("defaults a missing or non-finite count to 4 before matching", () => {
    expect(normalizeMultiCardCount(undefined, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(null, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(Number.NaN, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount(Number.POSITIVE_INFINITY, [4, 6])).toBe(4);
    expect(normalizeMultiCardCount("6", [4, 6])).toBe(4);
    // The default still has to land on an allowed count.
    expect(normalizeMultiCardCount(undefined, [2])).toBe(2);
    expect(normalizeMultiCardCount(undefined, [6])).toBe(6);
  });

  it("returns 0 when nothing is allowed", () => {
    expect(normalizeMultiCardCount(4, [])).toBe(0);
    expect(normalizeMultiCardCount(undefined, [])).toBe(0);
  });
});

describe("duplex mirroring", () => {
  it("matches the known physical mappings", () => {
    // Portrait 1×2: short-edge flip swaps rows, long-edge is identity
    // (columns swap, but there is only one column).
    expect(mirrorCellIndex(0, 1, 2, "short", "portrait")).toBe(1);
    expect(mirrorCellIndex(1, 1, 2, "short", "portrait")).toBe(0);
    expect(mirrorCellIndex(0, 1, 2, "long", "portrait")).toBe(0);
    expect(mirrorCellIndex(1, 1, 2, "long", "portrait")).toBe(1);
    // Landscape 2×2: long-edge swaps rows, short-edge swaps columns.
    expect(mirrorCellIndex(0, 2, 2, "long", "landscape")).toBe(2);
    expect(mirrorCellIndex(1, 2, 2, "long", "landscape")).toBe(3);
    expect(mirrorCellIndex(2, 2, 2, "long", "landscape")).toBe(0);
    expect(mirrorCellIndex(3, 2, 2, "long", "landscape")).toBe(1);
    expect(mirrorCellIndex(0, 2, 2, "short", "landscape")).toBe(1);
    expect(mirrorCellIndex(1, 2, 2, "short", "landscape")).toBe(0);
    expect(mirrorCellIndex(2, 2, 2, "short", "landscape")).toBe(3);
    expect(mirrorCellIndex(3, 2, 2, "short", "landscape")).toBe(2);
    // Portrait 2×2 is the reverse of landscape on both flips.
    expect(mirrorCellIndex(0, 2, 2, "long", "portrait")).toBe(1);
    expect(mirrorCellIndex(3, 2, 2, "long", "portrait")).toBe(2);
    expect(mirrorCellIndex(0, 2, 2, "short", "portrait")).toBe(2);
    expect(mirrorCellIndex(3, 2, 2, "short", "portrait")).toBe(1);
    // Cell form agrees with the index form.
    expect(mirrorCell(0, 0, 2, 3, "short", "portrait")).toEqual({ col: 0, row: 2 });
    expect(mirrorCell(0, 0, 3, 2, "short", "landscape")).toEqual({ col: 2, row: 0 });
  });

  it("is an involution and a permutation on every grid/flip/orientation", () => {
    const grids: [number, number][] = [
      [1, 2],
      [2, 1],
      [2, 2],
      [2, 3],
      [3, 2],
    ];
    for (const orientation of ORIENTATIONS) {
      for (const flip of FLIPS) {
        for (const [cols, rows] of grids) {
          const mirrored: number[] = [];
          for (let index = 0; index < cols * rows; index++) {
            const once = mirrorCellIndex(index, cols, rows, flip, orientation);
            mirrored.push(once);
            expect(mirrorCellIndex(once, cols, rows, flip, orientation)).toBe(index);
          }
          expect([...mirrored].sort((a, b) => a - b)).toEqual(
            Array.from({ length: cols * rows }, (_, i) => i),
          );
        }
      }
    }
  });

  it("mirrors cut lines onto the back sheet's cut lines", () => {
    for (const orientation of ORIENTATIONS) {
      const { widthMm, heightMm } = paperDimsMm("a4", orientation);
      const layout = computeNUpLayout({ sheetWmm: widthMm, sheetHmm: heightMm, count: 6 });
      for (const flip of FLIPS) {
        // Full occupancy: mirrored front lines equal the back's lines.
        const full = Array.from({ length: 6 }, () => true);
        const fullFront = cutLinePositions(full, layout);
        const fullBackOccupied = full.map(
          (_, i) => full[mirrorCellIndex(i, layout.gridCols, layout.gridRows, flip, orientation)],
        );
        expect(mirrorCutLines(fullFront, widthMm, heightMm, flip, orientation)).toEqual(
          cutLinePositions(fullBackOccupied, layout),
        );

        // One occupied corner cell: the lines are asymmetric, so this
        // only passes if the axis that actually flips is the one mirrored.
        const front = [true, false, false, false, false, false];
        const back = Array.from({ length: 6 }, () => false);
        back[mirrorCellIndex(0, layout.gridCols, layout.gridRows, flip, orientation)] = true;
        expect(
          mirrorCutLines(cutLinePositions(front, layout), widthMm, heightMm, flip, orientation),
        ).toEqual(cutLinePositions(back, layout));
      }
    }
  });
});

describe("paper table agreement", () => {
  it("derives px dims from PAPER_MM for every size", () => {
    // PAPER_DIMS is not exported; getPaperDims is its public face.
    for (const [paper, { w, h }] of Object.entries(PAPER_MM)) {
      expect(getPaperDims(paper as PaperSizeId, "portrait")).toEqual({
        width: Math.round((w * 96) / 25.4),
        height: Math.round((h * 96) / 25.4),
      });
      expect(getPaperDims(paper as PaperSizeId, "landscape")).toEqual({
        width: Math.round((h * 96) / 25.4),
        height: Math.round((w * 96) / 25.4),
      });
    }
  });

  it("sizes Legal as 8.5×14in in px, mm and label", () => {
    expect(getPaperDims("legal", "portrait").height).toBe(1344);
    expect(getPaperDims("legal", "portrait").height).toBe(
      Math.round((PAPER_MM.legal.h * 96) / 25.4),
    );
    expect(PAPER_SIZE_OPTIONS.find((option) => option.id === "legal")?.sub).toBe("8.5 × 14 in");
  });

  it("re-exports PAPER_MM from the layout module", () => {
    expect(PAPER_MM_REEXPORT).toBe(PAPER_MM);
  });
});

describe("hang guard", () => {
  it("returns a finite layout for corrupt sheet/card sizes", () => {
    const cases = [
      // The original hang: 0mm card, 0mm gap made maxCols Infinity.
      { sheetWmm: 297, sheetHmm: 210, cardWmm: 0, cardHmm: 105, cardsPerPage: 4, gapMm: 0 },
      { sheetWmm: 297, sheetHmm: 210, cardWmm: -50, cardHmm: -50, cardsPerPage: 4 },
      { sheetWmm: Number.NaN, sheetHmm: 210, cardWmm: 105, cardHmm: 148, cardsPerPage: 4 },
      { sheetWmm: 0, sheetHmm: 0, cardWmm: 0, cardHmm: 0, cardsPerPage: 4, gapMm: 0 },
      {
        sheetWmm: 297,
        sheetHmm: 210,
        cardWmm: Number.POSITIVE_INFINITY,
        cardHmm: 105,
        cardsPerPage: 4,
        gapMm: Number.NaN,
      },
    ];
    for (const input of cases) {
      const layout = computeSheetLayout(input);
      expect(Object.values(layout).every((value) => Number.isFinite(value))).toBe(true);
      expect(layout.maxFit).toBeGreaterThanOrEqual(1);
      expect(layout.gridCols).toBeGreaterThanOrEqual(1);
      expect(layout.gridRows).toBeGreaterThanOrEqual(1);
    }
  });

  it("caps packGrid loops at the card count", () => {
    expect(packGrid(2, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toEqual({
      cols: 2,
      rows: 1,
    });
  });
});

describe("packGrid scoring", () => {
  it("wastes no cells before it squares the grid", () => {
    expect(packGrid(2, 2, 2)).toEqual({ cols: 2, rows: 1 });
    expect(packGrid(6, 3, 3)).toEqual({ cols: 3, rows: 2 });
    expect(packGrid(1, 2, 2)).toEqual({ cols: 1, rows: 1 });
    expect(packGrid(4, 2, 2)).toEqual({ cols: 2, rows: 2 });
    expect(packGrid(8, 3, 3)).toEqual({ cols: 3, rows: 3 });
    expect(packGrid(9, 3, 3)).toEqual({ cols: 3, rows: 3 });
  });

  it("keeps the pre-N-up squarest ranking only when asked for it", () => {
    expect(packGrid(2, 2, 2, "legacy-squarest")).toEqual({ cols: 2, rows: 2 });
    expect(packGrid(2, 2, 2)).toEqual({ cols: 2, rows: 1 });

    const legacy = computeSheetLayout({
      sheetWmm: 210,
      sheetHmm: 297,
      cardWmm: 90,
      cardHmm: 110,
      cardsPerPage: 2,
      packGridRanking: "legacy-squarest",
    });
    expect([legacy.gridCols, legacy.gridRows, legacy.offsetXmm, legacy.offsetYmm]).toEqual([
      2, 2, 15, 38.5,
    ]);
    const current = computeSheetLayout({
      sheetWmm: 210,
      sheetHmm: 297,
      cardWmm: 90,
      cardHmm: 110,
      cardsPerPage: 2,
    });
    expect([current.gridCols, current.gridRows, current.offsetXmm, current.offsetYmm]).toEqual([
      2, 1, 15, 93.5,
    ]);
  });

  it("still squares the grid when waste ties", () => {
    // 6×1 and 1×6 waste nothing too; squareness rejects the strip.
    expect(packGrid(6, 6, 6)).toEqual({ cols: 3, rows: 2 });
    expect(packGrid(4, 4, 4)).toEqual({ cols: 2, rows: 2 });
  });
});

describe("paperDimsMm custom normalisation", () => {
  it("falls back and clamps exactly as getPaperDims does", () => {
    // Width 0 is not a size: the A4 fallback side, in mm and px alike.
    const zeroWidth = { width: 0, height: 297, unit: "mm" as const };
    expect(paperDimsMm("custom", "portrait", zeroWidth)).toEqual({ widthMm: 210, heightMm: 297 });
    expect(getPaperDims("custom", "portrait", zeroWidth).width).toBe(Math.round((210 * 96) / 25.4));

    // Width 10mm is below the printable floor: clamped to 50mm.
    const narrow = { width: 10, height: 297, unit: "mm" as const };
    expect(paperDimsMm("custom", "portrait", narrow)).toEqual({ widthMm: 50, heightMm: 297 });
    expect(getPaperDims("custom", "portrait", narrow).width).toBe(Math.round((50 * 96) / 25.4));

    // And above the ceiling: clamped to 1200mm.
    const huge = { width: 5000, height: 297, unit: "mm" as const };
    expect(paperDimsMm("custom", "portrait", huge).widthMm).toBe(1200);
  });
});

describe("sheetOrientationForDims", () => {
  it("follows final sheet dimensions, using the label only for a square", () => {
    expect(sheetOrientationForDims(297, 210, "portrait")).toBe("landscape");
    expect(sheetOrientationForDims(210, 297, "landscape")).toBe("portrait");
    expect(sheetOrientationForDims(200, 200, "landscape")).toBe("landscape");
    expect(sheetOrientationForDims(200, 200, "portrait")).toBe("portrait");
  });
});
