/**
 * Pause + flag a card (#126) — the broken-flag note helpers. The button
 * itself is a thin store wrapper around these and `deck.suspended`.
 */
import { describe, expect, it } from "vitest";

import { BROKEN_FLAG_NOTE, isCardFlagged, toggleBrokenFlag } from "./pause-card-button";

describe("broken-flag note helpers (#126)", () => {
  it("flags an unflagged note and unflags it again", () => {
    expect(isCardFlagged(undefined)).toBe(false);
    expect(isCardFlagged("Some note")).toBe(false);
    const flagged = toggleBrokenFlag("Some note");
    expect(isCardFlagged(flagged)).toBe(true);
    expect(flagged).toContain("Some note");
    expect(flagged).toContain(BROKEN_FLAG_NOTE);
    expect(isCardFlagged(toggleBrokenFlag(flagged))).toBe(false);
  });

  it("preserves other note text when toggling", () => {
    const flagged = toggleBrokenFlag("Remember this one");
    expect(toggleBrokenFlag(flagged)).toBe("Remember this one");
    expect(toggleBrokenFlag("")).toBe(BROKEN_FLAG_NOTE);
  });
});
