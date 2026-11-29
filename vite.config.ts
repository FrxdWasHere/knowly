import { readFileSync } from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };

const nitroPreset = process.env["VERCEL"] ? "vercel" : "node-server";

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
  },

  nitro: {
    preset: nitroPreset,
  },
});
