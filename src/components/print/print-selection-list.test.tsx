import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrintSelectionList } from "./print-selection-list";

describe("PrintSelectionList", () => {
  it("keeps source rows inside a labelled, bounded scrolling region", () => {
    const html = renderToStaticMarkup(
      <PrintSelectionList label="Decks to print">
        <button>Algebra</button>
      </PrintSelectionList>,
    );
    expect(html).toContain('aria-label="Decks to print"');
    expect(html).toContain("max-h-64");
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain("<button>Algebra</button>");
  });
});
