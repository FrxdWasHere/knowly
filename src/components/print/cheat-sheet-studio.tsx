import { FileDown, Printer, RotateCcw } from "lucide-react";
import { IconButton } from "@astryxdesign/core/IconButton";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import {
  CheatSheetSheet,
  cheatSheetDocxSpacing,
  cheatSheetFontPx,
  CHEAT_SHEET_PRINT_STORAGE_KEY,
  DEFAULT_CHEAT_SHEET_PRINT_OPTIONS,
  loadStoredCheatSheetPrint,
  type CheatSheetMeasuredFit,
  type CheatSheetPrintOptions,
} from "@/components/cheat-sheet/cheat-sheet-sheet";
import {
  CUSTOM_PAPER_DEFAULT,
  defaultCoursePrintOptions,
  FONT_SCALE_OPTIONS,
  fontPxToPt,
  formatFontSizePt,
  getPaperDims,
  marginsAreUniform,
  PAPER_COLUMN_OPTIONS,
  PAPER_SIZE_OPTIONS,
  resolvePrintMargins,
} from "@/lib/print-options";
import { PRINT_MARGIN_DEFAULT_MM } from "@/components/print/course-paper";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import { MarginControl } from "@/components/print/print-margin-control";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu, type PrintStyle } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PopoutButton } from "@/components/popout-button";
import { cheatSheetExceedsPageBudget, cheatSheetStats, type CheatSheet } from "@/lib/cheat-sheets";
import type { ExamTheme } from "@/lib/exam-print";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

/**
 * The cheat-sheet print studio: print-options rail + live preview +
 * header actions. Extracted from the cheat-sheet editor route so the
 * print hub (/print?type=cheat-sheet&id=…) renders the same studio
 * below its picker; the editor route is now a thin wrapper that loads
 * the sheet, renders its editing UI into the left rail, and renders this.
 *
 * The theme is this sheet's own choice — picking a marketplace theme
 * here never syncs into settings.documentTheme. Print choices persist
 * under knowly.cheat-sheet-print.v1. Print is light-only: the sheet
 * renders on document-theme paper colours (see cheat-sheet-sheet.tsx).
 */
type StoredCheatSheetPrint = Required<CheatSheetPrintOptions>;

/** Small toggle pill shared by the print-option pickers below. */
function Pill({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-sheet"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function CheatSheetPrintStudio({
  sheet,
  sidebarTop,
  headerTitle = "Cheat Sheet Print Studio",
  headerDescription = "A dense reference card, not a notebook: short sections, tight key points, one page to print. Pick a paper size, theme and style, then print it or save it as a Word file.",
  headerExtraActions,
  editIntro,
  editSections,
  autoPrint = false,
  onAutoPrintHandled,
}: {
  sheet: CheatSheet;
  /**
   * Optional panel rendered above the print-options panel in the left
   * rail — the print hub passes its item picker here, so the picker is
   * the rail's first item like the exam tab's deck picker. Per-item
   * print routes don't pass it and render exactly as before.
   */
  sidebarTop?: ReactNode;
  headerTitle?: string;
  headerDescription?: string;
  /** Extra buttons beside Word / Print — the editor passes Forge + Delete. */
  headerExtraActions?: ReactNode;
  /** Editing UI rendered at the top of the left rail (editor only). */
  editIntro?: ReactNode;
  /** Section/point editing UI rendered below the print options (editor only). */
  editSections?: ReactNode;
  /** When true, print once the sheet has rendered, then report back. */
  autoPrint?: boolean;
  onAutoPrintHandled?: () => void;
}) {
  const { state } = useKnowly();
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [docxWorking, setDocxWorking] = useState(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const autoPrintDoneRef = useRef(false);
  // Print options: theme, palette, style, paper size, orientation,
  // columns, spacing, text size and margins are this visit's choices,
  // persisted to localStorage. The stored theme falls back to
  // the shared settings.documentTheme on a first visit.
  const [printOptions, setPrintOptions] = useState<StoredCheatSheetPrint>(() =>
    loadStoredCheatSheetPrint(state.settings.documentTheme ?? "classic"),
  );

  useEffect(() => {
    window.localStorage.setItem(CHEAT_SHEET_PRINT_STORAGE_KEY, JSON.stringify(printOptions));
  }, [printOptions]);

  const pickPrintTheme = (next: ExamTheme) => {
    setPrintOptions((current) => ({ ...current, theme: next }));
  };

  // Feature 133, measured: the sheet reports its real rendered fit
  // (content height vs page height, after auto-scaling) — the warning
  // below reads this, not the old text-length estimate, so it is honest
  // about the paper, margins and sizes actually chosen. Null until the
  // sheet's first measurement lands.
  const [measuredFit, setMeasuredFit] = useState<CheatSheetMeasuredFit | null>(null);
  const patchBase = usePrintBaseSync(printOptions, setPrintOptions, { columns: true });

  const handlePrint = () => {
    const previousTitle = document.title;
    document.title = `${sheet.title} — knowly cheat sheet`;
    window.print();
    window.setTimeout(() => {
      document.title = previousTitle;
    }, 600);
  };

  // ?print=1 (from the list page's Print button): print once the sheet has
  // rendered, then tell the caller so it can strip the param and a refresh
  // does not re-print.
  useEffect(() => {
    if (!autoPrint || autoPrintDoneRef.current) return;
    autoPrintDoneRef.current = true;
    const timer = window.setTimeout(() => {
      handlePrint();
      onAutoPrintHandled?.();
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint]);

  const handleExportDocx = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setDocxWorking(true);
    try {
      // docx is a ~1 MB library — keep it out of the route chunk and load it
      // only when a Word export is actually requested.
      const { cheatSheetDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await cheatSheetDocxBlob(
        sheet,
        {
          // The Word file follows the same paper choices as the preview —
          // paper, orientation, text size and density come from the print
          // options; the typeface and footer stay the course defaults
          // (there is no typeface or footer option on cheat sheets).
          // The Word file uses the CHOSEN size, not the auto-scale factor:
          // Word reflows anyway, so a scaled-to-fill size would be wrong
          // there.
          paper: printOptions.paper,
          orientation: printOptions.orientation,
          customPaper: printOptions.customPaper,
          margins: printOptions.margins,
          marginMm: printOptions.marginMm,
          fontScale: printOptions.fontSize,
          fontSizePt: printOptions.fontSizePt,
          typeface: defaultCoursePrintOptions.typeface,
          spacing: cheatSheetDocxSpacing(printOptions.spacing),
          footerStyle: defaultCoursePrintOptions.footerStyle,
          theme: printOptions.theme,
          palette: printOptions.palette,
          printStyle: printOptions.printStyle,
          columns: printOptions.columns,
        },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(sheet.title, "cheat sheet")} — cheat sheet.docx`,
      );
      if (result === "cancelled") return;
      toast.success(
        result === "shared"
          ? "Word document shared"
          : result === "downloaded"
            ? "Word document downloaded"
            : "Word document download requested — check your files",
        {
          description: warningsToastDescription(warnings),
        },
      );
    } catch (error) {
      if (error instanceof Error && error.name === "DocxExportAbortedError") {
        toast.info("Word export cancelled");
        return;
      }
      console.error("DOCX export failed:", error);
      const message = error instanceof Error ? error.message : String(error);
      toast.error("The Word file didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
      setDocxWorking(false);
    }
  };

  return (
    <>
      <div className="print-hide">
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {headerExtraActions}
              <PopoutButton />
              <Button variant="outline" onClick={handleExportDocx} disabled={docxWorking}>
                <FileDown /> {docxWorking ? "Exporting…" : "Word (.docx)"}
              </Button>
              <Button size="lg" className="shadow-lift" onClick={handlePrint}>
                <Printer /> Print / Save as PDF
              </Button>
            </div>
          }
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <div className="space-y-6 self-start print-hide lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1 lg:pb-1">
          {sidebarTop}
          <PrintBasePanel
            value={printOptions}
            onPatch={patchBase}
            scalePt={fontPxToPt(cheatSheetFontPx(printOptions.fontSize))}
            idPrefix="cheat-sheet"
            capabilities={{ columns: true }}
          />
          <div className="panel space-y-5 p-6">
            {/* Phase 6 studio chrome: docked controls rail header.
                    Screen only (the rail is print-hide); print output
                    and pagination are untouched. */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <p className="eyebrow">Print controls</p>
              <span className="chip font-mono tabular-nums">
                {cheatSheetStats(sheet).sections} sections · {cheatSheetStats(sheet).filledPoints}{" "}
                points
              </span>
            </div>
            {editIntro}

            {cheatSheetExceedsPageBudget(sheet) && (
              <p
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-800 dark:text-amber-200"
              >
                This sheet has {cheatSheetStats(sheet).sections} sections and{" "}
                {cheatSheetStats(sheet).points} points — more than a one-page card holds, so it will
                print across several pages. Split it into a second sheet, or trim sections, to keep
                it a cheat sheet.
              </p>
            )}

            <div className={cn("space-y-3", editIntro && "border-t border-border pt-4")}>
              <p className="eyebrow">Print options</p>
              <div className="space-y-2">
                <span className="text-xs font-medium">Paper theme</span>
                <PaperThemePicker
                  theme={printOptions.theme}
                  palette={printOptions.palette}
                  baseAccent={sheet.color}
                  baseLabel="Sheet colour"
                  onTheme={pickPrintTheme}
                  onPalette={(palette) => setPrintOptions((current) => ({ ...current, palette }))}
                  onBrowseMarketplace={() => setMarketplaceOpen(true)}
                />
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Print style</span>
                <PrintStyleMenu
                  value={printOptions.printStyle}
                  onChange={(printStyle: PrintStyle) =>
                    setPrintOptions((current) => ({ ...current, printStyle }))
                  }
                />
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Paper size</span>
                <div className="flex flex-wrap gap-1.5">
                  {PAPER_SIZE_OPTIONS.map((size) => (
                    <Pill
                      key={size.id}
                      active={printOptions.paper === size.id}
                      onClick={() => setPrintOptions((current) => ({ ...current, paper: size.id }))}
                      title={size.sub}
                    >
                      {size.label}
                      <span
                        className={cn(
                          "ml-1.5 text-[10px]",
                          printOptions.paper === size.id
                            ? "text-primary-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {size.sub}
                      </span>
                    </Pill>
                  ))}
                </div>
              </div>
              {printOptions.paper === "custom" && (
                <div className="space-y-2">
                  <span className="text-xs font-medium">Custom size</span>
                  <CustomPaperControl
                    value={printOptions.customPaper ?? CUSTOM_PAPER_DEFAULT}
                    onChange={(customPaper) =>
                      setPrintOptions((current) => ({ ...current, customPaper }))
                    }
                  />
                </div>
              )}
              <div className="space-y-2">
                <span className="text-xs font-medium">Orientation</span>
                <div className="flex flex-wrap gap-1.5">
                  <Pill
                    active={printOptions.orientation === "portrait"}
                    onClick={() =>
                      setPrintOptions((current) => ({ ...current, orientation: "portrait" }))
                    }
                  >
                    Portrait
                  </Pill>
                  <Pill
                    active={printOptions.orientation === "landscape"}
                    onClick={() =>
                      setPrintOptions((current) => ({ ...current, orientation: "landscape" }))
                    }
                  >
                    Landscape
                  </Pill>
                </div>
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Columns</span>
                <div className="flex flex-wrap gap-1.5">
                  {PAPER_COLUMN_OPTIONS.map((column) => (
                    <Pill
                      key={column.id}
                      active={printOptions.columns === column.id}
                      onClick={() =>
                        setPrintOptions((current) => ({ ...current, columns: column.id }))
                      }
                      title={column.sub}
                    >
                      {column.label}
                    </Pill>
                  ))}
                </div>
                <p className="text-[11px] leading-4 text-muted-foreground">
                  One column reads like a page; two columns packs the card denser.
                </p>
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Spacing</span>
                <div className="flex flex-wrap gap-1.5">
                  <Pill
                    active={printOptions.spacing === "compact"}
                    onClick={() =>
                      setPrintOptions((current) => ({ ...current, spacing: "compact" }))
                    }
                  >
                    Compact
                  </Pill>
                  <Pill
                    active={printOptions.spacing === "roomy"}
                    onClick={() => setPrintOptions((current) => ({ ...current, spacing: "roomy" }))}
                  >
                    Roomy
                  </Pill>
                </div>
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Text size</span>
                <div className="flex flex-wrap gap-1.5">
                  {FONT_SCALE_OPTIONS.map((scale) => (
                    <Pill
                      key={scale.id}
                      active={
                        printOptions.fontSize === scale.id && printOptions.fontSizePt === undefined
                      }
                      onClick={() =>
                        setPrintOptions((current) => ({
                          ...current,
                          fontSize: scale.id,
                          fontSizePt: undefined,
                        }))
                      }
                    >
                      {scale.label}
                    </Pill>
                  ))}
                </div>
                <FontSizeDropdown
                  fontSizePt={printOptions.fontSizePt}
                  scalePt={fontPxToPt(cheatSheetFontPx(printOptions.fontSize))}
                  onPtChange={(fontSizePt) =>
                    setPrintOptions((current) => ({ ...current, fontSizePt }))
                  }
                />
              </div>
              <div className="space-y-2">
                <span className="text-xs font-medium">Print margins</span>
                <MarginControl
                  value={resolvePrintMargins(
                    printOptions.margins,
                    printOptions.marginMm,
                    PRINT_MARGIN_DEFAULT_MM,
                  )}
                  onChange={(margins) => {
                    const uniform = marginsAreUniform(margins);
                    setPrintOptions((current) => ({
                      ...current,
                      margins,
                      ...(uniform === null ? {} : { marginMm: uniform }),
                    }));
                  }}
                />
                <p className="text-[11px] leading-4 text-muted-foreground">
                  How much white space the printer leaves around the card. The theme applies on
                  screen too — the sheet is paper, not app chrome.
                </p>
              </div>

              {/* Feature 133: fits-on-one-page — measured, not estimated.
                  The sheet reports its real rendered height against the
                  chosen paper, margins and sizes, after auto-scaling. */}
              <div className="space-y-2">
                <span className="text-xs font-medium">Fits on one page</span>
                {measuredFit === null ? (
                  <p className="text-xs leading-5 text-muted-foreground">Measuring the sheet…</p>
                ) : measuredFit.fitsOnePage ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    Fits on one page
                    {printOptions.compact ? " in Compact mode" : ""} — about{" "}
                    {Math.round((measuredFit.contentHeightPx * 25.4) / 96)}mm of{" "}
                    {Math.round((measuredFit.availableHeightPx * 25.4) / 96)}mm
                    {measuredFit.autoScale && measuredFit.scaleFactor !== 1
                      ? `, type auto-scaled to ${measuredFit.scaleFactor}× (${formatFontSizePt(fontPxToPt(cheatSheetFontPx(printOptions.fontSize, printOptions.fontSizePt) * measuredFit.scaleFactor))} pt effective)`
                      : ""}
                    .
                  </p>
                ) : (
                  <p className="text-xs leading-5 text-muted-foreground">
                    <span className="font-semibold text-foreground">Still over one page</span> —
                    about {Math.round((measuredFit.contentHeightPx * 25.4) / 96)}mm of{" "}
                    {Math.round((measuredFit.availableHeightPx * 25.4) / 96)}mm
                    {measuredFit.autoScale
                      ? " even at the smallest auto-scale (0.7×)"
                      : " with auto-scale off"}
                    . Compact shrinks the type and gaps to pull it back, or split the sheet.
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium">Auto-scale to fill the page</p>
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      Scales the type up to fill dead space, or down to fit on one page (0.7×–1.5×).
                    </p>
                  </div>
                  <Switch
                    checked={printOptions.autoScale !== false}
                    onCheckedChange={(value) =>
                      setPrintOptions((current) => ({ ...current, autoScale: value }))
                    }
                    aria-label="Auto-scale to fill the page"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintOptions((current) => ({ ...current, compact: true }))}
                    aria-pressed={printOptions.compact}
                    className={cn(
                      "press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40",
                      printOptions.compact
                        ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Compact
                  </button>
                  {printOptions.compact && (
                    <button
                      type="button"
                      onClick={() => setPrintOptions((current) => ({ ...current, compact: false }))}
                      className="press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold text-muted-foreground transition-paper hover:border-primary/40 hover:text-foreground"
                    >
                      Normal size
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-4 text-muted-foreground">
                  Measured from the rendered sheet — the printer is the final judge.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3 font-mono text-[11px] leading-5 tabular-nums text-muted-foreground">
              <span>
                {PAPER_SIZE_OPTIONS.find((s) => s.id === printOptions.paper)?.label} ·{" "}
                {(() => {
                  const dims = getPaperDims(
                    printOptions.paper,
                    printOptions.orientation,
                    printOptions.customPaper,
                  );
                  return `${Math.round((dims.width / 96) * 10) / 10}" × ${Math.round((dims.height / 96) * 10) / 10}"`;
                })()}{" "}
                — {cheatSheetStats(sheet).sections} sections · {cheatSheetStats(sheet).filledPoints}{" "}
                key points.
              </span>
              <IconButton
                label="Reset all options"
                tooltip="Reset all options"
                variant="ghost"
                size="sm"
                icon={<RotateCcw className="size-4" aria-hidden />}
                onClick={() => {
                  patchBase.suppressNextSync();
                  setPrintOptions(DEFAULT_CHEAT_SHEET_PRINT_OPTIONS);
                }}
              />
            </div>

            {editSections && (
              <div className="space-y-4 border-t border-border pt-4">{editSections}</div>
            )}
          </div>
        </div>

        <div className="cheat-sheet-preview min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <div className="preview-stage dot-grid-soft min-w-0 rounded-[calc(var(--radius)+2px)] border border-border bg-surface-2/50 p-6 print:border-0 sm:p-8">
            {/* Phase 6 desk header: screen-only chrome above the sheet.
                  print-hide, so the printed page is byte-identical. */}
            <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow">Preview desk</p>
              <span className="chip font-mono tabular-nums">
                {PAPER_SIZE_OPTIONS.find((s) => s.id === printOptions.paper)?.label} ·{" "}
                {printOptions.orientation} · {printOptions.columns} col
              </span>
              <span className="chip font-mono">Exactly what prints</span>
            </div>
            <div className="anim-fade-in">
              <CheatSheetSheet
                sheet={sheet}
                theme={printOptions.theme}
                palette={printOptions.palette}
                printStyle={printOptions.printStyle}
                marginMm={printOptions.marginMm}
                margins={printOptions.margins}
                customPaper={printOptions.customPaper}
                paper={printOptions.paper}
                orientation={printOptions.orientation}
                columns={printOptions.columns}
                spacing={printOptions.spacing}
                fontSize={printOptions.fontSize}
                fontSizePt={printOptions.fontSizePt}
                compact={printOptions.compact}
                autoScale={printOptions.autoScale}
                onFitChange={setMeasuredFit}
              />
            </div>
          </div>
        </div>
      </div>

      <PrintMarketplace
        open={marketplaceOpen}
        onOpenChange={setMarketplaceOpen}
        onSelectTheme={(themeId) => pickPrintTheme(themeId)}
        documentType="cheat-sheet"
        currentTheme={printOptions.theme}
      />
    </>
  );
}
