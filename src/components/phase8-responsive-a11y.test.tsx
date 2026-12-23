/**
 * Phase 8 (responsiveness + accessibility) regression tests.
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so
 * components render with react-dom/server's renderToStaticMarkup and
 * class-string / markup assertions, matching sheet.test.tsx. Live
 * keyboard/pointer behaviour is covered by the CDP evidence walk in
 * ~/workspace/knowly-polish-evidence/track-phase8/.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { sheetVariants } from "@/components/ui/sheet";
import { SourceFileUpload } from "@/components/source-file-upload";
import { createReadingHighlightPlugin } from "@/components/module-markdown";
import type { SmartModeSourceFile } from "@/lib/smart-mode";
import type { ReadingHighlight } from "@/lib/types";

describe("Sheet variants (320px / short viewports)", () => {
  it("caps top and bottom sheets and scrolls their content", () => {
    for (const side of ["top", "bottom"] as const) {
      const classes = sheetVariants({ side });
      expect(classes).toContain("max-h-[calc(100dvh-1.5rem)]");
      expect(classes).toContain("overflow-y-auto");
      expect(classes).toContain("overscroll-contain");
    }
    expect(sheetVariants({ side: "bottom" })).toContain("safe-area-inset-bottom");
    expect(sheetVariants({ side: "top" })).toContain("safe-area-inset-top");
  });

  it("scrolls left/right sheets instead of clipping tall content", () => {
    for (const side of ["left", "right"] as const) {
      expect(sheetVariants({ side })).toContain("overflow-y-auto");
    }
  });
});

describe("SourceFileUpload", () => {
  const file = {
    id: "f1",
    name: "lecture-notes.pdf",
    type: "application/pdf",
    size: 2048,
    processingStatus: "completed",
  } as unknown as SmartModeSourceFile;

  it("names each remove button for its file and shows status as text", () => {
    const html = renderToStaticMarkup(<SourceFileUpload files={[file]} onFilesChange={vi.fn()} />);
    expect(html).toContain('aria-label="Remove lecture-notes.pdf"');
    expect(html).toContain("Ready");
    expect(html).not.toContain("click to select");
  });

  it("labels the hidden file input", () => {
    const html = renderToStaticMarkup(<SourceFileUpload files={[]} onFilesChange={vi.fn()} />);
    expect(html).toContain('aria-label="Choose source files to upload"');
  });
});

describe("Reading highlight marks", () => {
  const highlight: ReadingHighlight = {
    id: "highlight-1",
    documentType: "module",
    documentId: "module-1",
    locationId: "block-1",
    quote: "osmosis",
    prefix: "moves by",
    suffix: "here",
    startOffset: 15,
    createdAt: 1,
  };

  function tree() {
    return {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "p",
          properties: {},
          children: [{ type: "text", value: "Water moves by osmosis here." }],
        },
      ],
    };
  }

  it("removable marks are focusable buttons with a remove label", () => {
    const t = tree();
    createReadingHighlightPlugin([highlight], [], true)()(t as never);
    const serialized = JSON.stringify(t);
    expect(serialized).toContain('"tabIndex":0');
    expect(serialized).toContain('"role":"button"');
    expect(serialized).toContain("Remove highlight: osmosis");
  });

  it("non-removable (paper) marks stay out of the tab order", () => {
    const t = tree();
    createReadingHighlightPlugin([highlight], [], false)()(t as never);
    const serialized = JSON.stringify(t);
    expect(serialized).not.toContain('"tabIndex"');
    expect(serialized).not.toContain("Remove highlight");
  });
});
