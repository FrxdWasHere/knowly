/**
 * ConfirmDialog busy state (production-readiness audit): an async
 * confirm must disable both actions, announce busy, refuse dismissal,
 * and guard against double-fire. Radix portals render nothing under
 * renderToStaticMarkup, so these guards read the component source —
 * the same pattern as the print-persistence tests.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/confirm-dialog.tsx", "utf8");

describe("ConfirmDialog busy state", () => {
  it("accepts async onConfirm and an external busy prop", () => {
    expect(src).toContain("onConfirm: () => void | Promise<void>");
    expect(src).toContain("busy?: boolean");
  });

  it("disables both actions and sets aria-busy while pending", () => {
    expect(src).toContain("<AlertDialogCancel disabled={busy}>");
    expect(src).toContain("disabled={busy}");
    expect(src).toContain("aria-busy={busy || undefined}");
    expect(src).toContain("Working…");
  });

  it("guards double-fire and mid-flight dismissal", () => {
    expect(src).toContain("inFlightRef");
    expect(src).toContain("if (busy && !next) return;");
    expect(src).toContain("event.preventDefault()");
  });

  it("async callers return their promise so busy can engage", () => {
    for (const [path, needle] of [
      ["src/routes/_authenticated/chat.tsx", "onConfirm={() => handleDeleteGroup()}"],
      ["src/routes/_authenticated/friends.tsx", "onConfirm={() => confirmBlock()}"],
      ["src/components/share/share-button.tsx", "onConfirm={() => removeLink()}"],
    ] as const) {
      expect(readFileSync(path, "utf8"), path).toContain(needle);
    }
  });
});
