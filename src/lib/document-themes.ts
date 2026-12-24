import type { CSSProperties } from "react";
import { EXAM_THEMES, type ExamTheme } from "@/lib/exam-print";
import { normalizeHex } from "./themes";

/** Mix `weight` (0..1) of `b` into `a` in gamma-encoded sRGB — the same maths `color-mix(in srgb, …)` uses. */
export function mixSrgbHex(a: string, b: string, weight: number): string {
  const channels = (hex: string): [number, number, number] => {
    const h = normalizeHex(hex);
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  };
  const first = channels(a);
  const second = channels(b);
  const t = Math.max(0, Math.min(1, weight));
  const to = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${to(first[0]! + (second[0]! - first[0]!) * t)}${to(first[1]! + (second[1]! - first[1]!) * t)}${to(first[2]! + (second[2]! - first[2]!) * t)}`;
}

/** `color-mix(in srgb, <ink> <pct>%, transparent)` as precomputed `rgba()`. */
function inkAlpha(ink: string, pct: number): string {
  const h = normalizeHex(ink);
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${pct / 100})`;
}

/**
 * Precomputed tints of a document ink, as the `--document-ink-<pct>` custom
 * properties `module-markdown.tsx` reads.
 *
 * The markdown tints were `color-mix(in srgb, var(--document-ink) N%,
 * transparent)` in Tailwind arbitrary values, which the build-time resolver
 * cannot fix: `--document-ink` is set at runtime from the document theme,
 * so the mix has to be precomputed where the ink is known — here, and in
 * `cheatSheetRootStyle`, which overrides the ink. Chromium 109 supports
 * `var()` + `rgba()`, but not `color-mix()`.
 */
export function documentInkAlphaVars(ink: string): Record<string, string> {
  return {
    "--document-ink-85": inkAlpha(ink, 85),
    "--document-ink-25": inkAlpha(ink, 25),
    "--document-ink-20": inkAlpha(ink, 20),
    "--document-ink-16": inkAlpha(ink, 16),
    "--document-ink-8": inkAlpha(ink, 8),
    "--document-ink-6": inkAlpha(ink, 6),
  };
}

interface DocumentThemeDesign {
  screenPage: string;
  screenSurface: string;
  screenInk: string;
  paperPage: string;
  paperSurface: string;
  paperInk: string;
  paperMuted: string;
  bodyFont: string;
  headingFont: string;
  lineHeight: string;
  paragraphGap: string;
  titleRule: "solid" | "double" | "dotted" | "dashed";
  headingMarker: string;
  markerShape: string;
  markerTransform: string;
  calloutRadius: string;
  calloutBorder: string;
  quoteBorder: string;
  quoteStyle: string;
  codeRadius: string;
  tableStyle: string;
  pagePattern: string;
}

const SERIF = 'Georgia, Cambria, "Palatino Linotype", serif';
const SANS = 'Arial, Helvetica, "Segoe UI", system-ui, sans-serif';
const KNOWLY_SANS = "var(--font-sans-family)";
export const DOCUMENT_BRAND_LEMON = "#ffe66d";
export const DOCUMENT_BRAND_GRAPE = "#8a4ada";
export const DOCUMENT_BRAND_CORAL = "#c1282e";
/**
 * The default Knowly body font — the classic theme's body font, DM Sans
 * via the app's --font-sans-family (src/styles.css). Print pins every theme
 * to this so picking a theme never changes the typeface; themes still vary
 * colours, accents and ornaments.
 */
export const DEFAULT_DOCUMENT_FONT = "var(--font-sans-family)";
/** Knowly display face (Space Grotesk) — classic/default headings. */
export const KNOWLY_DISPLAY_FONT = "var(--font-display-family)";
/** Knowly mono face (JetBrains Mono) — counts, marks, labels. */
export const KNOWLY_MONO_FONT = "var(--font-mono-family)";
/**
 * Heading font a print output should pin. Print historically pinned every
 * theme to DM Sans; the classic/default theme is Knowly's own Paper & Ink
 * identity, so its headings keep Space Grotesk on paper too. Every other
 * theme keeps the historic pin (theme = colours/ornaments, not typeface).
 */
export function documentHeadingFont(theme: ExamTheme): string {
  return theme === "classic" ? KNOWLY_DISPLAY_FONT : DEFAULT_DOCUMENT_FONT;
}
const ROUND = '"Trebuchet MS", Verdana, "Segoe UI", sans-serif';
const MONO = '"Courier New", Courier, ui-monospace, monospace';
const HAND = '"Comic Sans MS", "Chalkboard SE", "Bradley Hand", cursive';

const design = (
  screenPage: string,
  screenSurface: string,
  screenInk: string,
  paperPage: string,
  paperSurface: string,
  paperInk: string,
  bodyFont: string,
  headingFont: string,
  lineHeight: string,
  paragraphGap: string,
  titleRule: "solid" | "double" | "dotted" | "dashed",
  headingMarker: string,
  markerShape: string,
  markerTransform: string,
  calloutRadius: string,
  calloutBorder: string,
  quoteBorder: string,
  quoteStyle: string,
  codeRadius: string,
  tableStyle: string,
  pagePattern: string,
): DocumentThemeDesign => ({
  screenPage,
  screenSurface,
  screenInk,
  paperPage,
  paperSurface,
  paperInk,
  paperMuted: "#596273",
  bodyFont,
  headingFont,
  lineHeight,
  paragraphGap,
  titleRule,
  headingMarker,
  markerShape,
  markerTransform,
  calloutRadius,
  calloutBorder,
  quoteBorder,
  quoteStyle,
  codeRadius,
  tableStyle,
  pagePattern,
});

export const DOCUMENT_THEME_DESIGNS = {
  // Classic/default = Knowly Paper & Ink neo-brutalism (Fred, 21 Dec 2026):
  // warm paper, espresso ink, coral accent + grape second accent, square
  // corners, boxed tables, dot-grid texture, Space Grotesk headings.
  classic: design(
    "#fcf9f3",
    "#ffffff",
    "#1b1610",
    "#ffffff",
    "#faf7f2",
    "#1b1610",
    KNOWLY_SANS,
    KNOWLY_DISPLAY_FONT,
    "1.72",
    "0.72em",
    "solid",
    '"■"',
    "0",
    "none",
    "0",
    "solid",
    "6px",
    "solid",
    "0",
    "boxed",
    "radial-gradient(rgba(27, 22, 16, 0.05) 1px, transparent 1.4px)",
  ),
  module: design(
    "#f4f6ff",
    "#fff",
    "#1e293b",
    "#fff",
    "#f3f5ff",
    "#1e293b",
    SANS,
    SERIF,
    "1.72",
    "0.72em",
    "solid",
    '"◆"',
    "0.16em",
    "rotate(45deg)",
    "1rem",
    "solid",
    "3px",
    "solid",
    "0.6rem",
    "soft",
    "radial-gradient(ellipse at 100% 0, rgba(59,91,219,.07), transparent 46%)",
  ),
  "field-notes": design(
    "#f3f5ec",
    "#fbfcf7",
    "#29372c",
    "#faf9f0",
    "#f4f2e7",
    "#29372c",
    SERIF,
    SANS,
    "1.82",
    "0.8em",
    "dotted",
    '"✳"',
    "50%",
    "none",
    "0.2rem",
    "dashed",
    "2px",
    "dotted",
    "0.15rem",
    "ruled",
    "repeating-linear-gradient(180deg, transparent 0 30px, rgba(104,126,91,.08) 31px, transparent 32px)",
  ),
  "lab-report": design(
    "#eef5f7",
    "#f9fcfd",
    "#17343b",
    "#f7fbfc",
    "#edf5f7",
    "#17343b",
    SANS,
    SANS,
    "1.68",
    "0.64em",
    "solid",
    '"01"',
    "0.15em",
    "none",
    "0.25rem",
    "solid",
    "4px",
    "solid",
    "0.1rem",
    "grid",
    "linear-gradient(rgba(8,126,139,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(8,126,139,.035) 1px, transparent 1px)",
  ),
  workbook: design(
    "#fff8ed",
    "#fffdf8",
    "#3c3025",
    "#fffdf7",
    "#fff6e9",
    "#3c3025",
    ROUND,
    SANS,
    "1.76",
    "0.78em",
    "solid",
    '"✎"',
    "0.25rem",
    "rotate(-5deg)",
    "0.8rem",
    "dashed",
    "5px",
    "solid",
    "0.4rem",
    "boxed",
    "linear-gradient(90deg, rgba(180,83,9,.055), transparent 25%)",
  ),
  blueprint: design(
    "#edf4fb",
    "#f8fbff",
    "#12334f",
    "#f9fcff",
    "#eef5fb",
    "#12334f",
    SANS,
    MONO,
    "1.66",
    "0.62em",
    "dashed",
    '"⌖"',
    "0",
    "none",
    "0.2rem",
    "dashed",
    "3px",
    "dashed",
    "0.15rem",
    "grid",
    "linear-gradient(rgba(29,78,137,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(29,78,137,.055) 1px, transparent 1px)",
  ),
  manuscript: design(
    "#f5eddb",
    "#fffaf0",
    "#392c1b",
    "#f8f1e2",
    "#f2e7d2",
    "#392c1b",
    SERIF,
    SERIF,
    "1.9",
    "0.86em",
    "double",
    '"❧"',
    "0",
    "none",
    "0.1rem",
    "double",
    "6px",
    "solid",
    "0.1rem",
    "ruled",
    "radial-gradient(ellipse at 5% 0, rgba(124,74,30,.08), transparent 36%)",
  ),
  newspaper: design(
    "#f0eee7",
    "#fbfaf6",
    "#171717",
    "#f8f6ef",
    "#efede5",
    "#171717",
    SERIF,
    SERIF,
    "1.58",
    "0.48em",
    "double",
    '"◆"',
    "0",
    "none",
    "0",
    "solid",
    "0",
    "double",
    "0",
    "editorial",
    "linear-gradient(180deg, rgba(20,20,20,.06), transparent 120px)",
  ),
  comic: design(
    "#fff5d8",
    "#fffdf5",
    "#211a12",
    "#fffaf0",
    "#fff0c7",
    "#211a12",
    ROUND,
    HAND,
    "1.72",
    "0.78em",
    "solid",
    '"✦"',
    "0.12rem",
    "rotate(-8deg)",
    "0.25rem",
    "solid",
    "5px",
    "solid",
    "0.35rem",
    "boxed",
    "radial-gradient(#d81e3f18 1.2px, transparent 1.3px)",
  ),
  botanical: design(
    "#f0f5eb",
    "#fbfdf8",
    "#263424",
    "#f9fbf5",
    "#eff5e9",
    "#263424",
    SERIF,
    SERIF,
    "1.84",
    "0.8em",
    "dotted",
    '"❀"',
    "50%",
    "none",
    "1.1rem",
    "solid",
    "2px",
    "dotted",
    "0.65rem",
    "soft",
    "radial-gradient(ellipse at 0 0, rgba(77,124,95,.07), transparent 40%)",
  ),
  terminal: design(
    "#0d1712",
    "#13231a",
    "#d5f5df",
    "#f6fbf7",
    "#e9f4ec",
    "#172b20",
    MONO,
    MONO,
    "1.68",
    "0.62em",
    "dashed",
    '">"',
    "0",
    "none",
    "0.15rem",
    "solid",
    "3px",
    "dashed",
    "0.15rem",
    "grid",
    "repeating-linear-gradient(0deg, rgba(47,191,113,.045) 0 1px, transparent 1px 22px)",
  ),
  minimalist: design(
    "#fafafa",
    "#fff",
    "#272b30",
    "#fff",
    "#fafafa",
    "#272b30",
    SANS,
    SANS,
    "1.82",
    "0.86em",
    "solid",
    '""',
    "0",
    "none",
    "0",
    "solid",
    "1px",
    "solid",
    "0",
    "minimal",
    "linear-gradient(180deg, #f7f8fa, transparent 25%)",
  ),
  retro: design(
    "#f7eddf",
    "#fff9ee",
    "#46301f",
    "#fbf3e7",
    "#f2e4d1",
    "#46301f",
    SERIF,
    ROUND,
    "1.82",
    "0.78em",
    "double",
    '"✺"',
    "50%",
    "none",
    "0.4rem",
    "solid",
    "4px",
    "solid",
    "0.35rem",
    "ruled",
    "repeating-linear-gradient(0deg, rgba(154,109,74,.035) 0 2px, transparent 2px 6px)",
  ),
  neon: design(
    "#111329",
    "#191d3a",
    "#f5f2ff",
    "#fffafd",
    "#f8edf7",
    "#291b2e",
    SANS,
    SANS,
    "1.7",
    "0.7em",
    "solid",
    '"✦"',
    "0.15rem",
    "rotate(45deg)",
    "0.7rem",
    "solid",
    "4px",
    "solid",
    "0.45rem",
    "boxed",
    "linear-gradient(135deg, rgba(255,0,110,.055), rgba(99,102,241,.04))",
  ),
  watercolor: design(
    "#f3f4ff",
    "#fff",
    "#30344a",
    "#fbfaff",
    "#f1f1fb",
    "#30344a",
    SERIF,
    SERIF,
    "1.86",
    "0.82em",
    "solid",
    '"≈"',
    "50%",
    "none",
    "1.2rem",
    "solid",
    "3px",
    "solid",
    "0.8rem",
    "soft",
    "radial-gradient(ellipse at 20% 12%, rgba(99,102,241,.07), transparent 44%), radial-gradient(ellipse at 90% 86%, rgba(8,145,178,.055), transparent 42%)",
  ),
  leather: design(
    "#2a211c",
    "#342820",
    "#f2e8d8",
    "#f6eee1",
    "#eadcc8",
    "#36291e",
    SERIF,
    SERIF,
    "1.82",
    "0.82em",
    "double",
    '"❖"',
    "0.1rem",
    "none",
    "0.2rem",
    "double",
    "6px",
    "solid",
    "0.15rem",
    "boxed",
    "repeating-linear-gradient(90deg, rgba(117,71,45,.025) 0 2px, transparent 2px 5px)",
  ),
  chalkboard: design(
    "#22312d",
    "#2b3b36",
    "#f2f3e8",
    "#f8faf5",
    "#edf0e8",
    "#26332d",
    HAND,
    HAND,
    "1.86",
    "0.8em",
    "dashed",
    '"✎"',
    "0.15rem",
    "rotate(-4deg)",
    "0.2rem",
    "dashed",
    "4px",
    "dashed",
    "0.2rem",
    "ruled",
    "repeating-linear-gradient(0deg, rgba(34,49,45,.025) 0 1px, transparent 1px 26px)",
  ),
  denim: design(
    "#e9eff8",
    "#f8faff",
    "#1f3450",
    "#f7f9fd",
    "#eaf0f8",
    "#1f3450",
    SANS,
    SANS,
    "1.76",
    "0.72em",
    "dashed",
    '"✚"',
    "0.2rem",
    "none",
    "0.45rem",
    "dashed",
    "3px",
    "dashed",
    "0.25rem",
    "boxed",
    "repeating-linear-gradient(0deg, rgba(0,61,122,.035) 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, rgba(0,61,122,.025) 0 1px, transparent 1px 4px)",
  ),
  marble: design(
    "#f2f2f2",
    "#fff",
    "#262626",
    "#fff",
    "#f2f2f2",
    "#262626",
    SERIF,
    SANS,
    "1.8",
    "0.76em",
    "double",
    '"◇"',
    "0",
    "rotate(45deg)",
    "0.3rem",
    "solid",
    "5px",
    "solid",
    "0.3rem",
    "minimal",
    "radial-gradient(ellipse at 35% 20%, rgba(44,44,44,.045), transparent 45%), radial-gradient(ellipse at 80% 75%, rgba(44,44,44,.035), transparent 45%)",
  ),
  "vintage-map": design(
    "#f3ead6",
    "#fbf5e8",
    "#47391f",
    "#f7efdf",
    "#efe4cb",
    "#47391f",
    SERIF,
    SERIF,
    "1.84",
    "0.8em",
    "dotted",
    '"⌖"',
    "50%",
    "none",
    "0.15rem",
    "dotted",
    "4px",
    "dotted",
    "0.1rem",
    "ruled",
    "repeating-linear-gradient(0deg, rgba(139,105,20,.035) 0 1px, transparent 1px 14px), repeating-linear-gradient(90deg, rgba(139,105,20,.025) 0 1px, transparent 1px 18px)",
  ),
  "forest-green": design(
    "#e9f1eb",
    "#f8fcf8",
    "#21382b",
    "#f6faf6",
    "#eaf3ec",
    "#21382b",
    SERIF,
    SANS,
    "1.82",
    "0.8em",
    "solid",
    '"♣"',
    "50%",
    "none",
    "0.8rem",
    "solid",
    "4px",
    "solid",
    "0.5rem",
    "soft",
    "linear-gradient(180deg, rgba(26,77,46,.07), transparent 42%)",
  ),
  sunset: design(
    "#f8eee9",
    "#fff9f5",
    "#482d34",
    "#fff9f4",
    "#f9eae1",
    "#482d34",
    ROUND,
    SANS,
    "1.78",
    "0.78em",
    "solid",
    '"☼"',
    "50%",
    "none",
    "1rem",
    "solid",
    "4px",
    "solid",
    "0.5rem",
    "soft",
    "linear-gradient(135deg, rgba(217,119,6,.06), rgba(76,29,149,.035))",
  ),
  ocean: design(
    "#eaf5f7",
    "#f8fdff",
    "#16353d",
    "#f7fcfd",
    "#eaf6f8",
    "#16353d",
    SANS,
    SERIF,
    "1.8",
    "0.8em",
    "solid",
    '"≈"',
    "50%",
    "none",
    "0.9rem",
    "solid",
    "4px",
    "solid",
    "0.55rem",
    "ruled",
    "repeating-linear-gradient(0deg, transparent 0 22px, rgba(8,145,178,.045) 23px, transparent 24px)",
  ),
  desert: design(
    "#f7eee5",
    "#fffaf5",
    "#493426",
    "#fcf6ef",
    "#f4e9dc",
    "#493426",
    SERIF,
    SANS,
    "1.86",
    "0.82em",
    "dotted",
    '"⌁"',
    "50%",
    "none",
    "0.35rem",
    "dashed",
    "3px",
    "dotted",
    "0.15rem",
    "ruled",
    "repeating-linear-gradient(180deg, rgba(198,124,78,.04) 0 1px, transparent 1px 18px)",
  ),
  arctic: design(
    "#eef8fb",
    "#fcfeff",
    "#173744",
    "#fbfeff",
    "#eff8fb",
    "#173744",
    SANS,
    SANS,
    "1.76",
    "0.7em",
    "solid",
    '"❄"',
    "0",
    "rotate(45deg)",
    "0.2rem",
    "solid",
    "3px",
    "solid",
    "0.2rem",
    "grid",
    "radial-gradient(circle, rgba(22,78,99,.04) 1px, transparent 1.3px)",
  ),
  autumn: design(
    "#f8eee4",
    "#fffaf4",
    "#472d21",
    "#fcf6ee",
    "#f7eadd",
    "#472d21",
    SERIF,
    SERIF,
    "1.84",
    "0.82em",
    "double",
    '"❧"',
    "50%",
    "none",
    "0.5rem",
    "solid",
    "4px",
    "solid",
    "0.3rem",
    "soft",
    "radial-gradient(circle, rgba(166,75,42,.045) 2px, transparent 2.5px)",
  ),
  "cherry-blossom": design(
    "#fff0f2",
    "#fffafd",
    "#482934",
    "#fff9fa",
    "#fff0f2",
    "#482934",
    SERIF,
    ROUND,
    "1.84",
    "0.84em",
    "dotted",
    '"❀"',
    "50%",
    "none",
    "1.1rem",
    "solid",
    "3px",
    "dotted",
    "0.8rem",
    "soft",
    "radial-gradient(ellipse at 15% 16%, rgba(225,29,72,.06), transparent 40%), radial-gradient(ellipse at 88% 82%, rgba(225,29,72,.045), transparent 40%)",
  ),
  concrete: design(
    "#eceeef",
    "#f8f9fa",
    "#292d32",
    "#f8f9fa",
    "#eceeef",
    "#292d32",
    SANS,
    MONO,
    "1.66",
    "0.62em",
    "solid",
    '"▪"',
    "0",
    "none",
    "0.1rem",
    "solid",
    "2px",
    "solid",
    "0.1rem",
    "grid",
    "radial-gradient(circle, rgba(75,85,99,.045) 1px, transparent 1.5px)",
  ),
  "gold-leaf": design(
    "#f7f0dc",
    "#fffaf0",
    "#3e321d",
    "#fffaf0",
    "#f4ebd2",
    "#3e321d",
    SERIF,
    SERIF,
    "1.84",
    "0.82em",
    "double",
    '"✦"',
    "50%",
    "none",
    "0.3rem",
    "double",
    "5px",
    "solid",
    "0.2rem",
    "boxed",
    "radial-gradient(circle at 8% 8%, rgba(184,134,11,.07), transparent 35%)",
  ),
  indigo: design(
    "#eef0fb",
    "#fbfbff",
    "#292d50",
    "#fafaff",
    "#eff0fb",
    "#292d50",
    SERIF,
    SANS,
    "1.78",
    "0.75em",
    "solid",
    '"✧"',
    "0.15rem",
    "rotate(45deg)",
    "0.7rem",
    "solid",
    "4px",
    "solid",
    "0.45rem",
    "boxed",
    "radial-gradient(circle, rgba(55,48,163,.04) 1px, transparent 1.5px)",
  ),
  coral: design(
    "#fff0eb",
    "#fffaf8",
    "#4a2e2c",
    "#fffaf7",
    "#fff0eb",
    "#4a2e2c",
    ROUND,
    SANS,
    "1.78",
    "0.78em",
    "solid",
    '"●"',
    "50%",
    "none",
    "1rem",
    "solid",
    "4px",
    "solid",
    "0.6rem",
    "soft",
    "radial-gradient(ellipse at 12% 18%, rgba(251,111,111,.06), transparent 42%)",
  ),
  sage: design(
    "#eff4ef",
    "#fbfdfb",
    "#2b3d31",
    "#fafcf9",
    "#eff4ef",
    "#2b3d31",
    SERIF,
    SANS,
    "1.84",
    "0.82em",
    "dotted",
    '"❋"',
    "50%",
    "none",
    "0.6rem",
    "dotted",
    "3px",
    "dotted",
    "0.45rem",
    "ruled",
    "repeating-linear-gradient(45deg, transparent 0 15px, rgba(107,142,113,.035) 16px 17px)",
  ),
  charcoal: design(
    "#20252b",
    "#2b3038",
    "#f0f2f4",
    "#f8f9fa",
    "#edf0f2",
    "#252a30",
    SANS,
    MONO,
    "1.7",
    "0.68em",
    "solid",
    '"▰"',
    "0",
    "none",
    "0.25rem",
    "solid",
    "4px",
    "solid",
    "0.2rem",
    "grid",
    "repeating-linear-gradient(0deg, rgba(31,41,55,.025) 0 1px, transparent 1px 20px)",
  ),
  mint: design(
    "#e9f8f4",
    "#f8fefa",
    "#1f3a35",
    "#f8fefa",
    "#eaf8f4",
    "#1f3a35",
    SANS,
    ROUND,
    "1.8",
    "0.78em",
    "solid",
    '"✦"',
    "50%",
    "none",
    "1rem",
    "solid",
    "4px",
    "solid",
    "0.7rem",
    "soft",
    "radial-gradient(ellipse at 0 50%, rgba(20,184,166,.055), transparent 43%), radial-gradient(ellipse at 100% 25%, rgba(20,184,166,.04), transparent 43%)",
  ),
  "burnt-sienna": design(
    "#f5eae2",
    "#fff9f5",
    "#482b20",
    "#fcf7f2",
    "#f4e8df",
    "#482b20",
    SERIF,
    ROUND,
    "1.86",
    "0.82em",
    "double",
    '"✧"',
    "0.1rem",
    "none",
    "0.25rem",
    "double",
    "5px",
    "solid",
    "0.2rem",
    "ruled",
    "repeating-linear-gradient(90deg, rgba(160,82,45,.025) 0 2px, transparent 2px 6px)",
  ),
} satisfies Record<ExamTheme, DocumentThemeDesign>;

export function isDocumentTheme(value: unknown): value is ExamTheme {
  return typeof value === "string" && Object.hasOwn(DOCUMENT_THEME_DESIGNS, value);
}

const themeHighlights = new Map<ExamTheme, { background: string; foreground: string }>();
const usedHighlightColors = new Set<string>();
for (const theme of EXAM_THEMES) {
  let background = mixTowardWhite(theme.accent, 0.82);
  let amount = 0.82;
  while (usedHighlightColors.has(background) && amount < 0.98) {
    amount = Math.min(0.98, amount + 0.01);
    background = mixTowardWhite(theme.accent, amount);
  }
  usedHighlightColors.add(background);
  themeHighlights.set(theme.id, { background, foreground: "#17212b" });
}

export function getDocumentThemeDesign(theme: ExamTheme): DocumentThemeDesign {
  return DOCUMENT_THEME_DESIGNS[theme];
}

export function getDocumentThemeLabel(theme: ExamTheme): string {
  return EXAM_THEMES.find((item) => item.id === theme)?.label ?? theme;
}

function mixTowardWhite(hex: string, whiteAmount: number): string {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  const mixed = channels.map((channel) =>
    Math.round(channel + (255 - channel) * whiteAmount)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${mixed.join("")}`;
}

function luminance(hex: string): number {
  const normalized = /^#[0-9a-f]{3}$/i.test(hex)
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const channels = [1, 3, 5].map((index) => parseInt(normalized.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

function contrastRatio(first: string, second: string): number {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

export function getDocumentHighlight(theme: ExamTheme) {
  return themeHighlights.get(theme) ?? { background: "#f1f3f5", foreground: "#17212b" };
}

export function documentHighlightContrast(theme: ExamTheme): number {
  const colors = getDocumentHighlight(theme);
  return contrastRatio(colors.background, colors.foreground);
}

export function documentThemeContrast(theme: ExamTheme, mode: "screen" | "paper"): number {
  const selected = DOCUMENT_THEME_DESIGNS[theme];
  return mode === "screen"
    ? contrastRatio(selected.screenInk, selected.screenSurface)
    : contrastRatio(selected.paperInk, selected.paperSurface);
}

const LIGHT_SAFE_TOKENS = {
  primary: "#c1282e",
  primaryForeground: "#ffffff",
  // Hover moves away from the label colour (darker under a white label),
  // matching the app tokens' rule in styles.css.
  primaryHover: "#9e2126",
  accent: "#6d28d9",
  accentForeground: "#ffffff",
  success: "#127a4a",
  successForeground: "#ffffff",
  warning: "#a05e0a",
  warningForeground: "#ffffff",
  destructive: "#b3261e",
  destructiveForeground: "#ffffff",
  destructiveHover: "#921f19",
  chart: ["#c1282e", "#6d28d9", "#2563eb", "#0f766e", "#db2777"],
};
/** The app dark --background (styles.css .dark), as hex for mixing. */
const APP_DARK_BACKGROUND = "#151310";

const DARK_SAFE_TOKENS = {
  primary: "#f1948a",
  primaryForeground: "#1b1610",
  // Hover moves away from the label colour (lighter over a dark label).
  primaryHover: "#f6aca4",
  accent: "#c4a1f5",
  accentForeground: "#1b1610",
  success: "#5fd3a5",
  successForeground: "#1b1610",
  warning: "#f2c14e",
  warningForeground: "#1b1610",
  destructive: "#ffa198",
  destructiveForeground: "#1b1610",
  destructiveHover: "#ffb5ae",
  chart: ["#f1948a", "#c4a1f5", "#8ab4f8", "#5fd3a5", "#f48fb1"],
};

function isHex(value: string): boolean {
  return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value.trim());
}

/**
 * Deepen/lighten a hex colour until it reads at AA (≥4.5:1) on EVERY
 * generated surface, not just the sheet surface: text tokens also sit on
 * --surface-2 (flowchart start/end branch text) and --surface-hover, which
 * are mixed toward the ink and so are always the harder background
 * (CodeRabbit, PR #78: dark classic --primary was 3.89:1 on --surface-2).
 * A colour already passing on all surfaces is returned untouched, so
 * palettes that already read keep their exact values.
 */
function readableOnSurfaces(color: string, surfaces: string[]): string {
  if (!isHex(color) || surfaces.some((surface) => !isHex(surface))) return color;
  const worst = (candidate: string) =>
    Math.min(...surfaces.map((surface) => contrastRatio(candidate, surface)));
  if (worst(color) >= 4.5) return color;
  // Move toward whichever endpoint reads better against the hardest
  // surface — black on light sheets, white on dark ones.
  const toward = worst("#000000") >= worst("#ffffff") ? "#000000" : "#ffffff";
  let current = normalizeHex(color);
  for (let step = 0; step < 40 && worst(current) < 4.5; step++) {
    current = mixSrgbHex(current, toward, 0.1);
  }
  return current;
}

/**
 * Contrast-safe highlight pair: keep the highlight ink (the reading ink)
 * and move the highlight background away from it until the pair reads at
 * AA. An imported white accent in a dark classic lesson produced ink
 * #e4e5e6 on background #6c6d6f — 4.11:1 (CodeRabbit, PR #78). Pairs
 * already passing are returned untouched.
 */
function readableHighlightBackground(background: string, ink: string): string {
  if (!isHex(background) || !isHex(ink)) return background;
  if (contrastRatio(background, ink) >= 4.5) return background;
  const toward = luminance(ink) > luminance(background) ? "#000000" : "#ffffff";
  let current = normalizeHex(background);
  for (let step = 0; step < 40 && contrastRatio(current, ink) < 4.5; step++) {
    current = mixSrgbHex(current, toward, 0.1);
  }
  return current;
}

/**
 * Label colour for a filled token: keep the palette's preferred
 * foreground while it reads at AA on the (possibly surface-adjusted)
 * fill, otherwise flip to whichever endpoint reads better — black or
 * white always clears 4.5:1 on any fill. Pinning these with their fills
 * matters when the document palette and the app mode disagree: a
 * terminal sheet in a light app pinned light-pink fills but inherited
 * the app's white destructive/success labels (~1.9:1, CodeRabbit PR #78).
 */
function readableForeground(fill: string, preferred: string): string {
  if (!isHex(fill) || contrastRatio(preferred, fill) >= 4.5) return preferred;
  return contrastRatio("#000000", fill) >= contrastRatio("#ffffff", fill) ? "#000000" : "#ffffff";
}

/**
 * Hover fill for a filled token: the adjusted fill moved away from its
 * label colour, then checked against the label AND every generated
 * surface (hover is also text — `hover:text-primary-hover`). Deriving
 * from the adjusted fill, not inheriting the app's hover token, is the
 * fix for the terminal-in-light-app hover at ~2.04:1 (CodeRabbit PR #78).
 */
function readableHover(fill: string, foreground: string, surfaces: string[]): string {
  if (!isHex(fill)) return fill;
  const away = luminance(foreground) > luminance(fill) ? "#000000" : "#ffffff";
  return readableOnSurfaces(mixSrgbHex(fill, away, 0.16), [foreground, ...surfaces]);
}

function appIsDark(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

export function documentThemeStyle(
  theme: ExamTheme,
  mode: "screen" | "paper" = "screen",
  accent?: string,
  options?: { appDark?: boolean },
): CSSProperties {
  const selected = DOCUMENT_THEME_DESIGNS[theme];
  const highlight = getDocumentHighlight(theme);
  const rawAccent = accent ?? EXAM_THEMES.find((item) => item.id === theme)?.accent ?? "#3b5bdb";
  let page = mode === "paper" ? selected.paperPage : selected.screenPage;
  let surface = mode === "paper" ? selected.paperSurface : selected.screenSurface;
  let ink = mode === "paper" ? selected.paperInk : selected.screenInk;
  let pattern = mode === "paper" && theme === "classic" ? "none" : selected.pagePattern;
  let highlightBg = highlight.background;
  let highlightInk = highlight.foreground;
  // Dark app: the sheet is not a box at all (Fred, 16 Dec 2026: "the
  // content's in this like grey box, why?" — then, stronger, anything
  // inside a box must match the background exactly or not be boxed).
  // The derived night palette sat at #26282a/#3f4144 cool grey on the
  // warm #151310 app background. Now page and surface ARE the app dark
  // background (oklch(0.188 0.007 75) in styles.css) for every document
  // theme, native dark ones included; the theme keeps its fonts,
  // ornaments, accent and (light) ink identity. Light app and
  // paper/print mode are untouched.
  const darkApp = mode === "screen" && (options?.appDark ?? appIsDark());
  if (darkApp) {
    if (luminance(page) > 0.18) {
      ink = mixSrgbHex(selected.screenInk, "#ffffff", 0.88);
    }
    page = APP_DARK_BACKGROUND;
    surface = APP_DARK_BACKGROUND;
    pattern = "none";
    highlightBg = isHex(rawAccent) ? mixSrgbHex(rawAccent, page, 0.68) : page;
    highlightInk = ink;
  }
  // Inset steps blend too in a dark app: surface-2 is the background
  // itself, hover keeps a whisper of lift for interactive feedback.
  const surface2 = darkApp ? surface : mixSrgbHex(surface, ink, 0.06);
  const surfaceHover = darkApp ? mixSrgbHex(surface, ink, 0.08) : mixSrgbHex(surface, ink, 0.12);
  // Every surface generated text can sit on. Screen text tokens are
  // checked against all of them (see readableOnSurfaces); paper/print
  // keeps its exact palette, as before.
  const surfaces = [page, surface, surface2, surfaceHover];
  const screen = mode === "screen";
  const rawInk = ink;
  if (screen) ink = readableOnSurfaces(ink, surfaces);
  const muted =
    mode === "paper"
      ? // Derived from the theme's own ink (was one grey-blue #596273 for
        // all 35 themes, clashing with warm/green/brown papers), then
        // deepened until AA on the paper surfaces.
        readableOnSurfaces(mixSrgbHex(selected.paperInk, selected.paperPage, 0.34), surfaces)
      : readableOnSurfaces(mixSrgbHex(rawInk, page, 0.24), surfaces);
  // Accent is text AND a flat block behind page-coloured labels (exam
  // masthead/number chips), so it must clear AA against the page in
  // paper mode too — raw gold/sage accents did not.
  const documentAccent = readableOnSurfaces(rawAccent, surfaces);
  if (screen) highlightBg = readableHighlightBackground(highlightBg, highlightInk);
  // Pin the app tokens interactive islands inside the sheet read
  // (.panel, bg-surface, inputs, buttons, blocks, checkpoints) to the
  // document palette. Without this they resolved to app-theme surfaces
  // under document ink — measured ~1.1:1 in dark mode.
  const baseTokens = luminance(page) > 0.18 ? LIGHT_SAFE_TOKENS : DARK_SAFE_TOKENS;
  const tokens = screen
    ? (() => {
        const primary = readableOnSurfaces(baseTokens.primary, surfaces);
        const accent = readableOnSurfaces(baseTokens.accent, surfaces);
        const success = readableOnSurfaces(baseTokens.success, surfaces);
        const warning = readableOnSurfaces(baseTokens.warning, surfaces);
        const destructive = readableOnSurfaces(baseTokens.destructive, surfaces);
        const primaryForeground = readableForeground(primary, baseTokens.primaryForeground);
        const destructiveForeground = readableForeground(
          destructive,
          baseTokens.destructiveForeground,
        );
        return {
          ...baseTokens,
          primary,
          primaryForeground,
          primaryHover: readableHover(primary, primaryForeground, surfaces),
          accent,
          accentForeground: readableForeground(accent, baseTokens.accentForeground),
          success,
          successForeground: readableForeground(success, baseTokens.successForeground),
          warning,
          warningForeground: readableForeground(warning, baseTokens.warningForeground),
          destructive,
          destructiveForeground,
          destructiveHover: readableHover(destructive, destructiveForeground, surfaces),
        };
      })()
    : baseTokens;
  const pins: Record<string, string> = {
    "--background": page,
    "--foreground": ink,
    "--surface": surface,
    "--surface-2": surface2,
    "--surface-hover": surfaceHover,
    "--card": surface,
    "--card-foreground": ink,
    "--popover": surface,
    "--popover-foreground": ink,
    "--secondary": surface2,
    "--secondary-foreground": ink,
    "--muted": surface2,
    "--muted-foreground": muted,
    "--border": inkAlpha(ink, 25),
    "--input": inkAlpha(ink, 45),
    "--primary": tokens.primary,
    "--primary-foreground": tokens.primaryForeground,
    // Hover and status label tokens are pinned with their fills: left
    // unpinned they inherited the app mode's values, which disagree
    // with a document palette from the other mode (terminal sheet in a
    // light app: ~2:1 hover and Delete-module labels).
    "--primary-hover": tokens.primaryHover,
    "--accent": tokens.accent,
    "--accent-foreground": tokens.accentForeground,
    "--success": tokens.success,
    "--success-foreground": tokens.successForeground,
    "--warning": tokens.warning,
    "--warning-foreground": tokens.warningForeground,
    "--destructive": tokens.destructive,
    "--destructive-foreground": tokens.destructiveForeground,
    "--destructive-hover": tokens.destructiveHover,
    "--chart-1": tokens.chart[0]!,
    "--chart-2": tokens.chart[1]!,
    "--chart-3": tokens.chart[2]!,
    "--chart-4": tokens.chart[3]!,
    "--chart-5": tokens.chart[4]!,
  };
  for (const key of Object.keys(pins)) {
    pins[`--color-${key.slice(2)}`] = pins[key]!;
  }
  return {
    ...documentInkAlphaVars(ink),
    ...pins,
    "--document-page": page,
    "--document-surface": surface,
    "--document-ink": ink,
    "--document-muted": muted,
    "--document-body-font": selected.bodyFont,
    "--document-heading-font": selected.headingFont,
    "--document-line-height": selected.lineHeight,
    "--document-paragraph-gap": selected.paragraphGap,
    "--document-title-rule": `${theme === "classic" && mode !== "paper" ? "3px" : "2px"} ${selected.titleRule} var(--document-accent)`,
    // Neo-brutalist extras (classic carries them; other themes get inert
    // values so consumers can use the vars unconditionally).
    "--document-accent-2": theme === "classic" ? (darkApp ? "#c4a1f5" : "#8a4ada") : documentAccent,
    "--document-brand-lemon": DOCUMENT_BRAND_LEMON,
    "--document-brand-stripe":
      theme === "classic"
        ? "linear-gradient(90deg, var(--document-accent) 0 42%, var(--document-brand-lemon) 42% 72%, var(--document-accent-2) 72% 100%)"
        : "none",
    "--document-rule-width": theme === "classic" && mode !== "paper" ? "3px" : "2px",
    "--document-shadow":
      mode === "paper"
        ? "none"
        : theme === "classic"
          ? darkApp
            ? "4px 4px 0 rgba(252, 249, 243, 0.28)"
            : "4px 4px 0 #1b1610"
          : "none",
    "--document-mono-font": KNOWLY_MONO_FONT,
    // Flat-block pair for banners/chips. Light: ink block, page text.
    // Dark app: a deep tinted block with light text — inverting the ink
    // produced full-width near-white glare strips (design gauntlet).
    "--document-block": darkApp ? mixSrgbHex(page, rawAccent, 0.28) : ink,
    "--document-block-ink": darkApp ? ink : page,
    // Accent block keeps the saturated brand colour in dark mode too:
    // coral behind cream text is already AA; lightening it to pass as
    // *text* on dark washed it to salmon.
    "--document-accent-block": theme === "classic" ? DOCUMENT_BRAND_CORAL : documentAccent,
    "--document-accent-block-ink": theme === "classic" ? "#fcf9f3" : page,
    "--document-heading-marker": selected.headingMarker,
    "--document-marker-shape": selected.markerShape,
    "--document-marker-transform": selected.markerTransform,
    "--document-callout-radius": selected.calloutRadius,
    "--document-callout-border": selected.calloutBorder,
    "--document-quote-border": selected.quoteBorder,
    "--document-quote-style": selected.quoteStyle,
    "--document-code-radius": selected.codeRadius,
    "--document-table-style": selected.tableStyle,
    "--document-accent": documentAccent,
    "--document-highlight": highlightBg,
    "--document-highlight-ink": highlightInk,
    backgroundImage: pattern,
    ...(theme === "classic" && pattern !== "none" ? { backgroundSize: "32px 32px" } : {}),
    backgroundColor: page,
    color: ink,
  } as CSSProperties;
}
