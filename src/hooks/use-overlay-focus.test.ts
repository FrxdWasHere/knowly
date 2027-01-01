/**
 * Track B functional/a11y guards (post-6.0 polish).
 *
 * The pure keyboard math is unit-tested directly. The component
 * contracts (focus in, Escape out, focus return, roving tabs/menu,
 * combobox mentions, keyboard-scrollable regions, no window.confirm)
 * are source guards in the style of app-shell-a11y.test.ts: these
 * surfaces need router/auth providers to render interactively, and
 * the repo has no DOM test environment, so the guard pins the wiring
 * that a refactor must not silently drop.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rovingIndex, trappedTabIndex } from "./use-overlay-focus";
import { anchorProfilePopover } from "@/components/social/profile-popover";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("trappedTabIndex (modal Tab trap)", () => {
  it("wraps at both ends and leaves mid-list Tab alone", () => {
    expect(trappedTabIndex(2, 3, false)).toBe(0);
    expect(trappedTabIndex(0, 3, true)).toBe(2);
    expect(trappedTabIndex(1, 3, false)).toBeNull();
    expect(trappedTabIndex(1, 3, true)).toBeNull();
  });
  it("pulls focus in when it is outside the trap", () => {
    expect(trappedTabIndex(-1, 3, false)).toBe(0);
    expect(trappedTabIndex(-1, 3, true)).toBe(2);
    expect(trappedTabIndex(0, 0, false)).toBeNull();
  });
});

describe("rovingIndex (menu/tablist arrows)", () => {
  it("moves and wraps vertically for menus", () => {
    expect(rovingIndex("ArrowDown", 0, 3)).toBe(1);
    expect(rovingIndex("ArrowDown", 2, 3)).toBe(0);
    expect(rovingIndex("ArrowUp", 0, 3)).toBe(2);
    expect(rovingIndex("ArrowRight", 0, 3)).toBeNull();
  });
  it("moves horizontally for tablists, Home/End jump", () => {
    expect(rovingIndex("ArrowRight", 1, 3, "horizontal")).toBe(2);
    expect(rovingIndex("ArrowLeft", 0, 3, "horizontal")).toBe(2);
    expect(rovingIndex("Home", 2, 3, "horizontal")).toBe(0);
    expect(rovingIndex("End", 0, 3, "horizontal")).toBe(2);
    expect(rovingIndex("Enter", 0, 3, "horizontal")).toBeNull();
    expect(rovingIndex("ArrowRight", 0, 0, "horizontal")).toBeNull();
  });
});

describe("anchorProfilePopover stays on screen", () => {
  it("clamps within 320px-wide and short viewports", () => {
    const original = globalThis.window;
    try {
      for (const [w, h] of [
        [320, 568],
        [390, 844],
        [768, 1024],
        [1920, 1080],
        [1024, 400], // short landscape
      ] as const) {
        globalThis.window = { innerWidth: w, innerHeight: h } as unknown as Window &
          typeof globalThis;
        const { left, top } = anchorProfilePopover(w - 4, h - 4);
        expect(left).toBeGreaterThanOrEqual(8);
        expect(left + Math.min(336, w - 16)).toBeLessThanOrEqual(w);
        expect(top).toBeGreaterThanOrEqual(8);
        // Card caps at 100dvh-2rem; its top must leave room for it.
        expect(top + Math.min(560, h - 16)).toBeLessThanOrEqual(h + 8);
      }
    } finally {
      globalThis.window = original;
    }
  });
});

describe("hand-rolled overlays carry the focus contract", () => {
  const cases: [string, string][] = [
    ["../components/social/profile-popover.tsx", "modal: true"],
    ["../components/social/chat-message-actions.tsx", "modal: true"],
    ["../components/social/chat-stickers.tsx", "useOverlayFocus"],
    ["../components/social/chat-reactions.tsx", "useOverlayFocus"],
    ["../components/social/chat-search.tsx", "useOverlayFocus"],
  ];
  it.each(cases)("%s uses useOverlayFocus (%s)", (path, needle) => {
    expect(read(path)).toContain(needle);
  });

  it("profile popover is aria-modal with a pointer-only backdrop", () => {
    const src = read("../components/social/profile-popover.tsx");
    expect(src).toContain('aria-modal="true"');
    // No duplicate "Close profile" tab stops.
    expect(src.match(/aria-label="Close profile"/g)).toHaveLength(1);
  });

  it("message menu implements the Escape/arrow contract it claimed", () => {
    const src = read("../components/social/chat-message-actions.tsx");
    expect(src).toContain('event.key === "Escape"');
    expect(src).toContain("rovingIndex");
    expect(src).toContain('aria-modal="true"'); // forward picker
  });

  it("tablists wire ids, panels and roving tabindex", () => {
    for (const path of [
      "../components/social/chat-stickers.tsx",
      "../components/social/chat-reactions.tsx",
      "../routes/_authenticated/friends.tsx",
    ]) {
      const src = read(path);
      expect(src, path).toContain("aria-controls");
      expect(src, path).toContain('role="tabpanel"');
      expect(src, path).toContain("aria-labelledby");
      expect(src, path).toContain("tabIndex={");
    }
  });

  it("mention popup is a combobox, not stray tab stops", () => {
    const src = read("../components/social/chat-view.tsx");
    expect(src).toContain('role="combobox"');
    expect(src).toContain("aria-activedescendant");
    expect(src).toContain("aria-expanded={popupOpen}");
  });

  it("login demo replacement uses the themed confirm, never window.confirm", () => {
    const src = read("../routes/login.tsx");
    expect(src).not.toContain("window.confirm(");
    expect(src).toContain("<ConfirmDialog");
    expect(src).toContain("replacementConfirmed");
  });

  it("scrollable table/code regions are keyboard reachable", () => {
    for (const path of [
      "../routes/_authenticated/format.tsx",
      "../routes/_authenticated/gradebook.tsx",
      "../routes/_authenticated/report.tsx",
      "../routes/_authenticated/stats.tsx",
      "../routes/_authenticated/goals.tsx",
      "../components/exam/exam-question-input.tsx",
      "../components/questions/exam-grade-input.tsx",
      "../components/social/chat-markdown.tsx",
    ]) {
      const src = read(path);
      expect(src, path).toContain('role="region"');
      expect(src, path).toContain("tabIndex={0}");
    }
  });

  it("hover-revealed controls are visible on touch and unclickable while hidden", () => {
    // Dashboard widget controls now render always-visible (editing mode
    // only, no opacity-0 hover reveal at all), which is stronger than
    // the hover:none reveal they used to need.
    for (const path of [
      "../routes/_authenticated/dashboard.tsx",
      "../components/social/dashboard-social.tsx",
    ]) {
      const src = read(path);
      expect(src, path).not.toContain("opacity-0");
      expect(src, path).not.toContain("group-hover:opacity");
    }
    // Chat message actions still hover-reveal, so they keep the
    // touch-visible + unclickable-while-hidden contract.
    const chatView = read("../components/social/chat-view.tsx");
    expect(chatView).toContain("[@media(hover:none)]:opacity-100");
    expect(chatView).toContain("md:pointer-events-none md:opacity-0");
    expect(chatView).toContain("md:group-hover:pointer-events-auto");
  });

  it("previously unlabelled selects have accessible names", () => {
    expect(read("../routes/_authenticated/forge.tsx")).toContain(
      'aria-label="Deck to add questions to"',
    );
    expect(read("../routes/_authenticated/onboarding.tsx")).toContain(
      'aria-label="Deck for the room"',
    );
    expect(read("../routes/_authenticated/modules.prompter.tsx")).toContain(
      'aria-label="Difficulty"',
    );
  });
});
