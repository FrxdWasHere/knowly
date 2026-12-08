import { describe, expect, it } from "vitest";
import { deckToolReturnDestination, quizSaveExitDestination } from "./deck-tool-navigation";

describe("deckToolReturnDestination", () => {
  it("returns to the deck page for any locked deck id", () => {
    expect(deckToolReturnDestination("deck-1")).toEqual({
      to: "/decks/$deckId",
      deckId: "deck-1",
    });
  });

  it("returns a shared- library copy to its deck page, like any deck", () => {
    expect(deckToolReturnDestination("shared-abc")).toEqual({
      to: "/decks/$deckId",
      deckId: "shared-abc",
    });
  });

  it("returns to the dashboard for a general (unscoped) tool", () => {
    expect(deckToolReturnDestination(undefined)).toEqual({ to: "/dashboard" });
  });
});

describe("quizSaveExitDestination", () => {
  it("returns to the deck page for any locked deck id", () => {
    expect(quizSaveExitDestination("deck-1")).toEqual({
      to: "/decks/$deckId",
      deckId: "deck-1",
    });
  });

  it("returns a shared- library copy to its deck page, like any deck", () => {
    expect(quizSaveExitDestination("shared-abc")).toEqual({
      to: "/decks/$deckId",
      deckId: "shared-abc",
    });
  });

  it("returns to the deck list for a general (unscoped) quiz", () => {
    expect(quizSaveExitDestination(undefined)).toEqual({ to: "/decks" });
  });
});
