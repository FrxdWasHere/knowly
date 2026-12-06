/**
 * Notebook paper model (dark mode Phase 2):
 *
 * - drawTemplate renders from the page's recorded paper mode, never from
 *   the live app theme — a dark page stays dark when the app is light.
 * - PNG/PDF export always uses the light pair; a dark page's light ink is
 *   remapped dark first, so every stroke stays visible on the light sheet.
 *   Only ink below 3:1 on light paper is remapped — mid-tone pens keep
 *   their exact colour.
 * - renderPageToCanvas / renderPageToDataUrl take an explicit paperMode
 *   override (export), defaulting to the page's recorded mode.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hexLuminance } from "./types";
import { remapInkForLightExport } from "./render";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("remapInkForLightExport", () => {
  it("darkens near-white and light-grey ink (invisible on light paper)", () => {
    for (const light of ["#f8fafc", "#cbd5e1"]) {
      const remapped = remapInkForLightExport(light);
      expect(remapped).not.toBe(light);
      expect(hexLuminance(remapped)!).toBeLessThan(0.1);
    }
  });

  it("keeps mid-tone and dark pens at their exact colour", () => {
    for (const readable of ["#1f2937", "#2563eb", "#dc2626", "#059669", "#7c3aed", "#d97706"]) {
      expect(remapInkForLightExport(readable)).toBe(readable);
    }
  });

  it("passes non-hex colours through unchanged", () => {
    expect(remapInkForLightExport("transparent")).toBe("transparent");
    expect(remapInkForLightExport("red")).toBe("red");
  });
});

describe("paper rendering is mode-driven, not theme-driven", () => {
  it("drawTemplate never reads the live app theme for paper or ink", () => {
    const render = read("./render.ts");
    expect(render).not.toContain('themeVar("--card")');
    expect(render).not.toContain('themeVar("--foreground")');
    expect(render).toContain("NOTE_PAPER_PAIR[paperMode]");
  });

  it("renderPageToCanvas/ToDataUrl thread the recorded mode, with an override", () => {
    const render = read("./render.ts");
    expect(render).toContain("pagePaperMode(page)");
    expect(render).toContain("drawTemplate(");
    expect(render).toContain("drawElement(ctx, element, mode)");
  });

  it("the PDF export renders through the light-pair export path", () => {
    const render = read("./render.ts");
    expect(render).toContain("renderPageForExport(page, 2, \"image/jpeg\")");
    expect(render).not.toContain('renderPageToDataUrl(page, 2, "image/jpeg")');
  });
});

describe("whole-notebook PDF export reports progress", () => {
  it("exportNotebookPdf takes an onProgress callback and calls it per page", () => {
    const render = read("./render.ts");
    expect(render).toContain("onProgress?: (done: number, total: number) => void");
    expect(render).toContain("onProgress?.(index + 1, pages.length)");
    // The callback must be able to paint between pages, so the loop yields
    // to the event loop after each page instead of blocking until save().
    expect(render).toContain("await new Promise<void>((resolve) => setTimeout(resolve, 0))");
  });

  it("the notebook page renders the progress text while exporting", () => {
    const route = readFileSync(
      fileURLToPath(
        new URL("../../routes/_authenticated/notes.$notebookId.tsx", import.meta.url),
      ),
      "utf8",
    );
    expect(route).toContain("Rendering page ${done} of ${total}…");
    expect(route).toContain("{exporting && exportProgress && (");
  });
});
