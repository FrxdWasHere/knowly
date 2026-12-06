import { describe, expect, it } from "vitest";
import { FULL_BLEED_ROUTES, isFullBleedRoute } from "./full-bleed";

describe("isFullBleedRoute", () => {
  it("treats chat as full-bleed", () => {
    expect(isFullBleedRoute("/chat")).toBe(true);
  });

  it("keeps every other page padded", () => {
    for (const path of [
      "/dashboard",
      "/friends",
      "/decks",
      "/settings",
      "/courses",
      "/print",
      "/",
    ]) {
      expect(isFullBleedRoute(path)).toBe(false);
    }
  });

  it("does not match chat sub-paths", () => {
    expect(isFullBleedRoute("/chat/rooms")).toBe(false);
  });

  it("lists exactly the routes the shell treats as full-bleed", () => {
    expect([...FULL_BLEED_ROUTES]).toEqual(["/chat"]);
  });
});
