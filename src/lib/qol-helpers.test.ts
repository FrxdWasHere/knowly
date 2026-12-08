import { describe, expect, it } from "vitest";
import { deckExportFilename } from "./deck-export";
import {
  isUnknownReviewDeck,
  reviewEmptyStateMessage,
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

  it("flags a shared- id that matches no deck — no prefix exemption", () => {
    // The share flow adds the viewer copy to the library before
    // navigating here, so a shared- id in the library is found by the
    // id check; one that isn't is genuinely missing, like any other
    // deleted deck.
    expect(isUnknownReviewDeck("shared-x", [])).toBe(true);
    expect(isUnknownReviewDeck("shared-x", ["shared-x"])).toBe(false);
  });

  it("does not flag the general case", () => {
    expect(isUnknownReviewDeck(undefined, [])).toBe(false);
  });
});

describe("reviewEmptyStateMessage", () => {
  it("names the deck in weak mode for any deck id, shared- included", () => {
    expect(reviewEmptyStateMessage("deck-1", true)).toBe(
      "This deck has no review history yet. Study it first, and cards you find difficult will show up here.",
    );
    expect(reviewEmptyStateMessage("shared-abc", true)).toBe(
      "This deck has no review history yet. Study it first, and cards you find difficult will show up here.",
    );
  });

  it("keeps the general weak-mode message when no deck is scoped", () => {
    expect(reviewEmptyStateMessage(undefined, true)).toBe(
      "Nothing in your library is lapsing or shaky right now. Study more cards and any trouble spots will show up here.",
    );
  });

  it("uses the same nothing-due message with or without a deck", () => {
    expect(reviewEmptyStateMessage("deck-1", false)).toBe(
      "Nothing is due right now. Come back when the next card is ready, or study a deck ahead of time.",
    );
    expect(reviewEmptyStateMessage("shared-abc", false)).toBe(
      "Nothing is due right now. Come back when the next card is ready, or study a deck ahead of time.",
    );
    expect(reviewEmptyStateMessage(undefined, false)).toBe(
      "Nothing is due right now. Come back when the next card is ready, or study a deck ahead of time.",
    );
  });
});
