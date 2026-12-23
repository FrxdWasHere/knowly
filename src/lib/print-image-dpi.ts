/**
 * Flattened-print DPI choices, split out of `print-rasterize.ts`
 * (Phase 9 perf): the flashcards studio needs `normalizePrintImageDpi`
 * synchronously while rendering its options, but the rasterizer itself
 * (1,600+ lines, browser-only) is loaded with a dynamic `import()` only
 * when a sheet is actually flattened. When the normalizer lived in
 * `print-rasterize.ts`, that one static import defeated the dynamic one
 * (Vite: INEFFECTIVE_DYNAMIC_IMPORT) and the whole rasterizer shipped in
 * the studio chunk. This module is dependency-free on purpose.
 */

/** DPI choices for the flattened sheets. */
export const PRINT_IMAGE_DPI_OPTIONS = [150, 200, 300] as const;
export type PrintImageDpi = (typeof PRINT_IMAGE_DPI_OPTIONS)[number];
export const DEFAULT_PRINT_IMAGE_DPI: PrintImageDpi = 200;

/** A saved DPI that is not one of the three choices falls back to 200. */
export function normalizePrintImageDpi(value: unknown): PrintImageDpi {
  return value === 150 || value === 200 || value === 300 ? value : DEFAULT_PRINT_IMAGE_DPI;
}
