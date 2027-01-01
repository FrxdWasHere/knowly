/**
 * Part B (notebooks pipeline audit) — tests for the defects fixed in this pass.
 *
 * - Search used to match the notebook title/subject/tags against every page,
 *   so a title match flooded "Inside your notes" with pages that do not
 *   contain the term.
 * - Import used to drop a text element's bold/italic/align and a page's
 *   templateOpacity, so an export → import round-trip silently lost
 *   formatting and pattern strength.
 * - A single-point stroke passed sanitisation but renders nothing and can
 *   never be hit-tested, so it sat in the data invisible and undeletable.
 * - Inserted images were stored at full camera resolution as base64.
 *
 * Pure helpers are tested directly; the IndexedDB-backed wrappers are
 * exercised only where the node environment can observe them.
 */
import { describe, expect, it } from "vitest";
import {
  importNotebookBundle,
  normalizeImportedBundle,
  sanitizeNoteElement,
  searchNotesInMemory,
} from "./db";
import { scaledDimensions } from "./render";
import type { NotebookMeta, NotePage } from "./types";

const notebook = (overrides: Partial<NotebookMeta> = {}): NotebookMeta => ({
  id: "nb-1",
  title: "Biology revision",
  subject: "Biology",
  color: "#6d8cff",
  emoji: "📓",
  tags: ["cells"],
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
  lastOpenedAt: 1,
  pageIds: ["pg-1", "pg-2"],
  bookmarkedPageIds: [],
  defaultTemplate: "lined",
  width: 794,
  height: 1123,
  ...overrides,
});

const page = (overrides: Partial<NotePage> = {}): NotePage => ({
  id: "pg-1",
  notebookId: "nb-1",
  template: "lined",
  width: 794,
  height: 1123,
  elements: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe("searchNotesInMemory — page content only", () => {
  const pages = [
    page({
      id: "pg-1",
      elements: [
        {
          id: "t1",
          type: "text",
          x: 10,
          y: 10,
          width: 200,
          height: 40,
          text: "Osmosis moves water across the membrane.",
          fontSize: 18,
          color: "#111111",
        },
      ],
    }),
    page({
      id: "pg-2",
      elements: [
        {
          id: "t2",
          type: "text",
          x: 10,
          y: 10,
          width: 200,
          height: 40,
          text: "Photosynthesis happens in the chloroplast.",
          fontSize: 18,
          color: "#111111",
        },
      ],
    }),
  ];

  it("does not return pages just because the notebook title matches", () => {
    // "Biology" is the notebook title and subject and a tag — but neither
    // page contains it. Before the fix both pages were returned as hits.
    const { hits, total } = searchNotesInMemory([notebook()], pages, "Biology");
    expect(total).toBe(0);
    expect(hits).toEqual([]);
  });

  it("returns the page whose own text contains the term, with a snippet", () => {
    const { hits, total } = searchNotesInMemory([notebook()], pages, "osmosis");
    expect(total).toBe(1);
    expect(hits[0]?.page.id).toBe("pg-1");
    expect(hits[0]?.snippet.toLowerCase()).toContain("osmosis");
  });

  it("matches extracted PDF text and tape labels, not just typed text", () => {
    const withPdf = [
      page({ id: "pg-1", searchText: "mitochondria produce ATP", elements: [] }),
      page({
        id: "pg-2",
        elements: [
          {
            id: "tape-1",
            type: "tape",
            x: 0,
            y: 0,
            width: 100,
            height: 40,
            color: "#f8d477",
            revealed: false,
            label: "Krebs cycle",
          },
        ],
      }),
    ];
    expect(searchNotesInMemory([notebook()], withPdf, "mitochondria").total).toBe(1);
    expect(searchNotesInMemory([notebook()], withPdf, "krebs").total).toBe(1);
    expect(searchNotesInMemory([notebook()], withPdf, "krebs").hits[0]?.page.id).toBe("pg-2");
  });

  it("honours limit and offset", () => {
    const many = Array.from({ length: 5 }, (_, i) =>
      page({
        id: `pg-${i}`,
        elements: [
          {
            id: `t-${i}`,
            type: "text",
            x: 0,
            y: 0,
            width: 100,
            height: 40,
            text: "shared word",
            fontSize: 18,
            color: "#111",
          },
        ],
      }),
    );
    const first = searchNotesInMemory([notebook()], many, "shared", 2, 0);
    expect(first.total).toBe(5);
    expect(first.hits).toHaveLength(2);
    const rest = searchNotesInMemory([notebook()], many, "shared", 10, 2);
    expect(rest.hits).toHaveLength(3);
    expect(rest.hits[0]?.page.id).toBe("pg-2");
  });
});

describe("sanitizeNoteElement — import keeps text formatting", () => {
  it("preserves bold, italic and alignment on text elements", () => {
    const kept = sanitizeNoteElement({
      id: "t1",
      type: "text",
      x: 10,
      y: 10,
      width: 200,
      height: 40,
      text: "Heading",
      fontSize: 24,
      color: "#111111",
      bold: true,
      italic: true,
      align: "center",
    });
    expect(kept).toMatchObject({
      type: "text",
      text: "Heading",
      bold: true,
      italic: true,
      align: "center",
    });
  });

  it("drops an invalid alignment instead of carrying garbage through", () => {
    const kept = sanitizeNoteElement({
      id: "t1",
      type: "text",
      x: 10,
      y: 10,
      width: 200,
      height: 40,
      text: "Hi",
      fontSize: 18,
      color: "#111111",
      align: "justify",
    });
    expect(kept).toMatchObject({ type: "text" });
    expect((kept as { align?: string }).align).toBeUndefined();
  });

  it("drops a single-point stroke (invisible, unhittable, undeletable)", () => {
    expect(sanitizeNoteElement({ id: "s1", type: "stroke", points: [10, 20, 0.5] })).toBeNull();
  });

  it("keeps a two-point stroke", () => {
    expect(
      sanitizeNoteElement({
        id: "s1",
        type: "stroke",
        points: [10, 20, 0.5, 40, 60, 0.5],
      }),
    ).toMatchObject({ type: "stroke", tool: "pen" });
  });
});

describe("normalizeImportedBundle — round-trip fidelity", () => {
  const bundle = {
    format: "knowly-notebook",
    version: 1,
    exportedAt: 1,
    notebook: {
      id: "nb-old",
      title: "Chemistry",
      subject: "Science",
      color: "#35c2a1",
      emoji: "🧪",
      tags: [],
      favorite: true,
      createdAt: 1,
      updatedAt: 1,
      lastOpenedAt: 1,
      pageIds: ["pg-old"],
      bookmarkedPageIds: ["pg-old"],
      defaultTemplate: "grid",
      width: 794,
      height: 1123,
    },
    pages: [
      {
        id: "pg-old",
        notebookId: "nb-old",
        template: "grid",
        width: 794,
        height: 1123,
        templateOpacity: 0,
        paperMode: "light",
        elements: [
          {
            id: "t-old",
            type: "text",
            x: 10,
            y: 10,
            width: 200,
            height: 40,
            text: "Bold heading",
            fontSize: 24,
            color: "#111111",
            bold: true,
            align: "center",
          },
        ],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  };

  it("keeps templateOpacity — including a deliberate 0 (hidden pattern)", () => {
    const built = normalizeImportedBundle(structuredClone(bundle), 1000);
    expect(built?.pages[0]?.templateOpacity).toBe(0);
  });

  it("keeps text formatting on imported pages", () => {
    const built = normalizeImportedBundle(structuredClone(bundle), 1000);
    const text = built?.pages[0]?.elements[0];
    expect(text).toMatchObject({ type: "text", bold: true, align: "center" });
  });

  it("remaps bookmarked page ids to the new ids and retitles the copy", () => {
    const built = normalizeImportedBundle(structuredClone(bundle), 1000);
    expect(built?.notebook.title).toBe("Chemistry (imported)");
    expect(built?.notebook.pageIds).toEqual(built?.pages.map((p) => p.id));
    expect(built?.notebook.bookmarkedPageIds).toEqual([built?.pages[0]?.id]);
    expect(built?.notebook.id).not.toBe("nb-old");
  });

  it("rejects anything that is not a Knowly notebook bundle", () => {
    expect(normalizeImportedBundle(null, 1)).toBeNull();
    expect(normalizeImportedBundle({ format: "other" }, 1)).toBeNull();
    expect(
      normalizeImportedBundle(
        { format: "knowly-notebook", notebook: { title: " " }, pages: [] },
        1,
      ),
    ).toBeNull();
    expect(
      normalizeImportedBundle(
        { format: "knowly-notebook", notebook: { title: "x" }, pages: "nope" },
        1,
      ),
    ).toBeNull();
  });

  it("importNotebookBundle fails visibly when IndexedDB is unavailable (no silent unsaved import)", async () => {
    await expect(importNotebookBundle(JSON.stringify(bundle))).rejects.toThrow(
      /local database unavailable/,
    );
  });
});

describe("scaledDimensions — stored images are capped", () => {
  it("leaves images within the cap untouched", () => {
    expect(scaledDimensions(1600, 900)).toEqual({ width: 1600, height: 900 });
    expect(scaledDimensions(800, 1200)).toEqual({ width: 800, height: 1200 });
  });

  it("scales the longest side down to 1600, preserving aspect ratio", () => {
    expect(scaledDimensions(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaledDimensions(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  });
});
