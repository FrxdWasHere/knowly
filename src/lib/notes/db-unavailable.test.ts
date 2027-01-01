import { describe, expect, it } from "vitest";
import {
  clearAllNotes,
  exportAllNotes,
  NotesUnavailableError,
  putNotebook,
  putPage,
  replaceAllNotes,
} from "./db";
import type { NotebookMeta, NotePage } from "./types";

/**
 * With no IndexedDB (this test env has no window), notebook reads and
 * writes must fail closed: silently returning/writing nothing let a
 * capture CAS-push empty notebooks over the cloud copy and let the
 * editor believe pages were saved. Erase is the one exception: with
 * nowhere notebooks could be stored, clearing is already done.
 */
describe("notes db without IndexedDB", () => {
  it("exportAllNotes throws instead of returning empty notebooks", async () => {
    await expect(exportAllNotes()).rejects.toBeInstanceOf(NotesUnavailableError);
  });

  it("writes throw instead of silently no-oping", async () => {
    await expect(putNotebook({ id: "nb" } as NotebookMeta)).rejects.toBeInstanceOf(
      NotesUnavailableError,
    );
    await expect(putPage({ id: "pg" } as NotePage)).rejects.toBeInstanceOf(NotesUnavailableError);
    await expect(replaceAllNotes({ notebooks: [], pages: [] })).rejects.toBeInstanceOf(
      NotesUnavailableError,
    );
  });

  it("clearAllNotes resolves (nothing could be stored)", async () => {
    await expect(clearAllNotes()).resolves.toBeUndefined();
  });
});
