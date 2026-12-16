import { describe, expect, it, vi } from "vitest";
import {
  classifyBulkFile,
  classifyBulkFiles,
  runBulkImport,
  type BulkImporters,
} from "./bulk-import";
import { SAMPLE_COURSE_JSON } from "./course-schema";
import { SAMPLE_MODULE_JSON } from "./module-schema";
import { SAMPLE_DECK_JSON, SAMPLE_QUESTIONS_JSON } from "./schema";

const SHEET = JSON.stringify({
  title: "Membranes",
  subject: "Biology",
  sections: [{ title: "Fluid mosaic", points: ["The membrane is a bilayer."] }],
});
const NOTEBOOK = JSON.stringify({
  format: "knowly-notebook",
  notebook: { title: "Bio notes" },
  pages: [{ id: "p1" }, { id: "p2" }],
});

function importers(overrides: Partial<BulkImporters> = {}): BulkImporters {
  return {
    addDeck: vi.fn(),
    addCourse: vi.fn(),
    addModule: vi.fn(),
    addCheatSheet: vi.fn(),
    importNotebook: vi.fn(async () => ({ id: "nb1" })),
    ...overrides,
  };
}

describe("classifyBulkFile", () => {
  it("auto-detects and validates every importable kind", () => {
    const deck = classifyBulkFile("cells.json", SAMPLE_DECK_JSON);
    expect(deck).toMatchObject({ kind: "deck", status: "ready" });
    expect(deck.payload?.kind).toBe("deck");

    const questions = classifyBulkFile("pack.json", SAMPLE_QUESTIONS_JSON);
    expect(questions).toMatchObject({ kind: "questions", status: "ready" });
    expect(questions.payload?.kind).toBe("deck");

    const course = classifyBulkFile("bio.json", SAMPLE_COURSE_JSON);
    expect(course).toMatchObject({ kind: "course", status: "ready" });
    expect(course.detail).toMatch(/modules · .* lessons/);

    const module = classifyBulkFile("mitosis.json", SAMPLE_MODULE_JSON);
    expect(module).toMatchObject({ kind: "module", status: "ready" });

    const sheet = classifyBulkFile("sheet.json", SHEET);
    expect(sheet).toMatchObject({ kind: "cheat-sheet", status: "ready", title: "Membranes" });

    const notebook = classifyBulkFile("notes.json", NOTEBOOK);
    expect(notebook).toMatchObject({ kind: "notebook", status: "ready", title: "Bio notes" });
    expect(notebook.detail).toBe("2 pages of notes");
  });

  it("refuses backups, non-JSON files, broken JSON and unknown shapes", () => {
    const backup = classifyBulkFile("backup.json", JSON.stringify({ decks: [], courses: [] }));
    expect(backup.status).toBe("invalid");
    expect(backup.errors[0]).toMatch(/on its own/);

    expect(classifyBulkFile("notes.txt", SAMPLE_DECK_JSON).errors[0]).toMatch(/Only .json/);
    expect(classifyBulkFile("broken.json", "{nope").errors[0]).toMatch(/isn't valid JSON/);
    expect(classifyBulkFile("mystery.json", '{"hello":"world"}').errors[0]).toMatch(
      /couldn't tell/,
    );
  });

  it("surfaces validator errors for a recognised but broken deck", () => {
    const entry = classifyBulkFile("empty.json", JSON.stringify({ title: "X", questions: [] }));
    expect(entry.kind).toBe("deck");
    expect(entry.status).toBe("invalid");
    expect(entry.errors.length).toBeGreaterThan(0);
  });
});

describe("classifyBulkFiles", () => {
  it("skips an exact duplicate file dropped twice", () => {
    const entries = classifyBulkFiles([
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
    ]);
    expect(entries[0].status).toBe("ready");
    expect(entries[1].status).toBe("skipped");
    expect(entries[1].payload).toBeUndefined();
  });

  it("warns on same-title files but still imports both, like single import", () => {
    const entries = classifyBulkFiles([
      { name: "a.json", raw: SAMPLE_DECK_JSON },
      { name: "b.json", raw: SAMPLE_DECK_JSON },
    ]);
    expect(entries.map((entry) => entry.status)).toEqual(["ready", "ready"]);
    expect(entries[1].warnings.join(" ")).toMatch(/separate copies/);
  });
});

describe("runBulkImport", () => {
  it("imports the good files and reports the bad ones (partial success)", async () => {
    const entries = classifyBulkFiles([
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "broken.json", raw: "{nope" },
      { name: "bio.json", raw: SAMPLE_COURSE_JSON },
      { name: "notes.json", raw: NOTEBOOK },
    ]);
    const fns = importers();
    const updates: string[] = [];
    const summary = await runBulkImport(entries, fns, {
      onUpdate: (entry) => updates.push(`${entry.fileName}:${entry.status}`),
    });

    expect(summary).toEqual({ imported: 3, failed: 0, skipped: 1, cancelled: false });
    expect(fns.addDeck).toHaveBeenCalledTimes(1);
    expect(fns.addCourse).toHaveBeenCalledTimes(1);
    expect(fns.importNotebook).toHaveBeenCalledTimes(1);
    expect(entries.map((entry) => entry.status)).toEqual([
      "imported",
      "invalid",
      "imported",
      "imported",
    ]);
    expect(updates).toContain("cells.json:importing");
    expect(updates).toContain("cells.json:imported");
  });

  it("keeps going when one importer throws", async () => {
    const entries = classifyBulkFiles([
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "sheet.json", raw: SHEET },
    ]);
    const fns = importers({
      addDeck: vi.fn(() => {
        throw new Error("disk full");
      }),
    });
    const summary = await runBulkImport(entries, fns);
    expect(summary).toEqual({ imported: 1, failed: 1, skipped: 0, cancelled: false });
    expect(entries[0].status).toBe("failed");
    expect(entries[0].errors.join(" ")).toMatch(/disk full/);
    expect(fns.addCheatSheet).toHaveBeenCalledTimes(1);
  });

  it("cancelling stops before the next file and keeps what already landed", async () => {
    const entries = classifyBulkFiles([
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "bio.json", raw: SAMPLE_COURSE_JSON },
      { name: "sheet.json", raw: SHEET },
    ]);
    const controller = new AbortController();
    const fns = importers({
      addDeck: vi.fn(() => controller.abort()),
    });
    const summary = await runBulkImport(entries, fns, { signal: controller.signal });
    expect(summary.cancelled).toBe(true);
    expect(summary.imported).toBe(1);
    expect(entries.map((entry) => entry.status)).toEqual(["imported", "skipped", "skipped"]);
    expect(fns.addCourse).not.toHaveBeenCalled();
  });
});
