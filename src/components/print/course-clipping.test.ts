import { describe, expect, it } from "vitest";
import { oversizedCourseUnits, splitCourseMarkdown } from "./course-paper";

describe("splitCourseMarkdown (course silent clipping)", () => {
  it("chops a long table into header-repeating units", () => {
    const rows = Array.from({ length: 45 }, (_, i) => `| r${i} | v${i} |`);
    const chunks = splitCourseMarkdown(["| A | B |", "| --- | --- |", ...rows].join("\n"));
    expect(chunks.length).toBe(5);
    for (const chunk of chunks) {
      expect(chunk.startsWith("| A | B |")).toBe(true);
      expect(chunk.split("\n").length).toBeLessThanOrEqual(12);
    }
    // no row lost
    expect(chunks.join("\n")).toContain("| r44 | v44 |");
  });

  it("chops a long code fence, re-opening it per unit", () => {
    const body = Array.from({ length: 100 }, (_, i) => `line ${i}`);
    const chunks = splitCourseMarkdown(["```ts", ...body, "```"].join("\n"));
    expect(chunks.length).toBe(3);
    for (const chunk of chunks) {
      expect(chunk.startsWith("```ts")).toBe(true);
      expect(chunk.trimEnd().endsWith("```")).toBe(true);
    }
    expect(chunks.join("\n")).toContain("line 99");
  });

  it("makes each list item its own unit, continuations attached", () => {
    const chunks = splitCourseMarkdown("- one\n  continued\n- two\n- three");
    expect(chunks).toEqual(["- one\n  continued", "- two", "- three"]);
  });

  it("chops very long prose without losing text", () => {
    const sentence = "This sentence carries the lesson forward. ";
    const text = sentence.repeat(120).trim();
    const chunks = splitCourseMarkdown(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1600);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toContain("lesson forward.");
    expect(chunks.join("").match(/lesson forward/g)?.length).toBe(120);
  });

  it("leaves ordinary markdown untouched", () => {
    expect(splitCourseMarkdown("## Title\n\nShort paragraph.")).toEqual([
      "## Title",
      "Short paragraph.",
    ]);
  });
});

describe("oversizedCourseUnits", () => {
  it("flags only units taller than one sheet", () => {
    const units = [{ id: "a" }, { id: "b" }, { id: "c" }] as never[];
    expect(oversizedCourseUnits(units, [100, 900, 800], 800).map((u) => u.id)).toEqual(["b"]);
  });
});
