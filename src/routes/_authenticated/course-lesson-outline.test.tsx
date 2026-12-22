/**
 * Course lesson outline tests (module-view backport).
 *
 * The lesson reader ports the module reader's "In this module" outline as
 * "In this lesson": headings are extracted with extractModuleHeadings using
 * the SAME per-block prefix the renderer receives, so every outline link
 * points at a heading id that is actually in the DOM.
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * renderer agreement is checked with renderToStaticMarkup (same pattern as
 * module-markdown.test.tsx) and the page wiring is asserted on the route
 * source, which is how this repo tests route-level composition.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ModuleMarkdownText } from "@/components/module-markdown";
import { extractModuleHeadings } from "@/lib/module-headings";

const LESSON_PREFIX = (blockId: string) => `course-c1-lesson-l1-block-${blockId}`;

const BLOCKS = [
  {
    id: "b1",
    type: "markdown" as const,
    markdown:
      "# Photosynthesis\n\nIntro text.\n\n## Light reactions\n\nMore text.\n\n### The thylakoid\n\nEnd.",
  },
  {
    id: "b2",
    type: "markdown" as const,
    markdown: "## Dark reactions\n\nText.\n\n## After\n\nEnd.",
  },
];

function renderedHeadingIds(markdown: string, headingPrefix?: string): string[] {
  const html = renderToStaticMarkup(
    <ModuleMarkdownText markdown={markdown} headingPrefix={headingPrefix} />,
  );
  return [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
}

function readRouteSource(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), "utf8");
}

describe("Course lesson outline: extracted ids match rendered heading ids", () => {
  it("per-block lesson prefixes agree on both sides", () => {
    for (const block of BLOCKS) {
      const prefix = LESSON_PREFIX(block.id);
      const outline = extractModuleHeadings(block.markdown, prefix).map((h) => h.id);
      expect(outline.length).toBeGreaterThan(0);
      expect(renderedHeadingIds(block.markdown, prefix)).toEqual(outline);
    }
  });

  it("headings across blocks stay distinct (block-scoped prefixes)", () => {
    const all = BLOCKS.flatMap((block) =>
      extractModuleHeadings(block.markdown, LESSON_PREFIX(block.id)).map((h) => h.id),
    );
    expect(new Set(all).size).toBe(all.length);
  });

  it("callout/example bodies get no prefix, so their headings get no ids (module parity)", () => {
    // The lesson reader passes headingPrefix only for plain markdown
    // blocks; a body rendered without one must not mint outline ids.
    const ids = renderedHeadingIds("## Heading inside a callout\n\nText.");
    expect(ids).toEqual([]);
  });
});

describe("Course lesson reader: outline wiring", () => {
  const source = readRouteSource("courses.$courseId.lessons.$lessonId.tsx");

  it("imports the shared OutlineList instead of duplicating it", () => {
    expect(source).toContain('import { OutlineList } from "@/components/reading-outline"');
    expect(source).not.toContain("function OutlineList");
  });

  it("extracts lesson headings with the same per-block prefix the renderer gets", () => {
    expect(source).toContain("extractModuleHeadings(");
    expect(source).toContain("`course-${courseId}-lesson-${lessonId}-block-${block.id}`");
    expect(source).toContain("headingPrefix={");
    // The extraction and the render must use the identical template.
    const occurrences =
      source.split("course-${courseId}-lesson-${lessonId}-block-${block.id}").length - 1;
    expect(occurrences).toBe(2);
  });

  it("shows the outline sidebar on the LEFT of the content (module grid)", () => {
    expect(source).toContain("lg:grid-cols-[13.5rem_minmax(0,1fr)]");
    expect(source).toContain("lg:sticky lg:top-20");
    expect(source).toContain("In this lesson");
    // The outline aside comes before the article in the markup, so it is
    // the left column of the reading grid.
    const asideAt = source.indexOf('aria-label="Lesson contents"');
    const articleAt = source.indexOf("<article");
    expect(asideAt).toBeGreaterThan(-1);
    expect(articleAt).toBeGreaterThan(-1);
    expect(asideAt).toBeLessThan(articleAt);
  });

  it("collapses the outline into a Contents button on mobile", () => {
    expect(source).toContain("Contents");
    expect(source).toContain("contentsOpen");
    expect(source).toContain("lg:hidden");
  });

  it("wires scroll-spy and per-section read fractions into the scroll handling", () => {
    expect(source).toContain("IntersectionObserver");
    expect(source).toContain('"-96px 0px -70% 0px"');
    expect(source).toContain("computeHeadingFractions(");
    expect(source).toContain("headingFractions");
    expect(source).toContain("activeHeadingId");
  });

  it("has a flowing Objectives section the outline links to", () => {
    expect(source).toContain('id="objectives"');
    expect(source).toContain("showObjectives={lesson.objectives.length > 0}");
  });

  it("keeps the lesson progress / auto-complete behaviour intact", () => {
    expect(source).toContain("readFractionForScroll");
    expect(source).toContain("SHORT_CONTENT_DWELL_MS");
    expect(source).toContain("completeLesson(");
    expect(source).toContain("scrolledRef");
  });
});

describe("Course overview: hub stays a hub (no outline sidebar)", () => {
  const source = readRouteSource("courses.$courseId.index.tsx");

  it("does not add an outline/sidebar — it is a hub, not a reader", () => {
    expect(source).not.toContain("OutlineList");
    expect(source).not.toContain("reading-outline");
    expect(source).not.toContain("lg:grid-cols-[13.5rem_minmax(0,1fr)]");
  });

  it("header follows the house rule: actions wrap below the title, never collapsing it", () => {
    expect(source).toContain("basis-72");
    expect(source).toContain("flex flex-wrap items-start justify-between");
  });

  it("keeps the hub navigation (continue learning, module list, final exam)", () => {
    expect(source).toContain("Continue learning");
    expect(source).toContain("openModules");
    expect(source).toContain("Final exam");
  });

  it("gives each curriculum module a stable anchor", () => {
    expect(source).toContain("id={`module-${module.id}`}");
  });
});
