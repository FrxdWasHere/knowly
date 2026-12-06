/**
 * Failed PDF imports must not leave orphan pages in IndexedDB (item 46).
 * `saveImportedPdfNotebook` writes pages first, then the notebook — and
 * deletes the pages written so far if any write fails.
 */
import { describe, expect, it, vi } from "vitest";
import { saveImportedPdfNotebook } from "./pdf";
import type { NotePage, NotebookMeta } from "./types";

function page(id: string): NotePage {
  return {
    id,
    notebookId: "nb-1",
    template: "blank",
    width: 800,
    height: 1000,
    elements: [],
    background: "",
    searchText: "",
    createdAt: 0,
    updatedAt: 0,
  };
}

const notebook: NotebookMeta = {
  id: "nb-1",
  title: "Imported",
  subject: "Imported PDF",
  color: "#3b5bdb",
  emoji: "📄",
  tags: ["pdf"],
  favorite: false,
  createdAt: 0,
  updatedAt: 0,
  lastOpenedAt: 0,
  pageIds: ["p1", "p2", "p3"],
  bookmarkedPageIds: [],
  defaultTemplate: "blank",
  width: 800,
  height: 1000,
};

describe("saveImportedPdfNotebook", () => {
  it("writes every page, then the notebook, on success", async () => {
    const putPage = vi.fn(async () => {});
    const putNotebook = vi.fn(async () => {});
    const deletePage = vi.fn(async () => {});
    await saveImportedPdfNotebook([page("p1"), page("p2")], notebook, {
      putPage,
      putNotebook,
      deletePage,
    });
    expect(putPage).toHaveBeenCalledTimes(2);
    expect(putNotebook).toHaveBeenCalledTimes(1);
    expect(deletePage).not.toHaveBeenCalled();
  });

  it("deletes the pages written so far when a later putPage fails", async () => {
    const putPage = vi.fn(async (p: NotePage) => {
      if (p.id === "p3") throw new Error("QuotaExceededError");
    });
    const putNotebook = vi.fn(async () => {});
    const deletePage = vi.fn(async () => {});
    await expect(
      saveImportedPdfNotebook([page("p1"), page("p2"), page("p3")], notebook, {
        putPage,
        putNotebook,
        deletePage,
      }),
    ).rejects.toThrow(/Imported 2 of 3 pages/);
    expect(putNotebook).not.toHaveBeenCalled();
    expect(deletePage).toHaveBeenCalledTimes(2);
    expect(deletePage).toHaveBeenCalledWith("p1");
    expect(deletePage).toHaveBeenCalledWith("p2");
    expect(deletePage).not.toHaveBeenCalledWith("p3");
  });

  it("deletes every written page when the notebook write fails", async () => {
    const putPage = vi.fn(async () => {});
    const putNotebook = vi.fn(async () => {
      throw new Error("QuotaExceededError");
    });
    const deletePage = vi.fn(async () => {});
    await expect(
      saveImportedPdfNotebook([page("p1"), page("p2")], notebook, {
        putPage,
        putNotebook,
        deletePage,
      }),
    ).rejects.toThrow(/Imported 2 of 2 pages/);
    expect(deletePage).toHaveBeenCalledTimes(2);
  });

  it("a failing delete does not mask the original error", async () => {
    const putPage = vi.fn(async () => {
      throw new Error("QuotaExceededError");
    });
    const putNotebook = vi.fn(async () => {});
    const deletePage = vi.fn(async () => {
      throw new Error("delete failed too");
    });
    await expect(
      saveImportedPdfNotebook([page("p1")], notebook, {
        putPage,
        putNotebook,
        deletePage,
      }),
    ).rejects.toThrow(/Imported 0 of 1 pages/);
  });
});
