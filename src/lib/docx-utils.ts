/**
 * Shared utilities for DOCX export pipeline.
 * Extracted to eliminate duplication between course-docx.ts and exam-docx.ts
 */

import { ShadingType, TextRun, type IBorderOptions, type IRunOptions } from "docx";
import { downloadOrShare, type DownloadResult } from "@/lib/download-or-share";

const GRAY_LIGHT = "94A3B8";

/**
 * `rgb(12, 34, 56)` and `color(srgb 0.1 0.2 0.3)` → `0C2238`.
 * Converts computed CSS colors to hex for use in docx library.
 */
export function computedColorToHex(value: string): string | null {
  const toHex = (channel: number) =>
    Math.max(0, Math.min(255, Math.round(channel)))
      .toString(16)
      .padStart(2, "0");

  // Handle rgb() and rgba()
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const [r, g, b] = rgb[1]!
      .split(/[,\s/]+/)
      .filter(Boolean)
      .map(Number);
    if ([r, g, b].some((channel) => !Number.isFinite(channel))) return null;
    return `${toHex(r!)}${toHex(g!)}${toHex(b!)}`.toUpperCase();
  }

  // Handle color(srgb ...)
  const srgb = /^color\(\s*srgb\s+([^)]+)\)$/i.exec(value);
  if (srgb) {
    const parts = srgb[1]!.trim().split(/\s+/).map(Number);
    if (parts.length < 3 || parts.some((channel) => !Number.isFinite(channel))) return null;
    return `${toHex(parts[0]! * 255)}${toHex(parts[1]! * 255)}${toHex(parts[2]! * 255)}`.toUpperCase();
  }

  return null;
}

/**
 * Light-theme hex for the app tokens a DOCX export can meet. resolveHex
 * probes a <span> on document.body, so a var(--deck-*) colour would
 * otherwise resolve to whatever the app theme is right now — the same
 * content exported in dark mode would come out with dark-theme colours.
 * A DOCX is a printed document: it always uses the light pair, whatever
 * the app theme is. (Values are the :root oklch tokens converted to
 * sRGB; recompute them if the light tokens change.)
 */
const LIGHT_TOKEN_HEX: Record<string, string> = {
  "--deck-1": "C1282E",
  "--deck-2": "8A4ADA",
  "--deck-3": "60A5FA",
  "--deck-4": "007750",
  "--deck-5": "EC4899",
  "--deck-6": "9A6500",
  "--primary": "C1282E",
  "--accent": "8A4ADA",
  "--success": "007750",
  "--warning": "9A6500",
  "--destructive": "C0272D",
  "--foreground": "1B1610",
  "--muted-foreground": "5A5249",
  "--card": "FFFFFF",
  "--background": "FCF9F3",
  "--surface": "FFFFFF",
  "--secondary": "F2EDE2",
};

/**
 * docx rejects anything but a six-digit hex colour, and every identity colour in
 * this app is a CSS token (`var(--deck-3)`) or a `color-mix()`. Resolve those to
 * real channels through the browser before they reach a shading or a text run.
 */
export function resolveHex(color: string | undefined, fallback = "3B5BDB"): string {
  const raw = (color ?? "").trim();
  if (!raw) return fallback;

  // Handle shorthand hex
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(raw);
  if (short)
    return `${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();

  // Handle full hex
  const full = /^#([0-9a-f]{6})$/i.exec(raw);
  if (full) return full[1]!.toUpperCase();

  // Handle bare hex (no #)
  const bare = /^([0-9a-f]{6})$/i.exec(raw);
  if (bare) return bare[1]!.toUpperCase();

  // A var(--token) colour resolves to its LIGHT value from the map, never
  // the DOM probe below — the probe would return the current app theme's
  // value, so the same content exported in dark mode would come out with
  // dark colours. An unknown token (or a var() with a complex fallback)
  // falls through to the probe.
  const token = /^var\(\s*(--[a-z0-9-]+)\s*(?:,[^)]*)?\)$/i.exec(raw);
  if (token) {
    const light = LIGHT_TOKEN_HEX[token[1]!];
    if (light) return light;
  }

  // Try to resolve via DOM if available
  if (typeof document === "undefined") return fallback;
  const probe = document.createElement("span");
  probe.style.color = raw;
  if (!probe.style.color) return fallback;

  probe.style.display = "none";
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return computedColorToHex(computed) ?? fallback;
}

/**
 * Blend a hex color toward white — used for callout fills.
 */
export function tint(color: string, amount: number): string {
  const value = resolveHex(color);
  const mixed = (index: number) => {
    const channel = parseInt(value.slice(index, index + 2), 16);
    return Math.round(channel + (255 - channel) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `${mixed(0)}${mixed(2)}${mixed(4)}`;
}

/**
 * Convert pixels to twips (1/20th of a point)
 * Used for docx measurements.
 */
export const px = (value: number) => Math.round(value * 15);

/**
 * Callout tone definitions for different callout types
 */
export interface CalloutTone {
  from: string;
  label: string;
  border: string;
}

export const CALLOUT_TONES: Record<string, CalloutTone> = {
  info: { from: "334155", label: "0F172A", border: GRAY_LIGHT },
  tip: { from: "334155", label: "0F172A", border: GRAY_LIGHT },
  warning: { from: "B45309", label: "92400E", border: "F59E0B" },
  definition: { from: "2563EB", label: "1E3A8A", border: "3B82F6" },
  example: { from: "059669", label: "065F46", border: "10B981" },
};

export interface FlowStyle {
  /** shading fill applied to plain paragraphs (callout bodies) */
  fill?: string;
  borderColor?: string;
  italics?: boolean;
}

export interface Shading {
  type: typeof ShadingType.CLEAR;
  fill: string;
}

export interface BorderLeft {
  left: IBorderOptions;
}

/**
 * Create a text run with common styling.
 * Useful for consistent formatting across the document.
 */
export function styledRun(
  text: string,
  options: Omit<IRunOptions, "text" | "children" | "break"> = {},
): TextRun {
  return new TextRun({
    text,
    ...options,
  });
}

/* ================================================================== *
 * DOCX export helpers (bug bash 3)
 * ================================================================== */

export { seededShuffle } from "./question-display";

/**
 * The one filename sanitizer for every DOCX download (exam, course and
 * module routes all use this — previously the course/module routes each
 * inlined the same regex and the exam route sanitized nothing). Replaces
 * characters Windows/macOS reject in filenames with "-", strips control
 * characters, and caps the title part at `maxLength` characters so long
 * titles cannot exceed filesystem limits. Returns `fallback` when nothing
 * usable remains.
 */
export function sanitizeDocxFilename(
  title: string,
  fallback = "document",
  maxLength = 100,
): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]+/g, "-")
    // eslint-disable-next-line no-control-regex -- stripping control chars from filenames is the point
    .replace(/[\x00-\x1f\x7f]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.-]+|[.-]+$/g, "");
  const capped =
    cleaned.length > maxLength
      ? cleaned
          .slice(0, maxLength)
          .trim()
          .replace(/[.-]+$/g, "")
      : cleaned;
  return capped || fallback;
}

/** Truncate `text` to `maxChars` characters, ending with an ellipsis. */
export function truncateWithEllipsis(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return "…".slice(0, Math.max(0, maxChars));
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * How many footer characters fit on one line: the footer font is
 * `fontSizeHalfPoints` half-points, an average glyph is ~0.5em wide, and
 * room is reserved for the page number at the right tab stop.
 */
export function footerTextBudget(contentWidthTwips: number, fontSizeHalfPoints: number): number {
  return Math.max(20, Math.floor(contentWidthTwips / (fontSizeHalfPoints * 5)) - 12);
}

/** True when `text` contains Hebrew/Arabic-script characters (RTL content). */
export function containsRtl(text: string): boolean {
  return /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/.test(text);
}

/**
 * Scale dimensions down so neither side exceeds `maxDimension` (default
 * 1200 px) while preserving aspect ratio; images already within the budget
 * are returned unchanged.
 */
export function fitImageDimensions(
  width: number,
  height: number,
  maxDimension = 1200,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Rough pre-build size estimate for a DOCX export, so the export can warn
 * about a very large file before the whole document graph is built in
 * memory. The `docx` library has no streaming path, so this is an estimate,
 * not a cap: ~60 KB of package/styles/art overhead, ~2 KB per question,
 * ~2 bytes per character of lesson text, plus the raw image bytes (which
 * M1 downscaling shrinks before embedding).
 */
export function estimateDocxBytes(args: {
  questionCount: number;
  imageBytes?: number;
  textChars?: number;
}): number {
  return (
    60_000 +
    args.questionCount * 2_000 +
    (args.imageBytes ?? 0) +
    Math.round((args.textChars ?? 0) * 2)
  );
}

/** Warn (via `onStatus`) when an export is estimated to be very large. */
export const DOCX_SIZE_WARNING_BYTES = 10_000_000;

/* ================================================================== *
 * Heavy-document robustness (bug bash 3, follow-up)
 * ================================================================== */

/**
 * Yield back to the event loop with a real macrotask (`setTimeout(0)`), so
 * a long export lets the tab paint, lets status text update, and lets a
 * cancel click land. `requestAnimationFrame` is deliberately NOT used: it
 * does not exist in workers and it costs a frame (~16 ms) per yield.
 * Awaiting this only ever yields to microtasks would not unblock the tab,
 * which is exactly what killed 500-page exports before.
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Thrown when the user cancels an in-flight export via an AbortSignal. */
export class DocxExportAbortedError extends Error {
  constructor() {
    super("Word export cancelled");
    this.name = "DocxExportAbortedError";
  }
}

/** Throw `DocxExportAbortedError` when `signal` has been aborted. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DocxExportAbortedError();
}

/**
 * Per-image byte budget, enforced AFTER downscale/re-encode: an image that
 * is still bigger than this becomes a placeholder + warning, never a failed
 * export. 2 MB is generous for a 1200 px image at print resolution.
 */
export const DOCX_MAX_IMAGE_BYTES = 2_000_000;

/** Total embedded-image budget for one export (default 20 MB). */
export const DOCX_TOTAL_IMAGE_BYTES = 20_000_000;

/**
 * Raw image bytes above this are never even decoded: decoding a monster
 * photo into a bitmap (`width × height × 4` bytes) is the fastest way to
 * blow the tab's memory, and no image that big survives the 1200 px
 * downscale intact anyway. Such images become placeholders + warnings.
 */
export const DOCX_IMAGE_DECODE_LIMIT_BYTES = 32_000_000;

/** Above this estimate the exporter suggests the per-module split export. */
export const DOCX_SPLIT_RECOMMENDED_BYTES = 25_000_000;

/**
 * Running total of embedded image bytes for one export. `tryReserve`
 * returns false (without recording anything) once the budget is spent, so
 * the caller can downgrade that image to a placeholder instead.
 */
export class DocxImageBudget {
  private usedBytes = 0;
  constructor(readonly totalBytes: number = DOCX_TOTAL_IMAGE_BYTES) {}
  get used(): number {
    return this.usedBytes;
  }
  get remaining(): number {
    return Math.max(0, this.totalBytes - this.usedBytes);
  }
  tryReserve(bytes: number): boolean {
    if (!(bytes >= 0) || this.usedBytes + bytes > this.totalBytes) return false;
    this.usedBytes += bytes;
    return true;
  }
}

export interface DocxExportEstimate {
  /** Rough total package size in bytes (see `estimateDocxBytes`). */
  bytes: number;
  questionCount: number;
  blockCount: number;
  textChars: number;
  imageBytes: number;
  /** True when the export is big enough that the per-module split is worth offering. */
  splitRecommended: boolean;
}

/**
 * Full preflight estimate for an export: the byte estimate plus the counts
 * behind it, so the UI can warn ("~34 MB · 1,240 questions") and offer the
 * split export before any work starts.
 */
export function estimateDocxExport(args: {
  questionCount: number;
  blockCount?: number;
  imageBytes?: number;
  textChars?: number;
}): DocxExportEstimate {
  const bytes = estimateDocxBytes(args) + (args.blockCount ?? 0) * 500;
  return {
    bytes,
    questionCount: args.questionCount,
    blockCount: args.blockCount ?? 0,
    textChars: args.textChars ?? 0,
    imageBytes: args.imageBytes ?? 0,
    splitRecommended: bytes > DOCX_SPLIT_RECOMMENDED_BYTES,
  };
}

/**
 * Trigger a browser download of a blob. On iOS / Android WebView the
 * `download` attribute is ignored, so this goes through the native share
 * sheet there instead (see `downloadOrShare`); desktop behaviour is the
 * unchanged anchor download. Returns whether the file was shared,
 * downloaded, or the user dismissed the share sheet.
 */
export function downloadBlob(blob: Blob, filename: string): Promise<DownloadResult> {
  return downloadOrShare(blob, filename);
}
