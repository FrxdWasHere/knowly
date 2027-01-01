/**
 * Precache classification tests (Wave D perf): install precaches the
 * shell only; route/print/worker chunks are runtime-cached; the demo
 * JSON (~2.79 MB gzip) is runtime-cached on first demo entry only —
 * never install-precached or idle-filled for non-demo users. Offline
 * demo therefore works after one online demo entry, not before.
 */
import { describe, expect, it } from "vitest";
import { classifyPrecacheAssets, type BundleEntryLike } from "./precache-classify";

function chunk(fileName: string, extra: Partial<BundleEntryLike> = {}): [string, BundleEntryLike] {
  return [fileName, { type: "chunk", fileName, imports: [], ...extra }];
}
function asset(fileName: string): [string, BundleEntryLike] {
  return [fileName, { type: "asset", fileName }];
}

const bundle = Object.fromEntries([
  chunk("assets/entry.js", { isEntry: true, imports: ["assets/vendor.js", "assets/store.js"] }),
  chunk("assets/vendor.js", { imports: ["assets/react.js"] }),
  chunk("assets/store.js"),
  chunk("assets/react.js"),
  chunk("assets/route-tags.js", { imports: ["assets/vendor.js"] }),
  chunk("assets/print-studio.js"),
  chunk("assets/pdf.worker.min.mjs"),
  asset("assets/app.css"),
  asset("assets/font.woff2"),
  asset("assets/font.woff"),
  asset("assets/KaTeX_Main-Regular.woff2"),
  asset("assets/og-image.png"),
  asset("assets/entry.js.map"),
  asset("knowly-icon.png"),
]);

describe("classifyPrecacheAssets", () => {
  it("precaches entry closure, css and fonts only — demo JSON is runtime-on-entry", () => {
    const { assets, runtime, demo } = classifyPrecacheAssets(bundle);
    expect(assets).toEqual([
      "/assets/app.css",
      "/assets/entry.js",
      "/assets/font.woff2",
      "/assets/react.js",
      "/assets/store.js",
      "/assets/vendor.js",
    ]);
    expect(demo).toEqual(["/sample-profile.json", "/sample-social.json"]);
    expect(runtime).not.toContain("/sample-profile.json");
    expect(runtime).toEqual([
      "/assets/KaTeX_Main-Regular.woff2",
      "/assets/font.woff",
      "/assets/og-image.png",
      "/assets/pdf.worker.min.mjs",
      "/assets/print-studio.js",
      "/assets/route-tags.js",
    ]);
  });

  it("falls back to precache-everything when no entry chunk is identifiable", () => {
    const noEntry = Object.fromEntries([chunk("assets/a.js"), chunk("assets/b.js")]);
    const { assets, runtime, demo } = classifyPrecacheAssets(noEntry);
    expect(assets).toContain("/assets/a.js");
    expect(assets).toContain("/assets/b.js");
    expect(assets).not.toContain("/sample-profile.json");
    expect(demo).toContain("/sample-profile.json");
    expect(runtime).toEqual([]);
  });
});
