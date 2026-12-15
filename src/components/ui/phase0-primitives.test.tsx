/**
 * Phase 0 primitives (skeleton / empty state / adaptive sheet).
 * No jsdom in this repo: static markup only. The adaptive sheet's
 * panel renders through a Radix Portal (nothing server-side, like
 * sheet.test.tsx), so what is asserted is the trigger, the desktop
 * first-paint default, and the phone query constant.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BookOpen } from "lucide-react";
import { Skeleton, SkeletonCard, SkeletonLines } from "./skeleton";
import { EmptyState } from "./empty-state";
import {
  ADAPTIVE_SHEET_QUERY,
  AdaptiveSheet,
  AdaptiveSheetContent,
  AdaptiveSheetTitle,
  AdaptiveSheetTrigger,
} from "./adaptive-sheet";

describe("Skeleton", () => {
  it("is a decorative pulse block sized by the caller", () => {
    const html = renderToStaticMarkup(<Skeleton className="h-4 w-2/5" />);
    expect(html).toContain("skeleton");
    expect(html).toContain("h-4 w-2/5");
    expect(html).toContain('aria-hidden="true"');
  });

  it("stacks lines with a short last line, and cards hold panel shape", () => {
    const lines = renderToStaticMarkup(<SkeletonLines lines={3} />);
    expect(lines.match(/data-slot="skeleton"/g)).toHaveLength(3);
    expect(lines).toContain("w-2/5");
    const card = renderToStaticMarkup(<SkeletonCard />);
    expect(card).toContain("panel");
    expect(card).toContain('aria-hidden="true"');
  });
});

describe("EmptyState", () => {
  it("renders icon, title, honest description and the one action", () => {
    const html = renderToStaticMarkup(
      <EmptyState
        icon={BookOpen}
        title="No decks yet"
        description="Import a Knowly file to get started."
        action={<button type="button">Import</button>}
      />,
    );
    expect(html).toContain("empty-state");
    expect(html).toContain("No decks yet");
    expect(html).toContain("Import a Knowly file to get started.");
    expect(html).toContain("Import");
  });

  it("compact form tightens padding for in-panel use", () => {
    const html = renderToStaticMarkup(<EmptyState compact title="Nothing here" />);
    expect(html).toContain("py-6");
    expect(html).toContain("Nothing here");
  });
});

describe("AdaptiveSheet", () => {
  it("switches presentation below the sm breakpoint", () => {
    expect(ADAPTIVE_SHEET_QUERY).toBe("(max-width: 639px)");
  });

  it("renders its trigger; the portal panel stays out of static markup", () => {
    const html = renderToStaticMarkup(
      <AdaptiveSheet>
        <AdaptiveSheetTrigger>Open members</AdaptiveSheetTrigger>
        <AdaptiveSheetContent>
          <AdaptiveSheetTitle>Members</AdaptiveSheetTitle>
        </AdaptiveSheetContent>
      </AdaptiveSheet>,
    );
    expect(html).toContain("Open members");
    expect(html).not.toContain("Members</");
  });
});
