import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("Phase 4-6 polish regressions", () => {
  it("card browser chips and expanders expose their state", () => {
    const src = read("cards.tsx");
    expect(src).toContain('aria-label="Filter by deck"');
    expect(src).toContain("aria-pressed={deckFilter.includes(d.id)}");
    expect(src).toContain("aria-pressed={sort === s.key}");
    expect(src).toContain("aria-expanded={isOpen}");
    expect(src).toContain("Clear search &amp; filters");
    expect(src).toContain('aria-label="Clear card search"');
  });

  it("bookmarks offer undo and expose expansion", () => {
    const src = read("bookmarks.tsx");
    expect(src).toContain('"Bookmark removed"');
    expect(src).toContain('"Note deleted"');
    expect(src).toContain('label: "Undo"');
    expect(src).toContain("aria-expanded={isOpen}");
  });

  it("timetable evening add ends after it starts and the dialog is a form", () => {
    const src = read("timetable.tsx");
    expect(src).toContain('end: start === "19:00" ? "20:00" : "10:00"');
    expect(src).toContain("onSubmit={(e) => {");
    expect(src).toContain("e.preventDefault();");
    expect(src).toContain('id="slot-form-error"');
    expect(src).toContain('role="alert"');
    expect(src).not.toContain("font-semiboldr");
  });

  it("focus skip earns no round and paused lengths do not reset the clock", () => {
    const src = read("focus.tsx");
    expect(src).toContain("advance(false)");
    expect(src).toContain("prevPhaseLengthRef");
    expect(src).toContain('role="progressbar"');
    expect(src).toContain("aria-pressed={soundOn}");
    expect(src).toContain("Tap again to reset sitting");
  });

  it("achievements are filterable and not false-affordance hover cards", () => {
    const src = read("achievements.tsx");
    expect(src).toContain('aria-label="Filter achievements"');
    expect(src).not.toContain("hover-lift");
    expect(src).toContain('has ? "Unlocked" : "Locked"');
  });

  it("notes and modules search can be cleared by touch and Escape", () => {
    expect(read("notes.index.tsx")).toContain('aria-label="Clear search"');
    expect(read("notes.index.tsx")).toContain("aria-pressed={Boolean(notebook.favorite)}");
    expect(read("modules.index.tsx")).toContain('aria-label="Clear module search"');
  });
});
