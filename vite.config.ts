import { readFileSync } from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };

const nitroPreset = process.env["VERCEL"] ? "vercel" : "node-server";

// 5.2 static-SPA: Tauri serves the frontend from its asset protocol, so
// there is no Node server in the app. Enable TanStack Start's SPA mode —
// prerendered shell at dist/client/index.html — ONLY for Tauri builds.
// The Vercel deployment must stay SSR, so this is off everywhere else.
// The flag is on when explicitly requested (KNOWLY_TAURI_SPA=1, e.g. a CI
// job which runs `npm run build` directly) or when the Tauri CLI runs the
// build itself: it sets TAURI_ENV_PLATFORM (android/ios/linux/macos/
// windows) when it invokes beforeBuildCommand, so `tauri build` and
// `tauri android build` both get the static build automatically, while a
// plain `npm run build` (Vercel, local dev) stays SSR. `tauri dev` runs
// `npm run dev`, not the build, so it is unaffected.
const tauriSpaBuild =
  process.env["KNOWLY_TAURI_SPA"] === "1" ||
  process.env["TAURI_ENV_PLATFORM"] !== undefined;

function offlineAssetsPlugin(): Plugin {
  return {
    name: "knowly-offline-assets",
    apply: "build",
    generateBundle(_options, bundle) {
      if (this.environment.config.build.ssr) return;

      const assets = Object.keys(bundle)
        .filter((fileName) => fileName.startsWith("assets/") && !fileName.endsWith(".map"))
        .map((fileName) => `/${fileName}`)
        .sort();
      if (assets.length === 0) return;

      this.emitFile({
        type: "asset",
        fileName: "knowly-precache.json",
        source: `${JSON.stringify({ version: packageJson.version, assets }, null, 2)}\n`,
      });
      this.emitFile({
        type: "asset",
        fileName: "knowly-icon.png",
        source: readFileSync(new URL("./src/assets/knowly-logo.png", import.meta.url)),
      });
    },
  };
}

export default defineConfig({
  vite: {
    plugins: [offlineAssetsPlugin()],
    define: {
      __KNOWLY_VERSION__: JSON.stringify(packageJson.version),
    },
  },
  tanstackStart: {
    server: {
      entry: "server",
    },
    // Gated: see tauriSpaBuild above. crawlLinks stays false — 76 routes,
    // most ssr:false, would prerender as empty shells.
    ...(tauriSpaBuild
      ? { spa: { prerender: { outputPath: "/index.html", crawlLinks: false } } }
      : {}),
  },

  // In a Tauri build there is no server to bundle: Nitro is off, so its
  // prerender preview shim (which assumes the Nitro entry's default export
  // has a `.fetch` — true for the Cloudflare/workers presets, but the
  // node-server preset exports `{}` and boots a listener instead) is
  // never installed, and the TanStack plugin's own server bundle serves
  // the prerender. The SSR (Vercel/local) build keeps Nitro as before.
  nitro: tauriSpaBuild ? false : { preset: nitroPreset },
});
