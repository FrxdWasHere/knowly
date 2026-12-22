import { describe, expect, it } from "vitest";
import {
  emptySelection,
  pruneSelection,
  selectAll,
  selectedInOrder,
  toggleSelection,
} from "./multi-select";

const ids = ["a", "b", "c", "d", "e"];

describe("multi-select logic", () => {
  it("toggles single ids on and off", () => {
    const on = toggleSelection(emptySelection, "b", ids);
    expect([...on.selected]).toEqual(["b"]);
    const off = toggleSelection(on, "b", ids);
    expect(off.selected.size).toBe(0);
  });

  it("ignores ids that are not on screen", () => {
    expect(toggleSelection(emptySelection, "zzz", ids)).toBe(emptySelection);
  });

  it("shift-click selects the whole range from the anchor", () => {
    const anchor = toggleSelection(emptySelection, "b", ids);
    const ranged = toggleSelection(anchor, "e", ids, true);
    expect([...ranged.selected].sort()).toEqual(["b", "c", "d", "e"]);
    expect(ranged.anchorId).toBe("b");
  });

  it("shift-click backwards and range-off both work", () => {
    const anchor = toggleSelection(emptySelection, "d", ids);
    const ranged = toggleSelection(anchor, "a", ids, true);
    expect([...ranged.selected].sort()).toEqual(["a", "b", "c", "d"]);
    const off = toggleSelection(ranged, "b", ids, true);
    // Anchor is still d, target b turns off, so b..d clear and a stays.
    expect([...off.selected]).toEqual(["a"]);
  });

  it("select all and prune keep only live ids", () => {
    const all = selectAll(ids);
    expect(all.selected.size).toBe(5);
    const pruned = pruneSelection(all, ["b", "d"]);
    expect([...pruned.selected].sort()).toEqual(["b", "d"]);
    expect(pruned.anchorId).toBeNull();
    expect(pruneSelection(pruned, ["b", "d"])).toBe(pruned);
  });

  it("returns selected items in on-screen order", () => {
    const items = ids.map((id) => ({ id }));
    expect(selectedInOrder(items, new Set(["e", "b"])).map((i) => i.id)).toEqual(["b", "e"]);
  });
});

import { duplicateDeck } from "./duplicate";
import { classifyBulkFiles } from "./bulk-import";

describe("duplicate + export round-trip", () => {
  it("deck duplicate drops learning path and progress, fresh question ids", () => {
    const deck = {
      id: "deck-1",
      title: "Cells",
      subject: "Science",
      color: "#fff",
      tags: [],
      createdAt: 1,
      favorite: true,
      questions: [{ id: "q1", type: "flashcard", question: "?", answer: "!" }],
      masteredIds: ["q1"],
      bookmarks: ["q1"],
      notes: { q1: "private" },
      learningPath: { deckId: "deck-1", stages: [] },
    } as never;
    const copy = duplicateDeck(deck) as unknown as Record<string, unknown>;
    expect(copy.id).not.toBe("deck-1");
    expect(copy.learningPath).toBeUndefined();
    expect(copy.masteredIds).toEqual([]);
    expect(copy.notes).toEqual({});
    expect((copy.questions as { id: string }[])[0].id).not.toBe("q1");
  });

  it("selection export envelope expands into bulk entries", () => {
    const envelope = JSON.stringify({
      format: "knowly-selection-export",
      kind: "deck",
      items: [
        {
          title: "A",
          subject: "S",
          questions: [{ type: "flashcard", question: "q", answer: "a" }],
        },
        {
          title: "B",
          subject: "S",
          questions: [{ type: "flashcard", question: "q2", answer: "a2" }],
        },
      ],
    });
    const entries = classifyBulkFiles([{ name: "knowly-decks.json", raw: envelope }]);
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.status === "ready" && e.kind === "deck")).toBe(true);
  });
});

import { duplicateExam } from "./duplicate";
import { BULK_IMPORT_MAX_FILES } from "./bulk-import";

describe("multi-select self-review fixes (PR #97)", () => {
  it("exam duplicate keeps its external source id, fresh section/question ids", () => {
    const exam = {
      id: "exam-1",
      title: "Midterm",
      subject: "Science",
      color: "#fff",
      tags: [],
      instructions: "",
      passingScore: 50,
      source: { kind: "deck", id: "deck-9", title: "Cells" },
      sections: [
        {
          id: "sec-1",
          title: "A",
          questions: [{ id: "q1", type: "flashcard", question: "?", answer: "!" }],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    } as never;
    const copy = duplicateExam(exam) as unknown as Record<string, unknown>;
    expect(copy.id).not.toBe("exam-1");
    expect(copy.source).toEqual({ kind: "deck", id: "deck-9", title: "Cells" });
    const section = (copy.sections as { id: string; questions: { id: string }[] }[])[0];
    expect(section.id).not.toBe("sec-1");
    expect(section.questions[0].id).not.toBe("q1");
  });

  it("empty selection export lands as an invalid row, not silence", () => {
    const envelope = JSON.stringify({ format: "knowly-selection-export", kind: "deck", items: [] });
    const entries = classifyBulkFiles([{ name: "knowly-decks.json", raw: envelope }]);
    expect(entries).toHaveLength(1);
    expect(entries[0].status).toBe("invalid");
  });

  it("selection export past the batch cap says what was left out", () => {
    const items = Array.from({ length: BULK_IMPORT_MAX_FILES + 5 }, (_, i) => ({
      title: `Deck ${i}`,
      subject: "S",
      questions: [{ type: "flashcard", question: `q${i}`, answer: "a" }],
    }));
    const envelope = JSON.stringify({ format: "knowly-selection-export", kind: "deck", items });
    const entries = classifyBulkFiles([{ name: "knowly-decks.json", raw: envelope }]);
    expect(entries).toHaveLength(BULK_IMPORT_MAX_FILES + 1);
    const dropped = entries[entries.length - 1];
    expect(dropped.status).toBe("invalid");
    expect(dropped.errors[0]).toContain("5 item(s) were left out");
  });
});
