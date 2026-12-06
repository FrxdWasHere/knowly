import { createId } from "./id";
import { NOTE_COLORS } from "./notes/types";

/**
 * Cheat sheets: dense one-page revision cards. Deliberately small — a sheet
 * is a title plus short titled sections, each a tight list of key points.
 * It is a reference card, not a second notebook editor: points are plain
 * text (with `**bold**` inline), there is no freeform canvas, no
 * handwriting, and no deck/course linking.
 *
 * Storage: `AppState.cheatSheets` — the same local-first blob as decks,
 * modules and papers, so no new backend table and no migration. Old saves
 * simply get `[]` from DEFAULT_STATE.
 */

export interface CheatSheetPoint {
  id: string;
  text: string;
}

export interface CheatSheetSection {
  id: string;
  title: string;
  points: CheatSheetPoint[];
}

export interface CheatSheet {
  id: string;
  title: string;
  subject: string;
  color: string;
  sections: CheatSheetSection[];
  createdAt: number;
  updatedAt: number;
}

/** The palette cheat sheets share with notebooks. */
export const CHEAT_SHEET_COLORS = NOTE_COLORS;

/** How many sections a fresh sheet starts with. */
export const CHEAT_SHEET_STARTER_SECTIONS = 3;

/**
 * Size caps — a cheat sheet is a dense one-page card, not a notebook. These
 * are the same maxima the Forge prompt and sliders already use
 * (see `cheat-sheet-prompt.ts`: the prompt clamp, the sliders and the
 * import validation all agree on these numbers). The editor add-handlers
 * and `validateCheatSheetJson` enforce them; anything bigger is trimmed
 * with a warning instead of silently sprawling.
 */
export const CHEAT_SHEET_MAX_SECTIONS = 20;
export const CHEAT_SHEET_MAX_POINTS_PER_SECTION = 15;

/**
 * True when the sheet no longer fits the one-card idea: more sections
 * than the cap, a section with more points than the cap, or more points
 * in total than the caps allow. The print studio shows a "won't fit one
 * page" hint for these sheets instead of letting them sprawl silently.
 */
export function cheatSheetExceedsPageBudget(sheet: CheatSheet): boolean {
  if (sheet.sections.length > CHEAT_SHEET_MAX_SECTIONS) return true;
  const points = sheet.sections.flatMap((section) => section.points);
  if (points.length > CHEAT_SHEET_MAX_SECTIONS * CHEAT_SHEET_MAX_POINTS_PER_SECTION) return true;
  return sheet.sections.some(
    (section) => section.points.length > CHEAT_SHEET_MAX_POINTS_PER_SECTION,
  );
}

export function blankCheatSheetPoint(text = ""): CheatSheetPoint {
  return { id: createId("csp"), text };
}

export function blankCheatSheetSection(title = ""): CheatSheetSection {
  return { id: createId("css"), title, points: [blankCheatSheetPoint()] };
}

export function createCheatSheet(
  title: string,
  subject = "",
  color = CHEAT_SHEET_COLORS[0] ?? "#6d8cff",
): CheatSheet {
  const now = Date.now();
  return {
    id: createId("cs"),
    title: title.trim() || "Untitled cheat sheet",
    subject: subject.trim(),
    color,
    sections: Array.from({ length: CHEAT_SHEET_STARTER_SECTIONS }, () => blankCheatSheetSection()),
    createdAt: now,
    updatedAt: now,
  };
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function normalizePoint(raw: unknown): CheatSheetPoint | null {
  // The LLM returns points as plain strings; the stored shape wraps them.
  if (typeof raw === "string") return { id: createId("csp"), text: raw };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const point = raw as Partial<CheatSheetPoint>;
  return {
    id: typeof point.id === "string" && point.id ? point.id : createId("csp"),
    text: asText(point.text),
  };
}

function normalizeSection(raw: unknown): CheatSheetSection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const section = raw as Partial<CheatSheetSection>;
  return {
    id: typeof section.id === "string" && section.id ? section.id : createId("css"),
    title: asText(section.title),
    points: Array.isArray(section.points)
      ? section.points.map(normalizePoint).filter((p): p is CheatSheetPoint => p !== null)
      : [],
  };
}

/**
 * Repairs one cheat sheet from a persisted/imported blob. A sheet with no
 * usable id or title is repaired in place; an entry that isn't a usable
 * sheet at all (null, a string, …) returns `null` so the caller drops it.
 * Never throws — one bad sheet must never wipe the whole library.
 */
export function normalizeCheatSheet(raw: unknown): CheatSheet | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const sheet = raw as Partial<CheatSheet>;
    const now = Date.now();
    return {
      id: typeof sheet.id === "string" && sheet.id ? sheet.id : createId("cs"),
      title: asText(sheet.title).trim() || "Untitled cheat sheet",
      subject: asText(sheet.subject),
      color:
        typeof sheet.color === "string" && sheet.color
          ? sheet.color
          : (CHEAT_SHEET_COLORS[0] ?? "#6d8cff"),
      sections: Array.isArray(sheet.sections)
        ? sheet.sections.map(normalizeSection).filter((s): s is CheatSheetSection => s !== null)
        : [],
      createdAt: typeof sheet.createdAt === "number" ? sheet.createdAt : now,
      updatedAt: typeof sheet.updatedAt === "number" ? sheet.updatedAt : now,
    };
  } catch {
    return null;
  }
}

export interface CheatSheetStats {
  sections: number;
  points: number;
  /** points with any text in them */
  filledPoints: number;
}

/** Counts sections and points; empty points still count as structure. */
export function cheatSheetStats(sheet: CheatSheet): CheatSheetStats {
  const points = sheet.sections.flatMap((section) => section.points);
  return {
    sections: sheet.sections.length,
    points: points.length,
    filledPoints: points.filter((point) => point.text.trim().length > 0).length,
  };
}

/** True when the sheet has no filled point at all — a blank card. */
export function cheatSheetIsEmpty(sheet: CheatSheet): boolean {
  return cheatSheetStats(sheet).filledPoints === 0;
}

/* ------------------------------------------------------------------ */
/* Fits-on-one-page estimate (feature 133)                             */
/* ------------------------------------------------------------------ */

/**
 * Print margins, in millimetres per side (mirrors CHEAT_SHEET_MARGINS'
 * 0.25in / 0.5in / 0.75in page margins in cheat-sheet-sheet.tsx).
 */
export const CHEAT_SHEET_FIT_MARGINS_MM = {
  narrow: 6.35,
  standard: 12.7,
  wide: 19.05,
} as const;

export type CheatSheetFitMargin = keyof typeof CHEAT_SHEET_FIT_MARGINS_MM;

export interface CheatSheetFitEstimate {
  /** True when the whole sheet is estimated to fit on one A4 page. */
  fitsOnePage: boolean;
  /** Estimated page count (1 when it fits). */
  estimatedPages: number;
  /** Estimated rendered height of the sheet, in mm. */
  estimatedHeightMm: number;
  /** Usable height of one A4 page at this margin, in mm. */
  pageHeightMm: number;
  /**
   * Titles of the sections that start beyond the first page, in order —
   * the "3 sections over one page" warning. Empty when it fits.
   */
  sectionsOver: string[];
}

/**
 * Estimate whether a cheat sheet fits on one printed A4 page, and which
 * sections spill over when it doesn't.
 *
 * This is an *estimate*, not a measurement: it models the sheet's
 * two-column layout (13px points, ~42 chars per column line, section
 * titles, gaps) against the usable A4 height at the chosen margin, and
 * simulates the print CSS's `break-inside: avoid` — a section that does
 * not fit the remaining space in a column moves to the next one, and a
 * section that fits in neither column is over. The studio shows this
 * estimate live so authors can fix overflow *before* printing; the
 * one-click Compact action re-runs it at the smaller type / tighter
 * gaps. Keep the constants in step with cheat-sheet-sheet.tsx: point
 * text 13px, section titles 13px, two-column grid.
 */
export function estimateCheatSheetFit(
  sheet: CheatSheet,
  options?: { compact?: boolean; margin?: CheatSheetFitMargin },
): CheatSheetFitEstimate {
  const compact = options?.compact ?? false;
  const marginMm =
    CHEAT_SHEET_FIT_MARGINS_MM[options?.margin ?? "standard"] ??
    CHEAT_SHEET_FIT_MARGINS_MM.standard;
  // A4 portrait: 297mm tall; the header (~30mm) and footer (~10mm) plus
  // the grid's own padding (~8mm) are not content.
  const pageHeightMm = 297 - marginMm * 2;
  const contentHeightMm = pageHeightMm - 30 - 10 - 8;

  // Per-point line geometry at the sheet's type sizes.
  const charsPerLine = compact ? 48 : 42;
  const lineHeightMm = compact ? 4.0 : 4.7;
  const pointGapMm = compact ? 1.0 : 1.6;
  const sectionTitleMm = compact ? 9 : 11;
  const sectionPaddingMm = compact ? 4 : 5.3;
  const sectionGapMm = compact ? 2.1 : 3.2;

  const sectionHeights = sheet.sections.map((section) => {
    const points = section.points.length > 0 ? section.points : [{ text: "" }];
    let height = sectionTitleMm + sectionPaddingMm;
    for (const point of points) {
      const text = point.text.trim() || "Empty point";
      const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
      height += lines * lineHeightMm + pointGapMm;
    }
    return { title: section.title.trim() || "Untitled section", height };
  });

  // Two-column fill, in order: a section goes to the first column with
  // room for it (break-inside: avoid), otherwise it is over.
  let remaining = [contentHeightMm, contentHeightMm];
  let used = [0, 0];
  const sectionsOver: string[] = [];
  let overHeightMm = 0;
  for (const section of sectionHeights) {
    // A section needs its own height plus the grid gap when its column
    // already holds a section (break-inside: avoid — it never splits).
    const neededFor = (column: number) =>
      section.height + (used[column] > 0 ? sectionGapMm : 0);
    const column = remaining[0] >= neededFor(0) ? 0 : remaining[1] >= neededFor(1) ? 1 : -1;
    if (column === -1) {
      sectionsOver.push(section.title);
      overHeightMm += section.height + sectionGapMm;
      continue;
    }
    const needed = neededFor(column);
    remaining[column] -= needed;
    used[column] += needed;
  }
  const estimatedHeightMm = Math.round(
    (30 + 10 + 8 + Math.max(used[0], used[1]) + overHeightMm) * 10,
  ) / 10;
  const estimatedPages =
    sectionsOver.length === 0
      ? 1
      : 1 + Math.ceil(overHeightMm / Math.max(1, contentHeightMm));
  return {
    fitsOnePage: sectionsOver.length === 0,
    estimatedPages,
    estimatedHeightMm,
    pageHeightMm: Math.round(pageHeightMm * 10) / 10,
    sectionsOver,
  };
}

/** Compact density: smaller type + tighter gaps, for the one-click Compact action. */
export const CHEAT_SHEET_COMPACT_FONT_SCALE = 0.85;

/* ------------------------------------------------------------------ *
 * Validating a cheat-sheet JSON file — the LLM's output coming back
 * through the import panel. Mirrors validateModuleJson / validateCourseJson:
 * parse, repair what can be repaired, report the rest.
 * ------------------------------------------------------------------ */

export interface CheatSheetValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  sheet?: CheatSheet;
}

/**
 * Validates pasted/dropped cheat-sheet JSON. Empty sections and empty
 * points are dropped with a warning; a sheet with no usable content at
 * all is rejected. Never throws.
 */
export function validateCheatSheetJson(raw: string): CheatSheetValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }

  if (data && typeof data === "object" && "cheatSheet" in data) {
    data = (data as { cheatSheet: unknown }).cheatSheet;
    warnings.push(
      "Your file had the cheat sheet wrapped in an extra layer — we fixed it automatically.",
    );
  }

  const sheet = normalizeCheatSheet(data);
  if (!sheet) {
    return {
      ok: false,
      errors: ["That doesn't look like a cheat sheet — no usable sheet found."],
      warnings,
    };
  }
  if (sheet.title === "Untitled cheat sheet") {
    warnings.push("No title given — saved as “Untitled cheat sheet”.");
  }

  const keptSections: CheatSheetSection[] = [];
  for (const section of sheet.sections) {
    const keptPoints = section.points.filter((point) => point.text.trim().length > 0);
    if (keptPoints.length !== section.points.length) {
      warnings.push(
        `Section “${section.title || "Untitled section"}” had ${section.points.length - keptPoints.length} empty point${section.points.length - keptPoints.length === 1 ? "" : "s"} — dropped.`,
      );
    }
    if (!keptPoints.length) {
      warnings.push(`Section “${section.title || "Untitled section"}” had no points — dropped.`);
      continue;
    }
    // A cheat sheet is a one-page card: trim points past the cap with an
    // explanation instead of letting an LLM-generated monster sprawl.
    const cappedPoints = keptPoints.slice(0, CHEAT_SHEET_MAX_POINTS_PER_SECTION);
    if (cappedPoints.length !== keptPoints.length) {
      warnings.push(
        `Section “${section.title || "Untitled section"}” had ${keptPoints.length} points — kept the first ${CHEAT_SHEET_MAX_POINTS_PER_SECTION}, dropped the rest so the sheet still fits one page.`,
      );
    }
    keptSections.push({ ...section, points: cappedPoints });
  }
  if (!keptSections.length) {
    return {
      ok: false,
      errors: ["That cheat sheet has no sections with points — nothing to import."],
      warnings,
    };
  }
  // Same cap for sections: keep the first twenty, say what was cut.
  if (keptSections.length > CHEAT_SHEET_MAX_SECTIONS) {
    const dropped = keptSections.length - CHEAT_SHEET_MAX_SECTIONS;
    warnings.push(
      `That cheat sheet had ${keptSections.length} sections — kept the first ${CHEAT_SHEET_MAX_SECTIONS}, dropped ${dropped} so the sheet still fits one page.`,
    );
  }
  const cappedSections = keptSections.slice(0, CHEAT_SHEET_MAX_SECTIONS);

  return { ok: true, errors, warnings, sheet: { ...sheet, sections: cappedSections } };
}
