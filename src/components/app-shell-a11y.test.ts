/**
 * Collapsed-sidebar accessible-name guard (#117).
 *
 * AppShell needs router + providers to render, so there is no render
 * test for it in this repo — this guard reads the source and asserts
 * the collapsed nav's icon-only buttons/links carry an accessible name
 * (a `title` tooltip alone is ignored by many screen readers).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./app-shell.tsx", import.meta.url), "utf8");

describe("collapsed sidebar accessible names (#117)", () => {
  it("the collapsed-nav button and link both have aria-label", () => {
    // The collapsed branch renders `{icon}` alone inside a <button> and
    // a <Link> — both must name themselves for screen readers.
    const labelled = SOURCE.match(/aria-label=\{title\}/g) ?? [];
    expect(labelled.length).toBeGreaterThanOrEqual(2);
  });

  it("the icon-only account link in the top bar is named", () => {
    expect(SOURCE).toContain('aria-label="Account and cloud sync"');
  });

  it("renders no skip link of its own — the root route owns the single one", () => {
    // Both shell branches (popup + full) used to add a second
    // SkipLink with the same label/target as the root's, giving
    // keyboard users two consecutive skip-link stops.
    expect(SOURCE).not.toContain("<SkipLink");
    // The focusable targets the root link jumps to stay in both branches.
    expect(SOURCE.match(/id="main-content"/g) ?? []).toHaveLength(2);
    expect(SOURCE.match(/tabIndex=\{-1\}/g) ?? []).toHaveLength(2);
  });
});
