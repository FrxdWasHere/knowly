/**
 * Precache classification (Wave D perf): the service worker used to
 * precache every emitted chunk at install (~2.35 MB gzip), so a first
 * visit paid for print studios, the PDF worker, KaTeX and every route
 * before offline support even finished installing. Now install only
 * precaches the shell — entry chunks plus their static-import closure,
 * stylesheets and fonts. Everything else is runtime-cached cache-first
 * on first use (sw.js fetch handler) and filled opportunistically at
 * idle time (sw.js message handler), so offline completeness is
 * preserved without blocking install on it.
 *
 * The demo profile/social JSON is deliberately NOT install-precached
 * and NOT idle-filled: sample-profile.json alone is ~11 MB raw /
 * 2.79 MB gzip, and every visitor (including signed-in users who will
 * never open the demo) used to pay that download plus the Cache
 * Storage quota. It is runtime-cached cache-first on first demo
 * entry instead. Tradeoff, accepted explicitly: the demo loads
 * offline only after one online demo entry has cached it; a
 * never-entered demo needs network for its first entry.
 *
 * Pure and dependency-free so vite.config.ts can import it at build
 * time and vitest can cover it without a bundle.
 */

export type BundleEntryLike = {
  type: "chunk" | "asset";
  fileName: string;
  isEntry?: boolean;
  imports?: string[];
};

/**
 * Demo data runtime-cached on first demo entry — never install-
 * precached, never idle-filled (see the tradeoff note above).
 */
export const DEMO_RUNTIME_ASSETS = ["/sample-profile.json", "/sample-social.json"] as const;

/**
 * Shell assets beyond the entry closure: stylesheets and the UI fonts
 * in woff2 only (Chromium 109 supports it; the woff/ttf fallbacks and
 * the KaTeX math fonts — 1.2 MB gzip of the old precache between
 * them — runtime-cache with the features that use them).
 */
function isShellAsset(fileName: string): boolean {
  if (fileName.endsWith(".css")) return true;
  if (!fileName.endsWith(".woff2")) return false;
  return !fileName.split("/").pop()?.startsWith("KaTeX_");
}

export function classifyPrecacheAssets(bundle: Record<string, BundleEntryLike>): {
  /** Precached at service-worker install: shell + critical only. */
  assets: string[];
  /** Runtime-cached on first use / idle fill, never at install. */
  runtime: string[];
  /** Demo JSON: runtime-cached on demo entry only, never idle-filled. */
  demo: string[];
} {
  const emitted = Object.values(bundle).filter(
    (entry) => entry.fileName.startsWith("assets/") && !entry.fileName.endsWith(".map"),
  );

  const shell = new Set<string>();
  const queue = emitted
    .filter((entry) => entry.type === "chunk" && entry.isEntry)
    .map((entry) => entry.fileName);
  // No entry chunk identified (bundler shape changed): fall back to
  // precaching everything rather than silently breaking offline.
  if (queue.length === 0) {
    return {
      assets: emitted.map((entry) => `/${entry.fileName}`).sort(),
      runtime: [],
      demo: [...DEMO_RUNTIME_ASSETS],
    };
  }

  while (queue.length > 0) {
    const fileName = queue.pop() as string;
    if (shell.has(fileName)) continue;
    shell.add(fileName);
    const entry = bundle[fileName];
    if (entry?.type === "chunk") {
      for (const imported of entry.imports ?? []) {
        if (!shell.has(imported)) queue.push(imported);
      }
    }
  }

  const assets: string[] = [];
  const runtime: string[] = [];
  for (const entry of emitted) {
    if (shell.has(entry.fileName) || (entry.type === "asset" && isShellAsset(entry.fileName)))
      assets.push(`/${entry.fileName}`);
    else runtime.push(`/${entry.fileName}`);
  }
  return { assets: assets.sort(), runtime: runtime.sort(), demo: [...DEMO_RUNTIME_ASSETS] };
}
