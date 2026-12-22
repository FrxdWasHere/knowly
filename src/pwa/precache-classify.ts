/**
 * Precache classification (Wave D perf): the service worker used to
 * precache every emitted chunk at install (~2.35 MB gzip), so a first
 * visit paid for print studios, the PDF worker, KaTeX and every route
 * before offline support even finished installing. Now install only
 * precaches the shell — entry chunks plus their static-import closure,
 * stylesheets and fonts — plus the demo profile/social JSON, because
 * the offline demo account must load with no network. Everything else
 * is runtime-cached cache-first on first use (sw.js fetch handler) and
 * filled opportunistically at idle time (sw.js message handler), so
 * offline completeness is preserved without blocking install on it.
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

/** Demo data precached alongside the shell: offline demo must work. */
export const DEMO_PRECACHE_ASSETS = ["/sample-profile.json", "/sample-social.json"] as const;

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
  /** Precached at service-worker install: shell + critical + demo. */
  assets: string[];
  /** Runtime-cached on first use / idle fill, never at install. */
  runtime: string[];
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
      assets: [...emitted.map((entry) => `/${entry.fileName}`), ...DEMO_PRECACHE_ASSETS].sort(),
      runtime: [],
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
  assets.push(...DEMO_PRECACHE_ASSETS);
  return { assets: assets.sort(), runtime: runtime.sort() };
}
