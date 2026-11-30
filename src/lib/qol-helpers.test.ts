import { describe, expect, it } from "vitest";
import { deckExportFilename } from "./deck-export";
import {
  isUnknownReviewDeck,
  reviewReturnDestination,
  reviewReturnLabel,
} from "./review-navigation";

describe("deckExportFilename", () => {
  it("slugifies a normal title", () => {
    expect(deckExportFilename("Cell Biology 101")).toBe("cell-biology-101.json");
  });

  it("strips characters illegal in filenames", () => {
    expect(deckExportFilename("Bio/Chem: Cells? *Final*")).toBe("bio-chem-cells-final.json");
  });

  it("falls back to deck.json for a title with nothing usable", () => {
    expect(deckExportFilename("///")).toBe("deck.json");
    expect(deckExportFilename("")).toBe("deck.json");
    expect(deckExportFilename("   ")).toBe("deck.json");
  });

  it("collapses repeated separators", () => {
    expect(deckExportFilename("A  --  B")).toBe("a-b.json");
  });
});

describe("reviewReturnDestination", () => {
  it("returns to the deck a deck-scoped review came from", () => {
    expect(reviewReturnDestination("deck-1")).toEqual({ to: "/decks/$deckId", deckId: "deck-1" });
    expect(reviewReturnDestination("shared-abc")).toEqual({
      to: "/decks/$deckId",
      deckId: "shared-abc",
    });
  });

  it("returns to the dashboard for a general review", () => {
    expect(reviewReturnDestination(undefined)).toEqual({ to: "/dashboard" });
  });

  it("labels the return button for the destination", () => {
    expect(reviewReturnLabel("deck-1")).toBe("Back to deck");
    expect(reviewReturnLabel(undefined)).toBe("Return home");
  });
});

describe("isUnknownReviewDeck", () => {
  it("flags a non-shared id that matches no deck", () => {
    expect(isUnknownReviewDeck("nope", ["a", "b"])).toBe(true);
    expect(isUnknownReviewDeck("a", ["a", "b"])).toBe(false);
  });

  it("exempts shared decks and the general case", () => {
    expect(isUnknownReviewDeck("shared-x", [])).toBe(false);
    expect(isUnknownReviewDeck(undefined, [])).toBe(false);
  });
});
