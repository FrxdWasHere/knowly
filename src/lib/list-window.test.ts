import { describe, expect, it } from "vitest";
import { hasMoreItems, LIST_WINDOW_PAGE, nextWindowCount, windowedItems } from "./list-window";

describe("list window", () => {
  const items = Array.from({ length: 1679 }, (_, i) => i);

  it("caps the initial render at one page", () => {
    expect(windowedItems(items, 0)).toHaveLength(LIST_WINDOW_PAGE);
    expect(hasMoreItems(items.length, 0)).toBe(true);
    expect(nextWindowCount(items.length, 0)).toBe(LIST_WINDOW_PAGE);
  });

  it("reveals one more page per expansion and then stops", () => {
    expect(windowedItems(items, 1)).toHaveLength(LIST_WINDOW_PAGE * 2);
    const expansions = Math.ceil(items.length / LIST_WINDOW_PAGE) - 1;
    expect(windowedItems(items, expansions)).toHaveLength(items.length);
    expect(hasMoreItems(items.length, expansions)).toBe(false);
    expect(nextWindowCount(items.length, expansions)).toBe(0);
  });

  it("leaves short lists untouched", () => {
    expect(windowedItems([1, 2, 3], 0)).toEqual([1, 2, 3]);
    expect(hasMoreItems(3, 0)).toBe(false);
  });
});
