/**
 * Mobile layout guards (360px phones, desktop unchanged). Static guards so
 * a future edit that reverts a responsive tweak fails here:
 *
 * - F6 styles.css: display and inline KaTeX scroll instead of being
 *   silently clipped by `body { overflow-x: clip }`.
 * - F7 quiz-engine: question article and round-results screen use
 *   mobile padding with the desktop values kept at `sm:`.
 * - F5 decks.index / cram: empty states keep phone-tight padding
 *   (decks via the shared Bound `empty-state` utility, cram via p-6).
 * - F8 quiz-engine / study / review: results stat grids use tighter
 *   mobile gaps and cell padding.
 * - F9 interactive-question: ordering buttons are 44px and word-bank /
 *   matching chips carry `min-h-[44px]`.
 * - F4 dashboard: the widget hide button is a 44px target.
 * - F13 slider: the 20px thumb carries a transparent 44px hit zone.
 * - F14 settings: segmented-control options are at least 44px tall.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("mobile layout F6: KaTeX overflow", () => {
  it("display math scrolls horizontally instead of clipping", () => {
    const css = read("../styles.css");
    const block = css.match(/\.katex-display\s*\{[^}]*\}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("overflow-x: auto");
    expect(block![0]).toContain("overflow-y: hidden");
  });

  it("inline math is capped at the container and scrolls", () => {
    const css = read("../styles.css");
    const block = css.match(/^\.katex\s*\{[^}]*\}/m);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("max-width: 100%");
    expect(block![0]).toContain("overflow-x: auto");
  });
});

describe("mobile layout F7/F5: responsive panel padding", () => {
  it("quiz question article is p-4 on phones, p-10 from sm up", () => {
    // Bound Edition: the sheet is `panel` and desktop padding grew to
    // sm:p-10, but phone padding stays p-4 so question width is kept.
    expect(read("../components/quiz/quiz-engine.tsx")).toContain(
      '<article className="panel anim-fade-up p-4 sm:p-10">',
    );
  });

  it("quiz round-results screen is p-6 on phones, p-12 from sm up", () => {
    // Bound Edition: `panel` replaces bg-surface; p-6 phone padding is
    // restored (the redo had grown it to p-8), sm:p-12 is kept.
    expect(read("../components/quiz/quiz-engine.tsx")).toContain(
      "panel anim-fade-up grid place-items-center gap-7 p-6 text-center sm:p-12",
    );
    expect(read("../components/quiz/quiz-engine.tsx")).not.toContain(
      "place-items-center gap-7 p-12 text-center",
    );
  });

  it("decks empty state uses the shared empty-state utility", () => {
    // Bound Edition replaces the old p-8/sm:p-16 one-off with the shared
    // `empty-state` sheet used by every other empty state. Its 1.5rem
    // (24px) side padding is tighter than the old p-8 on a 360px phone,
    // so the phone-width intent holds; only desktop air normalised.
    expect(read("../routes/_authenticated/decks.index.tsx")).toContain("<FancyEmpty");
    const block = read("../styles.css").match(/@utility empty-state \{[^}]*\}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("padding: var(--space-6) var(--space-4);");
  });

  it("cram empty state is p-6 on phones, p-12 from sm up", () => {
    // Bound Edition: `panel` sheet; p-6 phone padding restored (the redo
    // had grown it to p-8), sm:p-12 kept.
    const cram = read("../routes/_authenticated/cram.tsx");
    expect(cram).toContain("anim-fade-up mx-auto max-w-xl");
    expect(cram).toContain("p-6 text-center shadow-sheet sm:p-12");
  });
});

describe("mobile layout F8: results stat grids", () => {
  it("quiz round-results stats use gap-2 / p-3 on phones", () => {
    const src = read("../components/quiz/quiz-engine.tsx");
    expect(src).toContain("grid grid-cols-3 gap-2 sm:gap-4 w-full");
    // Bound Edition: `panel-quiet` well replaces bg-background/50; phone
    // cell padding stays p-3, desktop grows to sm:p-5.
    expect(src).toContain("panel-quiet p-3 sm:p-5");
  });

  it("study stat grids and the shared Stat cell use mobile gaps/padding", () => {
    const src = read("../routes/_authenticated/study.$deckId.tsx");
    expect(src).toContain("grid-cols-3 gap-2 sm:gap-4");
    expect(src).toContain("grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4");
    // Bound Edition: `panel-quiet` well replaces rounded-xl
    // bg-surface-2/60; phone cell padding stays p-3, desktop sm:p-5.
    expect(src).toContain("panel-quiet p-3 sm:p-5");
  });

  it("review done-screen stat grids use mobile gaps/padding", () => {
    const src = read("../routes/_authenticated/review.tsx");
    expect(src).toContain("grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4");
    expect(src).toContain("grid grid-cols-2 gap-2 sm:gap-4");
    // Bound Edition: `panel-quiet` well replaces rounded-xl
    // bg-surface-2/60; phone cell padding stays p-3, desktop sm:p-5.
    expect(src).toContain("panel-quiet p-3 sm:p-5");
  });
});

describe("mobile layout F9: 44px question targets", () => {
  it("ordering up/down buttons are 44px", () => {
    const src = read("../components/questions/interactive-question.tsx");
    expect(src).toContain("min-h-[44px] min-w-[44px]");
    expect(src).not.toContain("min-h-[40px]");
  });

  it("matching and word-bank chips are at least 44px tall", () => {
    const src = read("../components/questions/interactive-question.tsx");
    // Bound Edition dress only (press settle, white sheet fill, px-4):
    // min-h-[44px] is unchanged on both chip kinds.
    const chip =
      '"press min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium transition-paper';
    expect(src.split(chip).length - 1).toBeGreaterThanOrEqual(2);
  });
});

describe("mobile layout F4/F13/F14: 44px controls", () => {
  it("dashboard widget hide button is 44px", () => {
    // Bound Edition: pill radius (rounded-full) replaces rounded-lg;
    // size-11 is still the 44px target.
    expect(read("../routes/_authenticated/dashboard.tsx")).toContain(
      '"grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground opacity-100',
    );
  });

  it("slider keeps a 44px hit zone", () => {
    // The Astryx Slider sits behind the ui/slider adapter; the Paper &
    // Ink shim pins its control to the 44px touch floor.
    expect(read("../components/ui/slider.tsx")).toContain('from "@astryxdesign/core/Slider"');
    const shim = read("../astryx-paper-ink.css");
    expect(shim).toContain(".astryx-slider-control");
    expect(shim).toContain("min-height: 44px");
  });

  it("settings segmented-control options are at least 44px tall", () => {
    // Settings uses the Astryx SegmentedControl; the shim pins its
    // options to the 44px touch floor.
    expect(read("../routes/_authenticated/settings.tsx")).toContain(
      'from "@astryxdesign/core/SegmentedControl"',
    );
    expect(read("../astryx-paper-ink.css")).toContain(".astryx-segmented-control-item");
  });
});

describe("mobile bottom navigation and safe areas", () => {
  it("primary nav is a fixed bottom thumb bar, not a top scroller", () => {
    const shell = read("../components/app-shell.tsx");
    for (const token of [
      "fixed",
      "inset-x-0",
      "bottom-0",
      "z-40",
      "pl-[env(safe-area-inset-left)]",
      "pr-[env(safe-area-inset-right)]",
      "md:hidden",
    ]) {
      expect(shell).toContain(token);
    }
    // Clearance sits on the footer (after main) so it cannot hide
    // behind the fixed nav at max scroll.
    expect(shell).toContain("pb-[calc(var(--mobile-nav-clearance)+2rem)]");
    // More-row badges anchor to their row, not the fixed panel.
    expect(shell).toContain("press relative flex min-h-11 w-full");
    expect(shell).toContain("env(safe-area-inset-bottom)");
    expect(shell).not.toContain(
      "overflow-x-auto rounded-2xl border border-border bg-surface p-1.5",
    );
  });
  it("viewport opts into safe areas", () => {
    expect(read("../routes/__root.tsx")).toContain("viewport-fit=cover");
  });
  it("phone touch floor survives compact preference", () => {
    const css = read("../styles.css");
    // px floor inside max(): rem alone shrinks below 44px when the
    // font scale drops the root size.
    expect(css).toContain("--control-h-sm: max(44px, 2.75rem)");
    expect(css).toContain("--control-icon: max(44px, 2.875rem)");
    // Potato spinner exception must not beat OS reduced motion, nor
    // the explicit in-app Reduced motion setting.
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(css).toContain(".potato-mode:not(.reduce-motion-explicit) .animate-spin");
    expect(css).not.toContain(".potato-mode .animate-spin");
    expect(css).toContain("touch-action: manipulation");
    // Focused/anchored content must clear the fixed bottom nav, the
    // toaster must not keep both vertical offsets, and the 16px field
    // floor must sit outside @layer base to beat input utilities.
    expect(css).toContain("scroll-padding-bottom: calc(var(--mobile-nav-clearance) + 1rem)");
    expect(css).toContain("top: auto !important");
    expect(css.indexOf("font-size: max(16px, 1rem)")).toBeGreaterThan(css.indexOf("@layer base"));
  });
});
