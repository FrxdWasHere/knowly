import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";

// Exhaustive click-through (v6 remainder): clicking "Copy prompt" in
// exams.forge threw an unhandled PAGEERROR when the Clipboard API
// rejected (permission denied / unfocused document / insecure context),
// and fire-and-forget call sites toasted "copied" anyway. copyText must
// never reject: it reports success/failure so callers toast honestly.
// (Vitest runs in node here, so document is a minimal fake.)
function fakeDocument(execResult: boolean | Error) {
  const appended: Array<{ removed: boolean }> = [];
  const execCommand = vi.fn(() => {
    if (execResult instanceof Error) throw execResult;
    return execResult;
  });
  vi.stubGlobal("document", {
    createElement: () => {
      const el = {
        value: "",
        style: {} as Record<string, string>,
        removed: false,
        setAttribute: vi.fn(),
        select: vi.fn(),
        remove() {
          el.removed = true;
        },
      };
      appended.push(el);
      return el;
    },
    body: { appendChild: vi.fn() },
    execCommand,
  });
  return { appended, execCommand };
}

describe("copyText", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns true when the Clipboard API succeeds", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyText("hello")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  it("falls back to execCommand when the Clipboard API rejects", async () => {
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async () => {
          throw new Error("Write permission denied.");
        },
      },
    });
    const { appended, execCommand } = fakeDocument(true);
    await expect(copyText("fallback")).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
    // The temporary textarea must not linger in the DOM.
    expect(appended).toHaveLength(1);
    expect(appended[0].removed).toBe(true);
  });

  it("returns false instead of rejecting when every path fails", async () => {
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async () => {
          throw new Error("Write permission denied.");
        },
      },
    });
    const { appended } = fakeDocument(false);
    await expect(copyText("nope")).resolves.toBe(false);
    expect(appended[0].removed).toBe(true);
  });

  it("returns false when there is no clipboard and the fallback throws", async () => {
    vi.stubGlobal("navigator", {});
    fakeDocument(new Error("unsupported"));
    await expect(copyText("nope")).resolves.toBe(false);
  });
});
