/**
 * Bug-hunt #12 regression tests (follow-up left out of bug-bash 2):
 * `useSmartMode.processFiles` built its post-processing file list from the
 * stale closure snapshot (`config.sourceFiles.map(...)`), so a file added
 * while processing ran vanished when processing finished, and a file
 * removed mid-processing resurrected as completed.
 *
 * The fix merges the processed entries into the *latest* list with a
 * functional update keyed by id (`mergeProcessedFiles`), and analyses
 * that merged list. This repo's vitest setup is node-only (no jsdom /
 * testing-library / react-test-renderer), so the hook cannot be rendered
 * here. Instead the merge itself — the real exported function — is
 * exercised directly, and the wiring under test is driven by assertions
 * READ FROM the real `useSmartMode.ts` source at test time, so the
 * source assertions fail on the unfixed file and pass once the final
 * write is a functional merge over the latest list.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createSourceFileEntry,
  type SmartModeSourceFile,
} from "@/lib/smart-mode";
import { mergeProcessedFiles } from "./useSmartMode";

const HOOK_PATH = new URL("./useSmartMode.ts", import.meta.url);

function readHookSource(): string {
  return readFileSync(HOOK_PATH, "utf8");
}

function entry(name: string, status: SmartModeSourceFile["processingStatus"]): SmartModeSourceFile {
  return {
    ...createSourceFileEntry(new File(["hello world"], name, { type: "text/plain" })),
    processingStatus: status,
  };
}

describe("mergeProcessedFiles", () => {
  it("keeps a file added after processing started", () => {
    const a = entry("a.txt", "completed");
    const addedLater = entry("b.txt", "pending");
    const merged = mergeProcessedFiles([a, addedLater], [a]);
    expect(merged.map((file) => file.id)).toEqual([a.id, addedLater.id]);
    expect(merged[1]).toBe(addedLater);
  });

  it("does not resurrect a file removed while processing ran", () => {
    const a = entry("a.txt", "completed");
    const removed = entry("gone.txt", "completed");
    const merged = mergeProcessedFiles([a], [a, removed]);
    expect(merged.map((file) => file.id)).toEqual([a.id]);
  });

  it("replaces only the processed entries, leaving the rest untouched", () => {
    const a = entry("a.txt", "processing");
    const untouched = entry("b.txt", "pending");
    const processedA = { ...a, processingStatus: "completed" as const, content: "hello world" };
    const merged = mergeProcessedFiles([a, untouched], [processedA]);
    expect(merged[0]).toBe(processedA);
    expect(merged[1]).toBe(untouched);
  });
});

describe("processFiles wiring (read from the real hook source)", () => {
  it("merges into the latest list with a functional update, not the closure snapshot", () => {
    const source = readHookSource();
    // The final write must be a functional update over prev.sourceFiles.
    expect(source).toMatch(
      /setConfigState\(\(prev\) => \(\{\s*\.\.\.prev,\s*sourceFiles: mergeProcessedFiles\(prev\.sourceFiles, processed\)/,
    );
    // And it must no longer build the post-processing list from the
    // stale closure snapshot.
    expect(source).not.toMatch(/const nextFiles = config\.sourceFiles\.map\(/);
  });

  it("analyses the merged list, not the stale snapshot", () => {
    const source = readHookSource();
    expect(source).toMatch(/analyzeSourceFiles\(mergedFiles\)/);
    expect(source).not.toMatch(/analyzeSourceFiles\(nextFiles\)/);
  });
});
