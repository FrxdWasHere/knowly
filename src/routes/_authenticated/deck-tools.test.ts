/**
 * Stale Undo guard (CodeRabbit PR #127): merge/split Undo restored
 * pre-operation snapshots unconditionally, silently discarding work
 * saved on an output deck after the operation (e.g. study-page
 * notes). Undo is only safe while outputs are untouched.
 */
import { describe, expect, it } from "vitest";
import { canUndoDeckOperation } from "./deck-tools";
import type { Deck } from "@/lib/types";

function deck(id: string, extra: Record<string, unknown> = {}): Deck {
  return { id, title: id, questions: [], ...extra } as unknown as Deck;
}

describe("canUndoDeckOperation", () => {
  const originals = [deck("a"), deck("b")];
  const merged = deck("merged", { notes: "original notes" });

  it("allows an immediate undo", () => {
    expect(canUndoDeckOperation([deck("unrelated"), merged], [merged], originals)).toBe(true);
  });

  it("allows undo when the output is a structurally identical copy", () => {
    const copy = deck("merged", { notes: "original notes" });
    expect(canUndoDeckOperation([copy], [merged], originals)).toBe(true);
  });

  it("rejects undo after a note is saved on the output deck", () => {
    const edited = deck("merged", { notes: "newer note" });
    expect(canUndoDeckOperation([edited], [merged], originals)).toBe(false);
  });

  it("rejects undo when an output deck is gone (consumed by another operation)", () => {
    expect(canUndoDeckOperation([], [merged], originals)).toBe(false);
    const pieces = [deck("piece-1"), deck("piece-2")];
    expect(canUndoDeckOperation([pieces[0]], pieces, [deck("a")])).toBe(false);
  });

  it("rejects undo when an original has already reappeared", () => {
    expect(canUndoDeckOperation([merged, deck("a")], [merged], originals)).toBe(false);
  });
});
