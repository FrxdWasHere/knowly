/**
 * Full-bleed pages must actually run edge-to-edge.
 *
 * Regression: /chat was marked full-bleed in the shell (no padding, no
 * footer) but still rendered as a centered ~1440px box. The cause was the
 * shared workspace-rhythm rule `.workspace main > * { max-width: 1440px;
 * margin-inline: auto; }` in styles.css — the chat's outer div is a
 * direct child of <main>, so the cap applied to it too. The shell now
 * marks a full-bleed <main> with data-full-bleed and the rule excludes
 * such mains, so this guard pins both halves of that contract.
 *
 * AppShell needs router + providers to render, so there is no render
 * test for it in this repo — like the collapsed-sidebar guard, this one
 * reads the sources and asserts the invariant.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SHELL = readFileSync(new URL("./app-shell.tsx", import.meta.url), "utf8");
const STYLES = readFileSync(
  new URL("../styles.css", import.meta.url),
  "utf8",
);

describe("full-bleed pages run edge-to-edge", () => {
  it("marks a full-bleed <main> with data-full-bleed", () => {
    expect(SHELL).toContain("data-full-bleed={fullBleed ? true : undefined}");
  });

  it("excludes full-bleed mains from the workspace 1440px cap", () => {
    expect(STYLES).toContain(".workspace main:not([data-full-bleed]) > *");
  });

  it("keeps the 1440px cap for normal (non-full-bleed) pages", () => {
    // The scoped rule carries the cap.
    const scoped = STYLES.match(
      /\.workspace main:not\(\[data-full-bleed\]\) > \* \{[^}]*\}/,
    );
    expect(scoped).not.toBeNull();
    expect(scoped![0]).toContain("max-width: 1440px");
    // No unscoped rule may carry the cap: the only other `.workspace
    // main > *` rule is the print override, which removes the cap
    // (max-width: none) rather than reintroducing it.
    const unscoped = [...STYLES.matchAll(/\.workspace main > \* \{[^}]*\}/g)];
    expect(unscoped.length).toBeGreaterThanOrEqual(1);
    for (const rule of unscoped) {
      expect(rule[0]).toContain("max-width: none");
    }
  });
});
