import { describe, expect, it } from "vitest";
import { resolvePreselectedRowId } from "./print";

/**
 * Item 6 — every print menu preselects its first content, like the exam
 * builder preselects its first deck. Landing on a tab with no ?id=
 * opens the first item's studio at once; the picker only takes over
 * once the user hits Change.
 */
describe("resolvePreselectedRowId", () => {
  const rows = [{ id: "first" }, { id: "second" }];

  it("preselects the first row when no item is picked and the picker is closed", () => {
    expect(resolvePreselectedRowId(rows, undefined, false)).toBe("first");
  });

  it("keeps an explicit ?id= instead of the first row", () => {
    expect(resolvePreselectedRowId(rows, "second", false)).toBe("second");
  });

  it("preselects nothing once the user opens the picker with Change", () => {
    expect(resolvePreselectedRowId(rows, undefined, true)).toBeUndefined();
  });

  it("skips disabled rows — an empty deck is never preselected", () => {
    const withDisabledFirst = [{ id: "empty", disabled: true }, { id: "first" }];
    expect(resolvePreselectedRowId(withDisabledFirst, undefined, false)).toBe("first");
  });

  it("preselects nothing when there is nothing to print", () => {
    expect(resolvePreselectedRowId([], undefined, false)).toBeUndefined();
    expect(
      resolvePreselectedRowId([{ id: "empty", disabled: true }], undefined, false),
    ).toBeUndefined();
  });
});
