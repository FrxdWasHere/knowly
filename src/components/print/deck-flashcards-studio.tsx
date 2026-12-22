import { Link } from "@tanstack/react-router";
import {
  FileDown,
  Layers,
  LayoutGrid,
  Palette,
  Printer,
  RotateCcw,
  Ruler,
  Scissors,
  Shuffle,
  Type,
} from "lucide-react";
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
  normalizeCustomPaperSize,
  normalizeFontSizePt,
  normalizePrintMargins,
  resolvePrintMargins,
  type CustomPaperSize,
  type PaperSizeId,
} from "@/lib/print-options";
import { EXAM_PALETTES, EXAM_THEMES } from "@/lib/exam-print";
import {
  MAX_CARDS_PER_PAGE,
  clampCardsPerPage,
  computeNUpLayout,
  computeSheetLayout,
  derivedMaxCardsPerPage,
  flashcardBackOmitsExplanation,
  multiCardAllowedCounts,
  normalizeMultiCardCount,
  paperDimsMm,
  type MultiCardSheetLayout,
} from "@/lib/flashcard-sheet-layout";
import { PRINT_MARGIN_DEFAULT_MM } from "@/components/print/course-paper";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import {
  DeckFlashcardsPaper,
  buildFlashcardSheets,
  defaultDeckFlashcardsOptions,
  defaultDuplexFlipFor,
  flashcardFontPx,
  flashcardFontPxForCardMm,
  flashcardSelectionFromOptions,
  flashcardSelectionPool,
  flashcardSheetCount,
  normalizeFlashcardSelection,
  isMultiCard,
  multiCardCountWasClamped,
  multiCardSheetDims,
  normalizeFlashcardsPaper,
  resolveDuplexFlip,
  resolveMultiCardLayout,
  resolveMultiCardMargins,
  availableMultiCardCounts,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1,
  type DeckFlashcardsOptions,
  type FlashcardSelectionMode,
  type FlashcardSidesOption,
  type FlashcardSubset,
} from "@/components/print/deck-flashcards";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
import { MarginControl } from "@/components/print/print-margin-control";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { normalizePrintImageDpi } from "@/lib/print-rasterize";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
 * front-only / back-only, cut guides and multi-card sheets — a sheet
 * divided N-up (derived mode), with an exact custom card size as the
 * advanced escape hatch.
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

const SELECTION_OPTIONS: { id: FlashcardSelectionMode; label: string }[] = [
  { id: "all", label: "All of them" },
  { id: "random", label: "Random subset" },
  { id: "range", label: "Card range" },
];

/**
 * A clamped whole-number field that keeps the typed draft while
 * editing (so "15" can be typed over "1") and commits only values
 * inside 1..max; blur falls back to the committed value.
 */
function SelectionNumberInput({
  id,
  label,
  value,
  max,
  describedBy,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  max: number;
  describedBy?: string;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={Math.max(1, max)}
        step={1}
        value={draft ?? String(value)}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === "") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(Math.min(Math.max(1, max), Math.max(1, Math.floor(parsed))));
          }
        }}
        onBlur={() => setDraft(null)}
        className="min-h-11 font-mono tabular-nums"
      />
    </div>
  );
}

function Chip({
  active,
  onClick,
  label,
  sub,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  sub?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={sub}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "press min-h-11 rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-paper",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-sheet"
          : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
        // A disabled chip stays legible — it explains itself in the hint
        // below the picker, so it must not fade into the panel.
        disabled && "cursor-not-allowed opacity-40 hover:border-border",
      )}
    >
      {label}
      {sub && (
        <span
          className={cn("ml-1.5 text-[11px]", active ? "text-primary-foreground" : "opacity-70")}
        >
          {sub}
        </span>
      )}
    </button>
  );
}

/**
 * Typable cards-per-page count beside the preset chips. The draft is
 * the only thing typing changes: the count commits on blur/Enter
 * (clamped to what the sheet / card size can hold), Escape reverts,
 * and merely tabbing through commits nothing — so an untouched
 * effective value can never overwrite a larger requested count, and
 * intermediate keystrokes ("1" on the way to "12") never rebuild the
 * preview or flash explanations back on.
 */
function CardsPerPageInput({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (count: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const [dirty, setDirty] = useState(false);
  const rangeId = useRef(`cards-per-page-range-${Math.random().toString(36).slice(2, 8)}`).current;
  const revertingRef = useRef(false);
  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
      setDirty(false);
    }
  }, [value, focused]);
  const valid = /^\d+$/.test(draft.trim());
  const commit = () => {
    if (revertingRef.current) {
      revertingRef.current = false;
      return;
    }
    if (!dirty) return;
    if (valid) {
      const clamped = clampCardsPerPage(Number.parseInt(draft, 10), max);
      onChange(clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(value));
    }
    setDirty(false);
  };
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold text-muted-foreground focus-within:border-primary focus-within:outline-none focus-within:ring-4 focus-within:ring-primary/15">
      <span>Custom</span>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft}
        aria-label="Custom cards per page"
        aria-describedby={rangeId}
        aria-invalid={dirty && !valid}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          setDraft(event.target.value);
          setDirty(true);
        }}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            revertingRef.current = true;
            setDraft(String(value));
            setDirty(false);
            event.currentTarget.blur();
          }
        }}
        className="w-14 bg-transparent text-center text-base text-foreground outline-none sm:text-[13px]"
      />
      <span id={rangeId} className="text-[11px] opacity-70">
        1–{max}
      </span>
    </label>
  );
}

/** Gap between cards on a multi-card sheet (mm). */
const GAP_OPTIONS = [
  { mm: 0, label: "None" },
  { mm: 2, label: "2 mm" },
  { mm: 5, label: "5 mm" },
  { mm: 10, label: "10 mm" },
] as const;

/** Millimetres for readouts: "148.5", never "148.50" or "147.9999". */
function formatMm(mm: number): string {
  return String(Math.round(mm * 100) / 100);
}

/** Two animation frames: React has painted by the second one. Raced
 * against a timeout: rAF never fires in a backgrounded tab, and a
 * print must not hang (then fire unexpectedly) because of it. */
function waitForPaint(): Promise<void> {
  const painted = new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  // Visible tab: trust rAF (a 250ms cap can print before React
  // commits on slow hardware). Hidden tab: rAF never fires, so the
  // timeout is the only way the run ever settles.
  if (typeof document === "undefined" || !document.hidden) return painted;
  return Promise.race([painted, new Promise<void>((resolve) => setTimeout(resolve, 250))]);
}

/** Wait (bounded) for flattened <img> pages to decode before the
 * print dialog snapshots them — paint alone does not guarantee
 * multi-megabyte data URLs have decoded on old hardware. */
async function waitForImageDecode(root: HTMLElement | null): Promise<void> {
  if (!root) return;
  const images = Array.from(root.querySelectorAll<HTMLImageElement>(".flashcard-image-page img"));
  if (images.length === 0) return;
  // Batched: decoding every page at once spikes memory on the large
  // decks this guards. Four at a time, bounded overall.
  const decodeAll = (async () => {
    for (let i = 0; i < images.length; i += 4) {
      await Promise.allSettled(images.slice(i, i + 4).map((img) => img.decode()));
    }
  })();
  await Promise.race([decodeAll, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

function layoutsMatchForMigration(
  oldLayout: MultiCardSheetLayout,
  derivedLayout: MultiCardSheetLayout,
): boolean {
  const close = (a: number, b: number) => Math.abs(a - b) <= 0.011;
  return (
    oldLayout.cardsPerPage === derivedLayout.cardsPerPage &&
    close(oldLayout.renderedCardWmm, derivedLayout.renderedCardWmm) &&
    close(oldLayout.renderedCardHmm, derivedLayout.renderedCardHmm) &&
    close(oldLayout.renderedGapMm, derivedLayout.renderedGapMm) &&
    oldLayout.gridCols === derivedLayout.gridCols &&
    oldLayout.gridRows === derivedLayout.gridRows &&
    close(oldLayout.gridWmm, derivedLayout.gridWmm) &&
    close(oldLayout.gridHmm, derivedLayout.gridHmm) &&
    close(oldLayout.offsetXmm, derivedLayout.offsetXmm) &&
    close(oldLayout.offsetYmm, derivedLayout.offsetYmm) &&
    close(oldLayout.scale, derivedLayout.scale)
  );
}

// Every field is validated on the way in: a corrupt or half-written
// save must never strand the studio on a chip with no active state or
// NaN geometry, so anything unrecognised falls back to that field's
// default rather than flowing through.
export function parseDeckFlashcardsOptions(raw: string | null): DeckFlashcardsOptions {
  if (!raw) return defaultDeckFlashcardsOptions;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return defaultDeckFlashcardsOptions;
    }
    const save = parsed as Record<string, unknown>;
    const defaults = defaultDeckFlashcardsOptions;
    // The old per-sheet flag is simply not read: nothing uses it
    // anymore, and building the options field by field keeps it (and
    // any other unknown field) from being re-saved forever. A save
    // that asked for 2 or 4 per sheet loads as single-card 1-up —
    // every card still prints.
    const multiCard = save.multiCard === true;
    const sheetPaper = normalizeFlashcardsPaper(save.sheetPaper ?? "a4");
    const cardPaper = normalizeFlashcardsPaper(save.cardPaper ?? "a6");
    const customPaper =
      save.customPaper !== undefined
        ? normalizeCustomPaperSize(save.customPaper)
        : { ...CUSTOM_PAPER_DEFAULT };
    const marginMm =
      typeof save.marginMm === "number" && Number.isFinite(save.marginMm)
        ? Math.min(25, Math.max(0, save.marginMm))
        : (defaults.marginMm ?? PRINT_MARGIN_DEFAULT_MM);
    const cardsPerPage =
      typeof save.cardsPerPage === "number" && Number.isFinite(save.cardsPerPage)
        ? Math.min(MAX_CARDS_PER_PAGE, Math.max(1, Math.floor(save.cardsPerPage)))
        : 4;
    // The gap snaps to an offered choice, so a saved 3mm (or NaN)
    // still lands on a chip instead of between two of them.
    const cardGapMm =
      typeof save.cardGapMm === "number" && Number.isFinite(save.cardGapMm)
        ? GAP_OPTIONS.reduce((nearest, gap) =>
            Math.abs(gap.mm - (save.cardGapMm as number)) <
            Math.abs(nearest.mm - (save.cardGapMm as number))
              ? gap
              : nearest,
          ).mm
        : 0;
    const orientation =
      save.orientation === "portrait" || save.orientation === "landscape"
        ? save.orientation
        : defaults.orientation;
    const cardOrientation = save.cardOrientation === "portrait" ? "portrait" : "landscape";
    const customCardPaper =
      save.customCardPaper !== undefined
        ? normalizeCustomPaperSize(save.customCardPaper)
        : undefined;
    // Card-size mode: a v2 save says outright. A v1 multi-card save
    // migrates to derived only when the old effective layout already
    // is the derived layout — same effective count, rendered card
    // dimensions, gap, grid shape, and placement. Merely naming an
    // eligible sheet and an allowed count is not enough: an A6 card
    // on A4, for example, is half a millimetre narrower than the
    // derived card and sits half a millimetre from the sheet edge.
    // Anything that differs keeps its exact old geometry as custom
    // mode, including the pre-N-up grid ranking.
    let cardSizeMode: DeckFlashcardsOptions["cardSizeMode"] =
      save.cardSizeMode === "derived" || save.cardSizeMode === "custom"
        ? save.cardSizeMode
        : undefined;
    const migratedFromV1 = cardSizeMode === undefined;
    if (cardSizeMode === undefined && !multiCard) {
      // Single-card saves carry no mode decision; derived is the
      // standing default the preset would apply anyway.
      cardSizeMode = "derived";
    }
    if (cardSizeMode === undefined && multiCard) {
      const allowed = multiCardAllowedCounts(sheetPaper, customPaper);
      if (allowed.length === 0) {
        cardSizeMode = "custom";
      } else {
        const sheet = paperDimsMm(sheetPaper, orientation, customPaper);
        const card = paperDimsMm(cardPaper, cardOrientation, customCardPaper);
        const oldLayout = computeSheetLayout({
          sheetWmm: sheet.widthMm,
          sheetHmm: sheet.heightMm,
          cardWmm: card.widthMm,
          cardHmm: card.heightMm,
          cardsPerPage,
          gapMm: cardGapMm,
          packGridRanking: "legacy-squarest",
        });
        const derivedLayout = computeNUpLayout({
          sheetWmm: sheet.widthMm,
          sheetHmm: sheet.heightMm,
          count: normalizeMultiCardCount(cardsPerPage, allowed),
          gapMm: cardGapMm,
        });
        cardSizeMode = layoutsMatchForMigration(oldLayout, derivedLayout) ? "derived" : "custom";
      }
    }
    const legacyPackGrid =
      multiCard && cardSizeMode === "custom" && (migratedFromV1 || save.legacyPackGrid === true);
    // Derived mode is only meaningful on an eligible sheet: a save
    // that pairs it with A6/A7 (or a too-small custom sheet) falls
    // back to custom, which preserves the geometry it describes.
    // Otherwise the count clamps to the sheet's typed-count ceiling,
    // so state is valid before the first render.
    let normalizedCardsPerPage = cardsPerPage;
    if (multiCard && cardSizeMode === "derived") {
      const allowed = multiCardAllowedCounts(sheetPaper, customPaper);
      if (allowed.length === 0) {
        cardSizeMode = "custom";
      } else {
        const sheet = paperDimsMm(sheetPaper, orientation, customPaper);
        normalizedCardsPerPage = clampCardsPerPage(
          cardsPerPage,
          derivedMaxCardsPerPage(sheet.widthMm, sheet.heightMm),
        );
      }
    }
    return {
      paper: normalizeFlashcardsPaper(save.paper ?? defaults.paper),
      orientation,
      theme: EXAM_THEMES.some((theme) => theme.id === save.theme)
        ? (save.theme as DeckFlashcardsOptions["theme"])
        : defaults.theme,
      palette:
        save.palette === "theme" || EXAM_PALETTES.some((palette) => palette.id === save.palette)
          ? (save.palette as DeckFlashcardsOptions["palette"])
          : defaults.palette,
      printStyle:
        save.printStyle === "design" || save.printStyle === "friendly"
          ? save.printStyle
          : defaults.printStyle,
      fontScale: FONT_SCALE_OPTIONS.some((scale) => scale.id === save.fontScale)
        ? (save.fontScale as DeckFlashcardsOptions["fontScale"])
        : defaults.fontScale,
      // A corrupt or out-of-range saved point size falls back to the
      // fontScale mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(save.fontSizePt),
      subset: SUBSET_OPTIONS.some((subset) => subset.id === save.subset)
        ? (save.subset as FlashcardSubset)
        : defaults.subset,
      typeFilter:
        save.typeFilter === "all" ||
        (questionTypes as readonly string[]).includes(save.typeFilter as string)
          ? (save.typeFilter as DeckFlashcardsOptions["typeFilter"])
          : defaults.typeFilter,
      // Selection numbers are validated against the actual pool at
      // print time (deck sizes differ); here they only need to be
      // sane positive integers, and the seed a bounded string.
      selectionMode: SELECTION_OPTIONS.some((mode) => mode.id === save.selectionMode)
        ? (save.selectionMode as FlashcardSelectionMode)
        : defaults.selectionMode,
      selectionCount:
        typeof save.selectionCount === "number" && Number.isFinite(save.selectionCount)
          ? Math.max(1, Math.floor(save.selectionCount))
          : defaults.selectionCount,
      selectionStart:
        typeof save.selectionStart === "number" && Number.isFinite(save.selectionStart)
          ? Math.max(1, Math.floor(save.selectionStart))
          : defaults.selectionStart,
      selectionEnd:
        typeof save.selectionEnd === "number" && Number.isFinite(save.selectionEnd)
          ? Math.max(1, Math.floor(save.selectionEnd))
          : defaults.selectionEnd,
      selectionSeed:
        typeof save.selectionSeed === "string" && save.selectionSeed.length > 0
          ? save.selectionSeed.slice(0, 128)
          : undefined,
      sides: SIDES_OPTIONS.some((side) => side.id === save.sides)
        ? (save.sides as FlashcardSidesOption)
        : defaults.sides,
      cutGuides: save.cutGuides === true,
      multiCard,
      cardSizeMode,
      legacyPackGrid,
      sheetPaper,
      cardPaper,
      customCardPaper,
      cardOrientation,
      cardsPerPage: normalizedCardsPerPage,
      cardGapMm,
      duplexFlip:
        save.duplexFlip === "long" || save.duplexFlip === "short" ? save.duplexFlip : undefined,
      marginMm,
      // Per-side margins only survive as a real object (or the old
      // uniform number); anything else drops to undefined so the
      // mode's own default applies. Missing sides fill the way the
      // resolvers would have filled them — 0 in multi-card mode,
      // the single-card default otherwise.
      margins:
        (typeof save.margins === "object" && save.margins !== null) ||
        (typeof save.margins === "number" && Number.isFinite(save.margins))
          ? normalizePrintMargins(save.margins, multiCard ? 0 : PRINT_MARGIN_DEFAULT_MM)
          : undefined,
      customPaper,
      // Print-as-image: off unless explicitly saved on; a corrupt DPI
      // falls back to 200.
      printAsImage: save.printAsImage === true,
      imageDpi: normalizePrintImageDpi(save.imageDpi),
    };
  } catch {
    return defaultDeckFlashcardsOptions;
  }
}

function hasUsableOptionsRecord(raw: string | null): raw is string {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function loadOptionsSync(): {
  options: DeckFlashcardsOptions;
  foundLocalRecord: boolean;
} {
  if (typeof window === "undefined") {
    return { options: defaultDeckFlashcardsOptions, foundLocalRecord: true };
  }
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT) ||
      window.localStorage.getItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1);
    return {
      options: parseDeckFlashcardsOptions(raw),
      foundLocalRecord: hasUsableOptionsRecord(raw),
    };
  } catch {
    return { options: defaultDeckFlashcardsOptions, foundLocalRecord: false };
  }
}

/**
 * Read a saved record through the same shared storage layer that
 * writes it. Older saves can exist only in IndexedDB, because the
 * shared layer writes there when available and uses localStorage
 * only as a fallback. localStorage is consulted after the shared
 * layer for each key, and v2 still wins over v1.
 */
export async function readDeckFlashcardsOptionsRaw(
  readStorage: (key: string) => Promise<string | null> = async (key) =>
    (await import("@/lib/storage")).getItem(key),
  readLocal: (key: string) => string | null = (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
): Promise<string | null> {
  for (const key of [STORAGE_KEY_DECK_FLASHCARDS_PRINT, STORAGE_KEY_DECK_FLASHCARDS_PRINT_V1]) {
    try {
      const stored = await readStorage(key);
      if (hasUsableOptionsRecord(stored)) return stored;
    } catch {
      // Fall through to the localStorage copy for this key.
    }
    const local = readLocal(key);
    if (hasUsableOptionsRecord(local)) return local;
  }
  return null;
}

/**
 * One-tap multi-card preset — A4 landscape sheet divided 4-up in
 * derived mode, long-edge flip, no margins (true size), cut guides
 * on. Also the default applied when multi-card mode is turned on, so
 * enabling it from an A6/A7 (or too-small custom) sheet bumps the
 * sheet to A4 instead of stranding derived mode on a sheet it cannot
 * divide. The A6 landscape card fields stay for the custom-card-size
 * escape hatch, which opens on the size the preset used to print.
 */
const MULTI_CARD_PRESET: Partial<DeckFlashcardsOptions> = {
  multiCard: true,
  cardSizeMode: "derived",
  legacyPackGrid: false,
  sheetPaper: "a4",
  orientation: "landscape",
  cardPaper: "a6",
  cardOrientation: "landscape",
  cardsPerPage: 4,
  duplexFlip: "long",
  cutGuides: true,
  margins: { top: 0, right: 0, bottom: 0, left: 0 },
};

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
  const [initialLoad] = useState(loadOptionsSync);
  const [options, setOptions] = useState<DeckFlashcardsOptions>(initialLoad.options);
  const [optionsHydrated, setOptionsHydrated] = useState(initialLoad.foundLocalRecord);
  const optionsEditedRef = useRef(false);
  // A pick made before the IndexedDB hydration lands must win over both
  // the hydrated record and the stored print base (see usePrintBaseSync).
  const [editedBeforeHydration, setEditedBeforeHydration] = useState(false);
  const markEdited = () => {
    optionsEditedRef.current = true;
    if (!optionsHydrated) setEditedBeforeHydration(true);
  };
  const flashcardBaseCaps = {
    paper: false,
    orientation: false,
    customPaper: false,
    margins: false,
  } as const;
  const patchBaseRaw = usePrintBaseSync(
    options,
    setOptions,
    flashcardBaseCaps,
    // Sync stays off until hydration: applying the base to the
    // pre-hydration defaults and then diffing the hydrated record
    // would overwrite the base with this studio's saved setup.
    optionsHydrated,
    // Theme follows settings.documentTheme on open — see course studio.
    { ...flashcardBaseCaps, theme: false },
    !editedBeforeHydration,
  );
  const patchBase = (partial: Parameters<typeof patchBaseRaw>[0]) => {
    markEdited();
    patchBaseRaw(partial);
    if (partial.theme) updateSettings({ documentTheme: partial.theme });
  };
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [docxWorking, setDocxWorking] = useState(false);
  const [rasterizing, setRasterizing] = useState(false);
  const [rasterProgress, setRasterProgress] = useState<{
    done: number;
    total: number;
    fallbackCount: number;
  } | null>(null);
  /** Sheets that fell back to text: printing pauses for Fred's call
   * instead of toasting under the modal print dialog. */
  const [pendingFallback, setPendingFallback] = useState<{
    count: number;
    total: number;
    reason?: string;
  } | null>(null);
  const [rasterNote, setRasterNote] = useState<string | null>(null);
  const userCancelledRunRef = useRef<number | null>(null);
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
  /** Screen-reader confirmation for Redraw, whose visible hint text
   * does not change when only the seed does. */
  const [drawAnnouncement, setDrawAnnouncement] = useState("");
  const [vectorWorking, setVectorWorking] = useState(false);
  const [vectorProgress, setVectorProgress] = useState<string | null>(null);
  const vectorAbortRef = useRef<AbortController | null>(null);
  /**
   * Print run token: every raster run captures the current value, and
   * anything that would make its pages stale — an options or deck
   * change, a newer print, unmounting — bumps it. A run that finds
   * its token superseded must neither commit image pages nor open
   * the print dialog.
   */
  const printRunRef = useRef(0);
  const activePrintRef = useRef<{ run: number; controller: AbortController } | null>(null);
  // Normalise at use, so an old or corrupt saved paper still prints.
  const paper = normalizeFlashcardsPaper(options.paper);
  const multi = isMultiCard(options);
  // Derived mode divides the sheet N-up; custom mode is the escape
  // hatch with an exact card size. Unset means derived.
  const cardSizeMode = options.cardSizeMode ?? "derived";
  const derivedMode = multi && cardSizeMode === "derived";
  const customCardMode = multi && cardSizeMode === "custom";
  const sheetPaper = normalizeFlashcardsPaper(options.sheetPaper ?? "a4");
  // Counts the current sheet may divide into; empty means multi-card
  // is unavailable on it in derived mode (A6/A7, or a custom sheet
  // smaller than A5).
  const sheetAllowedCounts = multiCardAllowedCounts(sheetPaper, options.customPaper);
  const sheetEligible = sheetAllowedCounts.length > 0;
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

  // No local record does not mean no saved record: older saves may
  // exist only in IndexedDB. Until that read finishes, the save
  // effect below stays gated so defaults cannot take precedence over
  // an unread v1 record. A pick made in the meantime wins over the
  // hydrated record.
  useEffect(() => {
    if (optionsHydrated) return;
    let cancelled = false;
    void (async () => {
      const raw = await readDeckFlashcardsOptionsRaw();
      if (cancelled) return;
      if (raw && !optionsEditedRef.current) {
        setOptions(parseDeckFlashcardsOptions(raw));
      }
      setOptionsHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [optionsHydrated]);

  // Print seam for the print-as-image agent: branch on its toggle here,
  // instead of calling window.print() from the button directly.
  const handlePrint = async () => {
    // Starting a print supersedes any raster run still in flight and
    // stops its remaining sheet work, rather than merely ignoring
    // the pages it would have produced.
    activePrintRef.current?.controller.abort();
    activePrintRef.current = null;
    const run = ++printRunRef.current;
    const controller = new AbortController();
    const isCurrent = () => printRunRef.current === run && !controller.signal.aborted;
    if (!options.printAsImage) {
      window.print();
      return;
    }
    const root = studioRef.current;
    const skin = root?.querySelector(".paper-skin");
    const sheets = root ? Array.from(root.querySelectorAll(".paper-skin .print-page")) : [];
    if (!skin || sheets.length === 0) {
      window.print();
      return;
    }
    activePrintRef.current = { run, controller };
    setRasterizing(true);
    setRasterProgress({ done: 0, total: sheets.length, fallbackCount: 0 });
    setPendingFallback(null);
    setRasterNote(null);
    try {
      const { rasterizeSheetElements } = await import("@/lib/print-rasterize");
      const results = await rasterizeSheetElements(
        sheets as HTMLElement[],
        skin as HTMLElement,
        dims,
        normalizePrintImageDpi(options.imageDpi),
        undefined,
        controller.signal,
        { onProgress: (progress) => isCurrent() && setRasterProgress(progress) },
      );
      // The deck or options changed mid-raster (or a newer print
      // started): these pages describe sheets that no longer exist.
      if (!isCurrent()) return;
      const pages = results.map((result) => result.dataUrl);
      const fallbacks = results.filter((result) => result.dataUrl === null);
      const downscaled = results.filter((result) => result.downscaled).length;
      setImagePages(pages);
      if (downscaled > 0) {
        setRasterNote(
          `${downscaled} sheet${downscaled === 1 ? " was" : "s were"} flattened at a lower resolution to stay within memory limits.`,
        );
      }
      await waitForPaint();
      if (!isCurrent()) return;
      if (fallbacks.length > 0) {
        // Pause: a toast under the modal print dialog is a warning
        // nobody reads, and mixed image/text output is exactly what
        // print-as-image exists to avoid. Fred decides.
        setPendingFallback({
          count: fallbacks.length,
          total: results.length,
          reason: fallbacks.find((result) => result.error)?.error,
        });
        return;
      }
      await waitForImageDecode(root);
      if (!isCurrent()) return;
      window.print();
    } catch (error) {
      if (userCancelledRunRef.current === run) {
        userCancelledRunRef.current = null;
        setRasterNote("Flattening cancelled — nothing was printed.");
        return;
      }
      // A superseded run stays silent: whatever replaced it owns the
      // dialog (and the toast) now.
      if (!isCurrent()) return;
      // Rasterization itself failed: never lose the print — fall back to
      // the normal text sheets for the whole run.
      console.error("Print-as-image failed:", error);
      setImagePages(null);
      toast.error("Couldn't flatten the sheets — printing the normal text version instead.");
      // The stale <img> pages must be gone from the DOM before the
      // dialog opens, or they are what prints.
      await waitForPaint();
      if (!isCurrent()) return;
      window.print();
    } finally {
      // Only the live run clears the busy state; a superseded run
      // must not re-enable the button under its replacement. (When
      // invalidation came from an options/deck change with no
      // replacement, that effect clears it instead.)
      if (activePrintRef.current?.run === run) {
        activePrintRef.current = null;
        setRasterizing(false);
        setRasterProgress(null);
      }
    }
  };

  const cancelRasterizing = () => {
    const active = activePrintRef.current;
    if (!active) return;
    userCancelledRunRef.current = active.run;
    active.controller.abort();
  };

  const printWithFallbacks = async () => {
    setPendingFallback(null);
    await waitForPaint();
    await waitForImageDecode(studioRef.current);
    window.print();
  };

  // Feature 129 — editable Word cards: same subset / face filter as the
  // print preview, front and back as table columns with dashed cut borders.

  // Vector PDF: text drawn directly, no DOM layout — spools in
  // seconds where browser print of dense sheets crawls. Edge cases
  // (symbols, LaTeX, scripts, emoji, images, long faces) are handled
  // per face and reported in the result notice, never refused.
  const handleExportVectorPdf = async () => {
    if (vectorWorking) return;
    setVectorWorking(true);
    const sheets = buildFlashcardSheets(deck, options);
    const controller = new AbortController();
    vectorAbortRef.current = controller;
    try {
      const { exportFlashcardsVectorPdf } = await import("@/lib/flashcard-vector-pdf");
      const result = await exportFlashcardsVectorPdf({
        deckTitle: deck.title,
        sheets,
        // Exact nominal mm, not px-rounded dims (A4 must be 210x297,
        // not 210.08x297.13, or printers scale-to-fit and duplex
        // registration shifts).
        ...(() => {
          const mm = paperDimsMm(
            multi ? normalizeFlashcardsPaper(options.sheetPaper ?? "a4") : paper,
            options.orientation ?? "portrait",
            options.customPaper,
          );
          return { sheetWmm: mm.widthMm, sheetHmm: mm.heightMm };
        })(),
        marginsMm: multi
          ? resolveMultiCardMargins(options)
          : resolvePrintMargins(options.margins, options.marginMm, PRINT_MARGIN_DEFAULT_MM),
        fontSizePt: flashcardFontPx(paper, options.fontScale, options.fontSizePt) * (72 / 96),
        cutGuides: options.cutGuides,
        signal: controller.signal,
        onProgress: (done, total) => setVectorProgress(`Building PDF… ${done}/${total} sheets`),
      });
      if (result.download === "cancelled") {
        toast.info("Vector PDF share cancelled — nothing was saved.");
        return;
      }
      toast.success(
        `Vector PDF ready: ${result.pages} pages, ${Math.max(1, Math.round(result.bytes / 1024))} KB. Print at 100% / actual size.` +
          (result.notice ? ` Note: ${result.notice}.` : ""),
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        toast.info("Vector PDF cancelled — nothing was downloaded.");
      } else {
        console.error("Vector PDF export failed:", error);
        toast.error("Couldn't build the vector PDF — Print / Save as PDF still works.");
      }
    } finally {
      vectorAbortRef.current = null;
      setVectorWorking(false);
      setVectorProgress(null);
    }
  };

  const handleExportDocx = async () => {
    // A new export supersedes one still running; unmount aborts too
    // (see the cleanup effect below). Without this the signal was
    // created, passed down, and never fired.
    exportAbortRef.current?.abort();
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
      if (exportAbortRef.current !== controller || controller.signal.aborted) return;
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(deck.title, "flashcards")} — flashcards.docx`,
      );
      if (exportAbortRef.current !== controller || controller.signal.aborted) return;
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
      // Superseded (or unmounted) exports stay silent — the run that
      // replaced this one owns the outcome the user hears about.
      if (exportAbortRef.current !== controller) return;
      if (error instanceof Error && error.name === "DocxExportAbortedError") {
        toast.info("Word export cancelled");
        return;
      }
      console.error("DOCX export failed:", error);
      const message = error instanceof Error ? error.message : String(error);
      toast.error("The Word file didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
        setDocxWorking(false);
      }
    }
  };

  const patch = (changes: Partial<DeckFlashcardsOptions>) => {
    markEdited();
    const geometryKeys: (keyof DeckFlashcardsOptions)[] = [
      "paper",
      "orientation",
      "multiCard",
      "cardSizeMode",
      "sheetPaper",
      "cardPaper",
      "customPaper",
      "customCardPaper",
      "cardOrientation",
      "cardsPerPage",
      "cardGapMm",
    ];
    const clearsLegacyPackGrid =
      changes.legacyPackGrid === undefined &&
      geometryKeys.some((key) => Object.hasOwn(changes, key));
    setOptions((current) => ({
      ...current,
      ...changes,
      ...(clearsLegacyPackGrid ? { legacyPackGrid: false } : {}),
    }));
  };

  /**
   * Sheet picker: in derived mode the count re-clamps against the
   * new sheet's ceiling in the same patch, so state is never briefly
   * invalid. An ineligible sheet keeps the count — the hint explains,
   * and picking an eligible sheet (or custom card size) recovers.
   */
  const patchSheetPaper = (sizeId: PaperSizeId) => {
    if (!multi) {
      patch({ paper: sizeId });
      return;
    }
    if (!derivedMode) {
      patch({ sheetPaper: sizeId });
      return;
    }
    const allowed = multiCardAllowedCounts(sizeId, options.customPaper);
    const sheet = paperDimsMm(sizeId, options.orientation ?? "portrait", options.customPaper);
    patch({
      sheetPaper: sizeId,
      ...(allowed.length > 0
        ? {
            cardsPerPage: clampCardsPerPage(
              options.cardsPerPage ?? 4,
              derivedMaxCardsPerPage(sheet.widthMm, sheet.heightMm),
            ),
          }
        : {}),
    });
  };

  /** Custom sheet dims: same count re-normalisation as the sheet picker. */
  const patchCustomSheet = (customPaper: CustomPaperSize) => {
    if (derivedMode && sheetPaper === "custom") {
      const allowed = multiCardAllowedCounts("custom", customPaper);
      const sheet = paperDimsMm("custom", options.orientation ?? "portrait", customPaper);
      patch({
        customPaper,
        ...(allowed.length > 0
          ? {
              cardsPerPage: clampCardsPerPage(
                options.cardsPerPage ?? 4,
                derivedMaxCardsPerPage(sheet.widthMm, sheet.heightMm),
              ),
            }
          : {}),
      });
      return;
    }
    patch({ customPaper });
  };

  /**
   * The custom-card-size escape hatch. Switching back to derived on a
   * sheet it cannot divide (A6/A7, too-small custom) bumps the sheet
   * to A4 — the same recovery as enabling multi-card — rather than
   * stranding derived mode with no valid count. The toggle's hint
   * says so before the user commits.
   */
  const patchCardSizeMode = (toCustom: boolean) => {
    if (toCustom) {
      patch({ cardSizeMode: "custom" });
      return;
    }
    if (sheetEligible) {
      const sheet = paperDimsMm(sheetPaper, options.orientation ?? "portrait", options.customPaper);
      patch({
        cardSizeMode: "derived",
        cardsPerPage: clampCardsPerPage(
          options.cardsPerPage ?? 4,
          derivedMaxCardsPerPage(sheet.widthMm, sheet.heightMm),
        ),
      });
      return;
    }
    const a4 = paperDimsMm("a4", options.orientation ?? "portrait", options.customPaper);
    patch({
      cardSizeMode: "derived",
      sheetPaper: "a4",
      cardsPerPage: clampCardsPerPage(
        options.cardsPerPage ?? 4,
        derivedMaxCardsPerPage(a4.widthMm, a4.heightMm),
      ),
    });
  };

  /**
   * Reset must also align the shared document theme: the theme-sync
   * effect below re-applies settings.documentTheme over options, so
   * resetting options alone left the old theme in force.
   */
  const handleReset = () => {
    markEdited();
    patchBaseRaw.suppressNextSync();
    setOptions(defaultDeckFlashcardsOptions);
    updateSettings({
      documentTheme: defaultDeckFlashcardsOptions.theme ?? "classic",
    });
  };

  // Feature 124 — the counts follow the subset / face filter, not the
  // deck. One `now` per render feeds the count, so the "due" subset
  // is judged at the same instant the paper below builds its sheets
  // in this render, not at whatever moment each happens to run.
  const renderNow = Date.now();
  const { cards: filteredCards, sheets: filteredSheets } = useMemo(
    () => flashcardSheetCount(deck, { ...options, paper }, renderNow),
    [deck, options, paper, renderNow],
  );
  // The pool the selection draws from, and the selection clamped to
  // it — the numbers the controls show are the numbers that print,
  // even when a saved count outgrows this deck.
  const selectionPoolSize = useMemo(
    () =>
      flashcardSelectionPool(deck, options.subset ?? "all", options.typeFilter ?? "all", renderNow)
        .length,
    [deck, options.subset, options.typeFilter, renderNow],
  );
  const selection = normalizeFlashcardSelection(
    flashcardSelectionFromOptions(options),
    selectionPoolSize,
  );

  /**
   * Everything about the deck and filter that changes the rendered
   * sheets, as one comparable string. Rasterized pages are only true
   * for the plan they were made from, so a deck swap or edit (same
   * options, different cards) must clear them just like an options
   * change does — while an unrelated re-render, which reproduces
   * this string exactly, must not.
   */
  const planSignature = useMemo(
    () =>
      JSON.stringify([
        deck.id,
        deck.title,
        deck.color,
        deck.questions,
        deck.bookmarks,
        deck.suspended ?? [],
        deck.srs ?? {},
        options.subset ?? "all",
        options.sides ?? "both",
        options.typeFilter ?? "all",
        options.selectionMode ?? "all",
        options.selectionCount,
        options.selectionStart,
        options.selectionEnd,
        options.selectionSeed,
        filteredCards,
        filteredSheets,
      ]),
    [
      deck,
      options.subset,
      options.sides,
      options.typeFilter,
      options.selectionMode,
      options.selectionCount,
      options.selectionStart,
      options.selectionEnd,
      options.selectionSeed,
      filteredCards,
      filteredSheets,
    ],
  );

  useEffect(() => {
    if (!optionsHydrated) return;
    // Saving always writes the v2 key. The localStorage mirror is
    // what loadOptionsSync reads synchronously on the next mount —
    // the storage layer writes IndexedDB, which a sync load cannot
    // see — so without it a migrated v1 save would re-migrate (and
    // newer picks would be lost) on every reload.
    try {
      window.localStorage.setItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT, JSON.stringify(options));
    } catch {
      // storage may be unavailable; options simply don't persist
    }
    void (async () => {
      try {
        const storage = await import("@/lib/storage");
        await storage.setItem(STORAGE_KEY_DECK_FLASHCARDS_PRINT, JSON.stringify(options));
      } catch {
        // storage may be unavailable; options simply don't persist
      }
    })();
  }, [options, optionsHydrated]);

  // A rasterized picture is only true for the options and deck plan
  // it was made from. Either changing clears the pages, supersedes
  // any raster run still in flight, and frees the print button that
  // run was holding.
  useEffect(() => {
    printRunRef.current += 1;
    const activePrint = activePrintRef.current;
    if (activePrint) {
      activePrint.controller.abort();
      activePrintRef.current = null;
      toast.warning(
        "Printing didn't run because the cards or print options changed while the sheets were being prepared. Press Print again to use the updated sheets.",
      );
    }
    setImagePages(null);
    setRasterizing(false);
    setRasterProgress(null);
    setPendingFallback(null);
  }, [options, planSignature]);

  // Unmounting supersedes a raster run and aborts a Word export, so
  // neither can commit, toast, or open a dialog after the studio is
  // gone.
  useEffect(
    () => () => {
      printRunRef.current += 1;
      activePrintRef.current?.controller.abort();
      activePrintRef.current = null;
      exportAbortRef.current?.abort();
      exportAbortRef.current = null;
    },
    [],
  );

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
                  disabled={docxWorking || rasterizing || filteredCards === 0}
                >
                  <FileDown /> {docxWorking ? "Exporting…" : "Word (.docx)"}
                </Button>
                {rasterizing && (
                  <Button variant="outline" onClick={cancelRasterizing}>
                    Cancel flattening
                  </Button>
                )}
                {vectorWorking && (
                  <Button variant="outline" onClick={() => vectorAbortRef.current?.abort()}>
                    Cancel PDF
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={() => void handleExportVectorPdf()}
                  disabled={vectorWorking || filteredCards === 0}
                  title="Fast vector PDF, print at 100% / actual size"
                >
                  <FileDown />{" "}
                  {vectorWorking ? (vectorProgress ?? "Building PDF…") : "Vector PDF (fast)"}
                </Button>
                <Button
                  size="lg"
                  className="shadow-lift"
                  onClick={() => void handlePrint()}
                  disabled={filteredCards === 0 || docxWorking}
                  loading={rasterizing}
                >
                  <Printer />{" "}
                  {rasterizing
                    ? rasterProgress
                      ? `Flattening ${rasterProgress.done} of ${rasterProgress.total}…`
                      : "Flattening sheets…"
                    : "Print / Save as PDF"}
                </Button>
              </div>
            }
          />
        </div>

        <div className="print-hide">
          {rasterNote && !pendingFallback && (
            <p aria-live="polite" className="mx-auto mt-3 max-w-3xl text-sm text-muted-foreground">
              {rasterNote}
            </p>
          )}
          {pendingFallback && (
            <div
              role="alert"
              className="mx-auto mt-3 flex max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/60 p-4 text-sm"
            >
              <p className="min-w-56 flex-1">
                {pendingFallback.count} of {pendingFallback.total} sheet
                {pendingFallback.total === 1 ? "" : "s"} couldn&apos;t be flattened and will print
                as normal text instead.
                {pendingFallback.reason ? ` (${pendingFallback.reason})` : ""}
              </p>
              <Button autoFocus onClick={() => void printWithFallbacks()}>
                Print anyway
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  // Declining must stick: clear the flattened pages
                  // so a later Ctrl+P prints plain text, not the
                  // mixed output just declined.
                  setPendingFallback(null);
                  setImagePages(null);
                  setRasterNote("Didn't print. The flattened pages were discarded.");
                }}
              >
                Don&apos;t print
              </Button>
            </div>
          )}
        </div>

        {deck.questions.length === 0 ? (
          <div className="panel mx-auto max-w-lg p-8 text-center">
            <Layers className="mx-auto size-8 text-muted-foreground" />
            <h1 className="mt-4 font-display text-xl font-semibold">
              This deck has no questions yet
            </h1>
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
          <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] print:block">
            <div className="space-y-6 self-start print-hide lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1 lg:pb-1">
              {sidebarTop}
              <PrintBasePanel
                value={options}
                onPatch={patchBase}
                scalePt={fontPxToPt(
                  derivedMode && multiLayout
                    ? flashcardFontPxForCardMm(
                        multiLayout.renderedCardWmm,
                        multiLayout.renderedCardHmm,
                        options.fontScale ?? "normal",
                      )
                    : flashcardFontPx(multi ? cardPaper : paper, options.fontScale ?? "normal"),
                )}
                idPrefix="flashcard"
                capabilities={{
                  paper: false,
                  orientation: false,
                  customPaper: false,
                  margins: false,
                }}
              />
              <div className="panel space-y-5 p-6">
                {/* Phase 6 studio chrome: docked controls rail header.
                    Screen only (the rail is print-hide); print output
                    and pagination are untouched. */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                  <p className="eyebrow">Print controls</p>
                  <span className="chip font-mono tabular-nums">
                    {filteredCards} cards · {filteredSheets} pages
                  </span>
                </div>
                <OptionGroup
                  icon={<Ruler className="size-4 text-primary" />}
                  label={multi ? "Sheet paper" : "Paper"}
                >
                  <div className="flex flex-wrap gap-1.5">
                    {PAPER_SIZE_OPTIONS.map((size) => (
                      <Chip
                        key={size.id}
                        active={multi ? sheetPaper === size.id : paper === size.id}
                        onClick={() => patchSheetPaper(size.id)}
                        label={size.label}
                        sub={size.sub}
                        // Derived mode divides the sheet, and A6/A7
                        // are card sizes, not sheets to divide. They
                        // stay available in custom card mode (and as
                        // single-card paper), just not here.
                        disabled={derivedMode && (size.id === "a6" || size.id === "a7")}
                      />
                    ))}
                  </div>
                  {derivedMode && (
                    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                      {sheetEligible
                        ? "Multi-card sheets need A5 or larger — A6 and A7 are single-card sizes. A custom card size (below) can still use them as sheets."
                        : "This sheet is too small to divide — multi-card needs A5 or larger. Pick a larger sheet, or use a custom card size below."}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Chip
                      active={options.orientation === "portrait"}
                      onClick={() =>
                        patch(
                          multi
                            ? {
                                orientation: "portrait",
                                duplexFlip: defaultDuplexFlipFor("portrait"),
                              }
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
                            ? {
                                orientation: "landscape",
                                duplexFlip: defaultDuplexFlipFor("landscape"),
                              }
                            : { orientation: "landscape" },
                        )
                      }
                      label="Landscape"
                    />
                  </div>
                  {(multi ? sheetPaper : paper) === "custom" && (
                    <div className="mt-3">
                      <CustomPaperControl
                        value={options.customPaper ?? CUSTOM_PAPER_DEFAULT}
                        onChange={patchCustomSheet}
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
                        patch(uniform === null ? { margins } : { margins, marginMm: uniform });
                      }}
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    {multi
                      ? "Margins are settable above, per side — None (0 mm) is the default, so cards print at true size. A margin insets each card's content inside its own card: the grid never moves and the cards never shrink. Some printers cannot print to the sheet edge and may clip the outermost dashed line slightly."
                      : "Margins are settable above, per side — Small (6 mm) is the default, so more fits on each card. Pick “Margins: None” when printing and the card still sits centred. For double-sided printing, flip on the long edge, so each back lands upright behind its front. Pick the matching paper size in the print dialog, or the printer will scale the cards."}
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
                        Divide a sheet into equal cards you cut apart — fronts and backs print as
                        aligned pairs. An exact custom card size is available too.
                      </span>
                    </span>
                    <Switch
                      checked={multi}
                      onCheckedChange={(v) =>
                        patch(v ? MULTI_CARD_PRESET : { multiCard: false, margins: undefined })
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
                          A4 landscape · 4 per sheet
                        </Button>
                      </div>
                      {derivedMode && (
                        <>
                          <p className="eyebrow mt-4">Cards per sheet</p>
                          {multiCounts.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {multiCounts.map((n) => (
                                <Chip
                                  key={n}
                                  active={multiLayout.cardsPerPage === n}
                                  onClick={() => patch({ cardsPerPage: n })}
                                  label={`${n} per sheet`}
                                />
                              ))}
                              <CardsPerPageInput
                                value={multiLayout.cardsPerPage}
                                max={derivedMaxCardsPerPage(
                                  multiLayout.sheetWmm,
                                  multiLayout.sheetHmm,
                                )}
                                onChange={(cardsPerPage) => patch({ cardsPerPage })}
                              />
                            </div>
                          ) : (
                            <p className="mt-1.5 text-[11px] leading-4 text-warning">
                              This sheet cannot be divided — multi-card needs A5 or larger.
                            </p>
                          )}
                          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                            Card size: {formatMm(multiLayout.renderedCardWmm)} ×{" "}
                            {formatMm(multiLayout.renderedCardHmm)} mm ({multiLayout.gridCols} ×{" "}
                            {multiLayout.gridRows} grid).
                            {sheetEligible
                              ? ` The sheet is divided evenly, so the card size follows the sheet and the count${
                                  multiLayout.gapMm > 0
                                    ? " — the gap below is taken out of each card"
                                    : ""
                                }.`
                              : " Until the sheet is large enough to divide, cards keep the custom card size."}
                          </p>
                        </>
                      )}
                      <label className="mt-3 flex items-center justify-between gap-3 text-xs">
                        <span>
                          Custom card size
                          <span className="block text-[11px] text-muted-foreground">
                            {customCardMode
                              ? sheetEligible
                                ? "Pick an exact card size instead of dividing the sheet."
                                : "Pick an exact card size instead of dividing the sheet. Switching this off moves the sheet to A4, because multi-card needs A5 or larger."
                              : "Advanced: pick an exact card size instead of dividing the sheet."}
                          </span>
                        </span>
                        <Switch
                          checked={customCardMode}
                          onCheckedChange={patchCardSizeMode}
                          aria-label="Custom card size"
                        />
                      </label>
                      {customCardMode && (
                        <>
                          <p className="eyebrow mt-4">Card size</p>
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
                              <p className="eyebrow">Custom card size</p>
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
                          <p className="eyebrow mt-4">Cards per page</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {multiCounts.map((n) => (
                              <Chip
                                key={n}
                                active={multiLayout.cardsPerPage === n}
                                onClick={() => patch({ cardsPerPage: n })}
                                label={`${n} per page`}
                              />
                            ))}
                            <CardsPerPageInput
                              value={multiLayout.cardsPerPage}
                              max={Math.min(MAX_CARDS_PER_PAGE, multiLayout.maxFit)}
                              onChange={(cardsPerPage) => patch({ cardsPerPage })}
                            />
                          </div>
                          {multiClamped && (
                            <p className="mt-2 text-[11px] leading-4 text-warning">
                              Only {multiLayout.maxFit} fit on this sheet — cards per page reduced
                              to {multiLayout.maxFit}.
                            </p>
                          )}
                        </>
                      )}
                      {flashcardBackOmitsExplanation(multiLayout.cardsPerPage) && (
                        <p
                          aria-live="polite"
                          className="mt-2 text-[11px] leading-4 text-muted-foreground"
                        >
                          At {multiLayout.cardsPerPage} per page, card backs print the answer only —
                          explanations are omitted so the answer keeps the room.
                        </p>
                      )}
                      <p className="eyebrow mt-4">Gap between cards</p>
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
                        Space between cards on the sheet, so the cut has breathing room — the cut
                        lines run down the centre of the gap. None keeps the cards edge to edge.
                        {derivedMode
                          ? " In divided mode the gap comes out of the cards, so they print slightly smaller."
                          : ""}
                      </p>
                      <p className="eyebrow mt-4">Double-sided flip</p>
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
                        Pick the same flip here and in the print dialog. Long-edge flip turns the
                        sheet over around its long edges; short-edge flip around its short edges.
                        Backs are placed to land behind their fronts for the flip you choose — long
                        edge is the default. Fronts-only or backs-only still print in the mirrored
                        positions, so a separately printed backs run aligns with a fronts run.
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
                    Print a small targeted set — the cards due today, the ones you keep missing, or
                    one question type — instead of the whole deck.
                  </p>
                  <div
                    role="group"
                    aria-labelledby="flashcard-selection-label"
                    className="mt-4 border-t border-border pt-4"
                  >
                    <p id="flashcard-selection-label" className="eyebrow">
                      How many
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {SELECTION_OPTIONS.map((mode) => (
                        <Chip
                          key={mode.id}
                          active={selection.mode === mode.id}
                          onClick={() =>
                            patch({
                              selectionMode: mode.id,
                              // First random pick mints the draw seed, so
                              // the set on screen is the set that prints.
                              ...(mode.id === "random" && !options.selectionSeed
                                ? {
                                    selectionSeed: `draw-${Date.now().toString(36)}-${Math.floor(
                                      Math.random() * 1e9,
                                    ).toString(36)}`,
                                  }
                                : {}),
                            })
                          }
                          label={mode.label}
                        />
                      ))}
                    </div>
                    {selection.mode === "random" && (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <div className="w-28">
                          <SelectionNumberInput
                            id="flashcard-selection-count"
                            label="Cards to draw"
                            value={selection.count}
                            max={selectionPoolSize}
                            disabled={selectionPoolSize === 0}
                            describedBy="flashcard-selection-hint"
                            onChange={(selectionCount) => patch({ selectionCount })}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={selectionPoolSize === 0}
                          onClick={() => {
                            patch({
                              selectionSeed: `draw-${Date.now().toString(36)}-${Math.floor(
                                Math.random() * 1e9,
                              ).toString(36)}`,
                            });
                            setDrawAnnouncement(
                              `New random draw of ${selection.count} card${selection.count === 1 ? "" : "s"}.`,
                            );
                          }}
                        >
                          <Shuffle /> Redraw
                        </Button>
                        <span role="status" className="sr-only">
                          {drawAnnouncement}
                        </span>
                      </div>
                    )}
                    {selection.mode === "range" && (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <div className="w-28">
                          <SelectionNumberInput
                            id="flashcard-selection-start"
                            label="From card"
                            value={Math.min(
                              Math.max(1, selectionPoolSize),
                              Math.max(1, options.selectionStart ?? 1),
                            )}
                            max={selectionPoolSize}
                            disabled={selectionPoolSize === 0}
                            describedBy="flashcard-selection-hint"
                            onChange={(selectionStart) => patch({ selectionStart })}
                          />
                        </div>
                        <div className="w-28">
                          <SelectionNumberInput
                            id="flashcard-selection-end"
                            label="To card"
                            value={Math.min(
                              Math.max(1, selectionPoolSize),
                              Math.max(1, options.selectionEnd ?? 20),
                            )}
                            max={selectionPoolSize}
                            disabled={selectionPoolSize === 0}
                            describedBy="flashcard-selection-hint"
                            onChange={(selectionEnd) => patch({ selectionEnd })}
                          />
                        </div>
                      </div>
                    )}
                    {selection.mode !== "all" && (
                      <p
                        id="flashcard-selection-hint"
                        className="mt-2 text-[11px] leading-4 text-muted-foreground"
                      >
                        {selectionPoolSize === 0
                          ? "No cards match the filters above, so there is nothing to draw from yet."
                          : selection.mode === "random"
                            ? `${selection.count} of the ${selectionPoolSize} card${selectionPoolSize === 1 ? "" : "s"} above, drawn at random. The preview is the exact set that prints — Redraw for a different draw.`
                            : `Cards ${selection.start} to ${selection.end} of the ${selectionPoolSize} above, in deck order.`}
                      </p>
                    )}
                  </div>
                </OptionGroup>

                <OptionGroup
                  icon={<Scissors className="size-4 text-primary" />}
                  label="Faces & cutting"
                >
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
                        Dashed cut lines plus a scissors marker on each card edge. Cosmetic only —
                        they never move or resize the cards.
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
                      How many cards sit on each sheet is set in multi-card sheets above — fronts
                      and backs print as aligned pairs, with cut lines between the cards.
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
                        derivedMode && multiLayout
                          ? flashcardFontPxForCardMm(
                              multiLayout.renderedCardWmm,
                              multiLayout.renderedCardHmm,
                              options.fontScale ?? "normal",
                            )
                          : flashcardFontPx(
                              multi ? cardPaper : paper,
                              options.fontScale ?? "normal",
                            ),
                      )}
                      onPtChange={(fontSizePt) => patch({ fontSizePt })}
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    Card type also scales with the card size — smaller cards read smaller than
                    larger ones.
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
                        Flatten each sheet to a picture before printing — for printers that refuse
                        the normal text version.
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
                      <p className="eyebrow mt-4">Image quality</p>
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
                        {filteredSheets > 100 && (
                          <span className="mb-1 block font-medium text-foreground">
                            {filteredSheets} sheets will be flattened one by one — this can take a
                            while and use a lot of memory. Consider multi-card, 150 DPI, or a
                            subset.
                          </span>
                        )}
                        Experiment: rasterized text uses system fonts — the card font can&apos;t be
                        carried into the picture — and maths symbols may render with fallback
                        glyphs. If a sheet fails to flatten, it prints as normal text instead.
                      </p>
                    </>
                  )}
                </OptionGroup>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3 font-mono text-[11px] leading-5 tabular-nums text-muted-foreground">
                  <span>
                    {multi && multiLayout ? (
                      <>
                        {PAPER_SIZE_OPTIONS.find((s) => s.id === sheetPaper)?.label} sheet (
                        {formatMm(multiLayout.sheetWmm)} × {formatMm(multiLayout.sheetHmm)} mm) ·{" "}
                        {multiLayout.cardsPerPage} per sheet
                        {customCardMode
                          ? ` · ${PAPER_SIZE_OPTIONS.find((s) => s.id === cardPaper)?.label} cards`
                          : ""}{" "}
                        · cards {formatMm(multiLayout.renderedCardWmm)} ×{" "}
                        {formatMm(multiLayout.renderedCardHmm)} mm
                        {multiLayout.gapMm > 0
                          ? ` · ${formatMm(multiLayout.gapMm)} mm gap`
                          : ""} · {filteredCards} card{filteredCards === 1 ? "" : "s"} ·{" "}
                        {filteredSheets} page{filteredSheets === 1 ? "" : "s"}.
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
                  <Button variant="ghost" size="sm" onClick={handleReset} title="Reset all options">
                    <RotateCcw /> Reset
                  </Button>
                </div>
              </div>
            </div>

            <div className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1 print:static print:max-h-none print:overflow-visible print:pr-0">
              <div className="preview-stage dot-grid-soft min-w-0 rounded-[28px] border border-border bg-surface-2/50 p-6 print:border-0 sm:p-8">
                {/* Phase 6 desk header: screen-only chrome above the sheet.
                  print-hide, so the printed page is byte-identical. */}
                <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow">Preview desk</p>
                  <span className="chip font-mono tabular-nums">
                    {filteredCards} selected · {filteredSheets} page
                    {filteredSheets === 1 ? "" : "s"}
                  </span>
                  <span className="chip font-mono">Exactly what prints</span>
                </div>
                {filteredCards === 0 ? (
                  <div className="panel mx-auto max-w-lg p-8 text-center">
                    <Layers className="mx-auto size-8 text-muted-foreground" />
                    <h1 className="mt-4 font-display text-xl font-semibold">
                      No cards match this filter
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Try a different subset or question type — nothing in this deck is due, missed
                      or bookmarked right now.
                    </p>
                  </div>
                ) : (
                  <div className="anim-fade-in relative">
                    {rasterizing && (
                      <div
                        role="progressbar"
                        aria-label="Flattening sheets"
                        aria-valuemin={0}
                        aria-valuemax={rasterProgress?.total ?? filteredSheets}
                        aria-valuenow={rasterProgress?.done ?? 0}
                        className="print-hide absolute inset-0 z-10 space-y-3 rounded-2xl bg-surface/80 p-6 transition-paper"
                      >
                        <div className="skeleton h-5 w-2/5" />
                        <div className="skeleton h-4 w-3/5" />
                        <div className="skeleton h-40 w-full" />
                        <p className="font-mono text-xs tabular-nums text-muted-foreground">
                          {rasterProgress
                            ? `Flattening sheet ${Math.min(rasterProgress.done + 1, rasterProgress.total)} of ${rasterProgress.total}…`
                            : `Flattening ${filteredSheets} sheet${filteredSheets === 1 ? "" : "s"}…`}
                        </p>
                      </div>
                    )}
                    <DeckFlashcardsPaper
                      deck={deck}
                      options={{ ...options, paper }}
                      printImagePages={imagePages}
                      now={renderNow}
                    />
                  </div>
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
        <p className="eyebrow">{label}</p>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}
