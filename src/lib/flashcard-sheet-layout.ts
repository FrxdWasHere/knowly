/**
 * Flashcard sheet layout — pure geometry for multi-card sheets.
 *
 * Multi-card mode is N-up imposition: the user picks a sheet and a
 * count (preset chips, or any typed count the sheet can hold), and
 * the card size is derived by dividing the
 * sheet — A4 landscape 4-up is four 148.5×105mm cards tiling the
 * sheet exactly, with no leftover strip and no fit-clamping. Which
 * counts a sheet may offer is policy, not geometry, so it lives here
 * too (`multiCardAllowedCounts`): one resolver, so the studio, the
 * renderer and any saved-value normalisation cannot disagree about
 * what is allowed. The older independent-card-size model survives
 * only for the custom-card path (`computeSheetLayout`), where sheet
 * and card really are independent sizes and the count fit-clamps to
 * what fits at true physical size.
 *
 * Either way the grid is centred on the whole sheet — margins never
 * move it and never shrink it: the margin setting insets each card's
 * content inside its own cell (see `resolveMultiCardMargins`), it is
 * not a sheet inset. Cut guides are a cosmetic overlay only and
 * never enter this math at all. Everything here is in millimetres
 * and has no React dependency, so the studio and the paper both read
 * the same math and the tests can assert the exact tiling without
 * rendering anything.
 *
 * Dimensions are nominal millimetres from the paper table, not px
 * derived from `getPaperDims`: the px table rounds to whole pixels, and
 * that rounding is enough to make 2× 105mm read as 210.08mm and lose a
 * row. Nominal sizes tile exactly, as a printer sees them.
 */
import { normalizeCustomPaperSize, PAPER_MM } from "@/lib/print-options";
import type { CustomPaperSize, PaperOrientation, PaperSizeId } from "@/lib/print-options";

// Re-exported so existing importers keep working now that the paper
// table itself lives with the other print options.
export { PAPER_MM } from "@/lib/print-options";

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
    // Through the same normaliser getPaperDims uses, so a 0, negative
    // or out-of-range custom side falls back / clamps identically in
    // mm and in px — raw values here once let the two disagree about
    // the sheet the user was printing on.
    const size = normalizeCustomPaperSize(customPaper);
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
  /**
   * Grid ranking. Current custom layouts waste no cells before squaring
   * the grid; layouts migrated from a v1 save retain the pre-N-up
   * squarest-first ranking so their placement and cut boundaries do
   * not move during migration.
   */
  packGridRanking?: PackGridRanking;
}

export type PackGridRanking = "waste-first" | "legacy-squarest";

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
 * Pick the (cols, rows) holding at least `count` cells inside
 * `maxCols` × `maxRows` — custom-card path only; N-up mode derives
 * its grid from the count directly (`multiCardGrid`). Fewest wasted
 * cells wins first: an empty cell in the middle of the sheet is
 * worse than a strip, so 2 cards in a 2×2 fit pack 2×1 and 6 in a
 * 3×3 fit pack 3×2, not a square with holes. Squareness
 * (|cols−rows|) breaks waste ties, which is what stops the strip
 * when a real grid wastes no more — 6 in a 6×6 fit is 3×2, not 6×1,
 * and 4 in a 4×4 fit is 2×2 — then the wider grid wins a remaining
 * tie (a landscape sheet reads left-to-right first).
 */
export function packGrid(
  count: number,
  maxCols: number,
  maxRows: number,
  ranking: PackGridRanking = "waste-first",
): { cols: number; rows: number } {
  // Sanitise and cap before looping: a grid never needs more columns
  // or rows than it has cards, so capping both loops at `count` loses
  // no candidate — and it is the belt to computeSheetLayout's braces,
  // because an infinite maxCols (a 0mm card) once looped here forever.
  const safeCount = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
  const colCap = Math.min(
    Number.isFinite(maxCols) ? Math.max(1, Math.floor(maxCols)) : safeCount,
    safeCount,
  );
  const rowCap = Math.min(
    Number.isFinite(maxRows) ? Math.max(1, Math.floor(maxRows)) : safeCount,
    safeCount,
  );
  let best: { cols: number; rows: number } | null = null;
  for (let cols = 1; cols <= colCap; cols++) {
    for (let rows = 1; rows <= rowCap; rows++) {
      if (cols * rows < safeCount) continue;
      const candidate = { cols, rows };
      if (best === null) {
        best = candidate;
        continue;
      }
      const score = (g: { cols: number; rows: number }) =>
        ranking === "legacy-squarest"
          ? ([Math.abs(g.cols - g.rows), g.cols * g.rows - safeCount, -g.cols] as const)
          : ([g.cols * g.rows - safeCount, Math.abs(g.cols - g.rows), -g.cols] as const);
      const [aWaste, aDiff, aNegCols] = score(candidate);
      const [bWaste, bDiff, bNegCols] = score(best);
      if (
        aWaste < bWaste ||
        (aWaste === bWaste && aDiff < bDiff) ||
        (aWaste === bWaste && aDiff === bDiff && aNegCols < bNegCols)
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
  // Sanitise before any division: a 0mm card with a 0mm gap once made
  // maxCols Infinity and hung packGrid, and a NaN side poisoned every
  // derived number. A corrupt sheet falls back to the card's size (or
  // A4 when the card is corrupt too) and a corrupt card is treated as
  // sheet-sized — either way the result is a safe, finite 1-up layout
  // instead of a hang. Valid inputs pass through untouched.
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  const sheetValid = positive(input.sheetWmm) && positive(input.sheetHmm);
  const cardValid = positive(input.cardWmm) && positive(input.cardHmm);
  const sheetWmm = sheetValid ? input.sheetWmm : cardValid ? input.cardWmm : PAPER_MM.a4.w;
  const sheetHmm = sheetValid ? input.sheetHmm : cardValid ? input.cardHmm : PAPER_MM.a4.h;
  const cardWmm = cardValid ? input.cardWmm : sheetWmm;
  const cardHmm = cardValid ? input.cardHmm : sheetHmm;
  // The gap eats sheet space too: n cards across need n card widths
  // plus n−1 gaps, so the fit is (sheet + gap) / (card + gap).
  const gapMm = Number.isFinite(input.gapMm) ? Math.max(0, input.gapMm ?? 0) : 0;
  // A card larger than the sheet still prints 1-up, scaled down to fit —
  // never zero columns, never a divide by zero. This fit guard is the
  // only shrink in the model: margins never shrink the grid (they inset
  // each card's content inside its own cell instead), so a tile always
  // renders at true size exactly like a single card.
  const maxCols = Math.max(1, Math.floor((sheetWmm + gapMm) / (cardWmm + gapMm)));
  const maxRows = Math.max(1, Math.floor((sheetHmm + gapMm) / (cardHmm + gapMm)));
  const maxFit = maxCols * maxRows;
  const cardsPerPage = Math.min(Math.max(1, Math.floor(input.cardsPerPage) || 1), maxFit);
  const { cols: gridCols, rows: gridRows } = packGrid(
    cardsPerPage,
    maxCols,
    maxRows,
    input.packGridRanking,
  );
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

/* --------------------------------------------------------------------- *
 * N-up multi-card policy — sheet + count in, card size derived
 * --------------------------------------------------------------------- */

/** The counts multi-card mode imposes. 1-up is single-card print, not
 *  a multi-card count, so it is deliberately not in this union. */
export type MultiCardCount = 2 | 4 | 6;

/** Hard ceiling for a typed cards-per-page count, either mode. */
export const MAX_CARDS_PER_PAGE = 24;

/**
 * At this many cards per page and above, card backs print the answer
 * only — the explanation (and tutor why-correct) is omitted in every
 * print path, because at 6-up and denser it crowds out the answer.
 */
export const EXPLANATION_OMIT_MIN_CARDS_PER_PAGE = 6;

export function flashcardBackOmitsExplanation(cardsPerPage: number): boolean {
  return (
    Number.isFinite(cardsPerPage) && Math.floor(cardsPerPage) >= EXPLANATION_OMIT_MIN_CARDS_PER_PAGE
  );
}

/** Clamp a typed/saved count into 1..max (max itself capped). */
export function clampCardsPerPage(count: unknown, max: number = MAX_CARDS_PER_PAGE): number {
  const ceiling = Math.min(
    MAX_CARDS_PER_PAGE,
    Number.isFinite(max) ? Math.max(1, Math.floor(max)) : MAX_CARDS_PER_PAGE,
  );
  const target = typeof count === "number" && Number.isFinite(count) ? Math.floor(count) : 4;
  return Math.min(ceiling, Math.max(1, target));
}

/**
 * Most cards a derived-mode sheet may divide into: one card needs at
 * least ~52×50mm of sheet to stay studyable, so the ceiling follows
 * sheet area (A5 ≈ 11, A4/Letter ≈ 23, A3/Legal hit the 24 cap).
 * Eligibility (A5-or-larger) is `multiCardAllowedCounts`' call; this
 * only sizes the typed-count range on an eligible sheet.
 */
export function derivedMaxCardsPerPage(sheetWmm: number, sheetHmm: number): number {
  const area =
    Number.isFinite(sheetWmm) && Number.isFinite(sheetHmm) && sheetWmm > 0 && sheetHmm > 0
      ? sheetWmm * sheetHmm
      : PAPER_MM.a4.w * PAPER_MM.a4.h;
  return Math.min(MAX_CARDS_PER_PAGE, Math.max(2, Math.floor(area / 2600)));
}

/**
 * Which N-up counts a sheet may offer — the single source of truth,
 * so the studio's choices, the renderer and saved-value normalisation
 * all read the same policy. The floor is a usable card: A6/A7 sheets
 * are already card-sized, so dividing one only makes confetti and
 * they offer nothing; A5 halves into two A6-ish cards but quarters
 * would be too small to study from; A4-and-up sheets take 4 or 6.
 * A custom sheet is judged by area alone — at least an A5's worth of
 * paper earns the full 2/4/6, anything smaller offers nothing —
 * because a custom size has no name to key a table off.
 */
export function multiCardAllowedCounts(
  sheetPaper: PaperSizeId,
  customPaper?: CustomPaperSize,
): number[] {
  switch (sheetPaper) {
    case "a5":
      return [2];
    case "a4":
    case "a3":
    case "letter":
    case "legal":
    case "b5":
      return [4, 6];
    case "a6":
    case "a7":
      return [];
    case "custom": {
      const { widthMm, heightMm } = paperDimsMm("custom", "portrait", customPaper);
      return widthMm * heightMm >= PAPER_MM.a5.w * PAPER_MM.a5.h ? [2, 4, 6] : [];
    }
  }
}

/**
 * The grid a count imposes on a sheet of the given shape. The long
 * edge takes the larger share — 6-up is 2×3 on a portrait sheet and
 * 3×2 on a landscape one, 2-up halves along the long edge — so cards
 * keep roughly the sheet's own proportions instead of turning into
 * strips. `count` is expected to be an allowed 2, 4 or 6 (run saved
 * values through `normalizeMultiCardCount` first); anything else
 * falls back to the 4-up grid rather than inventing a shape.
 */
export function multiCardGrid(
  count: number,
  sheetWmm: number,
  sheetHmm: number,
): { cols: number; rows: number } {
  const safeCount = clampCardsPerPage(count);
  const sheetW = Number.isFinite(sheetWmm) && sheetWmm > 0 ? sheetWmm : PAPER_MM.a4.w;
  const sheetH = Number.isFinite(sheetHmm) && sheetHmm > 0 ? sheetHmm : PAPER_MM.a4.h;
  // Score every grid that holds the count: card aspect close to the
  // sheet's own aspect wins (cards keep the sheet's proportions
  // instead of turning into strips), each wasted empty cell costs a
  // fixed penalty so a prime count like 5 packs 2×3 on portrait
  // rather than a 1×5 strip, and the wider grid breaks ties. The
  // preset counts keep their historic grids exactly (2 = halved
  // along the long edge, 4 = 2×2, 6 = 2×3 portrait / 3×2 landscape).
  const sheetAspect = sheetW / sheetH;
  // A grid whose cards drop below a studyable side (~35mm) is only
  // chosen when no grid keeps both sides at/above it — otherwise an
  // exact-factor strip (A4 portrait 22-up as 2×11, 105×27mm cards)
  // beats a near-square grid with an empty cell, and extreme-aspect
  // custom sheets divide into ribbons.
  const candidates: { cols: number; rows: number; minSide: number }[] = [];
  for (let cols = 1; cols <= safeCount; cols++) {
    const rows = Math.ceil(safeCount / cols);
    candidates.push({
      cols,
      rows,
      minSide: Math.min(sheetW / cols, sheetH / rows),
    });
  }
  const feasible = candidates.filter((c) => c.minSide >= 35);
  const pool = feasible.length > 0 ? feasible : candidates;
  let best: { cols: number; rows: number; score: number } | null = null;
  for (const { cols, rows } of pool) {
    const waste = cols * rows - safeCount;
    const cardAspect = sheetW / cols / (sheetH / rows);
    const score = Math.abs(Math.log(cardAspect / sheetAspect)) + waste * 0.75;
    // Ties go to the grid whose larger share sits along the sheet's
    // long edge (portrait: more rows; landscape: more cols) — that is
    // what keeps 2-up halving along the long edge, where both grids
    // score identically.
    const longEdgeShare = sheetH >= sheetW ? rows - cols : cols - rows;
    const bestShare =
      best === null ? -Infinity : sheetH >= sheetW ? best.rows - best.cols : best.cols - best.rows;
    if (
      best === null ||
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && longEdgeShare > bestShare)
    ) {
      best = { cols, rows, score };
    }
  }
  return best ? { cols: best.cols, rows: best.rows } : { cols: 1, rows: 1 };
}

/**
 * Map a saved or requested count onto the counts a sheet actually
 * allows: the nearest allowed count wins, ties go to the larger (a
 * saved 5 on a 4/6 sheet meant "as many as possible", not fewer), and
 * a missing or non-finite count defaults to 4 before matching — the
 * old multi-card default — so an old save lands somewhere sensible
 * instead of nowhere. No allowed counts means multi-card is off for
 * this sheet, reported as 0.
 */
export function normalizeMultiCardCount(count: unknown, allowed: readonly number[]): number {
  if (allowed.length === 0) return 0;
  const target = typeof count === "number" && Number.isFinite(count) ? count : 4;
  let best = allowed[0]!;
  for (const candidate of allowed) {
    const distance = Math.abs(candidate - target);
    const bestDistance = Math.abs(best - target);
    if (distance < bestDistance || (distance === bestDistance && candidate > best)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * N-up layout: divide the sheet into the count's grid and let the
 * card size be whatever falls out, so the cards tile the sheet
 * exactly — no leftover strip, no fit-clamp, scale always 1. The gap
 * comes out of the card size (cards plus gaps still sum to the sheet
 * exactly) and is clamped so no card side drops below 20mm: a gap
 * that ate the card would leave nothing to print on. Returned as a
 * plain MultiCardSheetLayout so downstream rendering consumes it
 * unchanged — maxFit and cardsPerPage are the count itself, the grid
 * fills the whole sheet, and the offset is 0 because there is no
 * leftover space to centre.
 *
 * `cardWmm`/`cardHmm` are the exact unrounded derived sizes, so
 * cols × cardW + (cols−1) × gap reproduces the sheet width to float
 * precision; the rendered pair is the same size at 2dp, matching how
 * computeSheetLayout reports rendered sizes. The gap is rounded to
 * 2dp before dividing, so gapMm, renderedGapMm and the tiling all
 * agree on one number.
 */
export function computeNUpLayout(input: {
  sheetWmm: number;
  sheetHmm: number;
  count: number;
  gapMm?: number;
}): MultiCardSheetLayout {
  // Same hang/NaN guard as computeSheetLayout: a corrupt sheet falls
  // back to A4 and a corrupt count to the 4-up default; a typed count
  // clamps to what this sheet may divide into, so the layout is
  // always finite and the grid always holds at least cardsPerPage.
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  const sheetWmm = positive(input.sheetWmm) ? input.sheetWmm : PAPER_MM.a4.w;
  const sheetHmm = positive(input.sheetHmm) ? input.sheetHmm : PAPER_MM.a4.h;
  const count = clampCardsPerPage(input.count, derivedMaxCardsPerPage(sheetWmm, sheetHmm));
  const { cols, rows } = multiCardGrid(count, sheetWmm, sheetHmm);
  const requestedGap = Number.isFinite(input.gapMm) ? Math.max(0, input.gapMm ?? 0) : 0;
  // Largest gap that still leaves every card at least 20mm a side;
  // on a sheet too small even for that, the gap simply gives up to 0.
  const maxGapFor = (sheetMm: number, cells: number) =>
    cells > 1 ? (sheetMm - cells * 20) / (cells - 1) : Number.POSITIVE_INFINITY;
  const gapMm = roundMm(
    Math.max(0, Math.min(requestedGap, maxGapFor(sheetWmm, cols), maxGapFor(sheetHmm, rows))),
  );
  const cardWmm = (sheetWmm - (cols - 1) * gapMm) / cols;
  const cardHmm = (sheetHmm - (rows - 1) * gapMm) / rows;
  return {
    sheetWmm,
    sheetHmm,
    cardWmm,
    cardHmm,
    maxCols: cols,
    maxRows: rows,
    maxFit: count,
    cardsPerPage: count,
    gapMm,
    renderedGapMm: gapMm,
    gridCols: cols,
    gridRows: rows,
    scale: 1,
    renderedCardWmm: roundMm(cardWmm),
    renderedCardHmm: roundMm(cardHmm),
    gridWmm: roundMm(sheetWmm),
    gridHmm: roundMm(sheetHmm),
    offsetXmm: 0,
    offsetYmm: 0,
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
 * The orientation of the final sheet, from its actual dimensions. A
 * custom sheet's width/height can already describe a landscape sheet
 * while the saved orientation label says portrait (or vice versa);
 * duplex edge names follow the physical sheet, so the label is only
 * a tie-breaker for a square sheet.
 */
export function sheetOrientationForDims(
  sheetWmm: number,
  sheetHmm: number,
  fallback: PaperOrientation,
): PaperOrientation {
  if (sheetWmm > sheetHmm) return "landscape";
  if (sheetHmm > sheetWmm) return "portrait";
  return fallback;
}

/**
 * Whether a duplex flip swaps rows (rather than columns). "Long edge"
 * and "short edge" name the sheet's edges, not fixed axes, so the
 * axis a flip turns around depends on orientation: a portrait sheet's
 * long edges are its vertical sides, so long-edge flip turns it like
 * a book page around a vertical axis and columns swap, while its
 * short-edge flip turns around a horizontal axis and rows swap. A
 * landscape sheet is the reverse on both. Rows therefore swap
 * exactly when (long && landscape) || (short && portrait) — hard-
 * coding long→rows was only ever right for landscape sheets and put
 * every portrait back on the wrong card.
 */
function flipSwapsRows(flip: DuplexFlip, orientation: PaperOrientation): boolean {
  return (
    (flip === "long" && orientation === "landscape") ||
    (flip === "short" && orientation === "portrait")
  );
}

/**
 * Mirror one grid cell across the flip axis, so the back printed in
 * the mirrored cell lands physically behind the front cell once the
 * sheet is flipped. Only the cell position is mirrored — the back
 * content itself renders normally, never mirrored.
 */
export function mirrorCell(
  col: number,
  row: number,
  gridCols: number,
  gridRows: number,
  flip: DuplexFlip,
  orientation: PaperOrientation,
): { col: number; row: number } {
  return flipSwapsRows(flip, orientation)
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
  orientation: PaperOrientation,
): number {
  const { col, row } = indexToCell(index, gridCols);
  const mirrored = mirrorCell(col, row, gridCols, gridRows, flip, orientation);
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
 * Map cut-line positions across the flip. The axis that actually
 * flips is the one whose lines move: when rows swap, horizontal
 * lines mirror top↔bottom (y → sheetH − y) and vertical lines sit
 * on the same x; when columns swap, vertical lines mirror
 * left↔right and horizontal lines stay. Which case applies depends
 * on orientation as well as flip (see `flipSwapsRows`). Front and
 * back cut lines must coincide under this transform, or the backs
 * would not line up with the fronts after flipping the sheet.
 */
export function mirrorCutLines(
  lines: CutLinePositions,
  sheetWmm: number,
  sheetHmm: number,
  flip: DuplexFlip,
  orientation: PaperOrientation,
): CutLinePositions {
  const swapsRows = flipSwapsRows(flip, orientation);
  const verticalMm = swapsRows
    ? [...lines.verticalMm].sort((a, b) => a - b)
    : lines.verticalMm.map((x) => roundMm(sheetWmm - x)).sort((a, b) => a - b);
  const horizontalMm = swapsRows
    ? lines.horizontalMm.map((y) => roundMm(sheetHmm - y)).sort((a, b) => a - b)
    : [...lines.horizontalMm].sort((a, b) => a - b);
  return { verticalMm, horizontalMm };
}
