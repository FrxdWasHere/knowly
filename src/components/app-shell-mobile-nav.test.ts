/**
 * Mobile nav guards (F1–F3).
 *
 * AppShell needs router + providers to render, so — like
 * app-shell-a11y.test.ts — these tests read the source instead of
 * mounting it. They pin the shape of the mobile nav: which destinations
 * are pills, that "More" is a controlled popover (not a bare <details>),
 * that its panel is anchored below the nav bar, and that the text-size
 * stepper from commit f98fcc4 survives with its keep-open behaviour.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(new URL("./app-shell.tsx", import.meta.url), "utf8");

describe("mobile nav pills (F1)", () => {
  it("renders the daily-loop destinations as pills from navigation.ts", () => {
    expect(SOURCE).toContain("getMobilePrimaryNavItems");
    expect(SOURCE).toContain("mobilePrimaryItems.map");
  });

  it("no longer shows only the first item of the first two groups", () => {
    expect(SOURCE).not.toContain("group.items[0] &&");
  });

  it("keeps the min-h-11 touch target on mobile pills", () => {
    expect(SOURCE).toContain("min-h-11");
  });
});

describe("mobile More popover (F2)", () => {
  it("is a controlled popover, not a bare <details>", () => {
    expect(SOURCE).not.toContain("<details");
    expect(SOURCE).toContain("const [moreOpen, setMoreOpen] = useState(false)");
    expect(SOURCE).toContain("aria-expanded={moreOpen}");
    expect(SOURCE).toContain('aria-controls="mobile-more-menu"');
    expect(SOURCE).toContain('aria-label="More navigation options"');
  });

  it("closes on an outside pointer-down, on Escape, and on navigation", () => {
    expect(SOURCE).toContain('document.addEventListener("pointerdown"');
    expect(SOURCE).toContain("moreMenuRef.current?.contains(target)");
    expect(SOURCE).toContain("moreTriggerRef.current?.contains(target)");
    expect(SOURCE).toContain('event.key !== "Escape"');
    // Escape returns focus to the trigger, like a Radix popover.
    expect(SOURCE).toContain("moreTriggerRef.current?.focus()");
    // Route change (a pill or menu link was tapped) closes it too.
    expect(SOURCE).toContain("useEffect(() => {\n    setMoreOpen(false);\n  }, [pathname])");
  });

  it("is rendered conditionally, so it cannot linger after closing", () => {
    expect(SOURCE).toContain("{moreOpen && (");
  });
});

describe("mobile More panel position (F3)", () => {
  it("anchors the panel above the bottom nav bar, with no magic header-height top", () => {
    expect(SOURCE).not.toContain("top-[4.25rem]");
    expect(SOURCE).not.toContain("fixed right-3 top-");
    // PR #92 moved the panel to a fixed sheet above the bottom thumb nav,
    // offset by the shared nav-clearance variable plus safe-area insets.
    expect(SOURCE).toContain("bottom-[calc(var(--mobile-nav-clearance)+0.75rem)]");
    expect(SOURCE).toContain("env(safe-area-inset-left)");
  });

  it("lives with the fixed bottom nav, not inside the scrolling nav", () => {
    // PR #92: the mobile nav is a fixed bottom thumb bar with safe-area
    // padding; the More sheet renders alongside it, outside the scroll row.
    expect(SOURCE).toContain(
      '<div className="print-hide fixed inset-x-0 bottom-0 z-40 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden">',
    );
    expect(SOURCE).toContain('id="mobile-more-menu"');
  });
});

describe("mobile nav preserved behaviour", () => {
  it("keeps the Text size section and its keep-open exemption (f98fcc4)", () => {
    expect(SOURCE).toContain("Text size");
    expect(SOURCE).toContain("<FontSizeStepper");
    expect(SOURCE).toContain('closest("[data-keep-menu-open]")');
    expect(SOURCE).toContain("setMoreOpen(false)");
  });

  it("keeps the course mobile bar untouched", () => {
    expect(SOURCE).toContain("<CourseMobileBar");
  });

  it("keeps the More trigger hidden on desktop", () => {
    // The whole mobile nav wrapper (pills + More) is md:hidden.
    expect(SOURCE).toContain('className="print-hide fixed inset-x-0 bottom-0 z-40');
  });
});
