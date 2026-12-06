/**
 * Desktop CI draft guards (#111).
 *
 * The drafts live in ~/workspace/knowly-ci-draft (outside the repo —
 * they are installed by copying them into .github/workflows), so these
 * tests skip when the drafts are not present next to the checkout.
 * They pin the 5.2 static-build corrections: no Node-sidecar downloads,
 * no standalone SSR `npm run build`, no :3000 smoke tests, and a macOS
 * job in the desktop-only draft.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DRAFT_DIR = new URL("../../knowly-ci-draft/", import.meta.url);
const CI_BUILD = new URL("../../knowly-ci-draft/ci-build.yml", import.meta.url);
const CI_ALL = new URL("../../knowly-ci-draft/ci-build-all-platforms.yml", import.meta.url);

const draftsPresent = existsSync(DRAFT_DIR) && existsSync(CI_BUILD) && existsSync(CI_ALL);

describe.skipIf(!draftsPresent)("desktop CI drafts (#111)", () => {
  const read = (url: URL) => readFileSync(url, "utf8");

  it("has no Node-sidecar download steps", () => {
    for (const url of [CI_BUILD, CI_ALL]) {
      const text = read(url);
      expect(text).not.toContain("Download + verify Node sidecar");
      expect(text).not.toContain("NODE_SIDECAR_VERSION");
      expect(text).not.toContain("knowly-node-");
    }
  });

  it("has no :3000 smoke-test step (only comments explaining the removal)", () => {
    for (const url of [CI_BUILD, CI_ALL]) {
      const text = read(url);
      // A live step would curl or Invoke-WebRequest the port; comments
      // explaining why the old check was removed are expected.
      expect(text).not.toMatch(/curl -fsS http:\/\/127\.0\.0\.1:3000/);
      expect(text).not.toMatch(/Invoke-WebRequest -Uri 'http:\/\/127\.0\.0\.1:3000/);
      expect(text).not.toContain("pkill -f knowly-node");
    }
  });

  it("has no standalone `npm run build` step — the Tauri build owns the build", () => {
    for (const url of [CI_BUILD, CI_ALL]) {
      const lines = read(url).split("\n");
      // The Android job is the one exception: it builds with
      // KNOWLY_TAURI_SPA=1, which is the SPA build, not the SSR one.
      const bareBuilds = lines.filter((line, index) => {
        if (line.trim() !== "run: npm run build") return false;
        const context = lines.slice(Math.max(0, index - 6), index).join("\n");
        return !context.includes("KNOWLY_TAURI_SPA");
      });
      expect(bareBuilds).toHaveLength(0);
    }
  });

  it("builds macOS (universal .dmg) in both drafts", () => {
    for (const url of [CI_BUILD, CI_ALL]) {
      const text = read(url);
      expect(text).toContain("macos-latest");
      expect(text).toContain("universal-apple-darwin");
    }
  });

  it("smoke-tests by launching and checking the app stays alive", () => {
    for (const url of [CI_BUILD, CI_ALL]) {
      const text = read(url);
      expect(text).toContain("stayed alive");
    }
  });
});
