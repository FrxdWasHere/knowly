import { describe, expect, it } from "vitest";
import { hasLatex, mathRanges, splitMath } from "./math";
import { latexHtml } from "./latex";

describe("splitMath", () => {
  it("returns plain text untouched", () => {
    const segments = splitMath("just words, no equations");
    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({
      kind: "text",
      source: "just words, no equations",
      display: false,
    });
  });

  it("splits inline $…$ and display $$…$$ segments", () => {
    const segments = splitMath("Kinetic energy is $E_k = \\frac{1}{2}mv^2$ for a moving body.");
    const math = segments.filter((s) => s.kind === "math");
    expect(math).toHaveLength(1);
    expect(math[0].display).toBe(false);
    expect(math[0].source).toBe("E_k = \\frac{1}{2}mv^2");
  });

  it("prefers display delimiters", () => {
    const segments = splitMath("$$a^2 + b^2 = c^2$$");
    expect(segments[0]).toMatchObject({ kind: "math", display: true, source: "a^2 + b^2 = c^2" });
  });

  it("supports \\(…\\) and \\[…\\] delimiters", () => {
    expect(splitMath("\\(x + 1\\)")).toContainEqual({
      kind: "math",
      display: false,
      source: "x + 1",
    });
    expect(splitMath("\\[x + 1\\]")).toContainEqual({
      kind: "math",
      display: true,
      source: "x + 1",
    });
  });

  it("treats an unterminated $ as plain text", () => {
    const segments = splitMath("that costs $5 total");
    expect(segments).toHaveLength(1);
    expect(segments[0].kind).toBe("text");
  });

  it("keeps escaped \\$ as literal text", () => {
    const segments = splitMath("earned \\$5 and \\$10");
    expect(segments).toHaveLength(1);
    expect(segments[0].source).toContain("\\$5");
  });
});

describe("hasLatex", () => {
  it("detects math", () => {
    expect(hasLatex("with $x^2$ inside")).toBe(true);
    expect(hasLatex("nothing here")).toBe(false);
  });
});

describe("mathRanges", () => {
  it("returns the delimiter-inclusive spans of complete math segments", () => {
    const text = "a $x + 1$ b $$y^2$$ c \\(z\\) d \\[w\\] e";
    const ranges = mathRanges(text);
    expect(ranges).toHaveLength(4);
    expect(ranges.map((r) => text.slice(r.start, r.end))).toEqual([
      "$x + 1$",
      "$$y^2$$",
      "\\(z\\)",
      "\\[w\\]",
    ]);
    expect(ranges[0]?.display).toBe(false);
    expect(ranges[1]?.display).toBe(true);
    expect(ranges[2]?.display).toBe(false);
    expect(ranges[3]?.display).toBe(true);
  });

  it("skips unterminated openers and escaped dollars", () => {
    expect(mathRanges("that costs $5 total")).toEqual([]);
    expect(mathRanges("earned \\$5 and \\$10")).toEqual([]);
    expect(mathRanges("open $x + 1 and closed $y$ here")).toHaveLength(1);
  });

  it("returns no spans for plain text", () => {
    expect(mathRanges("just words, no equations")).toEqual([]);
    expect(mathRanges("")).toEqual([]);
  });
});

describe("latexHtml", () => {
  it("renders KaTeX markup locally", () => {
    const html = latexHtml("\\frac{1}{2}", false);
    expect(html).toContain("katex");
  });

  it("includes MathML for screen readers, not HTML-only spans (audit A3)", () => {
    const html = latexHtml("\\frac{1}{2}", false);
    expect(html).toContain("<math");
    expect(html).toContain("katex-mathml");
    expect(html).toContain("katex-html");
  });

  it("does not throw on malformed input", () => {
    expect(() => latexHtml("\\notacommand{", false)).not.toThrow();
  });
});
