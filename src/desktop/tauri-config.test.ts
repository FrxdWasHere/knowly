/**
 * Desktop config guard (#118).
 *
 * Smart Mode's "drag a file in" drop zone can never fire while the
 * Tauri window has file drops switched off.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CONFIG = JSON.parse(
  readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
) as { app?: { windows?: Array<{ dragDropEnabled?: boolean }> } };

describe("tauri.conf.json (#118)", () => {
  it("enables file drag-and-drop on the desktop window", () => {
    expect(CONFIG.app?.windows?.[0]?.dragDropEnabled).toBe(true);
  });
});

describe("desktop zoom capability", () => {
  it("allows the webview setZoom call the zoom handler uses", () => {
    const capabilities = JSON.parse(
      readFileSync(new URL("../../src-tauri/capabilities/default.json", import.meta.url), "utf8"),
    ) as { permissions?: string[] };
    expect(capabilities.permissions).toContain("core:webview:allow-set-webview-zoom");
  });
});
