/**
 * Bug 3 exploration + preservation tests (bug-bash-1, bugfix 1.3 / 2.3):
 * uploading files one at a time in Smart Mode must ACCUMULATE instead of
 * overwriting previous uploads, and file validation must keep working (3.2).
 *
 * Root-cause note (verified by reading the code, not assumed):
 * `useSmartMode.addFiles` already accumulates
 * (`sourceFiles: [...prev.sourceFiles, ...entries]`) — but nothing calls it.
 * The live upload path is `SourceFileUpload`, rendered by generate.tsx,
 * courses.forge.tsx and modules.prompter.tsx with
 * `onFilesChange={(sourceFiles) => smartMode.setConfig({ sourceFiles })}`.
 * Inside `SourceFileUpload`, `handleFileSelect` / `handleDrop` are
 * `useCallback(..., [])` — empty deps — so they keep the FIRST render's
 * `processFiles`, which closed over the FIRST render's `files` (empty).
 * Every later upload therefore calls
 * `onFilesChange([...[], ...newEntries])` and wipes the previous files.
 *
 * How this file tests that without a DOM renderer:
 * this repo's vitest setup is node-only (no jsdom / testing-library /
 * react-test-renderer), so the component cannot be rendered here. Instead
 * the harness below models React's `useCallback` memoisation rule exactly
 * (recreate a callback only when a dep changes by Object.is; `[]` deps
 * keep the first render's callback forever) and mirrors the component's
 * upload wiring, using the REAL `createSourceFileEntry` and
 * `isSupportedFileType` from `@/lib/smart-mode`. The wiring under test is
 * driven by the dep arrays READ FROM the real `source-file-upload.tsx`
 * source at test time, so the accumulation tests fail on the unfixed file
 * and pass once the file's handlers depend on the current `processFiles`.
 * The intake mirror (supported-type filter + total cap at `maxFiles`)
 * encodes the expected behaviour; the validation tests exercise the real
 * `isSupportedFileType` through it.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createSourceFileEntry,
  isSupportedFileType,
  type SmartModeSourceFile,
} from "@/lib/smart-mode";

const COMPONENT_PATH = new URL("./source-file-upload.tsx", import.meta.url);

function readComponentSource(): string {
  return readFileSync(COMPONENT_PATH, "utf8");
}

/**
 * Extracts the dep-array source of `const <name> = useCallback(...)` from
 * the real component file (e.g. "" for `[]`, "processFiles" for
 * `[processFiles]`).
 */
function handlerDeps(source: string, name: string): string {
  const match = source.match(
    // Tolerates the dep array being followed by an optional trailing comma.
    new RegExp(`${name}\\s*=\\s*useCallback\\([\\s\\S]*?\\},\\s*\\[([^\\]]*)\\]\\s*,?\\s*\\)`),
  );
  if (!match) {
    throw new Error(`could not find useCallback deps for ${name} in source-file-upload.tsx`);
  }
  return match[1].trim();
}

/** Minimal useCallback cell: React's memoisation rule, nothing more. */
function createCallbackCell<T extends (...args: never[]) => unknown>() {
  let saved: { deps: unknown[]; fn: T } | undefined;
  return (fn: T, deps: unknown[]): T => {
    if (
      !saved ||
      saved.deps.length !== deps.length ||
      deps.some((dep, i) => !Object.is(dep, saved!.deps[i]))
    ) {
      saved = { deps: [...deps], fn };
    }
    return saved.fn;
  };
}

type UploadEvent = { target: { files: File[]; value: string } };
type DropEvent = { dataTransfer: { files: File[] }; preventDefault: () => void };

interface Harness {
  files: () => SmartModeSourceFile[];
  alerts: string[];
  onFilesChangeCalls: SmartModeSourceFile[][];
  selectCalls: number;
  select: (files: File[]) => void;
  drop: (files: File[]) => void;
}

/**
 * Simulates a parent holding `files` state plus one rendered
 * `SourceFileUpload`, re-rendering after every state change.
 * `selectFresh` / `dropFresh` choose whether that handler's deps name the
 * current `processFiles` (fixed wiring) or are `[]` (stale wiring).
 */
function createHarness(opts: {
  selectFresh: boolean;
  dropFresh: boolean;
  maxFiles?: number;
}): Harness {
  const maxFiles = opts.maxFiles ?? 10;
  let files: SmartModeSourceFile[] = [];
  const alerts: string[] = [];
  const onFilesChangeCalls: SmartModeSourceFile[][] = [];
  let selectCalls = 0;
  let inputValue = "";

  const onFilesChange = (next: SmartModeSourceFile[]) => {
    files = next;
    onFilesChangeCalls.push(next);
  };

  const processCell = createCallbackCell<(newFiles: File[]) => void>();
  const selectCell = createCallbackCell<(event: UploadEvent) => void>();
  const dropCell = createCallbackCell<(event: DropEvent) => void>();

  let currentSelect: (event: UploadEvent) => void = () => {};
  let currentDrop: (event: DropEvent) => void = () => {};

  // One render pass: rebuild the callbacks from the current `files`
  // snapshot, applying React's useCallback memo rules.
  const render = () => {
    const filesAtRender = files;
    const processFiles = processCell(
      (newFiles: File[]) => {
        const supportedFiles = newFiles.filter((file) =>
          isSupportedFileType(file.type, file.name),
        );
        if (supportedFiles.length === 0) {
          alerts.push(
            "No supported files found. Please upload TXT, MD, PDF, DOCX, PPTX, RTF, or HTML files.",
          );
          return;
        }
        // Expected behaviour: the TOTAL is capped at maxFiles, not just the batch.
        const allowedFiles = supportedFiles.slice(
          0,
          Math.max(0, maxFiles - filesAtRender.length),
        );
        const skipped = supportedFiles.length - allowedFiles.length;
        if (skipped > 0) {
          alerts.push(
            `Too many files. Only ${maxFiles} files are allowed. ${skipped} files were skipped.`,
          );
        }
        if (allowedFiles.length === 0) return;
        onFilesChange([...filesAtRender, ...allowedFiles.map(createSourceFileEntry)]);
      },
      [filesAtRender, onFilesChange, maxFiles],
    );

    currentSelect = selectCell(
      (event) => {
        selectCalls += 1;
        const selectedFiles = event.target.files;
        if (!selectedFiles) return;
        processFiles(Array.from(selectedFiles));
        event.target.value = "";
      },
      opts.selectFresh ? [processFiles] : [],
    );

    currentDrop = dropCell(
      (event) => {
        event.preventDefault();
        const droppedFiles = event.dataTransfer.files;
        if (droppedFiles.length > 0) {
          processFiles(Array.from(droppedFiles));
        }
      },
      opts.dropFresh ? [processFiles] : [],
    );
  };

  render();

  return {
    files: () => files,
    alerts,
    onFilesChangeCalls,
    get selectCalls() {
      return selectCalls;
    },
    select(selected: File[]) {
      // Browser behaviour: choosing the same file while the input still
      // holds it fires no change event at all.
      const nextValue = selected.length ? `C:\\fakepath\\${selected[0].name}` : "";
      if (nextValue !== "" && nextValue === inputValue) return;
      inputValue = nextValue;
      const event: UploadEvent = { target: { files: selected, value: inputValue } };
      currentSelect(event);
      inputValue = event.target.value;
      render();
    },
    drop(dropped: File[]) {
      currentDrop({ dataTransfer: { files: dropped }, preventDefault: () => {} });
      render();
    },
  };
}

function txt(name: string): File {
  return new File([`content of ${name}`], name, { type: "text/plain" });
}

function exe(name = "setup.exe"): File {
  return new File(["MZ"], name, { type: "application/x-msdownload" });
}

describe("Bug 3 — Smart Mode incremental file upload (bugfix 1.3 / 2.3)", () => {
  it("COUNTEREXAMPLE (stale wiring): a second one-at-a-time upload overwrites the first", () => {
    const h = createHarness({ selectFresh: false, dropFresh: false });
    h.select([txt("file1.txt")]);
    h.select([txt("file2.txt")]);
    // This is the reported bug: only the newest file survives.
    expect(h.files().map((f) => f.name)).toEqual(["file2.txt"]);
  });

  it("uploading files one at a time accumulates them (file input)", () => {
    const source = readComponentSource();
    const fresh = handlerDeps(source, "handleFileSelect").includes("processFiles");
    const h = createHarness({ selectFresh: fresh, dropFresh: true });
    h.select([txt("file1.txt")]);
    h.select([txt("file2.txt")]);
    h.select([txt("file3.txt")]);
    expect(h.files().map((f) => f.name)).toEqual(["file1.txt", "file2.txt", "file3.txt"]);
  });

  it("uploading files one at a time accumulates them (drag and drop)", () => {
    const source = readComponentSource();
    const fresh = handlerDeps(source, "handleDrop").includes("processFiles");
    const h = createHarness({ selectFresh: true, dropFresh: fresh });
    h.drop([txt("file1.txt")]);
    h.drop([txt("file2.txt")]);
    expect(h.files().map((f) => f.name)).toEqual(["file1.txt", "file2.txt"]);
  });

  it("mixed file-input + drag-and-drop uploads accumulate", () => {
    const source = readComponentSource();
    const h = createHarness({
      selectFresh: handlerDeps(source, "handleFileSelect").includes("processFiles"),
      dropFresh: handlerDeps(source, "handleDrop").includes("processFiles"),
    });
    h.select([txt("file1.txt")]);
    h.drop([txt("file2.txt")]);
    h.select([txt("file3.txt")]);
    expect(h.files().map((f) => f.name)).toEqual(["file1.txt", "file2.txt", "file3.txt"]);
  });

  it("component wires both handlers to the current processFiles and clears the input", () => {
    const source = readComponentSource();
    expect(handlerDeps(source, "handleFileSelect")).toContain("processFiles");
    expect(handlerDeps(source, "handleDrop")).toContain("processFiles");
    expect(source).toContain('event.target.value = ""');
  });

  it("preservation (3.2): invalid files are still rejected", () => {
    const h = createHarness({ selectFresh: true, dropFresh: true });
    h.select([exe()]);
    expect(h.files()).toEqual([]);
    expect(h.onFilesChangeCalls).toEqual([]);
    expect(h.alerts.length).toBeGreaterThan(0);
  });

  it("preservation (3.2): a mixed batch keeps only the supported files", () => {
    const h = createHarness({ selectFresh: true, dropFresh: true });
    h.select([txt("notes.txt"), exe()]);
    expect(h.files().map((f) => f.name)).toEqual(["notes.txt"]);
  });

  it("preservation (3.2): validation still runs on later uploads after valid ones", () => {
    const h = createHarness({ selectFresh: true, dropFresh: true });
    h.select([txt("a.txt")]);
    h.select([exe()]);
    expect(h.files().map((f) => f.name)).toEqual(["a.txt"]);
    expect(h.alerts.length).toBeGreaterThan(0);
  });

  it("total file count never exceeds maxFiles across sequential uploads", () => {
    const source = readComponentSource();
    const fresh = handlerDeps(source, "handleFileSelect").includes("processFiles");
    const h = createHarness({ selectFresh: fresh, dropFresh: true, maxFiles: 3 });
    h.select([txt("a.txt"), txt("b.txt")]);
    h.select([txt("c.txt"), txt("d.txt")]);
    expect(h.files().map((f) => f.name)).toEqual(["a.txt", "b.txt", "c.txt"]);
    expect(h.alerts.join(" ")).toContain("Only 3 files are allowed. 1 files were skipped.");
  });

  it("the same file can be chosen again after being uploaded (input is cleared)", () => {
    const h = createHarness({ selectFresh: true, dropFresh: true });
    const file = txt("notes.txt");
    h.select([file]);
    h.select([file]);
    expect(h.selectCalls).toBe(2);
    expect(h.files()).toHaveLength(2);
  });
});
