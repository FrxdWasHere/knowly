import { Flag, Pause, Play } from "lucide-react";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

/**
 * Feature 126 — pause and flag a card from any surface.
 *
 * Pausing uses the deck's `suspended` list, which every study surface
 * already honours (see `isCardActive` in srs.ts), so a paused card stops
 * appearing everywhere instead of only vanishing from Daily Review.
 * "Flag as broken" is a marker line in the card's note — visible on the
 * deck page next to the note itself, and reversible with one more tap.
 */

export const BROKEN_FLAG_NOTE = "⚠️ Flagged as broken";

export function isCardFlagged(note: string | undefined): boolean {
  return Boolean(note?.includes(BROKEN_FLAG_NOTE));
}

/** Toggle the broken-flag marker line in a note, preserving any other text. */
export function toggleBrokenFlag(note: string | undefined): string {
  if (isCardFlagged(note)) {
    return (note ?? "")
      .split("\n")
      .filter((line) => !line.includes(BROKEN_FLAG_NOTE))
      .join("\n")
      .trim();
  }
  const trimmed = (note ?? "").trim();
  return trimmed ? `${trimmed}\n${BROKEN_FLAG_NOTE}` : BROKEN_FLAG_NOTE;
}

export function PauseCardButton({
  deckId,
  questionId,
  showFlag = true,
  className,
}: {
  deckId: string;
  questionId: string;
  /** hide the flag button when space is tight (pause alone is enough) */
  showFlag?: boolean;
  className?: string;
}) {
  const { state, updateDeck } = useKnowly();
  const deck = state.decks.find((d) => d.id === deckId);
  if (!deck) return null;
  const paused = deck.suspended?.includes(questionId) ?? false;
  const flagged = isCardFlagged(deck.notes?.[questionId]);

  const togglePause = () => {
    updateDeck(deckId, {
      suspended: paused
        ? (deck.suspended ?? []).filter((id) => id !== questionId)
        : [...(deck.suspended ?? []), questionId],
    });
  };
  const toggleFlag = () => {
    updateDeck(deckId, {
      notes: { ...deck.notes, [questionId]: toggleBrokenFlag(deck.notes?.[questionId]) },
    });
  };

  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <button
        type="button"
        onClick={togglePause}
        aria-label={paused ? "Resume card" : "Pause card"}
        title={
          paused
            ? "Resume this card — it will appear in study again"
            : "Pause this card — it stops appearing in study, quizzes and review"
        }
        className={cn(
          "press hit-44 grid size-8 place-items-center rounded-full transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          paused
            ? "bg-warning/15 text-warning hover:bg-warning/25"
            : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
        )}
      >
        {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
      </button>
      {showFlag && (
        <button
          type="button"
          onClick={toggleFlag}
          aria-label={flagged ? "Clear broken flag" : "Flag card as broken"}
          title={
            flagged
              ? "Clear the broken flag"
              : "Flag this card as broken — adds a note on the deck page"
          }
          className={cn(
            "press hit-44 grid size-8 place-items-center rounded-full transition-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            flagged
              ? "bg-warning/15 text-warning hover:bg-warning/25"
              : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
          )}
        >
          <Flag className={cn("size-4", flagged && "fill-warning")} />
        </button>
      )}
    </span>
  );
}
