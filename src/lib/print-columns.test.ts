import { describe, expect, it } from "vitest";
import {
  PAPER_COLUMN_GAP_PX,
  columnFlowHeight,
  columnWidth,
  defaultCoursePrintOptions,
  normalizePrintColumns,
} from "@/components/print/course-paper";
import { defaultModulePrintOptions } from "@/components/print/module-paper";

describe("two-column print option", () => {
  it("defaults to a single column in both print studios", () => {
    expect(defaultCoursePrintOptions.columns).toBe(1);
    expect(defaultModulePrintOptions.columns).toBe(1);
  });

  it("normalizes anything that is not an explicit 2 to single-column", () => {
    expect(normalizePrintColumns(undefined)).toBe(1);
    expect(normalizePrintColumns(null)).toBe(1);
    expect(normalizePrintColumns(1)).toBe(1);
    expect(normalizePrintColumns("2")).toBe(1);
    expect(normalizePrintColumns(2)).toBe(2);
  });

  it("measures one column at half the content width minus the gap", () => {
    expect(columnWidth(698, 1)).toBe(698);
    expect(columnWidth(698, 2)).toBe((698 - PAPER_COLUMN_GAP_PX) / 2);
    expect(columnWidth(100, 2)).toBeGreaterThanOrEqual(100);
  });

  it("a two-column sheet holds twice the flow height", () => {
    expect(columnFlowHeight(900, 1)).toBe(900);
    expect(columnFlowHeight(900, 2)).toBe(1800);
  });
});
