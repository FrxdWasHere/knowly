import { useState } from "react";
import { Layers, MousePointerClick } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createFlashcardState,
  DEMO_FLASHCARD,
  flipFlashcard,
} from "@/lib/onboarding-demos";

/**
 * FlashcardDemo — tap the card to flip between question and answer.
 *
 * The flip is a 3D rotate driven by Tailwind `transition-transform` and the
 * `rotate-y-180` / `backface-hidden` utilities only. No inline animation or
 * transition styles, so Potato Mode (which kills all transitions) turns the
 * flip into an instant swap with no other change.
 */
export function FlashcardDemo() {
  const [state, setState] = useState(createFlashcardState);

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
        <Layers className="size-4 text-primary" aria-hidden />
        Flashcard
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          French Basics
        </span>
      </div>

      <button
        type="button"
        onClick={() => setState(flipFlashcard)}
        aria-label={
          state.flipped
            ? "Flashcard showing the answer. Tap to flip back to the question."
            : "Flashcard showing the question. Tap to flip to the answer."
        }
        className="block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [perspective:1200px]"
      >
        <div
          className={cn(
            "relative h-40 w-full transition-transform duration-(--motion-entrance) transform-3d",
            state.flipped && "rotate-y-180",
          )}
        >
          {/* Front — the question */}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-border bg-surface-2 p-4 text-center backface-hidden">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {DEMO_FLASHCARD.frontHint}
            </span>
            <span className="font-display text-3xl font-bold text-foreground">
              {DEMO_FLASHCARD.front}
            </span>
            <span className="text-sm text-muted-foreground">
              What does this mean in English?
            </span>
          </div>
          {/* Back — the answer */}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-primary bg-primary p-4 text-center text-primary-foreground backface-hidden rotate-y-180">
            <span className="text-xs font-semibold tracking-wide uppercase opacity-80">
              Answer
            </span>
            <span className="font-display text-3xl font-bold">
              {DEMO_FLASHCARD.back}
            </span>
            <span className="text-sm opacity-80">{DEMO_FLASHCARD.backNote}</span>
          </div>
        </div>
      </button>

      <p className="mt-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <MousePointerClick className="size-3.5" aria-hidden />
        Tap to flip
      </p>
    </div>
  );
}
