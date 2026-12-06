import type { CSSProperties } from "react";
import { MathText } from "@/components/math/math-text";
import { documentThemeStyle, getDocumentThemeDesign } from "@/lib/document-themes";
import {
  paperThemeVars,
  EXAM_PALETTES,
  EXAM_THEMES,
  type ExamPaletteId,
  type ExamTheme,
} from "@/lib/exam-print";
import { cheatSheetStats, type CheatSheet } from "@/lib/cheat-sheets";
import { hasLatex } from "@/lib/math";
import type { PrintStyle } from "@/components/print/print-style-menu";
import { cn } from "@/lib/utils";

/**
 * The cheat sheet as a printable card: short titled sections in a two-column
 * grid of clean tiles — dense but readable, one page where possible.
 *
 * Themes: the sheet is a paper artifact, like the module/course papers — it
 * always renders on document-theme paper colours (screen and print alike),
 * never on the app's dark tokens. The chosen theme supplies the paper,
 * surface, ink, fonts and pattern; the sheet's own colour stays the accent
 * (a picked palette overrides it — see the precedence in
 * cheatSheetPaperColors). Print safety comes from the theme's "paper" mode:
 * every theme's paper colours are a light page with dark ink, so a dark
 * screen theme (terminal, neon, leather…) still prints readable — the
 * near-white screen ink never reaches paper.
 */

/** Print margins: the page margin the printer leaves around the card.
 * Standard 0.5in matches the module/course papers' fixed content margin. */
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

/** localStorage key for the per-visit print choices (palette, style, margin). */
export const CHEAT_SHEET_PRINT_STORAGE_KEY = "knowly.cheat-sheet-print.v1";

export interface CheatSheetPrintOptions {
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: PrintStyle;
  margin?: CheatSheetMargin;
  /** Feature 133: compact density — smaller type, tighter gaps. */
  compact?: boolean;
}

export const DEFAULT_CHEAT_SHEET_PRINT_OPTIONS: Required<CheatSheetPrintOptions> = {
  theme: "classic",
  palette: "theme",
  printStyle: "design",
  margin: "standard",
  compact: false,
};

/**
 * Reads the per-visit print choices (theme, palette, style, margins)
 * back from localStorage. Corrupt or unknown values fall back to the
 * defaults; the theme falls back to the shared settings.documentTheme on
 * a first visit. The list page's Word export reads the same stored
 * choices so a card exports with the sheet's print options without
 * opening the editor. The theme stays this sheet's own choice — it does
 * NOT sync into settings.documentTheme.
 */
export function loadStoredCheatSheetPrint(
  fallbackTheme: ExamTheme,
): Required<CheatSheetPrintOptions> {
  const fallback: Required<CheatSheetPrintOptions> = {
    theme: fallbackTheme,
    palette: "theme",
    printStyle: "design",
    margin: "standard",
    compact: false,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(CHEAT_SHEET_PRINT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Required<CheatSheetPrintOptions>>;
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
      margin:
        typeof parsed.margin === "string" &&
        CHEAT_SHEET_MARGINS.some((item) => item.id === parsed.margin)
          ? (parsed.margin as CheatSheetMargin)
          : "standard",
      compact: parsed.compact === true,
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
  const { accent } = paperThemeVars(theme, palette, sheetColor);
  const friendly = printStyle === "friendly";
  return {
    page: friendly ? "#ffffff" : design.paperPage,
    surface: friendly ? "#ffffff" : design.paperSurface,
    ink: design.paperInk,
    muted: friendly ? "#5b6472" : design.paperMuted,
    border: friendly
      ? "#d1d5db"
      : `color-mix(in srgb, ${design.paperInk} 20%, ${design.paperPage})`,
    accent,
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
export function cheatSheetRootStyle(colors: CheatSheetPaperColors, theme: ExamTheme): CSSProperties {
  const base = documentThemeStyle(theme, "paper", colors.accent);
  return {
    ...base,
    backgroundImage: colors.pattern,
    backgroundColor: colors.page,
    color: colors.ink,
    "--document-page": colors.page,
    "--document-surface": colors.surface,
    "--document-ink": colors.ink,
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

/** Renders `**bold**` inline; everything else is plain text. Math inside a
 * bold span (or a plain part) is typeset by KaTeX via MathText. */
export function CheatSheetPointText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          const inner = part.slice(2, -2);
          return (
            <strong key={index}>
              {hasLatex(inner) ? <MathText text={inner} /> : inner}
            </strong>
          );
        }
        return hasLatex(part) ? (
          <MathText key={index} text={part} />
        ) : (
          <span key={index}>{part}</span>
        );
      })}
    </>
  );
}

/**
 * The print stylesheet, in the theme's paper colours. The @page margin is
 * the chosen print margin; the colours are the theme's paper mode, so a
 * dark screen theme still prints light paper with dark ink.
 */
export function cheatSheetPrintStylesheet(
  colors: CheatSheetPaperColors,
  margin: CheatSheetMargin,
): string {
  const pageMargin =
    CHEAT_SHEET_MARGINS.find((m) => m.id === margin)?.pageMargin ?? "0.5in";
  return `@page { margin: ${pageMargin}; }
@media print {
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
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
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

export function CheatSheetSheet({
  sheet,
  theme = "classic",
  palette = "theme",
  printStyle = "design",
  margin = "standard",
  compact = false,
}: {
  sheet: CheatSheet;
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  printStyle?: PrintStyle;
  margin?: CheatSheetMargin;
  /** Feature 133: compact density — smaller type, tighter gaps. */
  compact?: boolean;
}) {
  const stats = cheatSheetStats(sheet);
  const colors = cheatSheetPaperColors(theme, palette, sheet.color, printStyle);
  // The resolved accent (palette > sheet colour > theme default) drives
  // every accent on the card — a picked palette really shows, it doesn't
  // just sit in the picker.
  const accent = colors.accent;
  return (
    <div
      className={cn(
        "cheat-sheet overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm",
        compact && "cheat-sheet-compact",
      )}
      style={cheatSheetRootStyle(colors, theme)}
    >
      <style>{cheatSheetPrintStylesheet(colors, margin)}</style>
      {compact && (
        <style>{`.cheat-sheet-compact .cheat-sheet-section-title { font-size: 11px !important; padding-top: 4px !important; padding-bottom: 4px !important; }
.cheat-sheet-compact .cheat-sheet-point { font-size: 11px !important; line-height: 1.3 !important; }
.cheat-sheet-compact .cheat-sheet-grid { gap: 8px !important; padding: 12px !important; }`}</style>
      )}
      {/* Accent spine across the top of the card. */}
      <div className="cheat-sheet-accent h-1.5 w-full" style={{ background: accent }} />
      <div className="border-b border-border px-5 pb-4 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          {sheet.subject ? (
            <span
              className="cheat-sheet-chip rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]"
              style={{
                color: accent,
                borderColor: `color-mix(in srgb, ${accent} 35%, transparent)`,
                background: `color-mix(in srgb, ${accent} 10%, transparent)`,
              }}
            >
              <SheetText text={sheet.subject} />
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span className="rounded-full bg-surface-2/70 px-2 py-0.5 tabular-nums">
              {stats.sections} {stats.sections === 1 ? "section" : "sections"}
            </span>
            <span className="rounded-full bg-surface-2/70 px-2 py-0.5 tabular-nums">
              {stats.filledPoints} key {stats.filledPoints === 1 ? "point" : "points"}
            </span>
          </span>
        </div>
        <h2 className="mt-3 font-display text-2xl font-semibold leading-tight tracking-tight">
          <SheetText text={sheet.title} />
        </h2>
        <div
          aria-hidden
          className="mt-3 h-px w-full"
          style={{
            background: `linear-gradient(90deg, ${accent} 0%, ${accent} 18%, transparent 60%)`,
          }}
        />
      </div>
      <div className="cheat-sheet-grid grid gap-3 p-4 sm:grid-cols-2">
        {sheet.sections.map((section, sectionIndex) => {
          // Alternate sections carry a whisper of the accent so the grid
          // reads as a designed card, not a uniform tile wall.
          const tinted = sectionIndex % 2 === 1;
          return (
            <section
              key={section.id}
              className="cheat-sheet-section overflow-hidden rounded-xl border border-border bg-surface/50"
              style={{
                borderLeftWidth: 3,
                borderLeftColor: accent,
                background: tinted
                  ? `color-mix(in srgb, ${accent} 4%, ${colors.surface})`
                  : undefined,
              }}
            >
              <h3 className="cheat-sheet-section-title flex items-baseline gap-2 border-b border-border bg-surface-2/60 px-3 py-2 text-[13px] font-semibold leading-snug">
                <span
                  aria-hidden
                  className="cheat-sheet-num shrink-0 font-display text-sm font-bold tabular-nums"
                  style={{ color: accent }}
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
              <ul className="space-y-1.5 px-3 py-2.5">
                {section.points.map((point) => (
                  <li
                    key={point.id}
                    className={cn(
                      "cheat-sheet-point flex gap-2 text-[13px] leading-snug",
                      point.text.trim() ? "text-foreground" : "italic text-muted-foreground",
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
                  <li className="text-[13px] italic leading-snug text-muted-foreground">
                    No points yet
                  </li>
                )}
              </ul>
            </section>
          );
        })}
        {sheet.sections.length === 0 && (
          <p className="text-sm italic text-muted-foreground">
            No sections yet — add one to start your cheat sheet.
          </p>
        )}
      </div>
      <div className="cheat-sheet-footer flex items-center gap-2 border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">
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
  );
}
