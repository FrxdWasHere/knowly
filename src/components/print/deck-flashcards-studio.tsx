import { Link } from "@tanstack/react-router";
import { FileDown, Layers, Palette, Printer, RotateCcw, Ruler, Scissors, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import {
  CUSTOM_PAPER_DEFAULT,
  FONT_SCALE_OPTIONS,
  PAPER_SIZE_OPTIONS,
  fontPxToPt,
  getPaperDims,
  marginsAreUniform,
  normalizeFontSizePt,
  resolvePrintMargins,
} from "@/lib/print-options";
import { PRINT_MARGIN_DEFAULT_MM } from "@/components/print/course-paper";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import {
  DeckFlashcardsPaper,
  defaultDeckFlashcardsOptions,
  effectiveCardsPerSheet,
  flashcardFontPx,
  flashcardSheetCount,
  normalizeFlashcardsPaper,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  type DeckFlashcardsOptions,
  type FlashcardSidesOption,
  type FlashcardSubset,
} from "@/components/print/deck-flashcards";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { MarginControl } from "@/components/print/print-margin-control";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import { PopoutButton } from "@/components/popout-button";
import { Switch } from "@/components/ui/switch";
import type { Deck, QuestionType } from "@/lib/types";
import { TYPE_LABELS } from "@/lib/answers";
import { questionTypes } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

/**
 * The deck flashcards studio: option rail + live preview + header actions.
 * Extracted from the /decks/$deckId/flashcards route so the print hub
 * (/print?type=flashcard&id=…) renders the same studio below its picker;
 * the route is now a thin wrapper that loads the deck and renders this.
 * Flashcards print, and export to Word (.docx) — front and back cards as
 * an editable two-column table, in the same order as print.
 * Feature 124 adds print subsets (due / missed / bookmarked / one type),
 * front-only / back-only, cut guides and N-per-sheet (A7/A6).
 * Feature 129 adds the Word (.docx) export.
 */

const SUBSET_OPTIONS: { id: FlashcardSubset; label: string; hint: string }[] = [
  { id: "all", label: "All cards", hint: "The whole deck" },
  { id: "due", label: "Due now", hint: "Cards due for review" },
  { id: "missed", label: "Missed", hint: "Cards with a lapse" },
  { id: "bookmarked", label: "Bookmarked", hint: "Your starred cards" },
];

const SIDES_OPTIONS: { id: FlashcardSidesOption; label: string }[] = [
  { id: "both", label: "Front & back" },
  { id: "front", label: "Fronts only" },
  { id: "back", label: "Backs only" },
];

function Chip({
  active,
  onClick,
  label,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  sub?: string;
}) {
  return (
    <button
      type="button"
      title={sub}
      onClick={onClick}
      className={cn(
        "press rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border text-muted-foreground hover:border-primary/40",
      )}
    >
      {label}
      {sub && <span className="ml-1.5 text-[10px] text-muted-foreground">{sub}</span>}
    </button>
  );
}

// Sync version for useState
function loadOptionsSync(): DeckFlashcardsOptions {
  if (typeof window === "undefined") return defaultDeckFlashcardsOptions;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT);
    if (!raw) return defaultDeckFlashcardsOptions;
    const parsed = JSON.parse(raw) as DeckFlashcardsOptions;
    return {
      ...defaultDeckFlashcardsOptions,
      ...parsed,
      // A corrupt or out-of-range saved point size falls back to the
      // fontScale mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(parsed.fontSizePt),
    };
  } catch {
    return defaultDeckFlashcardsOptions;
  }
}

export function DeckFlashcardsStudio({
  deck,
  sidebarTop,
}: {
  deck: Deck;
  /**
   * Optional panel rendered above the print-options panel in the left
   * rail — the print hub passes its item picker here, so the picker is
   * the rail's first item like the exam tab's deck picker. Per-item
   * print routes don't pass it and render exactly as before.
   */
  sidebarTop?: ReactNode;
}) {
  const { state, updateSettings } = useKnowly();
  const [options, setOptions] = useState<DeckFlashcardsOptions>(loadOptionsSync);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [docxWorking, setDocxWorking] = useState(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  // Normalise at use, so an old or corrupt saved paper still prints.
  const paper = normalizeFlashcardsPaper(options.paper);
  const dims = getPaperDims(paper, options.orientation, options.customPaper);

  // Feature 129 — editable Word cards: same subset / face filter as the
  // print preview, front and back as table columns with dashed cut borders.
  const handleExportDocx = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setDocxWorking(true);
    try {
      const { deckFlashcardsDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await deckFlashcardsDocxBlob(
        deck,
        { ...options, paper },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(deck.title, "flashcards")} — flashcards.docx`,
      );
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

  useEffect(() => {
    void (async () => {
      try {
        const storage = await import("@/lib/storage");
        await storage.setItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT, JSON.stringify(options));
      } catch {
        // storage may be unavailable; options simply don't persist
      }
    })();
  }, [options]);

  useEffect(() => {
    if (state.settings.documentTheme) {
      setOptions((current) =>
        current.theme === state.settings.documentTheme
          ? current
          : { ...current, theme: state.settings.documentTheme },
      );
    } else {
      updateSettings({ documentTheme: options.theme ?? "classic" });
    }
  }, [options.theme, state.settings.documentTheme, updateSettings]);

  const patch = (changes: Partial<DeckFlashcardsOptions>) =>
    setOptions((current) => ({ ...current, ...changes }));

  // Feature 124 — the counts follow the subset / face filter, not the deck.
  const { cards: filteredCards, sheets: filteredSheets } = useMemo(
    () => flashcardSheetCount(deck, { ...options, paper }),
    [deck, options, paper],
  );
  const perSheet = effectiveCardsPerSheet({ ...options, paper });
  const supportsPerSheet = paper === "a7" || paper === "a6";

  return (
    <>
      <div className="mx-auto w-full">
        <div className="print-hide">
          <PageHeader
            title="Flashcards studio"
            description={`${deck.title} · ${filteredCards} card${filteredCards === 1 ? "" : "s"} selected · ${filteredSheets} page${filteredSheets === 1 ? "" : "s"}.`}
            action={
              <div className="flex flex-wrap items-center gap-2.5">
                <PopoutButton />
                <Button
                  variant="outline"
                  onClick={() => void handleExportDocx()}
                  disabled={docxWorking || filteredCards === 0}
                >
                  <FileDown /> {docxWorking ? "Exporting…" : "Word (.docx)"}
                </Button>
                <Button onClick={() => window.print()} disabled={filteredCards === 0}>
                  <Printer /> Print / Save as PDF
                </Button>
              </div>
            }
          />
        </div>

        {deck.questions.length === 0 ? (
          <div className="panel mx-auto max-w-lg p-8 text-center">
            <Layers className="mx-auto size-8 text-muted-foreground" />
            <h1 className="mt-4 font-display text-xl font-semibold">This deck has no questions yet</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Add some questions first, then come back to print them as flashcards.
            </p>
            <Button asChild className="mt-5">
              <Link to="/decks/$deckId" params={{ deckId: deck.id }}>
                Back to deck
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
            <div className="space-y-6 self-start print-hide">
              {sidebarTop}
              <div className="panel space-y-5 p-5">
                <OptionGroup icon={<Ruler className="size-4 text-primary" />} label="Paper">
                  <div className="flex flex-wrap gap-1.5">
                    {PAPER_SIZE_OPTIONS.map((size) => (
                      <Chip
                        key={size.id}
                        active={paper === size.id}
                        onClick={() => patch({ paper: size.id })}
                        label={size.label}
                        sub={size.sub}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Chip
                      active={options.orientation === "portrait"}
                      onClick={() => patch({ orientation: "portrait" })}
                      label="Portrait"
                    />
                    <Chip
                      active={options.orientation === "landscape"}
                      onClick={() => patch({ orientation: "landscape" })}
                      label="Landscape"
                    />
                  </div>
                  {paper === "custom" && (
                    <div className="mt-3">
                      <CustomPaperControl
                        value={options.customPaper ?? CUSTOM_PAPER_DEFAULT}
                        onChange={(customPaper) => patch({ customPaper })}
                      />
                    </div>
                  )}
                  <div className="mt-3">
                    <MarginControl
                      value={resolvePrintMargins(
                        options.margins,
                        options.marginMm,
                        PRINT_MARGIN_DEFAULT_MM,
                      )}
                      onChange={(margins) => {
                        // Keep the legacy uniform field in step while the
                        // sides agree, so old saves and the Word export
                        // still see the same margin.
                        const uniform = marginsAreUniform(margins);
                        patch(
                          uniform === null
                            ? { margins }
                            : { margins, marginMm: uniform },
                        );
                      }}
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    Margins are settable above, per side — Small (6 mm) is the
                    default, so more fits on each card. Pick “Margins: None”
                    when printing and the card still sits centred. For
                    double-sided printing, flip on the short edge in portrait
                    and the long edge in landscape, so each back lands behind
                    its front. Pick the matching paper size in the print
                    dialog, or the printer will scale the cards.
                  </p>
                </OptionGroup>

                <OptionGroup icon={<Layers className="size-4 text-primary" />} label="Which cards">
                  <div className="flex flex-wrap gap-1.5">
                    {SUBSET_OPTIONS.map((subset) => (
                      <Chip
                        key={subset.id}
                        active={(options.subset ?? "all") === subset.id}
                        onClick={() => patch({ subset: subset.id })}
                        label={subset.label}
                        sub={subset.hint}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Chip
                      active={(options.typeFilter ?? "all") === "all"}
                      onClick={() => patch({ typeFilter: "all" })}
                      label="All types"
                    />
                    {(questionTypes as readonly QuestionType[]).map((type) => (
                      <Chip
                        key={type}
                        active={options.typeFilter === type}
                        onClick={() => patch({ typeFilter: type })}
                        label={TYPE_LABELS[type]}
                      />
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    Print a small targeted set — the cards due today, the ones you keep
                    missing, or one question type — instead of the whole deck.
                  </p>
                </OptionGroup>

                <OptionGroup icon={<Scissors className="size-4 text-primary" />} label="Faces & cutting">
                  <div className="flex flex-wrap gap-1.5">
                    {SIDES_OPTIONS.map((side) => (
                      <Chip
                        key={side.id}
                        active={(options.sides ?? "both") === side.id}
                        onClick={() => patch({ sides: side.id })}
                        label={side.label}
                      />
                    ))}
                  </div>
                  <label className="mt-3 flex items-center justify-between gap-3 text-xs">
                    <span>
                      Cut guides
                      <span className="block text-[11px] text-muted-foreground">
                        Dashed cut lines plus a scissors marker on each card edge.
                      </span>
                    </span>
                    <Switch
                      checked={options.cutGuides ?? false}
                      onCheckedChange={(v) => patch({ cutGuides: v })}
                      aria-label="Cut guides"
                    />
                  </label>
                  {supportsPerSheet && (
                    <>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {([1, 2, 4] as const).map((n) => (
                          <Chip
                            key={n}
                            active={perSheet === n}
                            onClick={() => patch({ cardsPerSheet: n })}
                            label={`${n} per sheet`}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                        2 or 4 per sheet is for single-sided printing — cut the cards apart
                        afterwards. Keep 1 per sheet for double-sided printing.
                      </p>
                    </>
                  )}
                </OptionGroup>

                <OptionGroup icon={<Type className="size-4 text-primary" />} label="Typography">
                  <div className="flex flex-wrap gap-1.5">
                    {FONT_SCALE_OPTIONS.map((scale) => (
                      <Chip
                        key={scale.id}
                        active={
                          (options.fontScale ?? "normal") === scale.id &&
                          options.fontSizePt === undefined
                        }
                        onClick={() => patch({ fontScale: scale.id, fontSizePt: undefined })}
                        label={scale.label}
                      />
                    ))}
                  </div>
                  <div className="mt-3">
                    <FontSizeDropdown
                      fontSizePt={options.fontSizePt}
                      scalePt={fontPxToPt(
                        flashcardFontPx(paper, options.fontScale ?? "normal"),
                      )}
                      onPtChange={(fontSizePt) => patch({ fontSizePt })}
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    Card type also scales with the paper — A7 reads smaller than A4.
                  </p>
                </OptionGroup>

                <OptionGroup icon={<Palette className="size-4 text-primary" />} label="Paper theme">
                  <div className="flex gap-2 mb-3">
                    <div className="flex-1">
                      <PaperThemePicker
                        theme={options.theme}
                        palette={options.palette}
                        baseAccent={deck.color}
                        baseLabel="Deck colour"
                        onTheme={(theme) => {
                          patch({ theme });
                          updateSettings({ documentTheme: theme });
                        }}
                        onPalette={(palette) => patch({ palette })}
                        onBrowseMarketplace={() => setMarketplaceOpen(true)}
                      />
                    </div>
                  </div>
                </OptionGroup>

                <OptionGroup icon={<Printer className="size-4 text-primary" />} label="Print style">
                  <PrintStyleMenu
                    value={options.printStyle}
                    onChange={(printStyle) => patch({ printStyle })}
                  />
                </OptionGroup>

                <div className="flex items-center justify-between rounded-xl border border-border bg-surface/50 p-3 text-[11px] leading-5 text-muted-foreground">
                  <span>
                    {PAPER_SIZE_OPTIONS.find((s) => s.id === paper)?.label} ·{" "}
                    {Math.round((dims.width / 96) * 10) / 10}" ×{" "}
                    {Math.round((dims.height / 96) * 10) / 10}" — {filteredCards} card
                    {filteredCards === 1 ? "" : "s"} · {filteredSheets} page
                    {filteredSheets === 1 ? "" : "s"}
                    {perSheet > 1 ? ` · ${perSheet} per sheet` : ""}.
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setOptions(defaultDeckFlashcardsOptions)}
                    title="Reset all options"
                  >
                    <RotateCcw /> Reset
                  </Button>
                </div>
              </div>
            </div>

            <div className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
              <div className="preview-stage min-w-0 rounded-3xl bg-surface-2/40 p-6 sm:p-8">
                {filteredCards === 0 ? (
                  <div className="panel mx-auto max-w-lg p-8 text-center">
                    <Layers className="mx-auto size-8 text-muted-foreground" />
                    <h1 className="mt-4 font-display text-xl font-semibold">
                      No cards match this filter
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Try a different subset or question type — nothing in this deck is due,
                      missed or bookmarked right now.
                    </p>
                  </div>
                ) : (
                  <DeckFlashcardsPaper deck={deck} options={{ ...options, paper }} />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <PrintMarketplace
        open={marketplaceOpen}
        onOpenChange={setMarketplaceOpen}
        onSelectTheme={(themeId, palette) => {
          patch({ theme: themeId });
          updateSettings({ documentTheme: themeId });
          if (palette) patch({ palette });
        }}
        documentType="deck"
        currentTheme={options.theme}
        heroLayout="page"
      />
    </>
  );
}

function OptionGroup({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        {icon}
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {label}
        </p>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}
