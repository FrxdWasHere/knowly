/**
 * Mobile layout guards (360px phones, desktop unchanged). Static guards so
 * a future edit that reverts a responsive tweak fails here:
 *
 * - F6 styles.css: display and inline KaTeX scroll instead of being
 *   silently clipped by `body { overflow-x: clip }`.
 * - F7 quiz-engine: question article and round-results screen use
 *   mobile padding with the desktop values kept at `sm:`.
 * - F5 decks.index / cram: empty states use mobile padding.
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
  it("quiz question article is p-4 on phones, p-8 from sm up", () => {
    expect(read("../components/quiz/quiz-engine.tsx")).toContain(
      '<article className="panel p-4 sm:p-8">',
    );
  });

  it("quiz round-results screen is p-6 on phones, p-12 from sm up", () => {
    expect(read("../components/quiz/quiz-engine.tsx")).toContain(
      "bg-surface p-6 text-center sm:p-12",
    );
    expect(read("../components/quiz/quiz-engine.tsx")).not.toContain(
      "bg-surface p-12 text-center",
    );
  });

  it("decks empty state is p-8 on phones, p-16 from sm up", () => {
    expect(read("../routes/_authenticated/decks.index.tsx")).toContain(
      "place-items-center p-8 text-center sm:p-16",
    );
  });

  it("cram empty state is p-6 on phones, p-12 from sm up", () => {
    expect(read("../routes/_authenticated/cram.tsx")).toContain(
      "max-w-xl p-6 text-center sm:p-12",
    );
  });
});

describe("mobile layout F8: results stat grids", () => {
  it("quiz round-results stats use gap-2 / p-3 on phones", () => {
    const src = read("../components/quiz/quiz-engine.tsx");
    expect(src).toContain("grid grid-cols-3 gap-2 sm:gap-4 w-full");
    expect(src).toContain("bg-background/50 p-3 sm:p-4");
  });

  it("study stat grids and the shared Stat cell use mobile gaps/padding", () => {
    const src = read("../routes/_authenticated/study.$deckId.tsx");
    expect(src).toContain("grid-cols-3 gap-2 sm:gap-4");
    expect(src).toContain("grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4");
    expect(src).toContain("rounded-xl bg-surface-2/60 p-3 sm:p-4");
  });

  it("review done-screen stat grids use mobile gaps/padding", () => {
    const src = read("../routes/_authenticated/review.tsx");
    expect(src).toContain("grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4");
    expect(src).toContain("grid grid-cols-2 gap-2 sm:gap-4");
    expect(src).toContain("rounded-xl bg-surface-2/60 p-3 sm:p-4");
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
    expect(src).toContain(
      '"min-h-[44px] rounded-full border border-border px-3 py-1.5 text-xs transition-colors"',
    );
  });
});

describe("mobile layout F4/F13/F14: 44px controls", () => {
  it("dashboard widget hide button is 44px", () => {
    expect(read("../routes/_authenticated/dashboard.tsx")).toContain(
      '"grid size-11 shrink-0 place-items-center rounded-lg opacity-100',
    );
  });

  it("slider thumb keeps its 20px look with a 44px transparent hit zone", () => {
    const src = read("../components/ui/slider.tsx");
    expect(src).toContain("size-5 rounded-full");
    expect(src).toContain("after:-inset-3");
    expect(src).toContain("after:content-['']");
  });

  it("settings segmented-control options are at least 44px tall", () => {
    expect(read("../routes/_authenticated/settings.tsx")).toContain(
      '"flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] transition-paper"',
    );
  });
});
