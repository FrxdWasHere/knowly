/**
 * Print Studio parity base layer.
 *
 * Every print subdivision (Deck Print, Exam Print, Module, Course,
 * Cheat Sheet, Flashcard) asks the same base questions first — theme,
 * palette, print style, paper, orientation, margins, font size,
 * density, footer/header, answer key — then its own type-unique
 * options. This module is the shared memory for that base layer: a
 * change in one subdivision is saved here and applied when another
 * subdivision mounts, so switching tabs never resets the paper setup.
 * Type-unique options stay in each studio's own saved options and are
 * never touched by the base layer.
 */
import { EXAM_PALETTES, EXAM_THEMES, type ExamPaletteId, type ExamTheme } from "@/lib/exam-print";
import {
  CUSTOM_PAPER_DEFAULT,
  normalizeCustomPaperSize,
  normalizeFontSizePt,
  normalizePrintMargins,
  normalizeSpacing,
  PAPER_SIZE_OPTIONS,
  PRINT_MARGIN_HALF_INCH_MM,
  SPACING_DEFAULT,
  type CustomPaperSize,
  type PaperFooterStyle,
  type PaperColumns,
  type PaperOrientation,
  type PaperSizeId,
  type PrintMarginsMm,
} from "@/lib/print-options";

export const STORAGE_KEY_PRINT_BASE = "knowly.print-base.v1";

export interface PrintBaseSettings {
  theme: ExamTheme;
  palette: ExamPaletteId | "theme";
  printStyle: "design" | "friendly";
  paper: PaperSizeId;
  orientation: PaperOrientation;
  margins: PrintMarginsMm;
  customPaper: CustomPaperSize;
  /** Unset = each studio's font-scale preset rules. */
  fontSizePt?: number;
  /** Density as spacing percent (60 dense – 150 roomy). */
  spacing: number;
  footerStyle: PaperFooterStyle;
  runningHeader: boolean;
  includeAnswerKey: boolean;
  /** Flowing-document columns (1 classic, 2 newspaper). Flashcard N-up grid is its own geometry and opts out. */
  columns: PaperColumns;
}

export const defaultPrintBaseSettings: PrintBaseSettings = {
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  paper: "a4",
  orientation: "portrait",
  margins: {
    top: PRINT_MARGIN_HALF_INCH_MM,
    right: PRINT_MARGIN_HALF_INCH_MM,
    bottom: PRINT_MARGIN_HALF_INCH_MM,
    left: PRINT_MARGIN_HALF_INCH_MM,
  },
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
  spacing: SPACING_DEFAULT,
  footerStyle: "count",
  runningHeader: true,
  includeAnswerKey: true,
  columns: 1,
};

const THEME_IDS = new Set(EXAM_THEMES.map((t) => t.id));
const PAPER_IDS = new Set(PAPER_SIZE_OPTIONS.map((p) => p.id));
const FOOTER_IDS = new Set(["count", "of", "plain", "none"]);

const PALETTE_IDS = new Set<string>(["theme", ...EXAM_PALETTES.map((p) => p.id)]);

/**
 * Coerce an unknown saved blob into a PARTIAL base: only fields that
 * were explicitly set (and valid) survive. Unset fields stay unset so
 * applying the base never overwrites a studio's own saved setup with
 * defaults the user never chose.
 */
export function normalizePrintBase(value: unknown): Partial<PrintBaseSettings> {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const out: Partial<PrintBaseSettings> = {};
  if (THEME_IDS.has(raw.theme as ExamTheme)) out.theme = raw.theme as ExamTheme;
  if (typeof raw.palette === "string" && PALETTE_IDS.has(raw.palette))
    out.palette = raw.palette as ExamPaletteId | "theme";
  if (raw.printStyle === "design" || raw.printStyle === "friendly") out.printStyle = raw.printStyle;
  if (PAPER_IDS.has(raw.paper as PaperSizeId)) out.paper = raw.paper as PaperSizeId;
  if (raw.orientation === "portrait" || raw.orientation === "landscape")
    out.orientation = raw.orientation;
  // Only a real margin value counts as explicitly set: a corrupt blob
  // (string/null) must stay unset, not default-fill into an explicit
  // half-inch that overwrites the studio's saved margins on mount.
  if (
    (typeof raw.margins === "number" && Number.isFinite(raw.margins)) ||
    (typeof raw.margins === "object" && raw.margins !== null)
  )
    out.margins = normalizePrintMargins(raw.margins, PRINT_MARGIN_HALF_INCH_MM);
  if (typeof raw.customPaper === "object" && raw.customPaper !== null)
    out.customPaper = normalizeCustomPaperSize(raw.customPaper);
  const pt = normalizeFontSizePt(raw.fontSizePt);
  if (pt !== undefined) out.fontSizePt = pt;
  if (typeof raw.spacing === "number" && Number.isFinite(raw.spacing))
    out.spacing = normalizeSpacing(raw.spacing);
  if (FOOTER_IDS.has(raw.footerStyle as string))
    out.footerStyle = raw.footerStyle as PaperFooterStyle;
  if (typeof raw.runningHeader === "boolean") out.runningHeader = raw.runningHeader;
  if (typeof raw.includeAnswerKey === "boolean") out.includeAnswerKey = raw.includeAnswerKey;
  if (raw.columns === 1 || raw.columns === 2) out.columns = raw.columns;
  return out;
}

/** Explicitly-set base fields, or null when nothing was ever set. */
export function loadPrintBase(): Partial<PrintBaseSettings> | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PRINT_BASE);
    if (!raw) return null;
    const base = normalizePrintBase(JSON.parse(raw));
    return Object.keys(base).length > 0 ? base : null;
  } catch {
    return null;
  }
}

export function savePrintBase(settings: Partial<PrintBaseSettings>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_PRINT_BASE, JSON.stringify(settings));
  } catch {
    // Storage full/blocked: in-memory studio state still applies.
  }
}

/**
 * Merge a partial change into the saved base. A field explicitly set
 * to undefined is cleared. Returns the full stored partial.
 */
export function patchPrintBase(partial: Partial<PrintBaseSettings>): Partial<PrintBaseSettings> {
  const next: Record<string, unknown> = { ...(loadPrintBase() ?? {}) };
  for (const [key, value] of Object.entries(partial)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  const normalized = normalizePrintBase(next);
  savePrintBase(normalized);
  return normalized;
}

/** Fields every studio's options object may carry from the base layer. */
export interface PrintBaseFields {
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: "design" | "friendly";
  paper?: PaperSizeId;
  orientation?: PaperOrientation;
  margins?: PrintMarginsMm;
  customPaper?: CustomPaperSize;
  fontSizePt?: number;
  spacing?: number;
  footerStyle?: PaperFooterStyle;
  runningHeader?: boolean;
  includeAnswerKey?: boolean;
  columns?: PaperColumns;
}

/**
 * Project the base layer onto a studio's options, honouring which base
 * fields that studio actually supports (capabilities). Unsupported
 * fields are left out entirely so type-unique behaviour is untouched.
 */
export function basePatchFor(
  base: Partial<PrintBaseSettings>,
  capabilities: Partial<Record<keyof PrintBaseSettings, boolean>>,
): PrintBaseFields {
  const patch: PrintBaseFields = {};
  const take = <K extends keyof PrintBaseSettings>(key: K, optIn = false) => {
    const allowed = optIn ? capabilities[key] === true : capabilities[key] !== false;
    if (allowed && base[key] !== undefined) {
      (patch as Record<string, unknown>)[key] = base[key];
    }
  };
  take("theme");
  take("palette");
  take("printStyle");
  take("paper");
  take("orientation");
  take("margins");
  take("customPaper");
  take("fontSizePt");
  take("spacing", true);
  take("footerStyle", true);
  take("runningHeader", true);
  take("includeAnswerKey", true);
  take("columns", true);
  return patch;
}

/** Extract the base-layer fields present in a studio options object. */
export function baseFieldsFrom(options: PrintBaseFields): Partial<PrintBaseSettings> {
  const out: Partial<PrintBaseSettings> = {};
  if (options.theme !== undefined) out.theme = options.theme;
  if (options.palette !== undefined) out.palette = options.palette;
  if (options.printStyle !== undefined) out.printStyle = options.printStyle;
  if (options.paper !== undefined) out.paper = options.paper;
  if (options.orientation !== undefined) out.orientation = options.orientation;
  if (options.margins !== undefined) out.margins = options.margins;
  if (options.customPaper !== undefined) out.customPaper = options.customPaper;
  if (options.fontSizePt !== undefined) out.fontSizePt = options.fontSizePt;
  // Deck/Cheat density is the string "compact" | "roomy" in their own
  // options; only the numeric spacing percent is a base field.
  if (typeof options.spacing === "number" && Number.isFinite(options.spacing))
    out.spacing = options.spacing;
  if (options.footerStyle !== undefined) out.footerStyle = options.footerStyle;
  if (options.runningHeader !== undefined) out.runningHeader = options.runningHeader;
  if (options.includeAnswerKey !== undefined) out.includeAnswerKey = options.includeAnswerKey;
  if (options.columns === 1 || options.columns === 2) out.columns = options.columns;
  return out;
}
