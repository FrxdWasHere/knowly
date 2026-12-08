import { Link } from "@tanstack/react-router";
import { FileDown, Layers, LayoutGrid, Palette, Printer, RotateCcw, Ruler, Scissors, Type } from "lucide-react";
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
  defaultDuplexFlipFor,
  flashcardFontPx,
  flashcardSheetCount,
  isMultiCard,
  multiCardCountWasClamped,
  multiCardSheetDims,
  normalizeFlashcardsPaper,
  resolveDuplexFlip,
  resolveMultiCardLayout,
  resolveMultiCardMargins,
  availableMultiCardCounts,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  type DeckFlashcardsOptions,
  type FlashcardSidesOption,
  type FlashcardSubset,
} from "@/components/print/deck-flashcards";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { MarginControl } from "@/components/print/print-margin-control";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { normalizePrintImageDpi } from "@/lib/print-rasterize";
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
    // The old per-sheet flag is dropped on load: nothing reads it
    // anymore, and removing it here keeps it from being re-saved
    // forever. A save that asked for 2 or 4 per sheet falls back to
    // single-card 1-up (see below).
    delete (parsed as unknown as Record<string, unknown>).cardsPerSheet;
    return {
      ...defaultDeckFlashcardsOptions,
      ...parsed,
      // A corrupt or out-of-range saved point size falls back to the
      // fontScale mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(parsed.fontSizePt),
      // Multi-card fields normalise at load so a half-written save can
      // never strand the studio on an unknown paper or count; an old
      // save (no new fields) stays single-card, exactly as today. The
      // old per-sheet flag is dropped here: a save that asked for 2 or
      // 4 per sheet loads as single-card 1-up — every card still
      // prints, and the save itself is untouched.
      multiCard: parsed.multiCard === true,
      sheetPaper: normalizeFlashcardsPaper(parsed.sheetPaper ?? "a4"),
      cardPaper: normalizeFlashcardsPaper(parsed.cardPaper ?? "a6"),
      customCardPaper:
        parsed.customCardPaper !== undefined
          ? {
              width:
                typeof parsed.customCardPaper.width === "number" &&
                Number.isFinite(parsed.customCardPaper.width)
                  ? parsed.customCardPaper.width
                  : CUSTOM_PAPER_DEFAULT.width,
              height:
                typeof parsed.customCardPaper.height === "number" &&
                Number.isFinite(parsed.customCardPaper.height)
                  ? parsed.customCardPaper.height
                  : CUSTOM_PAPER_DEFAULT.height,
              unit: parsed.customCardPaper.unit === "in" ? "in" : "mm",
            }
          : undefined,
      cardOrientation: parsed.cardOrientation === "portrait" ? "portrait" : "landscape",
      cardsPerPage:
        typeof parsed.cardsPerPage === "number" && Number.isFinite(parsed.cardsPerPage)
          ? Math.min(12, Math.max(1, Math.floor(parsed.cardsPerPage)))
          : 4,
      cardGapMm:
        typeof parsed.cardGapMm === "number" && Number.isFinite(parsed.cardGapMm)
          ? Math.min(25, Math.max(0, parsed.cardGapMm))
          : 0,
      duplexFlip:
        parsed.duplexFlip === "long" || parsed.duplexFlip === "short"
          ? parsed.duplexFlip
          : undefined,
      // Print-as-image: off unless explicitly saved on; a corrupt DPI
      // falls back to 200.
      printAsImage: parsed.printAsImage === true,
      imageDpi: normalizePrintImageDpi(parsed.imageDpi),
    };
  } catch {
    return defaultDeckFlashcardsOptions;
  }
}

/**
 * One-tap multi-card preset — A4 sheet, 4× A6 landscape cards, long-edge
 * flip, no margins (true size), cut guides on. Also the default applied
 * when multi-card mode is turned on.
 */
const MULTI_CARD_PRESET: Partial<DeckFlashcardsOptions> = {
  multiCard: true,
  sheetPaper: "a4",
  orientation: "landscape",
  cardPaper: "a6",
  cardOrientation: "landscape",
  cardsPerPage: 4,
  duplexFlip: "long",
  cutGuides: true,
  margins: { top: 0, right: 0, bottom: 0, left: 0 },
};

/** Gap between cards on a multi-card sheet (mm). */
const GAP_OPTIONS = [
  { mm: 0, label: "None" },
  { mm: 2, label: "2 mm" },
  { mm: 5, label: "5 mm" },
  { mm: 10, label: "10 mm" },
] as const;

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
  const [rasterizing, setRasterizing] = useState(false);
  /**
   * Print-as-image pages: one PNG data URL per sheet (null = that sheet
   * fell back to HTML), set by handlePrint after rasterizing. The paper
   * renders these as print-only <img> pages and hides the flattened HTML
   * sheets. Cleared whenever the options change, so a stale picture can
   * never print after the user re-picks something.
   */
  const [imagePages, setImagePages] = useState<(string | null)[] | null>(null);
  const studioRef = useRef<HTMLDivElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  // Normalise at use, so an old or corrupt saved paper still prints.
  const paper = normalizeFlashcardsPaper(options.paper);
  const multi = isMultiCard(options);
  const multiLayout = resolveMultiCardLayout(options);
  const multiCounts = availableMultiCardCounts(options);
  const multiClamped = multiCardCountWasClamped(options);
  const duplexFlip = resolveDuplexFlip(options);
  // In multi-card mode the sheet is the sheet paper; the single-card
  // paper only matters when the mode is off.
  const dims = multi
    ? multiCardSheetDims(options)
    : getPaperDims(paper, options.orientation, options.customPaper);
  const cardPaper = normalizeFlashcardsPaper(options.cardPaper ?? "a6");

  // Print seam for the print-as-image agent: branch on its toggle here,
  // instead of calling window.print() from the button directly.
  const handlePrint = async () => {
    if (!options.printAsImage) {
      window.print();
      return;
    }
    const root = studioRef.current;
    const skin = root?.querySelector(".paper-skin");
    const sheets = root
      ? Array.from(root.querySelectorAll(".paper-skin .print-page"))
      : [];
    if (!skin || sheets.length === 0) {
      window.print();
      return;
    }
    setRasterizing(true);
    try {
      const { rasterizeSheetElements } = await import("@/lib/print-rasterize");
      const results = await rasterizeSheetElements(
        sheets as HTMLElement[],
        skin as HTMLElement,
        dims,
        options.imageDpi ?? 200,
      );
      const pages = results.map((result) => result.dataUrl);
      const fallbackCount = results.filter((result) => result.dataUrl === null).length;
      setImagePages(pages);
      if (fallbackCount > 0) {
        toast.warning(
          `${fallbackCount} sheet${fallbackCount === 1 ? "" : "s"} couldn't be flattened and will print as text instead.`,
        );
      }
      // Let React paint the <img> pages before the print dialog opens.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      window.print();
    } catch (error) {
      // Rasterization itself failed: never lose the print — fall back to
      // the normal text sheets for the whole run.
      console.error("Print-as-image failed:", error);
      setImagePages(null);
      toast.error("Couldn't flatten the sheets — printing the normal text version instead.");
      window.print();
    } finally {
      setRasterizing(false);
    }
  };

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
        // In multi-card mode the Word page is the sheet paper, not the
        // legacy card paper; the table itself is mode-agnostic.
        { ...options, paper: multi ? normalizeFlashcardsPaper(options.sheetPaper ?? "a4") : paper },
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

  // A rasterized picture is only true for the options it was made from.
  useEffect(() => {
    setImagePages(null);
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

  return (
    <>
      <div ref={studioRef} className="mx-auto w-full">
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
                <Button
                  onClick={() => void handlePrint()}
                  disabled={filteredCards === 0 || rasterizing}
                >
                  <Printer /> {rasterizing ? "Flattening sheets…" : "Print / Save as PDF"}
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
                <OptionGroup
                  icon={<Ruler className="size-4 text-primary" />}
                  label={multi ? "Sheet paper" : "Paper"}
                >
                  <div className="flex flex-wrap gap-1.5">
                    {PAPER_SIZE_OPTIONS.map((size) => (
                      <Chip
                        key={size.id}
                        active={
                          multi
                            ? normalizeFlashcardsPaper(options.sheetPaper ?? "a4") === size.id
                            : paper === size.id
                        }
                        onClick={() =>
                          patch(multi ? { sheetPaper: size.id } : { paper: size.id })
                        }
                        label={size.label}
                        sub={size.sub}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Chip
                      active={options.orientation === "portrait"}
                      onClick={() =>
                        patch(
                          multi
                            ? { orientation: "portrait", duplexFlip: defaultDuplexFlipFor("portrait") }
                            : { orientation: "portrait" },
                        )
                      }
                      label="Portrait"
                    />
                    <Chip
                      active={options.orientation === "landscape"}
                      onClick={() =>
                        patch(
                          multi
                            ? { orientation: "landscape", duplexFlip: defaultDuplexFlipFor("landscape") }
                            : { orientation: "landscape" },
                        )
                      }
                      label="Landscape"
                    />
                  </div>
                  {(multi
                    ? normalizeFlashcardsPaper(options.sheetPaper ?? "a4")
                    : paper) === "custom" && (
                    <div className="mt-3">
                      <CustomPaperControl
                        value={options.customPaper ?? CUSTOM_PAPER_DEFAULT}
                        onChange={(customPaper) => patch({ customPaper })}
                      />
                    </div>
                  )}
                  <div className="mt-3">
                    <MarginControl
                      value={
                        multi
                          ? resolveMultiCardMargins(options)
                          : resolvePrintMargins(
                              options.margins,
                              options.marginMm,
                              PRINT_MARGIN_DEFAULT_MM,
                            )
                      }
                      onChange={(margins) => {
                        if (multi) {
                          // Multi-card margins default to None (true
                          // size); the legacy uniform field is not kept
                          // in step here, so turning the mode off falls
                          // back to the old margin instead of 0mm.
                          patch({ margins });
                          return;
                        }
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
                    {multi
                      ? "Margins are settable above, per side — None (0 mm) is the default, so cards print at true size. A margin insets each card's content inside its own card: the grid never moves and the cards never shrink. Some printers cannot print to the sheet edge and may clip the outermost dashed line slightly."
                      : "Margins are settable above, per side — Small (6 mm) is the default, so more fits on each card. Pick “Margins: None” when printing and the card still sits centred. For double-sided printing, flip on the short edge in portrait and the long edge in landscape, so each back lands behind its front. Pick the matching paper size in the print dialog, or the printer will scale the cards."}
                  </p>
                </OptionGroup>

                <OptionGroup
                  icon={<LayoutGrid className="size-4 text-primary" />}
                  label="Multi-card sheets"
                >
                  <label className="flex items-center justify-between gap-3 text-xs">
                    <span>
                      Multiple cards per sheet
                      <span className="block text-[11px] text-muted-foreground">
                        Sheet size and card size are independent — fronts
                        and backs print as aligned pairs you cut apart.
                      </span>
                    </span>
                    <Switch
                      checked={multi}
                      onCheckedChange={(v) =>
                        patch(
                          v
                            ? MULTI_CARD_PRESET
                            : { multiCard: false, margins: undefined },
                        )
                      }
                      aria-label="Multiple cards per sheet"
                    />
                  </label>
                  {multi && multiLayout && (
                    <>
                      <div className="mt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => patch(MULTI_CARD_PRESET)}
                        >
                          A4 · 4× A6 landscape
                        </Button>
                      </div>
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Card size
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {PAPER_SIZE_OPTIONS.map((size) => (
                          <Chip
                            key={size.id}
                            active={cardPaper === size.id}
                            onClick={() => patch({ cardPaper: size.id })}
                            label={size.label}
                            sub={size.sub}
                          />
                        ))}
                      </div>
                      {cardPaper === "custom" && (
                        <div className="mt-2">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                            Custom card size
                          </p>
                          <div className="mt-1.5">
                            <CustomPaperControl
                              value={options.customCardPaper ?? CUSTOM_PAPER_DEFAULT}
                              onChange={(customCardPaper) => patch({ customCardPaper })}
                            />
                          </div>
                        </div>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Chip
                          active={(options.cardOrientation ?? "landscape") === "portrait"}
                          onClick={() => patch({ cardOrientation: "portrait" })}
                          label="Cards portrait"
                        />
                        <Chip
                          active={(options.cardOrientation ?? "landscape") === "landscape"}
                          onClick={() => patch({ cardOrientation: "landscape" })}
                          label="Cards landscape"
                        />
                      </div>
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Cards per page
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {multiCounts.map((n) => (
                          <Chip
                            key={n}
                            active={multiLayout.cardsPerPage === n}
                            onClick={() => patch({ cardsPerPage: n })}
                            label={`${n} per page`}
                          />
                        ))}
                      </div>
                      {multiClamped && (
                        <p className="mt-2 text-[11px] leading-4 text-warning">
                          Only {multiLayout.maxFit} fit on this sheet — cards
                          per page reduced to {multiLayout.maxFit}.
                        </p>
                      )}
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Gap between cards
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {GAP_OPTIONS.map((gap) => (
                          <Chip
                            key={gap.mm}
                            active={(options.cardGapMm ?? 0) === gap.mm}
                            onClick={() => patch({ cardGapMm: gap.mm })}
                            label={gap.label}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                        Space between cards on the sheet, so the cut has
                        breathing room — the cut lines run down the centre
                        of the gap. None keeps the cards edge to edge.
                      </p>
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Double-sided flip
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Chip
                          active={duplexFlip === "long"}
                          onClick={() => patch({ duplexFlip: "long" })}
                          label="Long edge"
                        />
                        <Chip
                          active={duplexFlip === "short"}
                          onClick={() => patch({ duplexFlip: "short" })}
                          label="Short edge"
                        />
                      </div>
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                        Each back prints behind its front: long-edge flip
                        mirrors rows, short-edge flip mirrors columns. The
                        default follows the sheet — short edge in portrait,
                        long edge in landscape. Fronts-only or backs-only
                        still print in the mirrored positions, so a
                        separately printed backs run aligns with a fronts
                        run.
                      </p>
                    </>
                  )}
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
                        Cosmetic only — they never move or resize the cards.
                      </span>
                    </span>
                    <Switch
                      checked={options.cutGuides ?? false}
                      onCheckedChange={(v) => patch({ cutGuides: v })}
                      aria-label="Cut guides"
                    />
                  </label>
                  {multi && (
                    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                      Cards per page lives in multi-card sheets above — fronts
                      and backs print as aligned pairs on each sheet, with
                      cut lines between the cards.
                    </p>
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
                        flashcardFontPx(
                          multi ? cardPaper : paper,
                          options.fontScale ?? "normal",
                        ),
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
                  <label className="mt-3 flex items-center justify-between gap-3 text-xs">
                    <span>
                      Print as image (flattened)
                      <span className="block text-[11px] text-muted-foreground">
                        Flatten each sheet to a picture before printing — for
                        printers that refuse the normal text version.
                      </span>
                    </span>
                    <Switch
                      checked={options.printAsImage ?? false}
                      onCheckedChange={(v) => patch({ printAsImage: v })}
                      aria-label="Print as image (flattened)"
                    />
                  </label>
                  {options.printAsImage && (
                    <>
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Image quality
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {([150, 200, 300] as const).map((dpi) => (
                          <Chip
                            key={dpi}
                            active={(options.imageDpi ?? 200) === dpi}
                            onClick={() => patch({ imageDpi: dpi })}
                            label={`${dpi} DPI`}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                        Experiment: rasterized text uses system fonts — the
                        card font can&apos;t be carried into the picture —
                        and maths symbols may render with fallback glyphs.
                        If a sheet fails to flatten, it prints as normal
                        text instead.
                      </p>
                    </>
                  )}
                </OptionGroup>

                <div className="flex items-center justify-between rounded-xl border border-border bg-surface/50 p-3 text-[11px] leading-5 text-muted-foreground">
                  <span>
                    {multi && multiLayout ? (
                      <>
                        {PAPER_SIZE_OPTIONS.find((s) => s.id === (options.sheetPaper ?? "a4"))?.label}{" "}
                        sheet ·{" "}
                        {PAPER_SIZE_OPTIONS.find((s) => s.id === cardPaper)?.label} cards ·{" "}
                        {multiLayout.cardsPerPage} per page · cards{" "}
                        {multiLayout.renderedCardWmm} × {multiLayout.renderedCardHmm} mm
                        {multiLayout.gapMm > 0 ? ` · ${multiLayout.gapMm} mm gap` : ""} ·{" "}
                        {filteredCards} card{filteredCards === 1 ? "" : "s"} · {filteredSheets} page
                        {filteredSheets === 1 ? "" : "s"}.
                      </>
                    ) : (
                      <>
                        {PAPER_SIZE_OPTIONS.find((s) => s.id === paper)?.label} ·{" "}
                        {Math.round((dims.width / 96) * 10) / 10}" ×{" "}
                        {Math.round((dims.height / 96) * 10) / 10}" — {filteredCards} card
                        {filteredCards === 1 ? "" : "s"} · {filteredSheets} page
                        {filteredSheets === 1 ? "" : "s"}.
                      </>
                    )}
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
                  <DeckFlashcardsPaper
                    deck={deck}
                    options={{ ...options, paper }}
                    printImagePages={imagePages}
                  />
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
