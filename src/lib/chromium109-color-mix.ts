// Theme-aware color-mix resolver for the Chromium 109 main build.
//
// Tailwind v4 emits `oklch()` / `color-mix()` (Chrome 111+). The main
// installer runs on Windows 8.1, whose WebView2 is frozen at Chromium 109,
// so the built CSS has to be re-processed: Lightning CSS (hex fallback +
// lab() for modern browsers) handles the literal colours, and this module
// resolves the `color-mix()` calls whose components are `var()` references
// to theme variables.
//
// Why per-scope resolution, and why this runs BEFORE Lightning CSS: a
// resolved mix must not freeze the light-theme value. `--foreground` is
// near-black ink in light mode and near-white cream in dark mode, so each
// call is resolved once per theme scope and hoisted into a variable:
//
//   :root { --mix-1: rgb(...light...); }
//   .dark { --mix-1: rgb(...dark...); }
//   .dark.colorblind { --mix-1: rgb(...dark+cb...); }
//   .card { background: var(--mix-1); }
//
// Theme switching keeps working because the scope change swaps which value
// applies, and Chromium 109 gets plain `var()` + `rgb()`/`#hex`, both of
// which it supports. The scope model is the set of classes toggled on
// `<html>` by `src/lib/theme-dom.ts`: `dark`, `colorblind`, `contrast-high`
// — 8 combinations. `.colorblind` redefines `--success`/`--destructive`
// (light) and `.dark.colorblind` redefines them again (dark); a variable
// the colorblind scopes do not touch falls back to its `.dark` value, which
// the layered combo maps model. `.contrast-high` redefines `--border`,
// `--input` and `--muted-foreground` (the last as a color-mix of its own,
// so scope values are resolved lazily per combo, not eagerly per scope).
//
// Ordering matters: Lightning CSS resolves var-based color-mix calls it can
// evaluate statically, using the FIRST (`:root`) definition — e.g. it bakes
// `.contrast-high`'s `--muted-foreground` mix to its light value, which is
// wrong in dark mode. Running this resolver first replaces every resolvable
// mix with `var(--mix-*)` before Lightning CSS ever sees it.
//
// What is left untouched (counted, see `ResolveThemeColorMixResult`):
//   - mixes over runtime variables (`--exam-*`, `--document-*`) — set via
//     inline styles, with no stylesheet definition at all;
//   - `currentcolor` mixes (element-dependent);
//   - mixes in a colour space other than oklab/srgb, or with a side this
//     module cannot parse;
//   - mixes under a local token scope (`.paper-skin`, `.cheat-sheet`,
//     `.light-sheet`, `.document-reading`, `.document-markdown`): those
//     subtrees pin their own light-paper / document tokens, so resolving
//     the mix against the app-level scopes and hoisting it into a global
//     `--mix-*` variable painted dark-app fills on light paper
//     (CodeRabbit, PR #78). Left as `color-mix()`, the mix resolves
//     against the pinned scope tokens in modern browsers, and Chromium
//     109 drops just that declaration, keeping the solid pinned-token
//     fallback each scoped override declares first.
//
// This module is pure and has no imports, so both `vite.config.ts` and
// vitest can use it. The legacy `KNOWLY_LEGACY_WIN7=1` build keeps its own
// first-definition-wins resolver in `vite.config.ts` untouched.

export interface ThemeCombo {
  dark: boolean;
  colorblind: boolean;
  contrastHigh: boolean;
}

/** The 8 combinations of the classes toggled on `<html>`. */
export const THEME_COMBOS: ThemeCombo[] = [
  { dark: false, colorblind: false, contrastHigh: false },
  { dark: true, colorblind: false, contrastHigh: false },
  { dark: false, colorblind: true, contrastHigh: false },
  { dark: true, colorblind: true, contrastHigh: false },
  { dark: false, colorblind: false, contrastHigh: true },
  { dark: true, colorblind: false, contrastHigh: true },
  { dark: false, colorblind: true, contrastHigh: true },
  { dark: true, colorblind: true, contrastHigh: true },
];

export function comboKey(combo: ThemeCombo): string {
  const parts: string[] = [];
  if (combo.dark) parts.push("dark");
  if (combo.colorblind) parts.push("colorblind");
  if (combo.contrastHigh) parts.push("contrast-high");
  return parts.length === 0 ? "light" : parts.join("+");
}

/** Selectors that define theme variables, in the order they layer. */
export const THEME_SCOPE_SELECTORS = [
  ":root",
  ".dark",
  ".colorblind",
  ".dark.colorblind",
  ".contrast-high",
] as const;

type ThemeScopeSelector = (typeof THEME_SCOPE_SELECTORS)[number];

/** One stylesheet rule that defines variables for a theme scope. */
export interface ScopeRule {
  selector: ThemeScopeSelector;
  /** Classes + pseudo-classes in the selector (specificity proxy). */
  specificity: number;
  /** Source order among scope rules. */
  index: number;
  /** Raw variable values, last definition in the rule wins. */
  vars: Map<string, string>;
}

export interface ThemeScopes {
  rules: ScopeRule[];
}

// --- Colour model ---------------------------------------------------------
//
// Colours are carried through parsing and mixing as Oklab triples plus
// alpha, with NO gamut clamping in between. Several theme colours sit
// outside the sRGB gamut (e.g. Tailwind's amber-500,
// oklch(0.769 0.188 70.08), and --success/--warning/--destructive in some
// scopes); clamping them early would distort every mix they feed, because
// a browser interpolates the out-of-gamut values and gamut-maps only the
// result. Gamut mapping happens exactly once, when a final value is
// formatted, using the CSS Color 4 gamut mapping algorithm
// (https://www.w3.org/TR/css-color-4/#gamut-mapping — the reference
// implementation is color.js `toGamutCSS`, JND 0.02, ε 0.0001).

export interface OklabColor {
  l: number;
  a: number;
  b: number;
  /** 0..1 */
  alpha: number;
}

/** Linear-light sRGB triple; channels may be outside [0, 1] when the colour is out of gamut. */
export type LinearSrgb = [number, number, number];

// sRGB <-> Oklab (Björn Ottosson). Same constants as the legacy resolver
// in vite.config.ts, so both paths agree.
function srgbChannelToLinear(c: number): number {
  const v = c / 255;
  // Sign-preserving: the pow branch is undefined for negative inputs, and
  // out-of-gamut colours can carry negative sRGB channels through a mix.
  // The linear segment covers |v| <= 0.04045 on both sides.
  if (v < 0) {
    return v >= -0.04045 ? v / 12.92 : -Math.pow((-v + 0.055) / 1.055, 2.4);
  }
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgbChannel(v: number): number {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return c * 255;
}

/** Linear sRGB -> Oklab. Exact; inputs may be out of [0, 1]. */
export function linearSrgbToOklab([r, g, b]: LinearSrgb): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Oklab -> linear sRGB. Exact; outputs may be out of [0, 1]. */
export function oklabToLinearSrgb([L, a, b]: [number, number, number]): LinearSrgb {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l ** 3;
  const m3 = m ** 3;
  const s3 = s ** 3;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

/** Gamma-encoded sRGB (0..255) -> Oklab. */
export function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  return linearSrgbToOklab([
    srgbChannelToLinear(r),
    srgbChannelToLinear(g),
    srgbChannelToLinear(b),
  ]);
}

export function oklabToOklch(lab: [number, number, number]): [number, number, number] {
  const [L, a, b] = lab;
  const c = Math.hypot(a, b);
  const h = c === 0 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
  return [L, c, h < 0 ? h + 360 : h];
}

export function oklchToOklab(lch: [number, number, number]): [number, number, number] {
  const [L, C, H] = lch;
  const rad = (H * Math.PI) / 180;
  return [L, C * Math.cos(rad), C * Math.sin(rad)];
}

function deltaEok(a: [number, number, number], b: [number, number, number]): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

/**
 * CSS Color 4 gamut mapping (the algorithm browsers implement): given an
 * Oklab colour, return an in-gamut linear-sRGB triple. In-gamut colours
 * pass through untouched; out-of-gamut colours are mapped by binary
 * searching chroma at fixed lightness and returning the clipped colour
 * whose Delta EOK to the unclipped colour is within JND (0.02) of the
 * original — the search stops early once the clipped colour is close
 * enough, which is why the result can sit slightly inside the boundary
 * rather than exactly on it.
 */
export function gamutMapOklab(lab: [number, number, number]): LinearSrgb {
  const JND = 0.02;
  const EPSILON = 0.0001;
  const [L, C, H] = oklabToOklch(lab);
  // Lightness out of range maps to media white / black.
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];
  const inGamut = (lch: [number, number, number]): boolean => {
    const lin = oklabToLinearSrgb(oklchToOklab(lch));
    return lin[0] >= 0 && lin[0] <= 1 && lin[1] >= 0 && lin[1] <= 1 && lin[2] >= 0 && lin[2] <= 1;
  };
  const clip = (lch: [number, number, number]): LinearSrgb => {
    const lin = oklabToLinearSrgb(oklchToOklab(lch));
    return [
      Math.max(0, Math.min(1, lin[0])),
      Math.max(0, Math.min(1, lin[1])),
      Math.max(0, Math.min(1, lin[2])),
    ];
  };
  if (inGamut([L, C, H])) {
    return oklabToLinearSrgb(lab);
  }
  let clipped = clip([L, C, H]);
  let e = deltaEok(linearSrgbToOklab(clipped), lab);
  if (e < JND) return clipped;
  let min = 0;
  let max = C;
  let minInGamut = true;
  while (max - min > EPSILON) {
    const chroma = (min + max) / 2;
    if (minInGamut && inGamut([L, chroma, H])) {
      min = chroma;
    } else {
      clipped = clip([L, chroma, H]);
      e = deltaEok(linearSrgbToOklab(clipped), oklchToOklab([L, chroma, H]));
      if (e < JND) {
        if (JND - e < EPSILON) break;
        minInGamut = false;
        min = chroma;
      } else {
        max = chroma;
      }
    }
  }
  return clipped;
}

// --- Colour parsing -------------------------------------------------------

function clampByte(n: number): number {
  // +1e-3 absorbs floating-point noise from the Oklab round trip (a value
  // computed as exactly x.5 must not round down to x).
  return Math.max(0, Math.min(255, Math.round(n + 1e-3)));
}

function parseHexColor(value: string): OklabColor | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (!m) return null;
  const hex = m[1];
  let r: number;
  let g: number;
  let b: number;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else {
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
  }
  const [l, a, bb] = srgbToOklab(r, g, b);
  return { l, a, b: bb, alpha: 1 };
}

/** One channel of rgb(): a bare number (0..255) or a percentage. */
function parseRgbChannel(token: string): number | null {
  const t = token.trim();
  if (t.endsWith("%")) {
    const n = Number(t.slice(0, -1));
    if (!Number.isFinite(n)) return null;
    return (n / 100) * 255;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** One alpha value: a bare number (0..1) or a percentage. */
function parseAlpha(token: string): number | null {
  const t = token.trim();
  if (t.endsWith("%")) {
    const n = Number(t.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function splitTopLevel(value: string, sep: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (depth === 0 && sep.test(ch)) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function parseRgbColor(value: string): OklabColor | null {
  const m = /^rgba?\(\s*(.+?)\s*\)$/.exec(value.trim());
  if (!m) return null;
  const inner = m[1];
  const slash = splitTopLevel(inner, /\//);
  if (slash.length > 2) return null;
  const alpha = slash.length === 2 ? parseAlpha(slash[1]) : 1;
  if (alpha === null) return null;
  const channels = splitTopLevel(slash[0], /[\s,]+/).filter((t) => t.length > 0);
  if (channels.length !== 3) return null;
  const r = parseRgbChannel(channels[0]);
  const g = parseRgbChannel(channels[1]);
  const b = parseRgbChannel(channels[2]);
  if (r === null || g === null || b === null) return null;
  const [l, a, bb] = srgbToOklab(r, g, b);
  return { l, a, b: bb, alpha };
}

function parseOklchColor(value: string): OklabColor | null {
  const m = /^oklch\(\s*(.+?)\s*\)$/.exec(value.trim());
  if (!m) return null;
  const slash = splitTopLevel(m[1], /\//);
  if (slash.length > 2) return null;
  const alpha = slash.length === 2 ? parseAlpha(slash[1]) : 1;
  if (alpha === null) return null;
  const parts = splitTopLevel(slash[0], /\s+/).filter((t) => t.length > 0);
  if (parts.length !== 3) return null;
  const lRaw = parts[0].endsWith("%") ? Number(parts[0].slice(0, -1)) / 100 : Number(parts[0]);
  const c = Number(parts[1]);
  const hRaw = parts[2].replace(/deg$/, "");
  const h = Number(hRaw);
  if (!Number.isFinite(lRaw) || !Number.isFinite(c) || !Number.isFinite(h)) {
    return null;
  }
  const [l, a, b] = oklchToOklab([lRaw, c, h]);
  return { l, a, b, alpha };
}

function parseOklabColor(value: string): OklabColor | null {
  const m = /^oklab\(\s*(.+?)\s*\)$/.exec(value.trim());
  if (!m) return null;
  const slash = splitTopLevel(m[1], /\//);
  if (slash.length > 2) return null;
  const alpha = slash.length === 2 ? parseAlpha(slash[1]) : 1;
  if (alpha === null) return null;
  const parts = splitTopLevel(slash[0], /\s+/).filter((t) => t.length > 0);
  if (parts.length !== 3) return null;
  const l = parts[0].endsWith("%") ? Number(parts[0].slice(0, -1)) / 100 : Number(parts[0]);
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  if (!Number.isFinite(l) || !Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }
  return { l, a, b, alpha };
}

/** CIE Lab (D50, as emitted by Tailwind/Lightning) -> Oklab via XYZ D65. */
function parseLabColor(value: string): OklabColor | null {
  const m = /^lab\(\s*(.+?)\s*\)$/.exec(value.trim());
  if (!m) return null;
  const slash = splitTopLevel(m[1], /\//);
  if (slash.length > 2) return null;
  const alpha = slash.length === 2 ? parseAlpha(slash[1]) : 1;
  if (alpha === null) return null;
  const parts = splitTopLevel(slash[0], /\s+/).filter((t) => t.length > 0);
  if (parts.length !== 3) return null;
  const L = parts[0].endsWith("%") ? Number(parts[0].slice(0, -1)) : Number(parts[0]);
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  if (![L, a, b].every(Number.isFinite)) return null;
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  // D50 reference white, then Bradford adaptation to D65.
  const x50 = 0.96422 * inv(fx);
  const y50 = L > 903.3 * (6 / 29) ** 3 ? fy ** 3 : L / 903.3;
  const z50 = 0.82521 * inv(fz);
  const x = 0.9555766 * x50 - 0.0230393 * y50 + 0.0631636 * z50;
  const y = -0.0282895 * x50 + 1.0099416 * y50 + 0.0210077 * z50;
  const z = 0.0122982 * x50 - 0.020483 * y50 + 1.3299098 * z50;
  const lin: LinearSrgb = [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
  const [l, aa, bb] = linearSrgbToOklab(lin);
  return { l, a: aa, b: bb, alpha };
}

/** The small set of named colours this resolver recognises. */
const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  orange: [255, 165, 0],
  purple: [128, 0, 128],
  pink: [255, 192, 203],
  brown: [165, 42, 42],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
  lime: [0, 255, 0],
  navy: [0, 0, 128],
  teal: [0, 128, 128],
  maroon: [128, 0, 0],
  olive: [128, 128, 0],
  silver: [192, 192, 192],
  aqua: [0, 255, 255],
  fuchsia: [255, 0, 255],
};

/** Parse a literal CSS colour (no var()/color-mix()) to Oklab. */
export function parseCssColor(value: string): OklabColor | null {
  const t = value.trim().toLowerCase();
  if (t === "transparent") return { l: 0, a: 0, b: 0, alpha: 0 };
  const named = NAMED_COLORS[t];
  if (named) {
    const [l, a, b] = srgbToOklab(named[0], named[1], named[2]);
    return { l, a, b, alpha: 1 };
  }
  return (
    parseHexColor(t) ??
    parseRgbColor(t) ??
    parseOklchColor(t) ??
    parseOklabColor(t) ??
    parseLabColor(t)
  );
}

/**
 * Format an Oklab colour as CSS: opaque colours become `#rrggbb`, colours
 * with alpha become `rgb(r g b / a%)`. Out-of-gamut colours are gamut-mapped
 * first (CSS Color 4), exactly as a browser does when it displays them.
 */
export function formatOklabColor(c: OklabColor): string {
  const [rLin, gLin, bLin] = gamutMapOklab([c.l, c.a, c.b]);
  const r = clampByte(linearToSrgbChannel(rLin));
  const g = clampByte(linearToSrgbChannel(gLin));
  const b = clampByte(linearToSrgbChannel(bLin));
  if (c.alpha >= 0.999) {
    const to = (n: number) => n.toString(16).padStart(2, "0");
    return `#${to(r)}${to(g)}${to(b)}`;
  }
  const pct = Math.round(c.alpha * 10000) / 100;
  return `rgb(${r} ${g} ${b} / ${pct}%)`;
}

/**
 * Format an Oklab colour as Chromium 109-safe CSS: opaque colours become
 * `#rrggbb`, colours with alpha become comma-syntax `rgba(r, g, b, a)`.
 * The space-separated `rgb(r g b / a%)` form needs Chrome 111, and inline
 * styles never pass through Lightning CSS, so anything computed in JS for
 * an inline style must use this form, not `formatOklabColor`.
 */
export function formatOklabColorLegacy(c: OklabColor): string {
  const [rLin, gLin, bLin] = gamutMapOklab([c.l, c.a, c.b]);
  const r = clampByte(linearToSrgbChannel(rLin));
  const g = clampByte(linearToSrgbChannel(gLin));
  const b = clampByte(linearToSrgbChannel(bLin));
  if (c.alpha >= 0.999) {
    const to = (n: number) => n.toString(16).padStart(2, "0");
    return `#${to(r)}${to(g)}${to(b)}`;
  }
  const alpha = Math.round(c.alpha * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Mix two CSS colours the way `color-mix(in <space>, <first> <pct1>%,
 * <second> <pct2>%)` would, returning Chromium 109-safe CSS. `pct2`
 * defaults to `100 - pct1`; when the two percentages sum past 100 they
 * are scaled to 100, exactly as the spec requires. Returns null when
 * either side cannot be parsed (a `var()` reference, `currentcolor`, …) —
 * callers fall back to the raw `color-mix()` string in that case, which
 * modern browsers still render.
 */
export function mixCssColors(
  first: string,
  pct1: number,
  second: string,
  space: "oklab" | "srgb",
  pct2?: number,
): string | null {
  const a = parseCssColor(first);
  const b = parseCssColor(second);
  if (!a || !b) return null;
  const secondPct = pct2 ?? 100 - pct1;
  const total = pct1 + secondPct;
  const p1 = total > 100 ? pct1 / total : pct1 / 100;
  return formatOklabColorLegacy(mixOklab(space, a, p1, b));
}

/**
 * `color-mix(in srgb, <color> <alphaPct>%, transparent)` as Chromium
 * 109-safe CSS: the colour with its alpha scaled to `alphaPct%`. Hex and
 * `rgb()`/`rgba()` inputs are parsed channel-exact (no Oklab round trip),
 * so `#3b82f6` at 10% is exactly `rgba(59, 130, 246, 0.1)`. Returns null
 * when the colour cannot be parsed — callers fall back to the raw
 * `color-mix()` string.
 */
export function alphaCssColor(color: string, alphaPct: number): string | null {
  const t = color.trim();
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(t);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    const alpha = Math.round(a * (alphaPct / 100) * 1000) / 1000;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = parseRgbColor(t);
  if (rgb) {
    const lin = oklabToLinearSrgb([rgb.l, rgb.a, rgb.b]);
    const r = clampByte(linearToSrgbChannel(lin[0]!));
    const g = clampByte(linearToSrgbChannel(lin[1]!));
    const b = clampByte(linearToSrgbChannel(lin[2]!));
    const alpha = Math.round(rgb.alpha * (alphaPct / 100) * 1000) / 1000;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  // parseRgbColor only handles space-separated rgb() with a slash alpha;
  // comma-form rgba(r, g, b, a) needs its own parse.
  const rgba = /^rgba\(\s*([^)]+)\)$/.exec(t);
  if (rgba) {
    const parts = rgba[1]!.split(",").map((p) => p.trim());
    if (parts.length === 4) {
      const r = parseRgbChannel(parts[0]!);
      const g = parseRgbChannel(parts[1]!);
      const b = parseRgbChannel(parts[2]!);
      const a = parseAlpha(parts[3]!);
      if (r !== null && g !== null && b !== null && a !== null) {
        const alpha = Math.round(a * (alphaPct / 100) * 1000) / 1000;
        return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
      }
    }
  }
  return null;
}

// --- Mixing ---------------------------------------------------------------

/**
 * Interpolate two colours in `space`, with `first` at weight `p1` (0..1)
 * and `second` at (1 - p1). Colours are premultiplied by alpha in the
 * mixing space, per CSS Color 5; a fully transparent side is transparent
 * black, so mixing with it keeps the other side's hue and scales its
 * alpha. Out-of-gamut values are preserved through the interpolation and
 * gamut-mapped only when the result is formatted.
 */
export function mixOklab(
  space: "oklab" | "srgb",
  first: OklabColor,
  p1: number,
  second: OklabColor,
): OklabColor {
  const p2 = 1 - p1;
  const alpha = first.alpha * p1 + second.alpha * p2;
  if (alpha === 0) return { l: 0, a: 0, b: 0, alpha: 0 };
  const mix3 = (x1: number, x2: number): number =>
    (x1 * first.alpha * p1 + x2 * second.alpha * p2) / alpha;
  if (space === "oklab") {
    return {
      l: mix3(first.l, second.l),
      a: mix3(first.a, second.a),
      b: mix3(first.b, second.b),
      alpha,
    };
  }
  // The CSS "srgb" interpolation space is gamma-encoded sRGB: interpolate
  // the 0..255 channel values, then convert the result to Oklab.
  const f = oklabToLinearSrgb([first.l, first.a, first.b]).map(linearToSrgbChannel) as LinearSrgb;
  const s = oklabToLinearSrgb([second.l, second.a, second.b]).map(
    linearToSrgbChannel,
  ) as LinearSrgb;
  const mixed: [number, number, number] = [mix3(f[0], s[0]), mix3(f[1], s[1]), mix3(f[2], s[2])];
  const [l, a, b] = srgbToOklab(mixed[0], mixed[1], mixed[2]);
  return { l, a, b, alpha };
}

// --- color-mix() parsing --------------------------------------------------

export interface MixParts {
  space: "oklab" | "srgb";
  first: string;
  pct1: number;
  second: string;
}

/** Index of the last top-level whitespace in `s`, or -1. */
function lastTopLevelSpace(s: string): number {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && /\s/.test(ch)) last = i;
  }
  return last;
}

/**
 * Split a color-mix() call into its parts. Only the two-side form with a
 * percentage on the first side is supported (every call in the current
 * build has that form); anything else returns null and is left untouched.
 * Sides are split on top-level commas, so a nested color-mix() as a side
 * (its own commas sit inside parens) parses correctly.
 */
export function parseMixCall(call: string): MixParts | null {
  const t = call.trim();
  if (!t.startsWith("color-mix(") || !t.endsWith(")")) return null;
  const inner = t.slice("color-mix(".length, -1);
  const top = splitTopLevel(inner, /,/);
  if (top.length !== 3) return null;
  const spaceMatch = /^\s*in\s+(oklab|srgb)\s*$/.exec(top[0]);
  if (!spaceMatch) return null;
  const space = spaceMatch[1] as "oklab" | "srgb";
  // First side is "<color> <pct>%"; the colour may itself contain spaces
  // (a nested color-mix()), so split on its last top-level whitespace.
  const firstSide = top[1].trim();
  const splitAt = lastTopLevelSpace(firstSide);
  if (splitAt < 0) return null;
  const pctMatch = /^([\d.]+)%$/.exec(firstSide.slice(splitAt + 1).trim());
  if (!pctMatch) return null;
  const pct1 = Number(pctMatch[1]) / 100;
  if (!Number.isFinite(pct1)) return null;
  return {
    space,
    first: firstSide.slice(0, splitAt).trim(),
    pct1,
    second: top[2].trim(),
  };
}

/** True for the @supports feature-query condition, which is not a call. */
export function isFeatureQuery(call: string): boolean {
  return /^color-mix\(in lab, ?red, ?red\)$/.test(call.trim());
}

// --- Theme scope collection -----------------------------------------------

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

interface ParsedRule {
  selector: string;
  body: string;
}

/** Parse a stylesheet into rules, recursing into at-rules (@media, @supports, @layer). */
function parseRules(css: string): ParsedRule[] {
  const rules: ParsedRule[] = [];
  const text = stripComments(css);
  let i = 0;
  const n = text.length;
  const findBlockEnd = (open: number): number => {
    // Brace-match from the `{` at `open`, ignoring braces inside strings.
    let depth = 1;
    let quote: string | null = null;
    let k = open + 1;
    while (k < n && depth > 0) {
      const ch = text[k];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
      }
      k++;
    }
    return k;
  };
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n) break;
    const brace = text.indexOf("{", i);
    if (brace < 0) break;
    const selector = text.slice(i, brace).trim();
    const end = findBlockEnd(brace);
    const body = text.slice(brace + 1, end - 1);
    if (selector.startsWith("@")) {
      rules.push(...parseRules(body));
    } else if (selector.length > 0) {
      rules.push({ selector, body });
    }
    i = end;
  }
  return rules;
}

/** Split a rule body into declarations, respecting parens and quotes. */
function splitDeclarations(body: string): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  let depth = 0;
  let quote: string | null = null;
  let current = "";
  const flush = () => {
    const decl = current.trim();
    current = "";
    if (!decl) return;
    const colon = decl.indexOf(":");
    if (colon < 0) return;
    out.push({
      name: decl.slice(0, colon).trim(),
      value: decl.slice(colon + 1).trim(),
    });
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === ";" && depth === 0) {
      flush();
    } else {
      current += ch;
    }
  }
  flush();
  return out;
}

function specificityOf(selector: string): number {
  // Count class selectors, pseudo-classes and attribute selectors.
  const classes = selector.match(/\.[a-zA-Z0-9_-]+/g) ?? [];
  const pseudos = selector.match(/:[a-zA-Z-]+/g) ?? [];
  return classes.length + pseudos.length;
}

/**
 * Collect the theme-scope variable definitions in source order. A rule
 * counts for a scope when one of its comma-separated selectors is exactly
 * that scope (`:root, :host` counts for `:root`). Later rules win per
 * variable within a scope — the @supports copy of a rule (the real
 * color-mix value) comes after its fallback copy, so last-wins takes the
 * real value.
 */
export function collectThemeScopes(css: string): ThemeScopes {
  const rules: ScopeRule[] = [];
  let index = 0;
  for (const rule of parseRules(css)) {
    const parts = splitTopLevel(rule.selector, /,/).map((s) => s.trim());
    for (const part of parts) {
      if ((THEME_SCOPE_SELECTORS as readonly string[]).includes(part)) {
        const vars = new Map<string, string>();
        for (const { name, value } of splitDeclarations(rule.body)) {
          if (name.startsWith("--")) vars.set(name, value);
        }
        if (vars.size > 0) {
          rules.push({
            selector: part as ThemeScopeSelector,
            specificity: specificityOf(part),
            index: index++,
            vars,
          });
        }
      }
    }
  }
  return { rules };
}

function scopeMatchesCombo(selector: ThemeScopeSelector, combo: ThemeCombo): boolean {
  switch (selector) {
    case ":root":
      return true;
    case ".dark":
      return combo.dark;
    case ".colorblind":
      return combo.colorblind;
    case ".dark.colorblind":
      return combo.dark && combo.colorblind;
    case ".contrast-high":
      return combo.contrastHigh;
  }
}

/**
 * The effective raw variable map for each of the 8 combos: the matching
 * scope rules layered in cascade order (specificity, then source order).
 */
export function buildComboRawMaps(scopes: ThemeScopes): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const combo of THEME_COMBOS) {
    const matching = scopes.rules
      .filter((r) => scopeMatchesCombo(r.selector, combo))
      .sort((a, b) => a.specificity - b.specificity || a.index - b.index);
    const map = new Map<string, string>();
    for (const rule of matching) {
      for (const [name, value] of rule.vars) map.set(name, value);
    }
    out.set(comboKey(combo), map);
  }
  return out;
}

// --- Per-combo resolution -------------------------------------------------

type SideResult = { ok: true; color: OklabColor } | { ok: false; reason: string };

const VAR_RE = /^var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*(.+))?\)$/;

function runtimeVarReason(name: string): string {
  if (/^--(exam|document)-/.test(name)) {
    return `runtime variable ${name} has no stylesheet definition`;
  }
  return `variable ${name} has no theme definition`;
}

/** Resolve one variable to a colour in one combo's raw map. */
function resolveVariable(
  name: string,
  rawMap: Map<string, string>,
  resolveCall: (call: string) => OklabColor | null,
  seen: Set<string>,
): SideResult {
  if (seen.has(name)) {
    return { ok: false, reason: `cyclic variable reference ${name}` };
  }
  const raw = rawMap.get(name);
  if (raw === undefined) {
    return { ok: false, reason: runtimeVarReason(name) };
  }
  const t = raw.trim();
  if (t === "transparent") return { ok: true, color: { l: 0, a: 0, b: 0, alpha: 0 } };
  const literal = parseCssColor(t);
  if (literal) return { ok: true, color: literal };
  const varMatch = VAR_RE.exec(t);
  if (varMatch) {
    const nextSeen = new Set(seen);
    nextSeen.add(name);
    const inner = resolveVariable(varMatch[1], rawMap, resolveCall, nextSeen);
    if (inner.ok) return inner;
    if (varMatch[2] !== undefined) {
      // var(--x, fallback): fall back when --x cannot be resolved.
      const fb = varMatch[2].trim();
      const fbColor = parseCssColor(fb);
      if (fbColor) return { ok: true, color: fbColor };
      const fbVar = VAR_RE.exec(fb);
      if (fbVar) {
        return resolveVariable(fbVar[1], rawMap, resolveCall, nextSeen);
      }
    }
    return inner;
  }
  if (t.startsWith("color-mix(")) {
    const mixed = resolveCall(t);
    if (mixed) return { ok: true, color: mixed };
    return {
      ok: false,
      reason: `variable ${name} is defined by an unresolvable color-mix()`,
    };
  }
  return { ok: false, reason: `cannot parse value of ${name}: ${t.slice(0, 40)}` };
}

function resolveSide(
  token: string,
  rawMap: Map<string, string>,
  resolveCall: (call: string) => OklabColor | null,
): SideResult {
  const t = token.trim();
  if (t === "transparent") return { ok: true, color: { l: 0, a: 0, b: 0, alpha: 0 } };
  if (t === "currentcolor") {
    return { ok: false, reason: "currentcolor is element-dependent" };
  }
  if (t.startsWith("color-mix(")) {
    const mixed = resolveCall(t);
    if (mixed) return { ok: true, color: mixed };
    return { ok: false, reason: `unresolvable nested color-mix()` };
  }
  const varMatch = VAR_RE.exec(t);
  if (varMatch) {
    const inner = resolveVariable(varMatch[1], rawMap, resolveCall, new Set());
    if (inner.ok) return inner;
    if (varMatch[2] !== undefined) {
      const fb = varMatch[2].trim();
      const fbColor = parseCssColor(fb);
      if (fbColor) return { ok: true, color: fbColor };
      const fbVar = VAR_RE.exec(fb);
      if (fbVar) {
        return resolveVariable(fbVar[1], rawMap, resolveCall, new Set());
      }
    }
    return inner;
  }
  const literal = parseCssColor(t);
  if (literal) return { ok: true, color: literal };
  return { ok: false, reason: `cannot parse color-mix() side: ${t.slice(0, 40)}` };
}

/**
 * Resolve one color-mix() call to a colour for every combo. Returns null
 * (with a reason) when any combo cannot be resolved. Nested color-mix()
 * calls are resolved recursively; results are memoised per call string.
 */
export function resolveMixCallPerCombo(
  call: string,
  comboMaps: Map<string, Map<string, string>>,
  memo = new Map<string, Map<string, OklabColor> | null>(),
  memoReason = new Map<string, string>(),
  resolving = new Set<string>(),
): { values: Map<string, OklabColor> } | { reason: string } {
  const cached = memo.get(call);
  if (cached !== undefined) {
    return cached === null
      ? { reason: memoReason.get(call) ?? "unresolvable color-mix()" }
      : { values: cached };
  }
  if (resolving.has(call)) {
    return { reason: `cyclic color-mix() reference: ${call.slice(0, 60)}` };
  }
  resolving.add(call);
  try {
    const parts = parseMixCall(call);
    if (!parts) {
      const reason = /^color-mix\(in\s+(\w+)/.test(call)
        ? `unsupported color-mix() form (only "in oklab|srgb, <color> <pct>%, <color>" is supported): ${call.slice(0, 60)}`
        : `unparseable color-mix() call: ${call.slice(0, 60)}`;
      memo.set(call, null);
      memoReason.set(call, reason);
      return { reason };
    }
    const values = new Map<string, OklabColor>();
    for (const combo of THEME_COMBOS) {
      const key = comboKey(combo);
      const rawMap = comboMaps.get(key);
      if (!rawMap) {
        memo.set(call, null);
        memoReason.set(call, "missing theme combo map");
        return { reason: "missing theme combo map" };
      }
      const resolveNested = (nested: string): OklabColor | null => {
        if (nested === call) return null;
        const res = resolveMixCallPerCombo(nested, comboMaps, memo, memoReason, resolving);
        if ("reason" in res) return null;
        return res.values.get(key) ?? null;
      };
      const s1 = resolveSide(parts.first, rawMap, resolveNested);
      if (!s1.ok) {
        memo.set(call, null);
        memoReason.set(call, s1.reason);
        return { reason: s1.reason };
      }
      const s2 = resolveSide(parts.second, rawMap, resolveNested);
      if (!s2.ok) {
        memo.set(call, null);
        memoReason.set(call, s2.reason);
        return { reason: s2.reason };
      }
      values.set(key, mixOklab(parts.space, s1.color, parts.pct1, s2.color));
    }
    memo.set(call, values);
    return { values };
  } finally {
    resolving.delete(call);
  }
}

// --- Hoisting -------------------------------------------------------------

/** The 8 scope rules a hoisted variable may need, least specific first. */
const HOIST_NODES: Array<{ selector: string; combo: ThemeCombo }> = [
  { selector: ":root", combo: { dark: false, colorblind: false, contrastHigh: false } },
  { selector: ".dark", combo: { dark: true, colorblind: false, contrastHigh: false } },
  { selector: ".colorblind", combo: { dark: false, colorblind: true, contrastHigh: false } },
  { selector: ".contrast-high", combo: { dark: false, colorblind: false, contrastHigh: true } },
  { selector: ".dark.colorblind", combo: { dark: true, colorblind: true, contrastHigh: false } },
  { selector: ".dark.contrast-high", combo: { dark: true, colorblind: false, contrastHigh: true } },
  {
    selector: ".colorblind.contrast-high",
    combo: { dark: false, colorblind: true, contrastHigh: true },
  },
  {
    selector: ".dark.colorblind.contrast-high",
    combo: { dark: true, colorblind: true, contrastHigh: true },
  },
];

function nodeAppliesTo(node: ThemeCombo, combo: ThemeCombo): boolean {
  return (
    (!node.dark || combo.dark) &&
    (!node.colorblind || combo.colorblind) &&
    (!node.contrastHigh || combo.contrastHigh)
  );
}

/**
 * The minimal set of scope rules for one hoisted variable: a node is
 * emitted only when it fixes at least one combo, and a combo's own
 * (most specific) node is always emitted when it still needs fixing, so
 * every combo ends with exactly its computed value.
 */
function hoistRulesFor(varName: string, values: Map<string, string>): string[] {
  const winner = new Map<string, string | undefined>();
  const emitted: string[] = [];
  for (const node of HOIST_NODES) {
    const nodeValue = values.get(comboKey(node.combo));
    if (nodeValue === undefined) continue;
    let needed = false;
    for (const combo of THEME_COMBOS) {
      if (!nodeAppliesTo(node.combo, combo)) continue;
      const key = comboKey(combo);
      if (winner.get(key) !== nodeValue && nodeValue === values.get(key)) {
        needed = true;
      }
    }
    if (needed) {
      emitted.push(`${node.selector}{${varName}:${nodeValue}}`);
      for (const combo of THEME_COMBOS) {
        if (nodeAppliesTo(node.combo, combo)) {
          winner.set(comboKey(combo), nodeValue);
        }
      }
    }
  }
  // Safety net: a combo's own node repairs it no matter what.
  for (const combo of THEME_COMBOS) {
    const key = comboKey(combo);
    if (winner.get(key) !== values.get(key)) {
      const node = HOIST_NODES.find(
        (n) =>
          n.combo.dark === combo.dark &&
          n.combo.colorblind === combo.colorblind &&
          n.combo.contrastHigh === combo.contrastHigh,
      );
      if (node) {
        emitted.push(`${node.selector}{${varName}:${values.get(key)}}`);
        winner.set(key, values.get(key));
      }
    }
  }
  return emitted;
}

// --- Main transform -------------------------------------------------------

export interface UnresolvedCall {
  call: string;
  reason: string;
  count: number;
}

export interface ResolveThemeColorMixResult {
  css: string;
  /** Occurrences replaced with var(--mix-*). */
  resolved: number;
  /** Distinct calls resolved. */
  distinctResolved: number;
  /** Hoisted --mix-* variables created. */
  hoistedVars: number;
  /** Occurrences left untouched. */
  left: number;
  /** @supports feature-query occurrences passed through uncounted. */
  featureQueries: number;
  unresolved: UnresolvedCall[];
}

export interface ResolveThemeColorMixOptions {
  /** Variable-name prefix, e.g. "mix-styles" gives --mix-styles-1. */
  varPrefix?: string;
}

/**
 * Classes that pin their own token palette on a subtree (light paper,
 * cheat sheets, document sheets — see styles.css and the inline pins in
 * document-themes.ts / cheat-sheet-sheet.tsx). A `color-mix()` under one
 * of these must resolve against the pinned tokens, never the app scopes,
 * so occurrences there are excluded from hoisting. The same call string
 * outside the scope (the plain utility) still hoists normally.
 */
export const LOCAL_TOKEN_SCOPE_CLASSES = [
  "paper-skin",
  "cheat-sheet",
  "light-sheet",
  "document-reading",
  "document-markdown",
] as const;

const LOCAL_SCOPE_SELECTOR_RE = new RegExp(
  `\\.(?:${LOCAL_TOKEN_SCOPE_CLASSES.join("|")})(?![a-zA-Z0-9_-])`,
);

/**
 * For each character offset that starts a `color-mix(` call, whether the
 * enclosing rule's selector sits under a local token scope. One pass with
 * a selector stack: a `{` pushes the selector text since the last
 * boundary (`{`, `}` or `;`), a `}` pops it. At-rules (`@media`,
 * `@supports`, `@keyframes` steps) push like any other block, so a
 * scoped rule nested inside one is still recognised. Strings and
 * comments are skipped so braces inside them cannot skew the stack.
 */
function localScopeOccurrences(css: string, starts: Set<number>): Set<number> {
  const scoped = new Set<number>();
  const stack: string[] = [];
  let boundary = 0;
  let i = 0;
  while (i < css.length) {
    if (starts.has(i) && stack.some((selector) => LOCAL_SCOPE_SELECTOR_RE.test(selector))) {
      scoped.add(i);
    }
    const ch = css[i]!;
    if (ch === "\\") {
      // Escaped character in a selector (Tailwind emits e.g. `\'` and
      // `\/` in class names): never a string/comment/brace boundary.
      // Without this, one `\'` opened a phantom string that swallowed
      // the rest of the stylesheet and every scoped rule after it.
      i += 2;
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i++;
      while (i < css.length && css[i] !== ch) {
        if (css[i] === "\\") i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === "{") {
      stack.push(css.slice(boundary, i));
      boundary = i + 1;
    } else if (ch === "}") {
      stack.pop();
      boundary = i + 1;
    } else if (ch === ";") {
      boundary = i + 1;
    }
    i++;
  }
  return scoped;
}

/** Find every color-mix( call span (outermost) in the text. */
function findColorMixCalls(
  css: string,
): Array<{ start: number; end: number; call: string; localScope: boolean }> {
  const spans: Array<{ start: number; end: number; call: string }> = [];
  let i = 0;
  while (true) {
    const j = css.indexOf("color-mix(", i);
    if (j < 0) break;
    let depth = 1;
    let k = j + "color-mix(".length;
    while (k < css.length && depth > 0) {
      if (css[k] === "(") depth++;
      else if (css[k] === ")") depth--;
      k++;
    }
    spans.push({ start: j, end: k, call: css.slice(j, k) });
    i = k;
  }
  const scoped = localScopeOccurrences(css, new Set(spans.map((span) => span.start)));
  return spans.map((span) => ({ ...span, localScope: scoped.has(span.start) }));
}

/**
 * Resolve every resolvable color-mix() call in `css` once per theme scope
 * and hoist the results into `--<varPrefix>-<n>` variables. Unresolvable
 * calls are left untouched and reported.
 */

/**
 * Tailwind wraps tint declarations in `@supports (color: color-mix(...))`
 * with a full-strength fallback outside. Chromium 109 evaluates that
 * condition false, so once the inner mix has been resolved to var(--mix-*)
 * the wrapper must come off or 109 keeps the solid fallback. Blocks whose
 * inner CSS still contains an unresolved color-mix() stay wrapped.
 */
function unwrapResolvedSupports(css: string): string {
  let out = "";
  let i = 0;
  const marker = "@supports";
  while (i < css.length) {
    const at = css.indexOf(marker, i);
    if (at < 0) {
      out += css.slice(i);
      break;
    }
    const open = css.indexOf("{", at);
    if (open < 0) {
      out += css.slice(i);
      break;
    }
    const condition = css.slice(at, open);
    if (!condition.includes("color-mix(")) {
      out += css.slice(i, open + 1);
      i = open + 1;
      continue;
    }
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    if (depth !== 0) {
      out += css.slice(i);
      break;
    }
    const inner = css.slice(open + 1, j - 1);
    out += css.slice(i, at);
    out += inner.includes("color-mix(") ? css.slice(at, j) : inner;
    i = j;
  }
  return out;
}

export function resolveThemeColorMix(
  css: string,
  options: ResolveThemeColorMixOptions = {},
): ResolveThemeColorMixResult {
  const varPrefix = options.varPrefix ?? "mix";
  const scopes = collectThemeScopes(css);
  const comboMaps = buildComboRawMaps(scopes);
  const calls = findColorMixCalls(css);

  let featureQueries = 0;
  const counts = new Map<string, number>();
  const localScopeCounts = new Map<string, number>();
  for (const { call, localScope } of calls) {
    if (isFeatureQuery(call)) {
      featureQueries++;
    } else if (localScope) {
      // Under a paper/document token pin: hoisting would resolve the mix
      // against the app scopes and paint app-mode fills on the sheet.
      localScopeCounts.set(call, (localScopeCounts.get(call) ?? 0) + 1);
    } else {
      counts.set(call, (counts.get(call) ?? 0) + 1);
    }
  }

  const memo = new Map<string, Map<string, OklabColor> | null>();
  const memoReason = new Map<string, string>();
  const varByCall = new Map<string, string>();
  const valuesByVar = new Map<string, Map<string, string>>();
  const unresolved: UnresolvedCall[] = [];
  let resolved = 0;
  let left = 0;
  let n = 0;

  for (const [call, count] of counts) {
    const res = resolveMixCallPerCombo(call, comboMaps, memo, memoReason);
    if ("reason" in res) {
      unresolved.push({ call, reason: res.reason, count });
      left += count;
      continue;
    }
    n++;
    const varName = `--${varPrefix}-${n}`;
    varByCall.set(call, varName);
    const formatted = new Map<string, string>();
    for (const [key, rgba] of res.values) {
      formatted.set(key, formatOklabColor(rgba));
    }
    valuesByVar.set(varName, formatted);
    resolved += count;
  }

  for (const [call, count] of localScopeCounts) {
    unresolved.push({
      call,
      reason: "local token scope (paper/document pin) — resolves against the scoped tokens",
      count,
    });
    left += count;
  }

  // Replace occurrences, preserving everything else byte for byte. A
  // local-scope occurrence keeps its raw call even when the identical
  // call hoisted elsewhere.
  let out = "";
  let i = 0;
  for (const { start, end, call, localScope } of calls) {
    out += css.slice(i, start);
    const varName = localScope ? undefined : varByCall.get(call);
    out += varName !== undefined ? `var(${varName})` : call;
    i = end;
  }
  out += css.slice(i);
  out = unwrapResolvedSupports(out);

  // Append the hoisted scope rules (unlayered, so they win over the
  // layered theme rules for these new names; new names cannot clash).
  const hoistBlocks: string[] = [];
  for (const [varName, values] of valuesByVar) {
    for (const rule of hoistRulesFor(varName, values)) {
      hoistBlocks.push(rule);
    }
  }
  if (hoistBlocks.length > 0) {
    out += `\n/* --${varPrefix}-* hoisted color-mix() values, one per theme scope (Chromium 109) */\n${hoistBlocks.join("")}\n`;
  }

  // Deterministic report order: most frequent unresolved first.
  unresolved.sort((a, b) => b.count - a.count || a.call.localeCompare(b.call));

  return {
    css: out,
    resolved,
    distinctResolved: varByCall.size,
    hoistedVars: varByCall.size,
    left,
    featureQueries,
    unresolved,
  };
}
