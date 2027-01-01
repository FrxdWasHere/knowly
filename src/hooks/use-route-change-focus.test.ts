/**
 * Route-change focus (CodeRabbit PR #127): each authenticated route
 * mounts its own AppShell, so a component-local first-render flag
 * reset on sibling navigation and focus never moved. Tracking must
 * live at module scope; the decision itself is pure.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { routeChangeFocusDecision } from "./use-route-change-focus";

const SOURCE = readFileSync(new URL("./use-route-change-focus.ts", import.meta.url), "utf8");

describe("routeChangeFocusDecision", () => {
  it("never focuses on the initial load", () => {
    expect(routeChangeFocusDecision(null, "/dashboard")).toBe("initial");
  });

  it("focuses after sibling-route navigation (shell remount)", () => {
    expect(routeChangeFocusDecision("/dashboard", "/stats")).toBe("focus");
  });

  it("does not refocus when the same page remounts", () => {
    expect(routeChangeFocusDecision("/stats", "/stats")).toBe("same");
  });

  it("tracks the last pathname at module scope, not in a ref", () => {
    expect(SOURCE).toContain("let lastPathname: string | null = null;");
    expect(SOURCE).not.toContain("firstRender");
    // Initial-load and typing/dialog guards are preserved.
    expect(SOURCE).toContain('[role="dialog"], [role="alertdialog"]');
    expect(SOURCE).toContain("isContentEditable");
  });
});
