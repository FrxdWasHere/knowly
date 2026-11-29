import { describe, expect, it } from "vitest";
import { deleteNotebook, deletePage, putNotebook, putPage, sanitizeNoteElement } from "./notes/db";
import type { NotebookMeta, NotePage } from "./notes/types";

describe("bug bash 2 — #26 imported notebook elements are validated per type", () => {
  it("drops a stroke with no points (the shape that crashed drawStroke)", () => {
    expect(sanitizeNoteElement({ id: "s1", type: "stroke" })).toBeNull();
    expect(sanitizeNoteElement({ id: "s1", type: "stroke", points: "nope" })).toBeNull();
    expect(sanitizeNoteElement({ id: "s1", type: "stroke", points: [1, 2] })).toBeNull();
  });

  it("keeps a well-formed stroke and repairs missing styling with editor defaults", () => {
    const kept = sanitizeNoteElement({
      id: "s1",
      type: "stroke",
      points: [10, 20, 0.5, 40, 60, 0.5],
    });
    expect(kept).toMatchObject({
      id: "s1",
      type: "stroke",
      tool: "pen",
      points: [10, 20, 0.5, 40, 60, 0.5],
    });
  });

  it("repairs a text element missing its text, but drops one missing its box", () => {
    const repaired = sanitizeNoteElement({
      id: "t1",
      type: "text",
      x: 10,
      y: 10,
      width: 200,
      height: 40,
      fontSize: 18,
      color: "#111111",
    });
    expect(repaired).toMatchObject({ id: "t1", type: "text", text: "" });
    expect(sanitizeNoteElement({ id: "t2", type: "text", text: "hello" })).toBeNull();
    expect(
      sanitizeNoteElement({
        id: "t3",
        type: "text",
        x: 10,
        y: 10,
        width: 200,
        height: 40,
        text: 42,
      }),
    ).toMatchObject({ text: "" });
  });

  it("drops a shape with an unknown shape kind and an image/audio element with no source", () => {
    expect(
      sanitizeNoteElement({
        id: "sh1",
        type: "shape",
        shape: "triangle",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        stroke: "#111",
        strokeWidth: 2,
      }),
    ).toBeNull();
    expect(
      sanitizeNoteElement({ id: "im1", type: "image", x: 0, y: 0, width: 10, height: 10 }),
    ).toBeNull();
    expect(
      sanitizeNoteElement({
        id: "au1",
        type: "audio",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        src: "",
        label: "x",
      }),
    ).toBeNull();
  });

  it("keeps valid sticky, tape, shape, image and audio elements", () => {
    expect(
      sanitizeNoteElement({
        id: "st1",
        type: "sticky",
        x: 0,
        y: 0,
        width: 120,
        height: 90,
        text: "Remember",
        color: "#fef3a5",
      }),
    ).toMatchObject({ type: "sticky", text: "Remember" });
    expect(
      sanitizeNoteElement({
        id: "ta1",
        type: "tape",
        x: 0,
        y: 0,
        width: 120,
        height: 44,
        color: "#f8d477",
        revealed: false,
      }),
    ).toMatchObject({ type: "tape", revealed: false });
    expect(
      sanitizeNoteElement({
        id: "im2",
        type: "image",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        src: "data:image/png;base64,",
      }),
    ).toMatchObject({ type: "image" });
  });

  it("drops unknown types and non-objects", () => {
    expect(sanitizeNoteElement({ id: "u1", type: "scribble" })).toBeNull();
    expect(sanitizeNoteElement(null)).toBeNull();
    expect(sanitizeNoteElement("stroke")).toBeNull();
  });
});

describe("bug bash 2 — #29 change notifications fire only after a successful write", () => {
  function installFailingIndexedDB() {
    (globalThis as unknown as Record<string, unknown>).window = {};
    const listeners = new Map<string, Array<() => void>>();
    const request = {
      error: new Error("IndexedDB unavailable"),
      result: undefined,
      addEventListener(type: string, fn: () => void) {
        const arr = listeners.get(type) ?? [];
        arr.push(fn);
        listeners.set(type, arr);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((f) => f !== fn),
        );
      },
    };
    (globalThis as unknown as Record<string, unknown>).indexedDB = {
      open() {
        queueMicrotask(() => {
          for (const fn of listeners.get("error") ?? []) fn();
        });
        return request;
      },
    };
  }

  const notebook = (overrides: Partial<NotebookMeta> = {}): NotebookMeta => ({
    id: "nb-1",
    title: "Notes",
    subject: "General",
    color: "#6d8cff",
    emoji: "📓",
    tags: [],
    favorite: false,
    createdAt: 1,
    updatedAt: 1,
    lastOpenedAt: 1,
    pageIds: [],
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

  it("does not notify when putNotebook fails", async () => {
    installFailingIndexedDB();
    const { subscribeNotesChanges } = await import("./notes/db");
    let notified = 0;
    subscribeNotesChanges(() => {
      notified += 1;
    });
    await expect(putNotebook(notebook())).rejects.toThrow();
    expect(notified).toBe(0);
  });

  it("does not notify when putPage fails", async () => {
    installFailingIndexedDB();
    const { subscribeNotesChanges } = await import("./notes/db");
    let notified = 0;
    subscribeNotesChanges(() => {
      notified += 1;
    });
    await expect(putPage(page())).rejects.toThrow();
    expect(notified).toBe(0);
  });

  it("does not notify when deleteNotebook fails", async () => {
    installFailingIndexedDB();
    const { subscribeNotesChanges } = await import("./notes/db");
    let notified = 0;
    subscribeNotesChanges(() => {
      notified += 1;
    });
    await expect(deleteNotebook("nb-1")).rejects.toThrow();
    expect(notified).toBe(0);
  });

  it("does not notify when deletePage fails", async () => {
    installFailingIndexedDB();
    const { subscribeNotesChanges } = await import("./notes/db");
    let notified = 0;
    subscribeNotesChanges(() => {
      notified += 1;
    });
    await expect(deletePage("pg-1")).rejects.toThrow();
    expect(notified).toBe(0);
  });
});
