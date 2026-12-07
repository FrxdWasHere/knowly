import { FileDown, Printer } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import {
  CheatSheetSheet,
  CHEAT_SHEET_MARGINS,
  CHEAT_SHEET_PRINT_STORAGE_KEY,
  loadStoredCheatSheetPrint,
  type CheatSheetPrintOptions,
} from "@/components/cheat-sheet/cheat-sheet-sheet";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu, type PrintStyle } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import type { CheatSheet } from "@/lib/cheat-sheets";
import { cheatSheetExceedsPageBudget, cheatSheetStats, estimateCheatSheetFit } from "@/lib/cheat-sheets";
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

export function CheatSheetPrintStudio({
  sheet,
  headerTitle = "Cheat sheet print studio",
  headerDescription = "A dense reference card, not a notebook: short sections, tight key points, one page to print. Pick a paper theme, style and margins, then print it or save it as a Word file.",
  headerExtraActions,
  editIntro,
  editSections,
  autoPrint = false,
  onAutoPrintHandled,
}: {
  sheet: CheatSheet;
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
  // Print options: theme, palette, style and margins are this visit's
  // choices, persisted to localStorage. The stored theme falls back to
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

  // Feature 133: fits-on-one-page check — an estimate (not a measurement)
  // of the rendered sheet against one A4 page at the chosen margin.
  const fit = useMemo(
    () =>
      estimateCheatSheetFit(sheet, {
        compact: printOptions.compact,
        margin: printOptions.margin,
      }),
    [sheet, printOptions.compact, printOptions.margin],
  );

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
          paper: defaultCoursePrintOptions.paper,
          orientation: defaultCoursePrintOptions.orientation,
          fontScale: defaultCoursePrintOptions.fontScale,
          typeface: defaultCoursePrintOptions.typeface,
          spacing: defaultCoursePrintOptions.spacing,
          footerStyle: defaultCoursePrintOptions.footerStyle,
          theme: printOptions.theme,
          palette: printOptions.palette,
          printStyle: printOptions.printStyle,
        },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(blob, `${sanitizeDocxFilename(sheet.title, "cheat sheet")} — cheat sheet.docx`);
      if (result === "cancelled") return;
      toast.success(result === "shared" ? "Word document shared" : "Word document downloaded", {
        description: warningsToastDescription(warnings),
      });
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
              <Button variant="outline" onClick={handleExportDocx} disabled={docxWorking}>
                <FileDown /> {docxWorking ? "Exporting…" : "Word (.docx)"}
              </Button>
              <Button onClick={handlePrint}>
                <Printer /> Print / Save as PDF
              </Button>
            </div>
          }
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="panel print-hide space-y-5 self-start p-5">
          {editIntro}

          {cheatSheetExceedsPageBudget(sheet) && (
            <p
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-800 dark:text-amber-200"
            >
              This sheet has {cheatSheetStats(sheet).sections} sections and{" "}
              {cheatSheetStats(sheet).points} points — more than a one-page card holds, so it
              will print across several pages. Split it into a second sheet, or trim sections,
              to keep it a cheat sheet.
            </p>
          )}

          <div className={cn("space-y-3", editIntro && "border-t border-border pt-4")}>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Print options
            </p>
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
              <span className="text-xs font-medium">Print margins</span>
              <div className="flex gap-2">
                {CHEAT_SHEET_MARGINS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      setPrintOptions((current) => ({ ...current, margin: option.id }))
                    }
                    aria-pressed={printOptions.margin === option.id}
                    className={cn(
                      "rounded-full border border-border px-3 py-1.5 text-xs font-medium transition-colors",
                      printOptions.margin === option.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-4 text-muted-foreground">
                How much white space the printer leaves around the card. The theme applies on screen
                too — the sheet is paper, not app chrome.
              </p>
            </div>

            {/* Feature 133: fits-on-one-page mode — warn before printing,
                one-click Compact to pull an overflowing sheet back. */}
            <div className="space-y-2">
              <span className="text-xs font-medium">Fits on one page</span>
              {fit.fitsOnePage ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  Fits on one page
                  {printOptions.compact ? " in Compact mode" : ""} — about{" "}
                  {Math.round(fit.estimatedHeightMm)}mm of {Math.round(fit.pageHeightMm)}mm.
                </p>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {fit.sectionsOver.length}{" "}
                    {fit.sectionsOver.length === 1 ? "section" : "sections"} over one page
                  </span>{" "}
                  — {fit.sectionsOver.join(", ")} would spill onto page {fit.estimatedPages}.
                  Compact shrinks the type and gaps to pull it back.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPrintOptions((current) => ({ ...current, compact: true }))}
                  aria-pressed={printOptions.compact}
                  className={cn(
                    "rounded-full border border-border px-3 py-1.5 text-xs font-medium transition-colors",
                    printOptions.compact
                      ? "border-primary bg-primary/15 text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Compact
                </button>
                {printOptions.compact && (
                  <button
                    type="button"
                    onClick={() => setPrintOptions((current) => ({ ...current, compact: false }))}
                    className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Normal size
                  </button>
                )}
              </div>
              <p className="text-[11px] leading-4 text-muted-foreground">
                An estimate from the sheet&apos;s text — the printer is the final judge.
              </p>
            </div>
          </div>

          {editSections && (
            <div className="space-y-4 border-t border-border pt-4">{editSections}</div>
          )}
        </div>

        <div className="min-w-0">
          <CheatSheetSheet
            sheet={sheet}
            theme={printOptions.theme}
            palette={printOptions.palette}
            printStyle={printOptions.printStyle}
            margin={printOptions.margin}
            compact={printOptions.compact}
          />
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
