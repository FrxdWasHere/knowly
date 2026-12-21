/**
 * Docked-sidebar guard (Fred, PR #74 round).
 *
 * The desktop sidebar must stay docked to the left edge: flush with the
 * left/top/bottom of the viewport, full height, no floating-card inset,
 * corner radius or sheet shadow — only the hairline border where it
 * meets the content column. It stays in flow (sticky, first flex
 * column), so the content is offset by exactly the rail's width in the
 * expanded, collapsed and course states.
 *
 * AppShell needs router + providers to render, so there is no render
 * test for it in this repo — like the other app-shell guards, this one
 * reads the source and asserts the invariant on the <aside> classes.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./app-shell.tsx", import.meta.url), "utf8");

/** The class string of the shell's <aside> (the sidebar rail). */
function asideClasses(): string {
  const aside = SOURCE.match(/<aside\s+className=\{cn\(\s*"([^"]+)"/);
  expect(aside).not.toBeNull();
  return aside![1];
}

describe("sidebar stays docked to the left", () => {
  it("is sticky at the left/top edge and full viewport height", () => {
    const classes = asideClasses();
    expect(classes).toContain("sticky");
    expect(classes).toContain("left-0");
    expect(classes).toContain("top-0");
    expect(classes).toContain("h-dvh");
  });

  it("has no floating-card detachment: no inset margin, radius or shadow", () => {
    const classes = asideClasses();
    expect(classes).not.toMatch(/\b[mp][ltrbxy]?-[1-9]/);
    expect(classes).not.toMatch(/\b(top|left)-[1-9]/);
    expect(classes).not.toContain("rounded");
    expect(classes).not.toContain("shadow");
    expect(classes).not.toContain("calc(100dvh");
  });

  it("separates from the content with a right hairline only", () => {
    const classes = asideClasses();
    expect(classes).toContain("border-r border-sidebar-border");
    expect(classes).not.toMatch(/(^|\s)border(\s|$)/);
  });

  it("stays in flow so the content column is offset by its width", () => {
    const classes = asideClasses();
    // shrink-0 + the sibling content column's flex-1/min-w-0 is the
    // offset mechanism; a fixed rail would need a matching margin.
    expect(classes).toContain("shrink-0");
    expect(classes).not.toContain("fixed");
    expect(SOURCE).toContain('className="relative z-10 flex min-w-0 flex-1 flex-col"');
  });

  it("keeps the collapsed, expanded and course widths", () => {
    expect(SOURCE).toContain(
      'courseMode ? "w-64 lg:w-[288px]" : collapsed ? "w-[72px]" : "md:w-56 lg:w-[248px]"',
    );
  });

  it("stays hidden below md, where the mobile nav takes over", () => {
    const classes = asideClasses();
    expect(classes).toContain("hidden");
    expect(classes).toContain("md:flex");
  });
});
