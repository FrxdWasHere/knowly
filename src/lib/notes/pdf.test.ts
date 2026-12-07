/**
 * Feature 131 — capped, resumable PDF import with progress.
 *
 * The rendering itself needs pdf.js + a canvas, so the unit tests cover
 * the cap math the importer and the "first N of M pages" note share:
 * `pdfImportPlan`. The caps themselves (50 MB / 100 pages) are asserted
 * so a quiet change to either constant fails loudly.
 */
import { describe, expect, it } from "vitest";
import { PDF_MAX_FILE_SIZE, PDF_MAX_PAGES, pdfImportPlan } from "./pdf";

describe("pdfImportPlan", () => {
  it("imports every page when the PDF is under the cap", () => {
    expect(pdfImportPlan(12, 100)).toEqual({ imported: 12, total: 12, truncated: false });
  });

  it("caps at maxPages and reports the truncation", () => {
    expect(pdfImportPlan(250, 100)).toEqual({ imported: 100, total: 250, truncated: true });
  });

  it("is not truncated when the PDF has exactly maxPages", () => {
    expect(pdfImportPlan(100, 100)).toEqual({ imported: 100, total: 100, truncated: false });
  });

  it("handles an empty PDF", () => {
    expect(pdfImportPlan(0, 100)).toEqual({ imported: 0, total: 0, truncated: false });
  });

  it("clamps nonsense inputs instead of importing a negative page count", () => {
    expect(pdfImportPlan(-5, 100)).toEqual({ imported: 0, total: 0, truncated: false });
    expect(pdfImportPlan(10, -1)).toEqual({ imported: 0, total: 10, truncated: true });
  });
});

describe("PDF import caps", () => {
  it("caps imports at 100 pages", () => {
    expect(PDF_MAX_PAGES).toBe(100);
  });

  it("caps imports at 50 MB", () => {
    expect(PDF_MAX_FILE_SIZE).toBe(50 * 1024 * 1024);
  });
});
