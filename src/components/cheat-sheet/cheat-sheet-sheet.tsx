import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { MathText } from "@/components/math/math-text";
import {
  DEFAULT_DOCUMENT_FONT,
  documentInkAlphaVars,
  documentHeadingFont,
  documentThemeStyle,
  getDocumentThemeDesign,
  mixSrgbHex,
} from "@/lib/document-themes";
import {
  CUSTOM_PAPER_DEFAULT,
  fontPtToPx,
  getPaperDims,
  normalizeCustomPaperSize,
  normalizeFontSizePt,
  normalizePrintMargins,
  PAPER_SIZE_OPTIONS,
  printMarginsToPx,
  resolvePrintMargins,
  type CustomPaperSize,
  type PaperOrientation,
  type PaperSizeId,
  type PrintMarginsMm,
} from "@/lib/print-options";
import { normalizePrintMarginMm, PRINT_MARGIN_DEFAULT_MM } from "@/components/print/course-paper";
import {
  paperThemeVars,
  EXAM_PALETTES,
  EXAM_THEMES,
  type ExamOptions,
  type ExamPaletteId,
  type ExamTheme,
} from "@/lib/exam-print";
import { cheatSheetStats, type CheatSheet } from "@/lib/cheat-sheets";
import { hasLatex, mathRanges } from "@/lib/math";
import type { PrintStyle } from "@/components/print/print-style-menu";
import { cn } from "@/lib/utils";

/**
 * The cheat sheet as a printable card: short titled sections in a two-column
 * grid of clean tiles — dense but readable, one page where possible.
 *
 * Themes: the sheet is a paper artifact, like the module/course papers — it
 * always renders on document-theme paper colours (screen and print alike),
 * never on the app's dark tokens. The chosen theme supplies the paper,
 * surface, ink and pattern; the sheet's own colour stays the accent
 * (a picked palette overrides it — see the precedence in
 * cheatSheetPaperColors). Every theme uses the default Knowly body font
 * (DM Sans) — the theme never changes the typeface. Print safety comes
 * from the theme's "paper" mode: every theme's paper colours are a light
 * page with dark ink, so a dark screen theme (terminal, neon, leather…)
 * still prints readable — the near-white screen ink never reaches paper.
 *
 * The sheet is a fixed paper-size page (paper + orientation, A4 portrait
 * by default, like exam print) with the chosen margin as content padding
 * inside it; the studio preview scales it to fit and the print stylesheet
 * undoes that scale. Columns, spacing and text size are exam print's
 * options; columns keeps the cheat sheet's own dense default (2 columns,
 * where exam print defaults to 1), spacing and text size follow exam
 * (roomy, normal).
 */

/** Print margins: the page margin the printer leaves around the card.
 * LEGACY — old saves store one of these ids; new saves store `marginMm`
 * (millimetres, Small 6 by default) instead. Kept so old stored options
 * still load: the loader maps narrow → 6, standard → 12, wide → 19. */
export type CheatSheetMargin = "narrow" | "standard" | "wide";

export const CHEAT_SHEET_MARGINS: {
  id: CheatSheetMargin;
  label: string;
  /** @page margin, and the label's plain-English meaning */
  pageMargin: string;
}[] = [
  { id: "narrow", label: "Narrow", pageMargin: "0.25in" },
  { id: "standard", label: "Standard", pageMargin: "0.5in" },
  { id: "wide", label: "Wide", pageMargin: "0.75in" },
];

/** A legacy margin id as millimetres of content padding inside the sheet. */
export function legacyCheatSheetMarginMm(margin?: CheatSheetMargin): number {
  if (margin === "narrow") return 6;
  if (margin === "wide") return 19;
  return 12;
}

/**
 * Exam-print options ported to cheat sheets, with the SAME semantics as
 * exam print (see src/lib/exam-print.ts `defaultExamOptions`): one paper
 * size, portrait, roomy spacing, normal text. Columns keeps the cheat
 * sheet's own dense default (2 — exam print's is 1), so existing sheets
 * keep rendering the way they always did. The types are exam's own
 * (`ExamOptions[...]`) so the two can never drift apart. `paper` /
 * `orientation` are the course-paper sizes — exam print is fixed A4
 * portrait, so A4 portrait is the default here too.
 */
export type CheatSheetColumns = ExamOptions["columns"];
export type CheatSheetSpacing = ExamOptions["spacing"];
export type CheatSheetFontSize = ExamOptions["fontSize"];

/** Root type size in px, mirroring exam print's 12 / 13 / 15px text sizes.
 *  A chosen point size wins outright; otherwise the historic mapping
 *  applies unchanged — an old save renders identically to before. */
export function cheatSheetFontPx(fontSize: CheatSheetFontSize, fontSizePt?: number): number {
  const pt = normalizeFontSizePt(fontSizePt);
  if (pt !== undefined) return fontPtToPx(pt);
  if (fontSize === "small") return 12;
  if (fontSize === "large") return 15;
  return 13;
}

/**
 * Auto-scale clamp: the sheet's type scales up to fill dead space and down
 * to fit on one page, but never outside 0.7×–1.5× — below 0.7× the text
 * stops being readable, and above 1.5× it stops looking like a cheat
 * sheet. When even the minimum cannot fit, the sheet paginates as before.
 */
export const CHEAT_SHEET_AUTO_SCALE_MIN = 0.7;
export const CHEAT_SHEET_AUTO_SCALE_MAX = 1.5;

/**
 * One auto-scale step, pure so tests can drive it: the RELATIVE multiplier
 * that makes `contentHeight` fill `availableHeight` from the size it is
 * at now — the loop multiplies this into the absolute factor in state.
 * Clamped to the readable range and rounded to hundredths so the
 * measure → scale → re-measure loop converges instead of oscillating.
 * 1 when the content already fills the page (within a pixel), or when
 * either height is unusable.
 */
export function cheatSheetAutoScaleFactor(contentHeight: number, availableHeight: number): number {
  if (
    !Number.isFinite(contentHeight) ||
    !Number.isFinite(availableHeight) ||
    contentHeight <= 0 ||
    availableHeight <= 0
  ) {
    return 1;
  }
  if (Math.abs(contentHeight - availableHeight) <= 1) return 1;
  const factor = Math.round((availableHeight / contentHeight) * 100) / 100;
  return Math.min(CHEAT_SHEET_AUTO_SCALE_MAX, Math.max(CHEAT_SHEET_AUTO_SCALE_MIN, factor));
}

/** What the sheet measured about itself, reported to the studio so the
 *  fits-on-one-page warning is honest (measured, not estimated). */
export interface CheatSheetMeasuredFit {
  /** Rendered height of the sheet's content (header + grid + footer). */
  contentHeightPx: number;
  /** Height the page gives the content: the paper height. */
  availableHeightPx: number;
  /** The auto-scale factor in effect (1 when auto-scale is off). */
  scaleFactor: number;
  /** True when the scaled content fits the page. */
  fitsOnePage: boolean;
  /** Whether auto-scale was on for this measurement. */
  autoScale: boolean;
}

/**
 * Exam spacing ("compact" | "roomy") as the numeric density the DOCX
 * exporter takes (course-paper scale: compact 90, normal 100).
 */
export function cheatSheetDocxSpacing(spacing: CheatSheetSpacing): number {
  return spacing === "compact" ? 90 : 100;
}

/** localStorage key for the per-visit print choices (palette, style, margins). */
export const CHEAT_SHEET_PRINT_STORAGE_KEY = "knowly.cheat-sheet-print.v1";

export interface CheatSheetPrintOptions {
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: PrintStyle;
  /** Legacy margin id — kept for old saves, mapped to `marginMm` on load. */
  margin?: CheatSheetMargin;
  /** Content margin inside the sheet, in millimetres (0–25, Small = 6).
   *  Legacy uniform margin — kept for old saves; `margins` wins when set. */
  marginMm?: number;
  /** Per-side content margins in mm (6 on every side is the old default). */
  margins?: PrintMarginsMm;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
  paper?: PaperSizeId;
  orientation?: PaperOrientation;
  columns?: CheatSheetColumns;
  spacing?: CheatSheetSpacing;
  fontSize?: CheatSheetFontSize;
  /**
   * Word-style point size that wins over `fontSize` when set. Unset means
   * the old small/normal/large mapping applies unchanged. Required-but-
   * nullable (not `?`): the stored defaults are `Required<>`, and
   * TypeScript's `Required` strips the `undefined` from an optional
   * field, so an optional declaration would make the defaults
   * unassignable. `undefined` here means "no point size chosen".
   */
  fontSizePt: number | undefined;
  /** Feature 133: compact density — smaller type, tighter gaps. */
  compact?: boolean;
  /**
   * Auto-scale the type so the content fills the page (up to 1.5× when
   * short, down to 0.7× when it overflows). On by default; off means the
   * sheet prints at its base size and paginates when it overflows.
   */
  autoScale?: boolean;
}

export const DEFAULT_CHEAT_SHEET_PRINT_OPTIONS: Required<CheatSheetPrintOptions> = {
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  margin: "standard",
  marginMm: PRINT_MARGIN_DEFAULT_MM,
  margins: {
    top: PRINT_MARGIN_DEFAULT_MM,
    right: PRINT_MARGIN_DEFAULT_MM,
    bottom: PRINT_MARGIN_DEFAULT_MM,
    left: PRINT_MARGIN_DEFAULT_MM,
  },
  customPaper: { ...CUSTOM_PAPER_DEFAULT },
  paper: "a4",
  orientation: "portrait",
  columns: 2,
  spacing: "roomy",
  fontSize: "normal",
  fontSizePt: undefined,
  compact: false,
  autoScale: true,
};

/**
 * Reads the per-visit print choices back from localStorage. Corrupt or
 * unknown values fall back to the defaults; the theme falls back to the
 * shared settings.documentTheme on a first visit. An old save that only
 * has the legacy `margin` id gets it mapped to `marginMm`. The list page's
 * Word export reads the same stored choices so a card exports with the
 * sheet's print options without opening the editor. The theme stays this
 * sheet's own choice — it does NOT sync into settings.documentTheme.
 */
export function loadStoredCheatSheetPrint(
  fallbackTheme: ExamTheme,
): Required<CheatSheetPrintOptions> {
  const fallback: Required<CheatSheetPrintOptions> = {
    theme: fallbackTheme,
    palette: "theme",
    printStyle: "design",
    margin: "standard",
    marginMm: PRINT_MARGIN_DEFAULT_MM,
    margins: {
      top: PRINT_MARGIN_DEFAULT_MM,
      right: PRINT_MARGIN_DEFAULT_MM,
      bottom: PRINT_MARGIN_DEFAULT_MM,
      left: PRINT_MARGIN_DEFAULT_MM,
    },
    customPaper: { ...CUSTOM_PAPER_DEFAULT },
    paper: "a4",
    orientation: "portrait",
    columns: 2,
    spacing: "roomy",
    fontSize: "normal",
    fontSizePt: undefined,
    compact: false,
    autoScale: true,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(CHEAT_SHEET_PRINT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Required<CheatSheetPrintOptions>>;
    const legacyMargin =
      typeof parsed.margin === "string" &&
      CHEAT_SHEET_MARGINS.some((item) => item.id === parsed.margin)
        ? (parsed.margin as CheatSheetMargin)
        : undefined;
    const marginMm =
      typeof parsed.marginMm === "number"
        ? normalizePrintMarginMm(parsed.marginMm)
        : legacyMargin
          ? legacyCheatSheetMarginMm(legacyMargin)
          : PRINT_MARGIN_DEFAULT_MM;
    return {
      theme:
        typeof parsed.theme === "string" && EXAM_THEMES.some((item) => item.id === parsed.theme)
          ? (parsed.theme as ExamTheme)
          : fallbackTheme,
      palette:
        parsed.palette === "theme" ||
        (typeof parsed.palette === "string" &&
          EXAM_PALETTES.some((item) => item.id === parsed.palette))
          ? (parsed.palette as ExamPaletteId | "theme")
          : "theme",
      printStyle: parsed.printStyle === "friendly" ? "friendly" : "design",
      margin: legacyMargin ?? "standard",
      marginMm,
      // A saved per-side setting wins; otherwise the uniform margin (or
      // the legacy id above) applies to all four sides. Without either,
      // the Small default — a reload never silently resets the margins.
      margins:
        parsed.margins !== undefined
          ? normalizePrintMargins(parsed.margins, PRINT_MARGIN_DEFAULT_MM)
          : {
              top: marginMm,
              right: marginMm,
              bottom: marginMm,
              left: marginMm,
            },
      customPaper:
        parsed.customPaper !== undefined
          ? normalizeCustomPaperSize(parsed.customPaper)
          : { ...CUSTOM_PAPER_DEFAULT },
      paper:
        typeof parsed.paper === "string" &&
        PAPER_SIZE_OPTIONS.some((item) => item.id === parsed.paper)
          ? (parsed.paper as PaperSizeId)
          : "a4",
      orientation: parsed.orientation === "landscape" ? "landscape" : "portrait",
      // Old saves have no columns key — keep the historic two-column layout.
      columns: parsed.columns === 1 ? 1 : 2,
      spacing: parsed.spacing === "compact" ? "compact" : "roomy",
      fontSize:
        parsed.fontSize === "small" || parsed.fontSize === "large" ? parsed.fontSize : "normal",
      // A corrupt or out-of-range saved point size falls back to the
      // fontSize mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(parsed.fontSizePt),
      compact: parsed.compact === true,
      // Auto-scale is on by default — only an explicit false turns it off,
      // so old saves (no key at all) get the fill-the-page behaviour.
      autoScale: parsed.autoScale === false ? false : true,
    };
  } catch {
    return fallback;
  }
}

export interface CheatSheetPaperColors {
  page: string;
  surface: string;
  ink: string;
  muted: string;
  border: string;
  /** the accent actually used: a picked palette wins, then the sheet's own
   * colour, then the theme's default accent (paperThemeVars' order). */
  accent: string;
  /** page pattern, or "none" for print-friendly */
  pattern: string;
}

/**
 * The theme's paper colours for this sheet. "friendly" strips the
 * ink-heavy layers: white paper, no pattern, accent rules only.
 */
export function cheatSheetPaperColors(
  theme: ExamTheme,
  palette: ExamPaletteId | "theme",
  sheetColor: string,
  printStyle: PrintStyle,
): CheatSheetPaperColors {
  const design = getDocumentThemeDesign(theme);
  const { accent: rawAccent } = paperThemeVars(theme, palette, sheetColor);
  const friendly = printStyle === "friendly";
  // Same derived, AA-checked muted/accent as every other doc output —
  // design.paperMuted is one grey-blue for all themes.
  const derived = documentThemeStyle(theme, "paper", rawAccent) as Record<string, string>;
  return {
    page: friendly ? "#ffffff" : design.paperPage,
    surface: friendly ? "#ffffff" : design.paperSurface,
    ink: design.paperInk,
    muted: friendly ? "#5b6472" : derived["--document-muted"]!,
    border: friendly
      ? "#d1d5db"
      : // Was color-mix(in srgb, paperInk 20%, paperPage): the same mix
        // precomputed, so --border is plain hex on Chromium 109 too.
        mixSrgbHex(design.paperInk, design.paperPage, 0.8),
    accent: derived["--document-accent"]!,
    pattern: friendly ? "none" : design.pagePattern,
  };
}

/**
 * Root style for the sheet: the document theme in "paper" mode, plus the
 * app tokens pinned to the theme's paper colours — the same trick as the
 * module/course papers' `.paper-skin`, so the existing bg-card /
 * text-foreground / border-border classes resolve to paper instead of the
 * app theme. KaTeX inherits the pinned ink, so math stays visible.
 */
export function cheatSheetRootStyle(
  colors: CheatSheetPaperColors,
  theme: ExamTheme,
): CSSProperties {
  const base = documentThemeStyle(theme, "paper", colors.accent);
  return {
    ...base,
    /* Every theme prints cheat sheets in the default Knowly body font
       (DM Sans) — the theme still supplies colours, accents and ornaments,
       but picking a theme never changes the typeface. */
    "--document-body-font": DEFAULT_DOCUMENT_FONT,
    "--document-heading-font": documentHeadingFont(theme), // classic keeps Space Grotesk (Paper & Ink)
    backgroundImage: colors.pattern,
    backgroundColor: colors.page,
    color: colors.ink,
    "--document-page": colors.page,
    "--document-surface": colors.surface,
    "--document-ink": colors.ink,
    // The sheet overrides the ink, so its tints come from colors.ink, not
    // the theme ink documentThemeStyle precomputed above.
    ...documentInkAlphaVars(colors.ink),
    "--document-muted": colors.muted,
    "--background": colors.page,
    "--foreground": colors.ink,
    "--card": colors.surface,
    "--card-foreground": colors.ink,
    "--muted": colors.surface,
    "--muted-foreground": colors.muted,
    "--border": colors.border,
    "--surface": colors.surface,
    "--surface-2": colors.page,
    "--primary": colors.accent,
    "--primary-foreground": "#ffffff",
    // Hover pinned with its fill/label, like the document pins: in a
    // dark app the inherited hover is a light coral under a white label.
    "--primary-hover": mixSrgbHex(colors.accent, "#000000", 0.16),
    "--color-background": colors.page,
    "--color-foreground": colors.ink,
    "--color-card": colors.surface,
    "--color-card-foreground": colors.ink,
    "--color-muted": colors.surface,
    "--color-muted-foreground": colors.muted,
    "--color-border": colors.border,
    "--color-surface": colors.surface,
    "--color-surface-2": colors.page,
    "--color-primary": colors.accent,
    "--color-primary-foreground": "#ffffff",
    "--color-primary-hover": mixSrgbHex(colors.accent, "#000000", 0.16),
    // Every remaining app token pinned to paper too: the sheet is paper
    // in both app modes (Fred, 16 Dec 2026), so no dark surface, status
    // or accent value may leak in through a utility this root forgot.
    "--surface-hover": colors.page,
    "--popover": colors.surface,
    "--popover-foreground": colors.ink,
    "--secondary": colors.page,
    "--secondary-foreground": colors.ink,
    "--accent": colors.accent,
    "--accent-foreground": "#ffffff",
    "--input": colors.border,
    "--success": "#127a4a",
    "--success-foreground": "#ffffff",
    "--warning": "#a05e0a",
    "--warning-foreground": "#ffffff",
    "--destructive": "#b3261e",
    "--destructive-foreground": "#ffffff",
    "--destructive-hover": "#921f19",
    "--color-surface-hover": colors.page,
    "--color-popover": colors.surface,
    "--color-popover-foreground": colors.ink,
    "--color-secondary": colors.page,
    "--color-secondary-foreground": colors.ink,
    "--color-accent": colors.accent,
    "--color-accent-foreground": "#ffffff",
    "--color-input": colors.border,
    "--color-success": "#127a4a",
    "--color-success-foreground": "#ffffff",
    "--color-warning": "#a05e0a",
    "--color-warning-foreground": "#ffffff",
    "--color-destructive": "#b3261e",
    "--color-destructive-foreground": "#ffffff",
    "--color-destructive-hover": "#921f19",
    "--cheat-accent": colors.accent,
    colorScheme: "light",
  } as CSSProperties;
}

/**
 * A user string with its LaTeX typeset when it has any — plain text
 * otherwise, so non-math strings render byte-identically to before.
 * MathText imports the KaTeX stylesheet, so the same rendering (and the
 * same CSS) reaches the printed page: print is this component's live DOM
 * via window.print(), not a separate render.
 */
function SheetText({ text }: { text: string }) {
  return hasLatex(text) ? <MathText text={text} /> : <>{text}</>;
}

/**
 * Renders `**bold**` inline; everything else is plain text. Math inside a
 * bold span (or a plain part) is typeset by KaTeX via MathText.
 *
 * Bold delimiters are only recognised OUTSIDE math spans: a `**` inside
 * `$...$` (a product, a power) is math content, and splitting on it used
 * to slice the span in half — the opener demoted to literal text and
 * KaTeX never ran (CodeRabbit, PR #78; lesson and shared summaries render
 * through here too). Each complete math span reaches MathText intact,
 * bold or not. An unmatched `**` stays literal, as before.
 */
export function CheatSheetPointText({ text }: { text: string }) {
  const ranges = mathRanges(text);
  const inMath = (index: number) => ranges.some((r) => index >= r.start && index < r.end);
  // Pair up `**` delimiters outside math, in order. The content between
  // a pair may contain math spans (their `*`s don't count) but no bare
  // `*` outside math — the same shape the old `\*\*[^*]+\*\*` split
  // accepted, minus its math blindness.
  const boldSpans: Array<{ start: number; end: number }> = [];
  let open = -1;
  for (let i = 0; i + 1 < text.length; i++) {
    if (text[i] !== "*" || text[i + 1] !== "*" || inMath(i)) continue;
    if (open < 0) {
      open = i;
    } else {
      const inner = text.slice(open + 2, i);
      // UTF-16 indices, matching mathRanges: spreading `inner` counts
      // code points, so an astral character (emoji) before a math span
      // shifted the lookup and a bare `*` outside the span could be
      // misread as inside it (CodeRabbit, PR #78).
      let bareStar = false;
      for (let offset = 0; offset < inner.length; offset++) {
        if (inner[offset] === "*" && !inMath(open + 2 + offset)) {
          bareStar = true;
          break;
        }
      }
      if (inner.length > 0 && !bareStar) {
        boldSpans.push({ start: open, end: i + 2 });
        open = -1;
      } else {
        // Not a valid pair: the earlier `**` stays literal and this one
        // becomes the candidate opener.
        open = i;
      }
    }
    i++; // consume the second `*`
  }
  const inBold = (index: number) =>
    boldSpans.some((span) => index >= span.start + 2 && index < span.end - 2);
  const isDelimiter = (index: number) =>
    boldSpans.some(
      (span) =>
        (index >= span.start && index < span.start + 2) ||
        (index >= span.end - 2 && index < span.end),
    );

  // Walk the string emitting text runs and whole math spans, each tagged
  // with whether it sits inside a bold span.
  const nodes: Array<{ kind: "text" | "math"; value: string; bold: boolean }> = [];
  let i = 0;
  while (i < text.length) {
    const range = ranges.find((r) => r.start === i);
    if (range) {
      nodes.push({ kind: "math", value: text.slice(range.start, range.end), bold: inBold(i) });
      i = range.end;
      continue;
    }
    if (isDelimiter(i)) {
      i += 2;
      continue;
    }
    const bold = inBold(i);
    let j = i + 1;
    while (
      j < text.length &&
      !ranges.some((r) => r.start === j) &&
      !isDelimiter(j) &&
      inBold(j) === bold
    ) {
      j++;
    }
    nodes.push({ kind: "text", value: text.slice(i, j), bold });
    i = j;
  }

  return (
    <>
      {nodes.map((node, index) => {
        const content = node.kind === "math" ? <MathText text={node.value} /> : node.value;
        return node.bold ? (
          <strong key={index}>{content}</strong>
        ) : (
          <span key={index}>{content}</span>
        );
      })}
    </>
  );
}

/**
 * The print stylesheet, in the theme's paper colours. The sheet is a fixed
 * paper-size page (see CheatSheetSheet), so @page carries the size with a
 * zero margin — the chosen margin lives inside the sheet as content
 * padding, like the flashcard and course papers — and the preview's
 * scale-to-fit transform is undone for print. The sticky preview column
 * and its backdrop are flattened too, or the printer would clip the sheet
 * to the preview's scroll height.
 */
export function cheatSheetPrintStylesheet(
  colors: CheatSheetPaperColors,
  dims: { width: number; height: number },
  columns: CheatSheetColumns,
): string {
  return `@page { size: ${dims.width}px ${dims.height}px; margin: 0; }
@media print {
  html, body { overflow: visible !important; height: auto !important; }
  .cheat-sheet-preview { overflow: visible !important; max-height: none !important; position: static !important; }
  .preview-stage { padding: 0 !important; background: none !important; }
  .preview-scale-wrap { width: auto !important; height: auto !important; }
  .preview-scale { transform: none !important; }
  .cheat-sheet {
    background: ${colors.page} !important;
    color: ${colors.ink} !important;
    box-shadow: none !important;
    border-color: ${colors.border} !important;
  }
  .cheat-sheet * {
    color: ${colors.ink} !important;
    border-color: ${colors.border} !important;
    background-color: transparent !important;
    box-shadow: none !important;
  }
  .cheat-sheet .cheat-sheet-accent {
    background-color: var(--cheat-accent, #3b5bdb) !important;
  }
  .cheat-sheet .cheat-sheet-dot {
    background-color: var(--cheat-accent, #3b5bdb) !important;
  }
  .cheat-sheet .cheat-sheet-grid {
    grid-template-columns: repeat(${columns}, minmax(0, 1fr)) !important;
  }
  .cheat-sheet .cheat-sheet-section {
    break-inside: avoid;
    page-break-inside: avoid;
    background: ${colors.surface} !important;
    border-color: ${colors.border} !important;
  }
  .cheat-sheet .cheat-sheet-section-title {
    background: ${colors.page} !important;
  }
  .cheat-sheet .cheat-sheet-num {
    color: ${colors.accent} !important;
  }
  .cheat-sheet .cheat-sheet-chip {
    background: transparent !important;
    border-color: ${colors.border} !important;
  }
}`;
}

/**
 * The sheet as a fixed paper-size page: its width and minimum height come
 * from the chosen paper size and orientation (via getPaperDims, like the
 * other papers), and the chosen margin is the content padding inside the
 * sheet — so the preview shows the paper the printer gets. The preview
 * scales the page down to fit its column (ResizeObserver, same pattern as
 * the flashcard paper); the scale is undone in print by the stylesheet.
 * Type sizes are em-based off the root `fontSize`, so the text-size option
 * scales the whole card; the title and section numbers use the pinned
 * default heading font, never the app's display face.
 */
export function CheatSheetSheet({
  sheet,
  theme = "classic",
  palette = "theme",
  printStyle = "design",
  marginMm = PRINT_MARGIN_DEFAULT_MM,
  margins,
  customPaper,
  paper = "a4",
  orientation = "portrait",
  columns = 2,
  spacing = "roomy",
  fontSize = "normal",
  fontSizePt,
  compact = false,
  autoScale = true,
  onFitChange,
}: {
  sheet: CheatSheet;
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: PrintStyle;
  marginMm?: number;
  margins?: PrintMarginsMm;
  customPaper?: CustomPaperSize;
  paper?: PaperSizeId;
  orientation?: PaperOrientation;
  columns?: CheatSheetColumns;
  spacing?: CheatSheetSpacing;
  fontSize?: CheatSheetFontSize;
  fontSizePt?: number;
  /** Feature 133: compact density — smaller type, tighter gaps. */
  compact?: boolean;
  /** Auto-scale the type so the content fills the page (on by default). */
  autoScale?: boolean;
  /** Measured fit, reported to the studio for the honest fit warning. */
  onFitChange?: (fit: CheatSheetMeasuredFit) => void;
}) {
  const stats = cheatSheetStats(sheet);
  const colors = cheatSheetPaperColors(theme, palette, sheet.color, printStyle);
  // The resolved accent (palette > sheet colour > theme default) drives
  // every accent on the card — a picked palette really shows, it doesn't
  // just sit in the picker.
  const accent = colors.accent;
  const dims = getPaperDims(paper, orientation, customPaper);
  // Item 2 — the margin used to be one uniform number; it is now the
  // saved per-side setting (6mm each side is the old default).
  const pads = printMarginsToPx(resolvePrintMargins(margins, marginMm, PRINT_MARGIN_DEFAULT_MM));
  const baseFontPx = cheatSheetFontPx(fontSize, fontSizePt);
  const compactSpacing = spacing === "compact";
  const twoColumns = columns === 2;
  const autoScaleEnabled = autoScale !== false;

  /* Auto-scale to the paper: measure the rendered content (header + grid
     + footer) against the page height and scale the root type so the
     content fills the page without overflowing — up when short (dead
     space), down when it spills (fit on one page), clamped to 0.7×–1.5×
     so text stays readable. The sheet's type sizes are em-based off the
     root fontSize, so scaling the root scales the whole card. The loop
     measures, scales, and re-measures until the factor settles (within
     0.01) or four steps pass, then reports the measured fit to the studio
     so its warning is honest. Print uses this same live DOM via
     window.print(), so the scaled size is the printed size too — the
     print stylesheet only undoes the preview's scale-to-fit transform,
     never the font size. Compact's point / section-title sizes are fixed
     px in its own style block, so auto-scale moves them less than the
     rest of the card — the loop measures what actually rendered, so the
     reported fit stays honest either way. */
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [autoScaleFactor, setAutoScaleFactor] = useState(1);
  const lastFitRef = useRef<CheatSheetMeasuredFit | null>(null);
  const onFitChangeRef = useRef(onFitChange);
  onFitChangeRef.current = onFitChange;
  const scaleInputsRef = useRef("");
  const scaleStepsRef = useRef(0);
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    // The inputs that change what the content measures as: a new sheet,
    // paper, size, column or density choice — or any edit to the text —
    // restarts the loop from 1×.
    const fingerprint = sheet.sections.reduce(
      (total, section) =>
        total +
        section.title.length +
        section.points.reduce((sum, point) => sum + point.text.length, 0),
      sheet.title.length + sheet.subject.length,
    );
    const inputs = [
      sheet.id,
      sheet.sections.length,
      fingerprint,
      dims.width,
      dims.height,
      baseFontPx,
      columns,
      spacing,
      compact,
      pads.top,
      pads.right,
      pads.bottom,
      pads.left,
      autoScaleEnabled,
    ].join("|");
    if (inputs !== scaleInputsRef.current) {
      scaleInputsRef.current = inputs;
      scaleStepsRef.current = 0;
      if (autoScaleFactor !== 1) {
        setAutoScaleFactor(1);
        return;
      }
    }
    const contentHeight = el.offsetHeight;
    const availableHeight = dims.height;
    if (contentHeight <= 0 || availableHeight <= 0) return;
    // cheatSheetAutoScaleFactor returns the RELATIVE step — how much
    // bigger / smaller the type must get from where it is now — while
    // autoScaleFactor in state is the ABSOLUTE factor. Multiplying the
    // step in is what makes the loop converge: assigning the step
    // outright oscillates (1× → 1.4× → 1× …) and settles back at 1×,
    // silently switching auto-scale off.
    const step = autoScaleEnabled ? cheatSheetAutoScaleFactor(contentHeight, availableHeight) : 1;
    const next = autoScaleEnabled
      ? Math.min(
          CHEAT_SHEET_AUTO_SCALE_MAX,
          Math.max(CHEAT_SHEET_AUTO_SCALE_MIN, Math.round(autoScaleFactor * step * 100) / 100),
        )
      : 1;
    const settled = Math.abs(next - autoScaleFactor) < 0.01 || scaleStepsRef.current >= 4;
    const report = (fit: CheatSheetMeasuredFit) => {
      const last = lastFitRef.current;
      if (
        !last ||
        last.contentHeightPx !== fit.contentHeightPx ||
        last.availableHeightPx !== fit.availableHeightPx ||
        last.scaleFactor !== fit.scaleFactor ||
        last.fitsOnePage !== fit.fitsOnePage ||
        last.autoScale !== fit.autoScale
      ) {
        lastFitRef.current = fit;
        onFitChangeRef.current?.(fit);
      }
    };
    if (!settled) {
      scaleStepsRef.current += 1;
      setAutoScaleFactor(next);
      // Predict the next render: the height the new factor should land
      // near, so the studio's warning is right even mid-loop.
      const predictedHeight = (contentHeight * next) / autoScaleFactor;
      report({
        contentHeightPx: Math.round(predictedHeight),
        availableHeightPx: availableHeight,
        scaleFactor: next,
        fitsOnePage: predictedHeight <= availableHeight + 1,
        autoScale: autoScaleEnabled,
      });
      return;
    }
    report({
      contentHeightPx: contentHeight,
      availableHeightPx: availableHeight,
      scaleFactor: autoScaleFactor,
      fitsOnePage: contentHeight <= availableHeight + 1,
      autoScale: autoScaleEnabled,
    });
    // Intentionally after every render: the loop measures what actually
    // rendered and re-scales until it settles; a dep list would skip the
    // re-measure after the factor itself changes the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  /* Responsive preview scale: measure the stage the paper sits in, and the
     paper's own (unscaled) height so the wrapper keeps the scaled height.
     Static renders (tests, print) get scale 1 and no fixed wrapper height. */
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number | null>(null);
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const updateStage = () => setStageWidth(stage.clientWidth);
    updateStage();
    const stageObserver = new ResizeObserver(updateStage);
    stageObserver.observe(stage);
    const sheetEl = sheetRef.current;
    let sheetObserver: ResizeObserver | null = null;
    if (sheetEl) {
      const updateSheet = () => setSheetHeight(sheetEl.offsetHeight);
      updateSheet();
      sheetObserver = new ResizeObserver(updateSheet);
      sheetObserver.observe(sheetEl);
    }
    return () => {
      stageObserver.disconnect();
      sheetObserver?.disconnect();
    };
  }, []);
  const scale = stageWidth ? Math.max(0.05, Math.min(1, stageWidth / dims.width)) : 1;

  return (
    <div ref={stageRef} className="cheat-sheet-stage w-full">
      <div
        className="preview-scale-wrap"
        style={{
          width: dims.width * scale,
          height: sheetHeight == null ? undefined : sheetHeight * scale,
        }}
      >
        <div
          className="preview-scale"
          style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
        >
          <div
            ref={sheetRef}
            className={cn(
              "cheat-sheet overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm",
              compact && "cheat-sheet-compact",
            )}
            style={{
              ...cheatSheetRootStyle(colors, theme),
              width: dims.width,
              minHeight: dims.height,
              fontFamily: "var(--document-body-font)",
              // Base size from the point size (or the fontSize preset),
              // times the auto-scale factor — 1 when auto-scale is off.
              fontSize: Math.round(baseFontPx * autoScaleFactor * 100) / 100,
            }}
          >
            <style>{cheatSheetPrintStylesheet(colors, dims, columns)}</style>
            {compact && (
              <style>{`.cheat-sheet-compact .cheat-sheet-section-title { font-size: 11px !important; padding-top: 4px !important; padding-bottom: 4px !important; }
.cheat-sheet-compact .cheat-sheet-point { font-size: 11px !important; line-height: 1.3 !important; }
.cheat-sheet-compact .cheat-sheet-grid { gap: 8px !important; padding: 12px !important; }`}</style>
            )}
            {/* Measured content: header + grid + footer, whose rendered
                height the auto-scale loop reads (see contentRef). */}
            <div ref={contentRef}>
              {/* Accent spine across the top of the card. */}
              <div className="cheat-sheet-accent h-1.5 w-full" style={{ background: accent }} />
              <div
                className={cn("border-b border-border", compactSpacing ? "pb-3 pt-3" : "pb-4 pt-4")}
                style={{ paddingLeft: pads.left, paddingRight: pads.right }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {sheet.subject ? (
                    <span
                      className="cheat-sheet-chip rounded-full border px-2.5 py-0.5 text-[0.85em] font-semibold uppercase tracking-[0.12em]"
                      style={{
                        color: accent,
                        borderColor: `color-mix(in srgb, ${accent} 35%, transparent)`,
                        background: `color-mix(in srgb, ${accent} 10%, transparent)`,
                      }}
                    >
                      <SheetText text={sheet.subject} />
                    </span>
                  ) : null}
                  <span className="ml-auto flex items-center gap-1.5 text-[0.85em] font-medium text-muted-foreground">
                    <span
                      className="rounded-full px-2 py-0.5 tabular-nums"
                      style={{ background: colors.page }}
                    >
                      {stats.sections} {stats.sections === 1 ? "section" : "sections"}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 tabular-nums"
                      style={{ background: colors.page }}
                    >
                      {stats.filledPoints} key {stats.filledPoints === 1 ? "point" : "points"}
                    </span>
                  </span>
                </div>
                <h2
                  className="mt-3 text-[1.85em] font-semibold leading-tight tracking-tight"
                  style={{ fontFamily: "var(--document-heading-font)" }}
                >
                  <SheetText text={sheet.title} />
                </h2>
                <div
                  aria-hidden
                  className="mt-3 h-px w-full"
                  style={{
                    background: accent,
                  }}
                />
              </div>
              <div
                className={cn(
                  "cheat-sheet-grid grid",
                  compactSpacing ? "gap-2" : "gap-3",
                  twoColumns ? "sm:grid-cols-2" : "grid-cols-1",
                )}
                style={{
                  paddingTop: pads.top,
                  paddingRight: pads.right,
                  paddingBottom: pads.bottom,
                  paddingLeft: pads.left,
                }}
              >
                {sheet.sections.map((section, sectionIndex) => {
                  // Alternate sections carry a whisper of the accent so the grid
                  // reads as a designed card, not a uniform tile wall.
                  const tinted = sectionIndex % 2 === 1;
                  return (
                    <section
                      key={section.id}
                      className="cheat-sheet-section overflow-hidden rounded-xl border border-border"
                      style={{
                        borderLeftWidth: 3,
                        borderLeftColor: accent,
                        background: tinted
                          ? `color-mix(in srgb, ${accent} 4%, ${colors.surface})`
                          : colors.surface,
                      }}
                    >
                      <h3
                        className="cheat-sheet-section-title flex items-baseline gap-2 border-b border-border px-3 text-[1em] font-semibold leading-snug"
                        style={{
                          paddingTop: compactSpacing ? 6 : 8,
                          paddingBottom: compactSpacing ? 6 : 8,
                          background: colors.page,
                        }}
                      >
                        <span
                          aria-hidden
                          className="cheat-sheet-num shrink-0 text-[1.08em] font-bold tabular-nums"
                          style={{ color: accent, fontFamily: "var(--document-heading-font)" }}
                        >
                          {String(sectionIndex + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0">
                          {section.title.trim() ? (
                            <SheetText text={section.title.trim()} />
                          ) : (
                            "Untitled section"
                          )}
                        </span>
                      </h3>
                      <ul
                        className={cn(
                          "px-3",
                          compactSpacing ? "space-y-1 py-2" : "space-y-1.5 py-2.5",
                        )}
                      >
                        {section.points.map((point) => (
                          <li
                            key={point.id}
                            className={cn(
                              "flex gap-2 text-[1em] leading-snug",
                              point.text.trim()
                                ? "text-foreground"
                                : "italic text-muted-foreground",
                            )}
                          >
                            <span
                              aria-hidden
                              className="cheat-sheet-dot mt-[7px] size-1.5 shrink-0 rotate-45 rounded-[1px]"
                              style={{ background: accent }}
                            />
                            <span>
                              {point.text.trim() ? (
                                <CheatSheetPointText text={point.text} />
                              ) : (
                                "Empty point"
                              )}
                            </span>
                          </li>
                        ))}
                        {section.points.length === 0 && (
                          <li className="text-[1em] italic leading-snug text-muted-foreground">
                            No points yet
                          </li>
                        )}
                      </ul>
                    </section>
                  );
                })}
                {sheet.sections.length === 0 && (
                  <p className="text-[1.08em] italic text-muted-foreground">
                    No sections yet — add one to start your cheat sheet.
                  </p>
                )}
              </div>
              <div
                className="cheat-sheet-footer flex items-center gap-2 border-t border-border py-2.5 text-[0.85em] text-muted-foreground"
                style={{ paddingLeft: pads.left, paddingRight: pads.right }}
              >
                <span
                  aria-hidden
                  className="cheat-sheet-dot size-1.5 shrink-0 rounded-full"
                  style={{ background: accent }}
                />
                <span>
                  Knowly cheat sheet
                  {sheet.subject ? (
                    <>
                      {" · "}
                      <SheetText text={sheet.subject} />
                    </>
                  ) : null}
                </span>
                <span className="ml-auto tabular-nums">
                  {stats.filledPoints} key {stats.filledPoints === 1 ? "point" : "points"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
