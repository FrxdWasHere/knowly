/**
 * Phase 9 perf guards: two dynamic imports were being defeated by a
 * single static import of the same module (Vite reported
 * INEFFECTIVE_DYNAMIC_IMPORT for both on main 1278dce):
 *
 * 1. `print-rasterize.ts` — the flashcards studio statically imported
 *    `normalizePrintImageDpi` from it while also dynamic-importing the
 *    rasterizer, so the whole 1,600-line module shipped in the studio
 *    chunk. The DPI helpers now live in dependency-free
 *    `print-image-dpi.ts`; the studio must only dynamic-import the
 *    rasterizer.
 * 2. `module-markdown.tsx` — print-parity (a pure inventory module)
 *    statically imported `markdownImages` from the component module,
 *    pulling react-markdown/remark/rehype-katex with it and defeating
 *    `module-markdown-lazy.tsx`. The pure helpers now live in
 *    `markdown-helpers.ts`.
 *
 * These tests pin the import shape so the splits cannot silently
 * regress. The print papers still import the markdown *component*
 * statically on purpose: print measurement needs synchronous render.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizePrintImageDpi } from "./print-image-dpi";
import { markdownImages, markdownUrlTransform } from "./markdown-helpers";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const read = (path: string) => readFileSync(join(PROJECT_ROOT, path), "utf8");

describe("phase 9 bundle guards", () => {
  it("flashcards studio dynamic-imports the rasterizer, never statically", () => {
    const source = read("src/components/print/deck-flashcards-studio.tsx");
    expect(source).toContain('await import("@/lib/print-rasterize")');
    expect(source).not.toMatch(/from\s+["']@\/lib\/print-rasterize["']/);
    expect(source).toContain('from "@/lib/print-image-dpi"');
  });

  it("print-parity inventories markdown without importing the renderer", () => {
    const source = read("src/lib/print-parity.ts");
    expect(source).not.toMatch(/from\s+["']@\/components\/module-markdown["']/);
    expect(source).toContain('from "@/lib/markdown-helpers"');
  });

  it("the split-out helpers keep their behaviour", () => {
    expect(normalizePrintImageDpi(150)).toBe(150);
    expect(normalizePrintImageDpi(96)).toBe(200);
    expect(normalizePrintImageDpi(undefined)).toBe(200);
    expect(markdownUrlTransform("https://example.com")).toBe("https://example.com");
    expect(markdownUrlTransform("javascript:alert(1)")).toBe("");
    expect(markdownImages("![cat](/images/cat.png) ![x](https://evil.example/x.png)")).toEqual([
      { alt: "cat", url: "/images/cat.png" },
    ]);
  });
});
