import { describe, expect, it } from "vitest";
import { resolveBackNavigation } from "./back-navigation";

// Bug-bash-1 bug 7 exploration (tasks.md 1.7 / 3.7): the "Back to Knowly"
// button SHALL return to the last page in history, falling back to
// /dashboard when there is no previous in-app page (bugfix.md 2.7, 3.5).
// The decision is a pure function of router history's canGoBack(); the
// account page wires it to router.history.back() / navigate().

describe("bug 7: back-to-Knowly target", () => {
  it("goes back in history when a previous page exists", () => {
    expect(resolveBackNavigation(true)).toEqual({ kind: "back" });
  });

  it("falls back to /dashboard when there is no previous page", () => {
    expect(resolveBackNavigation(false)).toEqual({ kind: "fallback", to: "/dashboard" });
  });
});
