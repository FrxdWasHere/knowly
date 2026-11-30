import { describe, expect, it, vi } from "vitest";
import { processSourceFiles } from "./smart-mode";

// The mock tracks how many extractions overlap, so the concurrency cap in
// processSourceFiles (finding 21) is observable instead of assumed.
let active = 0;
let maxActive = 0;

vi.mock("./document-extraction", () => ({
  extractDocument: vi.fn(async (file: File) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    return {
      text: `content of ${file.name}`,
      metadata: { wordCount: 3 },
    };
  }),
}));

describe("processSourceFiles (finding 21)", () => {
  it("processes files concurrently with a cap, preserving input order", async () => {
    active = 0;
    maxActive = 0;
    const files = Array.from(
      { length: 6 },
      (_, i) => new File([`file ${i}`], `file-${i}.txt`, { type: "text/plain" }),
    );
    const processed = await processSourceFiles(files);
    expect(processed).toHaveLength(6);
    expect(processed.map((entry) => entry.name)).toEqual(files.map((f) => f.name));
    expect(processed.every((entry) => entry.processingStatus === "completed")).toBe(true);
    expect(processed[0].content).toBe("content of file-0.txt");
    // Parallelism actually happened, but never more than the cap of 3.
    expect(maxActive).toBeGreaterThanOrEqual(2);
    expect(maxActive).toBeLessThanOrEqual(3);
  });

  it("returns an empty list for no files", async () => {
    await expect(processSourceFiles([])).resolves.toEqual([]);
  });
});
