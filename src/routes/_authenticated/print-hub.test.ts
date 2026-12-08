import { describe, expect, it } from "vitest";
import { resolvePreselectedRowId } from "./print";

/**
 * Item 6 — every print menu preselects its first content, like the exam
 * builder preselects its first deck. Landing on a tab with no ?id=
 * opens the first item's studio at once; the picker lives in the
 * studio's sidebar now, so there is no separate picker-open state any
 * more — preselection only ever yields to an explicit ?id=.
 */
describe("resolvePreselectedRowId", () => {
  const rows = [{ id: "first" }, { id: "second" }];

  it("preselects the first row when no item is picked", () => {
    expect(resolvePreselectedRowId(rows, undefined)).toBe("first");
  });

  it("keeps an explicit ?id= instead of the first row", () => {
    expect(resolvePreselectedRowId(rows, "second")).toBe("second");
  });

  it("skips disabled rows — an empty deck is never preselected", () => {
    const withDisabledFirst = [{ id: "empty", disabled: true }, { id: "first" }];
    expect(resolvePreselectedRowId(withDisabledFirst, undefined)).toBe("first");
  });

  it("preselects nothing when there is nothing to print", () => {
    expect(resolvePreselectedRowId([], undefined)).toBeUndefined();
    expect(
      resolvePreselectedRowId([{ id: "empty", disabled: true }], undefined),
    ).toBeUndefined();
  });
});
