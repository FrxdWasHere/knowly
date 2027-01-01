import { readFileSync } from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };
import { classifyPrecacheAssets } from "./src/pwa/precache-classify";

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
  process.env["KNOWLY_TAURI_SPA"] === "1" || process.env["TAURI_ENV_PLATFORM"] !== undefined;

// Win7 legacy build (KNOWLY_LEGACY_WIN7=1): the frontend must run on
// WebView2 109 (Chromium 109, the last runtime for Windows 7). Two changes,
// both gated on this flag — the default build is untouched:
//  - build.target "chrome109" so esbuild never emits syntax newer than
//    Chromium 109 (the JS APIs the app uses — structuredClone, Object.hasOwn,
//    String.replaceAll — are all native in 109 already).
//  - the built CSS is re-processed with Lightning CSS targeting Chrome 109
//    (see legacyWin7CssPlugin below). Tailwind v4's Vite plugin ignores
//    browserslist and pins its output to Chrome 111+ (oklch() / color-mix()),
//    so this has to be a post-process on the emitted CSS, not a config flag.
//    Lightning CSS converts literal oklch()/lab()/color-mix() values to hex
//    + lab() fallbacks. A second pass (resolveLegacyColorMix below) then
//    resolves color-mix() whose components are var() references — Tailwind
//    opacity modifiers and the app's own theme mixes — by inlining the
//    theme variables' hex values. What neither pass can fix: variables set
//    at runtime via inline styles (the document/exam print themes),
//    currentcolor mixes, and the 70 runtime-generated color-mix() strings
//    and 29 inline oklch() uses in .ts/.tsx — those remain open work for the
//    legacy build (see src-tauri/win7-legacy-README.md). lightningcss is
//    loaded lazily and only in legacy mode; it ships with Tailwind v4, so
//    a plain `npm install` provides it. If it cannot be loaded the build
//    fails loudly rather than shipping untranspiled CSS.
const legacyWin7Build = process.env["KNOWLY_LEGACY_WIN7"] === "1";

// --- Legacy Win7 color-mix resolver ---
//
// Lightning CSS (above) converts literal oklch()/lab()/color-mix() values,
// but it cannot evaluate color-mix() whose components are var() references
// — and Tailwind v4's opacity modifiers are exactly that pattern
// (color-mix(in oklab, var(--color-*) N%, transparent)), as is the app's
// own document/exam theme code. This pass resolves the ones whose
// variables are defined as literal colors in the same stylesheet, so
// Chromium 109 gets plain rgb()/hex values instead of a declaration it
// drops entirely. It runs on the Lightning CSS output, so theme variables
// are already hex by then.
//
// What it cannot resolve (left untouched, counted in the build log):
//   - variables set at runtime via inline styles (the document/exam print
//     themes: --exam-accent, --document-accent, … — they have no
//     stylesheet definition at all);
//   - currentcolor mixes (3 in the current build);
//   - mixes whose first component carries no percentage.
// Dark-mode note: a resolved mix freezes the variable's *first*
// (light-theme) value. That only matters on browsers new enough to apply
// the @supports block — Chromium 109 skips those blocks entirely and uses
// the fallback rules, which read the variables live, so dark mode still
// works correctly on the legacy target. Accepted for the legacy build;
// the alternative is no color at all in either mode.

type LegacyRgb = [number, number, number];

function parseLegacyHexColor(value: string): LegacyRgb | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (!m) return null;
  const hex = m[1];
  if (hex.length === 3) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

function hexLegacyColor([r, g, b]: LegacyRgb): string {
  const to = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

// First literal hex definition wins per variable; single-hop var() chains
// (e.g. --sidebar-foreground: var(--foreground)) are followed.
function collectLegacyThemeColors(css: string): Map<string, LegacyRgb> {
  const raw = new Map<string, string>();
  const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    if (!raw.has(m[1])) raw.set(m[1], m[2].trim());
  }
  const resolved = new Map<string, LegacyRgb>();
  for (const [name, value] of raw) {
    const hex = parseLegacyHexColor(value);
    if (hex) resolved.set(name, hex);
  }
  for (let pass = 0; pass < 5; pass++) {
    let added = false;
    for (const [name, value] of raw) {
      if (resolved.has(name)) continue;
      const ref = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value);
      if (ref && resolved.has(ref[1])) {
        resolved.set(name, resolved.get(ref[1])!);
        added = true;
      }
    }
    if (!added) break;
  }
  return resolved;
}

// sRGB <-> Oklab (Björn Ottosson), for mixing in oklab space.
function srgbToLegacyLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function legacyLinearToSrgb(v: number): number {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, c * 255));
}
function rgbToOklab([r, g, b]: LegacyRgb): [number, number, number] {
  const lr = srgbToLegacyLinear(r);
  const lg = srgbToLegacyLinear(g);
  const lb = srgbToLegacyLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToRgb([L, a, b]: [number, number, number]): LegacyRgb {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l ** 3;
  const m3 = m ** 3;
  const s3 = s ** 3;
  return [
    legacyLinearToSrgb(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    legacyLinearToSrgb(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    legacyLinearToSrgb(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  ];
}

type LegacyMixSide =
  { kind: "rgb"; rgb: LegacyRgb } | { kind: "transparent" } | { kind: "unresolved" };

function resolveLegacyMixSide(token: string, theme: Map<string, LegacyRgb>): LegacyMixSide {
  const t = token.trim();
  if (t === "transparent") return { kind: "transparent" };
  const hex = parseLegacyHexColor(t);
  if (hex) return { kind: "rgb", rgb: hex };
  const ref = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(t);
  if (ref) {
    const rgb = theme.get(ref[1]);
    if (rgb) return { kind: "rgb", rgb };
  }
  return { kind: "unresolved" };
}

function tryResolveLegacyColorMix(call: string, theme: Map<string, LegacyRgb>): string | null {
  const m = /^color-mix\(in\s+(oklab|srgb)\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+?)\)$/.exec(call);
  if (!m) return null;
  const [, space, first, pct1, second] = m;
  const p1 = Number(pct1) / 100;
  const s1 = resolveLegacyMixSide(first, theme);
  const s2 = resolveLegacyMixSide(second, theme);
  if (s1.kind === "unresolved" || s2.kind === "unresolved") return null;
  // One side transparent: the result is the other side at its percentage
  // as alpha. Exact in srgb; in oklab it is the established legacy
  // approximation (hue preserved, lightness shifts slightly).
  if (s1.kind === "transparent" && s2.kind === "rgb") {
    return `rgb(${s2.rgb[0]} ${s2.rgb[1]} ${s2.rgb[2]} / ${Math.round((1 - p1) * 100)}%)`;
  }
  if (s2.kind === "transparent" && s1.kind === "rgb") {
    return `rgb(${s1.rgb[0]} ${s1.rgb[1]} ${s1.rgb[2]} / ${Math.round(p1 * 100)}%)`;
  }
  if (s1.kind === "rgb" && s2.kind === "rgb") {
    if (space === "srgb") {
      return hexLegacyColor([
        s1.rgb[0] * p1 + s2.rgb[0] * (1 - p1),
        s1.rgb[1] * p1 + s2.rgb[1] * (1 - p1),
        s1.rgb[2] * p1 + s2.rgb[2] * (1 - p1),
      ]);
    }
    const a = rgbToOklab(s1.rgb);
    const b = rgbToOklab(s2.rgb);
    return hexLegacyColor(
      oklabToRgb([
        a[0] * p1 + b[0] * (1 - p1),
        a[1] * p1 + b[1] * (1 - p1),
        a[2] * p1 + b[2] * (1 - p1),
      ]),
    );
  }
  return null;
}

// Replaces statically resolvable color-mix() calls with plain rgb()/hex
// values. @supports feature queries (color-mix(in lab, red, red)) are
// passed through uncounted — Chromium 109 evaluates them false and skips
// the block, so they are harmless.
function resolveLegacyColorMix(css: string): {
  css: string;
  resolved: number;
  left: number;
} {
  const theme = collectLegacyThemeColors(css);
  let resolved = 0;
  let left = 0;
  let out = "";
  let i = 0;
  while (true) {
    const j = css.indexOf("color-mix(", i);
    if (j < 0) {
      out += css.slice(i);
      break;
    }
    let depth = 1;
    let k = j + "color-mix(".length;
    while (k < css.length && depth > 0) {
      if (css[k] === "(") depth++;
      else if (css[k] === ")") depth--;
      k++;
    }
    const call = css.slice(j, k);
    out += css.slice(i, j);
    if (/^color-mix\(in lab, ?red, ?red\)$/.test(call)) {
      out += call;
    } else {
      const replacement = tryResolveLegacyColorMix(call, theme);
      if (replacement !== null) {
        out += replacement;
        resolved++;
      } else {
        out += call;
        left++;
      }
    }
    i = k;
  }
  return { css: out, resolved, left };
}

function legacyWin7CssPlugin(): Plugin {
  return {
    name: "knowly-legacy-win7-css",
    apply: "build",
    async generateBundle(_options, bundle) {
      if (this.environment.config.build.ssr) return;

      let transform: typeof import("lightningcss").transform;
      try {
        ({ transform } = await import("lightningcss"));
      } catch {
        throw new Error(
          "[knowly-legacy-win7] lightningcss is required for the Win7 legacy build but could not be loaded. " +
            "Run `npm install` (it ships with Tailwind v4) or `npm install -D lightningcss@1.33.0`.",
        );
      }

      // Lightning CSS encodes a browser version as major<<16 | minor<<8 | patch.
      const targets = { chrome: 109 << 16 };
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (!fileName.endsWith(".css") || chunk.type !== "asset") continue;
        const source =
          typeof chunk.source === "string"
            ? chunk.source
            : Buffer.from(chunk.source).toString("utf8");
        const out = transform({
          filename: fileName,
          code: Buffer.from(source, "utf8"),
          minify: true,
          targets,
        });
        const cssText = Buffer.from(out.code).toString("utf8");
        const { css: resolvedCss, resolved, left } = resolveLegacyColorMix(cssText);
        if (resolved > 0 || left > 0) {
          console.log(
            `[knowly-legacy-win7] ${fileName}: resolved ${resolved} color-mix() calls, ` +
              `${left} left (runtime vars / currentcolor — see src-tauri/win7-legacy-README.md)`,
          );
        }
        chunk.source = resolvedCss;
      }
    },
  };
}

import { resolveThemeColorMix } from "./src/lib/chromium109-color-mix.ts";

// --- Chromium 109 CSS for the MAIN build ---
//
// Fred runs the main installer on Windows 8.1, whose WebView2 is frozen at
// Chromium 109, but the theme is Tailwind v4 (oklch() / color-mix(),
// Chrome 111+), so the main build currently renders with no colour at all
// on 8.1. This plugin fixes the main build (every non-legacy build) in two
// passes, in this order:
//
//  1. resolveThemeColorMix (src/lib/chromium109-color-mix.ts): every
//     color-mix() over theme variables is resolved once per theme scope
//     (:root / .dark / .colorblind / .dark.colorblind / .contrast-high,
//     honouring the colourblind-inherits-from-dark rule) and hoisted into
//     a --mix-*-N variable, so Chromium 109 gets plain var() + rgb()/hex.
//     This MUST run before Lightning CSS: Lightning resolves var-based
//     color-mix() statically using the FIRST (:root) definition, which
//     would bake light-theme values into dark mode.
//  2. Lightning CSS targeting Chrome 109 (same options as the legacy
//     build): literal oklch()/lab() values become a hex fallback plus a
//     lab() value for modern browsers — same colour, different notation,
//     so modern rendering is unchanged.
//
// Unresolvable mixes (runtime --exam-*/--document-* variables, currentcolor,
// unsupported forms) are left untouched and counted in the build log:
// modern browsers render them, Chromium 109 drops just that declaration.
// The legacy KNOWLY_LEGACY_WIN7=1 build keeps its own plugin below,
// completely untouched.
function chromium109CssPlugin(): Plugin {
  return {
    name: "knowly-chromium109-css",
    apply: "build",
    async generateBundle(_options, bundle) {
      if (this.environment.config.build.ssr) return;

      let transform: typeof import("lightningcss").transform;
      try {
        ({ transform } = await import("lightningcss"));
      } catch {
        throw new Error(
          "[knowly-chromium109] lightningcss is required for the Chromium 109 main build but could not be loaded. " +
            "Run `npm install` (it ships with Tailwind v4) or `npm install -D lightningcss@1.33.0`.",
        );
      }

      // Lightning CSS encodes a browser version as major<<16 | minor<<8 | patch.
      const targets = { chrome: 109 << 16 };
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (!fileName.endsWith(".css") || chunk.type !== "asset") continue;
        const source =
          typeof chunk.source === "string"
            ? chunk.source
            : Buffer.from(chunk.source).toString("utf8");
        // Hoisted variable prefix from the asset name, hash stripped:
        // assets/styles-CS18iX8W.css -> mix-styles.
        const base = fileName
          .split("/")
          .pop()!
          .replace(/\.css$/, "");
        const stem = base.replace(/-[A-Za-z0-9]{8}$/, "");
        const {
          css: resolvedCss,
          resolved,
          left,
          hoistedVars,
          featureQueries,
        } = resolveThemeColorMix(source, { varPrefix: `mix-${stem}` });
        const out = transform({
          filename: fileName,
          code: Buffer.from(resolvedCss, "utf8"),
          minify: true,
          targets,
        });
        chunk.source = Buffer.from(out.code).toString("utf8");
        console.log(
          `[knowly-chromium109] ${fileName}: resolved ${resolved} color-mix() calls ` +
            `into ${hoistedVars} hoisted variables, ${left} left ` +
            `(runtime vars / currentcolor), ${featureQueries} @supports conditions kept`,
        );
      }

      // pdf.js worker: pdfjs-dist 6.4.299 calls Promise.withResolvers()
      // (Chrome 119+) 14 times in pdf.worker.min.mjs, and the worker loads
      // as a separate `?url` asset that the build target does not transpile
      // and that a main-thread polyfill cannot reach (a worker has its own
      // global scope). The legacy `pdfjs-dist/legacy` worker calls it too,
      // so there is no worker file to switch to — rewrite the calls in the
      // emitted asset to a local helper with the same shape instead. The
      // main-thread bundle is covered at runtime by
      // ensurePromiseWithResolvers() (src/lib/pdfjs-polyfills.ts), called
      // before the dynamic pdfjs-dist import in both PDF call sites.
      // A count of 0 is not an error: a future pdf.js may drop the API.
      let workerPatched = false;
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (!/pdf\.worker\.min[^/]*\.mjs$/.test(fileName) || chunk.type !== "asset") {
          continue;
        }
        const source =
          typeof chunk.source === "string"
            ? chunk.source
            : Buffer.from(chunk.source).toString("utf8");
        const calls = source.split("Promise.withResolvers()").length - 1;
        if (calls > 0) {
          const helper =
            "function __knowlyWithResolvers(){let r,j;const p=new Promise((a,b)=>{r=a;j=b});return{promise:p,resolve:r,reject:j}}\n";
          chunk.source =
            helper + source.split("Promise.withResolvers()").join("__knowlyWithResolvers()");
          console.log(
            `[knowly-chromium109] ${fileName}: rewrote ${calls} Promise.withResolvers() calls for Chromium 109`,
          );
        } else {
          console.log(
            `[knowly-chromium109] ${fileName}: no Promise.withResolvers() calls to rewrite`,
          );
        }
        workerPatched = true;
      }
      if (!workerPatched) {
        console.log(
          "[knowly-chromium109] no pdf.worker.min.mjs asset in the bundle — worker patch skipped",
        );
      }
    },
  };
}

function offlineAssetsPlugin(): Plugin {
  return {
    name: "knowly-offline-assets",
    apply: "build",
    generateBundle(_options, bundle) {
      if (this.environment.config.build.ssr) return;

      // Shell + critical only at install (Wave D): entry closure, CSS
      // and UI fonts. Every other chunk is listed under `runtime`:
      // cache-first on first use, plus an idle-time fill, instead of
      // ~2.9 MB gzip of JS/CSS/fonts blocking service-worker install.
      // The demo profile/social JSON (~2.79 MB gzip) is listed under
      // `demo`: runtime-cached on first demo entry only — never
      // install-precached or idle-filled for non-demo users. Tradeoff:
      // offline demo works after one online demo entry, not before.
      const { assets, runtime, demo } = classifyPrecacheAssets(bundle);
      if (assets.length === 0) return;

      this.emitFile({
        type: "asset",
        fileName: "knowly-precache.json",
        source: `${JSON.stringify({ version: packageJson.version, assets, runtime, demo }, null, 2)}\n`,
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
    plugins: [
      offlineAssetsPlugin(),
      ...(legacyWin7Build ? [legacyWin7CssPlugin()] : [chromium109CssPlugin()]),
    ],
    // Chrome 109 for every build: the main installer runs on Windows 8.1
    // (WebView2 frozen at 109) and the legacy Win7 build targets it too,
    // so esbuild never emits syntax newer than 109 anywhere. (The legacy
    // flag used to be the only path that set this.) Safari 15 joins the
    // set for the macOS build: Monterey WKWebView is Safari 15/16, and
    // chrome109 alone permits syntax Safari 15 cannot parse (e.g. class
    // static blocks). The intersection keeps the Chrome 109 ceiling.
    // Runtime APIs are not covered by any target — see
    // src/lib/legacy-polyfills.ts.
    build: { target: ["chrome109", "safari15"] },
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
