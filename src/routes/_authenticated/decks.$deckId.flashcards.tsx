import { createFileRoute, Link } from "@tanstack/react-router";
import { Layers, Palette, Printer, RotateCcw, Ruler, Type } from "lucide-react";
import { useEffect, useState } from "react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import {
  FONT_SCALE_OPTIONS,
  PAPER_SIZE_OPTIONS,
  getPaperDims,
} from "@/components/print/course-paper";
import {
  DeckFlashcardsPaper,
  defaultDeckFlashcardsOptions,
  normalizeFlashcardsPaper,
  STORAGE_KEY_DECK_FLASHCARDS_PRINT,
  type DeckFlashcardsOptions,
} from "@/components/print/deck-flashcards";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/decks/$deckId/flashcards")({
  head: () => ({ meta: [{ title: "Print Flashcards | Knowly" }] }),
  component: DeckFlashcardsPage,
});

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
    return {
      ...defaultDeckFlashcardsOptions,
      ...(JSON.parse(raw) as DeckFlashcardsOptions),
    };
  } catch {
    return defaultDeckFlashcardsOptions;
  }
}

function DeckFlashcardsPage() {
  const { deckId } = Route.useParams();
  const { state, updateSettings } = useKnowly();
  const deck = state.decks.find((deck) => deck.id === deckId);
  const [options, setOptions] = useState<DeckFlashcardsOptions>(loadOptionsSync);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  // Normalise at use, so an old or corrupt saved paper still prints.
  const paper = normalizeFlashcardsPaper(options.paper);
  const dims = getPaperDims(paper, options.orientation);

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

  if (!deck) {
    return (
      <AppPage>
        <div className="panel mx-auto max-w-lg p-8 text-center">
          <Layers className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Deck not found</h1>
          <Button asChild className="mt-5">
            <Link to="/decks">Back to decks</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  const patch = (changes: Partial<DeckFlashcardsOptions>) =>
    setOptions((current) => ({ ...current, ...changes }));

  return (
    <AppPage>
      <div className="mx-auto w-full">
        <div className="print-hide">
          <PageHeader
            title="Flashcards studio"
            description={`${deck.title} · ${deck.questions.length} question${deck.questions.length === 1 ? "" : "s"} · ${deck.questions.length * 2} pages — one front and one back per card.`}
            action={
              <div className="flex flex-wrap items-center gap-2.5">
                <Button onClick={() => window.print()} disabled={deck.questions.length === 0}>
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
          <div className="grid gap-4 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
            <div className="panel print-hide space-y-5 self-start p-5">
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
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  Every sheet keeps a 0.5in margin around the words — pick “Margins:
                  None” when printing and the card still sits centred. For
                  double-sided printing, flip on the short edge in portrait and
                  the long edge in landscape, so each back lands behind its
                  front. Pick the matching paper size in the print dialog, or
                  the printer will scale the cards.
                </p>
              </OptionGroup>

              <OptionGroup icon={<Type className="size-4 text-primary" />} label="Typography">
                <div className="flex flex-wrap gap-1.5">
                  {FONT_SCALE_OPTIONS.map((scale) => (
                    <Chip
                      key={scale.id}
                      active={(options.fontScale ?? "normal") === scale.id}
                      onClick={() => patch({ fontScale: scale.id })}
                      label={scale.label}
                    />
                  ))}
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
                  {Math.round((dims.height / 96) * 10) / 10}" — {deck.questions.length * 2}{" "}
                  pages.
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

            <div className="preview-stage min-w-0 rounded-3xl bg-surface-2/40 p-6 sm:p-8">
              <DeckFlashcardsPaper deck={deck} options={{ ...options, paper }} />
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
    </AppPage>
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
