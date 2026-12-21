import { describe, expect, it, vi } from "vitest";
import {
  BULK_IMPORT_MAX_TOTAL_BYTES,
  bulkProcessedCount,
  classifyBulkFile,
  classifyBulkFiles,
  mergeBulkEntries,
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
    addQuestions: vi.fn(),
    addCourse: vi.fn(),
    addModule: vi.fn(),
    addCheatSheet: vi.fn(),
    addExam: vi.fn(),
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
    expect(questions.payload?.kind).toBe("questions");

    const course = classifyBulkFile("bio.json", SAMPLE_COURSE_JSON);
    expect(course).toMatchObject({ kind: "course", status: "ready" });
    expect(course.detail).toMatch(/module.* · .* lesson.*/);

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

    expect(summary).toEqual({ imported: 3, failed: 0, skipped: 0, invalid: 1, cancelled: false });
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
    expect(summary).toEqual({ imported: 1, failed: 1, skipped: 0, invalid: 0, cancelled: false });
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

  it("cancel landing during the between-files yield starts no new write", async () => {
    const entries = classifyBulkFiles([{ name: "cells.json", raw: SAMPLE_DECK_JSON }]);
    const controller = new AbortController();
    const fns = importers();
    const summary = await runBulkImport(entries, fns, {
      signal: controller.signal,
      // The row is marked importing, then the runner yields — aborting
      // in that window must still stop the write.
      onUpdate: (entry) => {
        if (entry.status === "importing") controller.abort();
      },
    });
    expect(summary).toEqual({ imported: 0, failed: 0, skipped: 1, invalid: 0, cancelled: true });
    expect(entries[0].status).toBe("skipped");
    expect(fns.addDeck).not.toHaveBeenCalled();
  });
});

describe("regressions", () => {
  it("adding or removing files never resurrects an imported entry", async () => {
    const entries = classifyBulkFiles([{ name: "cells.json", raw: SAMPLE_DECK_JSON }]);
    const fns = importers();
    await runBulkImport(entries, fns);
    expect(entries[0].status).toBe("imported");
    const payload = entries[0].payload;

    const grown = mergeBulkEntries(entries, [{ name: "bio.json", raw: SAMPLE_COURSE_JSON }]);
    expect(grown[0]).toBe(entries[0]);
    expect(grown[0].status).toBe("imported");
    expect(grown[0].payload).toBe(payload);
    expect(grown[1].status).toBe("ready");

    // Removing the new file is a plain filter — the imported row is untouched.
    const shrunk = grown.filter((entry) => entry.id !== grown[1].id);
    expect(shrunk[0]).toBe(entries[0]);
    expect(shrunk[0].status).toBe("imported");

    // A second run imports only the new file, never the imported one again.
    const summary = await runBulkImport(grown, fns);
    expect(summary.imported).toBe(1);
    expect(fns.addDeck).toHaveBeenCalledTimes(1);
    expect(fns.addCourse).toHaveBeenCalledTimes(1);
  });

  it("a duplicate of an already-imported file is skipped, not re-imported", async () => {
    const entries = classifyBulkFiles([{ name: "cells.json", raw: SAMPLE_DECK_JSON }]);
    await runBulkImport(entries, importers());
    const grown = mergeBulkEntries(entries, [{ name: "cells.json", raw: SAMPLE_DECK_JSON }]);
    expect(grown[1].status).toBe("skipped");
    expect(grown[1].payload).toBeUndefined();
  });

  it("notebook title/format/pages are validated, never crashing the batch", () => {
    const bad = (notebook: unknown, extra: Record<string, unknown> = {}) =>
      classifyBulkFile(
        "notes.json",
        JSON.stringify({ format: "knowly-notebook", notebook, pages: [{ id: "p1" }], ...extra }),
      );
    for (const title of [42, { text: "x" }, ["x"], "", "   ", null, undefined]) {
      const entry = bad({ title });
      expect(entry.status).toBe("invalid");
      expect(entry.errors.join(" ")).toMatch(/title/);
      expect(typeof entry.title).toBe("string");
    }
    expect(bad("not-an-object").status).toBe("invalid");
    expect(bad({ title: "Ok" }, { format: "something-else" }).errors.join(" ")).toMatch(/format/);
    expect(bad({ title: "Ok" }, { pages: "nope" }).errors.join(" ")).toMatch(/pages/);
    expect(bad({ title: "Ok" }, { pages: [null, "x"] }).errors.join(" ")).toMatch(/page object/);
    expect(bad({ title: "  Bio notes  " })).toMatchObject({ status: "ready", title: "Bio notes" });

    // One poisoned notebook does not take the rest of the batch down.
    const entries = classifyBulkFiles([
      {
        name: "notes.json",
        raw: JSON.stringify({
          format: "knowly-notebook",
          notebook: { title: { x: 1 } },
          pages: [],
        }),
      },
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
    ]);
    expect(entries.map((entry) => entry.status)).toEqual(["invalid", "ready"]);
  });

  it("same-id course and cheat sheet land as fresh copies, never overwrites", () => {
    const course = JSON.parse(SAMPLE_COURSE_JSON) as Record<string, unknown>;
    course.id = "course-fixed";
    const rawCourse = JSON.stringify(course);
    const a = classifyBulkFile("bio.json", rawCourse);
    const b = classifyBulkFile("bio-copy.json", rawCourse);
    if (a.payload?.kind !== "course" || b.payload?.kind !== "course") throw new Error("course");
    expect(a.payload.course.id).not.toBe("course-fixed");
    expect(a.payload.course.id).not.toBe(b.payload.course.id);
    expect(a.payload.course.modules[0].id).not.toBe(b.payload.course.modules[0].id);
    expect(a.payload.course.modules[0].lessons[0].id).not.toBe(
      b.payload.course.modules[0].lessons[0].id,
    );

    const sheet = JSON.stringify({
      id: "sheet-fixed",
      title: "Membranes",
      subject: "Biology",
      sections: [
        { id: "sec-fixed", title: "Fluid mosaic", points: [{ id: "pt-fixed", text: "Bilayer." }] },
      ],
    });
    const s1 = classifyBulkFile("sheet.json", sheet);
    const s2 = classifyBulkFile("sheet-copy.json", sheet);
    if (s1.payload?.kind !== "cheat-sheet" || s2.payload?.kind !== "cheat-sheet")
      throw new Error("sheet");
    expect(s1.payload.sheet.id).not.toBe("sheet-fixed");
    expect(s1.payload.sheet.id).not.toBe(s2.payload.sheet.id);
    expect(s1.payload.sheet.sections[0].id).not.toBe("sec-fixed");
    expect(s1.payload.sheet.sections[0].points[0].id).not.toBe("pt-fixed");
  });

  it("question packs append to the selected target deck", async () => {
    const entries = classifyBulkFiles([{ name: "pack.json", raw: SAMPLE_QUESTIONS_JSON }]);
    const fns = importers();
    const summary = await runBulkImport(entries, fns, { targetDeckId: "deck-1" });
    expect(summary.imported).toBe(1);
    expect(fns.addQuestions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fns.addQuestions).mock.calls[0][0]).toBe("deck-1");
    expect(vi.mocked(fns.addQuestions).mock.calls[0][1].length).toBeGreaterThan(0);
    expect(fns.addDeck).not.toHaveBeenCalled();
  });

  it("question packs become their own deck when no target is selected", async () => {
    const entries = classifyBulkFiles([{ name: "pack.json", raw: SAMPLE_QUESTIONS_JSON }]);
    const fns = importers();
    await runBulkImport(entries, fns);
    expect(fns.addDeck).toHaveBeenCalledTimes(1);
    expect(fns.addQuestions).not.toHaveBeenCalled();
  });

  it("the aggregate byte cap refuses files past 200 MB total", () => {
    const big = 45 * 1024 * 1024;
    const files = Array.from({ length: 6 }, (_, i) => ({
      name: `deck-${i}.json`,
      raw: SAMPLE_DECK_JSON,
      sizeBytes: big,
    }));
    const entries = classifyBulkFiles(files);
    // 4 × 45 MB = 180 MB fits; the 5th would cross the cap.
    expect(entries.slice(0, 4).every((entry) => entry.status === "ready")).toBe(true);
    expect(entries[4].status).toBe("invalid");
    expect(entries[4].errors[0]).toMatch(/200 MB total/);
    expect(entries[4].payload).toBeUndefined();
    expect(BULK_IMPORT_MAX_TOTAL_BYTES).toBe(200 * 1024 * 1024);
  });

  it("progress counts invalid and skipped as processed, reaching 100%", async () => {
    const entries = classifyBulkFiles([
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "cells.json", raw: SAMPLE_DECK_JSON },
      { name: "broken.json", raw: "{nope" },
    ]);
    expect(bulkProcessedCount(entries)).toBe(2);
    const summary = await runBulkImport(entries, importers());
    expect(bulkProcessedCount(entries)).toBe(entries.length);
    expect(summary).toEqual({ imported: 1, failed: 0, skipped: 1, invalid: 1, cancelled: false });
  });

  it("fingerprints are hashes, not retained raw content", () => {
    const entry = classifyBulkFile("cells.json", SAMPLE_DECK_JSON);
    expect(entry.fingerprint).not.toContain("Cell");
    expect(entry.fingerprint.length).toBeLessThan(40);
  });
});
