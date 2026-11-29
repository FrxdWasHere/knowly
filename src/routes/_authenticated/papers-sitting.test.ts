import { describe, expect, it } from "vitest";
import { validateSittingInput } from "./papers";

// Bug #34: the sitting dialog used to accept fractional scores and negative
// minutes. The validator is the single gate submit() uses.
describe("validateSittingInput", () => {
  const total = 20;

  it("accepts a whole-number score in range with no minutes", () => {
    expect(validateSittingInput("14", "", total)).toBeNull();
    expect(validateSittingInput("0", "", total)).toBeNull();
    expect(validateSittingInput("20", "", total)).toBeNull();
  });

  it("accepts a whole-number, non-negative minutes value", () => {
    expect(validateSittingInput("14", "45", total)).toBeNull();
    expect(validateSittingInput("14", "0", total)).toBeNull();
  });

  it("rejects an empty score", () => {
    expect(validateSittingInput("", "", total)).not.toBeNull();
  });

  it("rejects a fractional score", () => {
    expect(validateSittingInput("7.5", "", total)).not.toBeNull();
  });

  it("rejects a score above the total", () => {
    expect(validateSittingInput("21", "", total)).not.toBeNull();
  });

  it("rejects a negative score", () => {
    expect(validateSittingInput("-1", "", total)).not.toBeNull();
  });

  it("rejects non-numeric input", () => {
    expect(validateSittingInput("abc", "", total)).not.toBeNull();
    expect(validateSittingInput("14", "abc", total)).not.toBeNull();
  });

  it("rejects negative minutes", () => {
    expect(validateSittingInput("14", "-5", total)).not.toBeNull();
  });

  it("rejects fractional minutes", () => {
    expect(validateSittingInput("14", "45.5", total)).not.toBeNull();
  });
});
