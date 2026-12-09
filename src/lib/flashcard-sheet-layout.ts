/**
 * Flashcard sheet layout — pure geometry for multi-card sheets.
 *
 * A sheet and a card are independent sizes: the sheet (e.g. A4) holds a
 * grid of cards (e.g. A6), each at true physical size. The grid is
 * centred on the whole sheet — margins never move it and never shrink
 * it: the margin setting insets each card's content inside its own
 * cell (see `resolveMultiCardMargins`), it is not a sheet inset. Cut
 * guides are a cosmetic overlay only and never enter this math at all.
 * Everything here is in millimetres and has no React dependency, so
 * the studio and the paper both read the same math and the tests can
 * assert the exact fit (A4 + 4× A6 landscape tiles 2×2, 296×210 of
 * 297×210) without rendering anything.
 *
 * Dimensions are nominal millimetres from the paper table, not px
 * derived from `getPaperDims`: the px table rounds to whole pixels, and
 * that rounding is enough to make 2× 105mm read as 210.08mm and lose a
 * row. Nominal sizes tile exactly, as a printer sees them.
 */
import type { CustomPaperSize, PaperOrientation, PaperSizeId } from "@/lib/print-options";

/** Nominal portrait size in mm. Letter/legal/B5 in exact mm. */
export const PAPER_MM: Record<Exclude<PaperSizeId, "custom">, { w: number; h: number }> = {
  a7: { w: 74, h: 105 },
  a6: { w: 105, h: 148 },
  a5: { w: 148, h: 210 },
  a4: { w: 210, h: 297 },
  a3: { w: 297, h: 420 },
  letter: { w: 215.9, h: 279.4 },
  legal: { w: 215.9, h: 355.6 },
  b5: { w: 176, h: 250 },
};

/** Millimetres → CSS px at 96dpi. */
export function mmToPx(mm: number): number {
  return (mm * 96) / 25.4;
}

/** Sheet (or card) size in mm, honouring orientation and custom sizes. */
export function paperDimsMm(
  paper: PaperSizeId,
  orientation: PaperOrientation,
  customPaper?: CustomPaperSize,
): { widthMm: number; heightMm: number } {
  let dims: { w: number; h: number };
  if (paper === "custom") {
    const size = customPaper ?? { width: 210, height: 297, unit: "mm" as const };
    const toMm = (n: number) => (size.unit === "in" ? n * 25.4 : n);
    dims = { w: toMm(size.width), h: toMm(size.height) };
  } else {
    dims = PAPER_MM[paper] ?? PAPER_MM.a4;
  }
  return orientation === "landscape"
    ? { widthMm: dims.h, heightMm: dims.w }
    : { widthMm: dims.w, heightMm: dims.h };
}

export interface SheetLayoutInput {
  sheetWmm: number;
  sheetHmm: number;
  cardWmm: number;
  cardHmm: number;
  /** How many cards the user asked for on one sheet. */
  cardsPerPage: number;
  /** Gap between cards in mm (0 = edge-to-edge tiling). */
  gapMm?: number;
}

export interface MultiCardSheetLayout {
  sheetWmm: number;
  sheetHmm: number;
  cardWmm: number;
  cardHmm: number;
  /** Whole cards that fit across / down the sheet at true size. */
  maxCols: number;
  maxRows: number;
  maxFit: number;
  /** The requested count, clamped into 1..maxFit. */
  cardsPerPage: number;
  /** Gap between cards, as requested (mm, 0 = edge-to-edge tiling). */
  gapMm: number;
  /** Gap actually rendered (mm) — the requested gap scaled by `scale`,
   *  so cells plus gaps still tile the grid exactly when the fit guard
   *  shrinks a card that is larger than the sheet. */
  renderedGapMm: number;
  /** Grid the count packs into (squarest that holds it). */
  gridCols: number;
  gridRows: number;
  /**
   * Fit guard, 1 unless the card is larger than the sheet (a single
   * card still prints 1-up, scaled down to fit). Margins never shrink
   * this — the grid is always true size otherwise, so a tile renders
   * exactly like a single card.
   */
  scale: number;
  /** Actual rendered card size in mm — the shrink made visible. */
  renderedCardWmm: number;
  renderedCardHmm: number;
  /** Grid size in mm at the rendered scale. */
  gridWmm: number;
  gridHmm: number;
  /** Grid origin in mm from the sheet's top-left corner (centred on
   *  the whole sheet — margins never move it). */
  offsetXmm: number;
  offsetYmm: number;
  /** Printable area in mm — the whole sheet; margins live inside each
   *  card, not on the sheet. */
  printableWmm: number;
  printableHmm: number;
}

/**
 * Pick the squarest (cols, rows) holding at least `count` cells inside
 * `maxCols` × `maxRows`: fewest wasted cells first is wrong — a 1×6
 * strip wastes nothing but is not a grid — so squareness (|cols−rows|)
 * wins, then waste, then the wider grid on a tie (a landscape sheet
 * reads left-to-right first).
 */
export function packGrid(
  count: number,
  maxCols: number,
  maxRows: number,
): { cols: number; rows: number } {
  let best: { cols: number; rows: number } | null = null;
  for (let cols = 1; cols <= maxCols; cols++) {
    for (let rows = 1; rows <= maxRows; rows++) {
      if (cols * rows < count) continue;
      const candidate = { cols, rows };
      if (best === null) {
        best = candidate;
        continue;
      }
      const score = (g: { cols: number; rows: number }) =>
        [Math.abs(g.cols - g.rows), g.cols * g.rows - count, -g.cols] as const;
      const [aDiff, aWaste, aNegCols] = score(candidate);
      const [bDiff, bWaste, bNegCols] = score(best);
      if (
        aDiff < bDiff ||
        (aDiff === bDiff && aWaste < bWaste) ||
        (aDiff === bDiff && aWaste === bWaste && aNegCols < bNegCols)
      ) {
        best = candidate;
      }
    }
  }
  // count is already clamped to maxFit, so a grid always exists; this is
  // only a guard against a 0-size sheet.
  return best ?? { cols: 1, rows: 1 };
}

/** Round to 2dp so studio footers read "148 × 105 mm", not 147.9999. */
export function roundMm(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeSheetLayout(input: SheetLayoutInput): MultiCardSheetLayout {
  const { sheetWmm, sheetHmm, cardWmm, cardHmm } = input;
  // The gap eats sheet space too: n cards across need n card widths
  // plus n−1 gaps, so the fit is (sheet + gap) / (card + gap).
  const gapMm = Math.max(0, input.gapMm ?? 0);
  // A card larger than the sheet still prints 1-up, scaled down to fit —
  // never zero columns, never a divide by zero. This fit guard is the
  // only shrink in the model: margins never shrink the grid (they inset
  // each card's content inside its own cell instead), so a tile always
  // renders at true size exactly like a single card.
  const maxCols = Math.max(1, Math.floor((sheetWmm + gapMm) / (cardWmm + gapMm)));
  const maxRows = Math.max(1, Math.floor((sheetHmm + gapMm) / (cardHmm + gapMm)));
  const maxFit = maxCols * maxRows;
  const cardsPerPage = Math.min(Math.max(1, Math.floor(input.cardsPerPage) || 1), maxFit);
  const { cols: gridCols, rows: gridRows } = packGrid(cardsPerPage, maxCols, maxRows);
  const gridWmm = gridCols * cardWmm + (gridCols - 1) * gapMm;
  const gridHmm = gridRows * cardHmm + (gridRows - 1) * gapMm;
  const scale = Math.min(1, sheetWmm / cardWmm, sheetHmm / cardHmm);
  const renderedCardWmm = roundMm(cardWmm * scale);
  const renderedCardHmm = roundMm(cardHmm * scale);
  const renderedGapMm = roundMm(gapMm * scale);
  const gridWScaled = gridWmm * scale;
  const gridHScaled = gridHmm * scale;
  return {
    sheetWmm,
    sheetHmm,
    cardWmm,
    cardHmm,
    maxCols,
    maxRows,
    maxFit,
    cardsPerPage,
    gapMm,
    renderedGapMm,
    gridCols,
    gridRows,
    scale,
    renderedCardWmm,
    renderedCardHmm,
    gridWmm: roundMm(gridWScaled),
    gridHmm: roundMm(gridHScaled),
    // Centred on the whole sheet — no margin inset, so the grid never
    // moves when the margins (or the cut guides) change.
    offsetXmm: roundMm((sheetWmm - gridWScaled) / 2),
    offsetYmm: roundMm((sheetHmm - gridHScaled) / 2),
    printableWmm: roundMm(sheetWmm),
    printableHmm: roundMm(sheetHmm),
  };
}

/** Feasible per-page counts (1 always offered) up to maxFit. */
export const CARDS_PER_PAGE_CHOICES = [1, 2, 4, 6, 8, 9, 12] as const;

export function availableCardsPerPage(maxFit: number): number[] {
  return CARDS_PER_PAGE_CHOICES.filter((n) => n <= maxFit);
}

export type DuplexFlip = "long" | "short";

/**
 * Mirror one grid cell across the flip axis. Long-edge flip turns the
 * sheet over around its horizontal axis (rows swap); short-edge flip
 * around its vertical axis (columns swap). Only the cell position is
 * mirrored — the back content itself renders normally, never mirrored.
 */
export function mirrorCell(
  col: number,
  row: number,
  gridCols: number,
  gridRows: number,
  flip: DuplexFlip,
): { col: number; row: number } {
  return flip === "long"
    ? { col, row: gridRows - 1 - row }
    : { col: gridCols - 1 - col, row };
}

/** Reading-order index of a cell, and back again. */
export function cellIndex(col: number, row: number, gridCols: number): number {
  return row * gridCols + col;
}

export function indexToCell(index: number, gridCols: number): { col: number; row: number } {
  return { col: index % gridCols, row: Math.floor(index / gridCols) };
}

/** Mirror a reading-order cell index across the flip axis. */
export function mirrorCellIndex(
  index: number,
  gridCols: number,
  gridRows: number,
  flip: DuplexFlip,
): number {
  const { col, row } = indexToCell(index, gridCols);
  const mirrored = mirrorCell(col, row, gridCols, gridRows, flip);
  return cellIndex(mirrored.col, mirrored.row, gridCols);
}

export interface CutLinePositions {
  /** x of each vertical divider, mm from the sheet's left edge. */
  verticalMm: number[];
  /** y of each horizontal divider, mm from the sheet's top edge. */
  horizontalMm: number[];
}

/**
 * Full-bleed dashed dividers at the boundaries of occupied cells: a
 * vertical line at the boundary between columns c−1 and c when any
 * occupied cell sits in either column, likewise horizontal. On a partial
 * sheet the wholly empty rows/columns get no lines. With a gap between
 * cards the divider runs down the centre of the gap — cutting there
 * leaves the gap split evenly between the two cards — and with no gap
 * it sits on the cell join, exactly as before.
 */
export function cutLinePositions(
  occupied: readonly boolean[],
  layout: MultiCardSheetLayout,
): CutLinePositions {
  const {
    gridCols,
    gridRows,
    offsetXmm,
    offsetYmm,
    renderedCardWmm,
    renderedCardHmm,
    renderedGapMm,
  } = layout;
  const verticalMm: number[] = [];
  for (let c = 1; c < gridCols; c++) {
    let touches = false;
    for (let r = 0; r < gridRows && !touches; r++) {
      if (occupied[cellIndex(c - 1, r, gridCols)] || occupied[cellIndex(c, r, gridCols)]) {
        touches = true;
      }
    }
    if (touches)
      verticalMm.push(
        roundMm(offsetXmm + c * renderedCardWmm + (c - 1) * renderedGapMm + renderedGapMm / 2),
      );
  }
  const horizontalMm: number[] = [];
  for (let r = 1; r < gridRows; r++) {
    let touches = false;
    for (let c = 0; c < gridCols && !touches; c++) {
      if (occupied[cellIndex(c, r - 1, gridCols)] || occupied[cellIndex(c, r, gridCols)]) {
        touches = true;
      }
    }
    if (touches)
      horizontalMm.push(
        roundMm(offsetYmm + r * renderedCardHmm + (r - 1) * renderedGapMm + renderedGapMm / 2),
      );
  }
  return { verticalMm, horizontalMm };
}

/**
 * Map cut-line positions across the flip: a long-edge flip mirrors
 * horizontal lines top↔bottom (vertical lines sit on the same x); a
 * short-edge flip mirrors vertical lines left↔right. Front and back
 * cut lines must coincide under this transform, or the backs would not
 * line up with the fronts after flipping the sheet.
 */
export function mirrorCutLines(
  lines: CutLinePositions,
  sheetWmm: number,
  sheetHmm: number,
  flip: DuplexFlip,
): CutLinePositions {
  const verticalMm =
    flip === "short"
      ? lines.verticalMm.map((x) => roundMm(sheetWmm - x)).sort((a, b) => a - b)
      : [...lines.verticalMm].sort((a, b) => a - b);
  const horizontalMm =
    flip === "long"
      ? lines.horizontalMm.map((y) => roundMm(sheetHmm - y)).sort((a, b) => a - b)
      : [...lines.horizontalMm].sort((a, b) => a - b);
  return { verticalMm, horizontalMm };
}
