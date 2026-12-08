/**
 * Dark mode Phase 3 sweep guards. Each fix here is a measured straggler
 * from the per-surface checklist — if a future edit reverts one, this
 * file fails first:
 *
 * - KaTeX error red (#cc0000, ~3:1 on dark) is overridden to #ff8080
 *   (6.9:1) under .dark. No \color in content was found, so error red is
 *   the only fixed KaTeX colour.
 * - Heatmap first step is dark:bg-primary/40 in goals + stats (/25 is
 *   1.48:1 on dark, /40 is 1.96:1); the goals legend no longer says
 *   "dark square" (the top square is bright in dark mode).
 * - Label emoji tiles use the same 10% tint as the label chips.
 * - The study recap dot uses each fill's *-foreground companion instead
 *   of a hardcoded text-white/dark:text-black (light text is 2.0:1 on
 *   solid success in dark mode).
 * - The quiz "marked right" segment is /40 in the strip and the legend
 *   (3.08:1 vs solid, better than /50's 2.50:1 in both themes).
 * - Shared-view module number tiles mix the course accent toward the
 *   foreground instead of printing the raw accent as text.
 * - Onboarding QR codes keep their white mat: scanners need black
 *   modules on white, so bg-white there is intentional, not a missed
 *   token.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("dark mode sweep: KaTeX errors stay readable", () => {
  it("styles.css overrides .katex-error under .dark", () => {
    const css = read("../styles.css");
    expect(css).toContain(".dark .katex-error");
    expect(css).toContain("#ff8080");
  });
});

describe("dark mode sweep: heatmap ramp and legend copy", () => {
  it("the first heatmap step is /40 in dark mode, in goals and stats", () => {
    expect(read("../routes/_authenticated/goals.tsx")).toContain(
      '"bg-primary/25 dark:bg-primary/40"',
    );
    expect(read("../routes/_authenticated/stats.tsx")).toContain(
      '"bg-primary/25 dark:bg-primary/40"',
    );
  });

  it("the goals legend does not call the top square dark", () => {
    expect(read("../routes/_authenticated/goals.tsx")).not.toContain("a dark square means");
    expect(read("../routes/_authenticated/goals.tsx")).toContain("the strongest square means");
  });
});

describe("dark mode sweep: labels, recap dot, quiz timeline", () => {
  it("label emoji tiles use the chips' 10% tint, not 16%", () => {
    const labels = read("../routes/_authenticated/labels.tsx");
    // The 10% tint is precomputed as rgba (Chromium 109: color-mix() is
    // dropped by the browser); rgba(59, 130, 246, 0.1) IS #3b82f6 at 10%.
    expect(labels).toContain("rgba(59, 130, 246, 0.1)");
    expect(labels).not.toContain("16%, transparent");
  });

  it("the study recap dot is token-governed, with no hardcoded white/black text", () => {
    const study = read("../routes/_authenticated/study.$deckId.tsx");
    expect(study).not.toContain("text-white dark:text-black");
    expect(study).toContain("bg-success text-success-foreground");
    expect(study).toContain("bg-destructive text-destructive-foreground");
    expect(study).toContain("bg-muted-foreground text-background");
  });

  it("the quiz 'marked right' segment is /40 in the strip and the legend", () => {
    const report = read("../components/quiz/quiz-report.tsx");
    expect(report).not.toContain("bg-success/50");
    expect(report.match(/bg-success\/40/g)?.length).toBe(2);
  });
});

describe("dark mode sweep: shared accent text and QR mats", () => {
  it("shared module number tiles mix the accent toward the foreground", () => {
    const shared = read("../components/share/shared-resource-view.tsx");
    expect(shared).toContain("color: accentText(courseAccent)");
    expect(shared).not.toMatch(/^\s*color: courseAccent,$/m);
  });

  it("onboarding QR codes keep their white mat (scanners need it)", () => {
    const onboarding = read("../routes/_authenticated/onboarding.tsx");
    expect(onboarding.match(/bg-white p-1/g)?.length).toBe(2);
  });
});
