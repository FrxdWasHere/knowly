import { useState } from "react";
import { Check, Clock, RefreshCw, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createSrsRingsState,
  markSrsReviewed,
  selectSrsRing,
  srsRemaining,
  srsVisibleQueue,
  SRS_QUEUE,
  SRS_RINGS,
  type SrsRingId,
} from "@/lib/onboarding-demos";

const RING_ICONS: Record<SrsRingId, typeof Clock> = {
  today: Clock,
  week: RefreshCw,
  mastered: Trophy,
};

const RING_COLORS: Record<SrsRingId, string> = {
  today: "text-primary",
  week: "text-warning",
  mastered: "text-success",
};

/**
 * SrsRingsDemo — three due rings (today / this week / mastered) above a
 * daily review queue. Tap a ring to select it; the queue below switches to
 * that ring's cards. Tap a queue item to mark it reviewed: the count drops
 * and the ring's fill shrinks.
 *
 * The rings are plain SVG circles (stroke-dasharray fill, `transition`
 * only). No animation utilities beyond `transition-*`, so Potato Mode
 * degrades them to instant updates.
 */
export function SrsRingsDemo() {
  const [state, setState] = useState(createSrsRingsState);
  const queue = srsVisibleQueue(state, SRS_QUEUE);
  const totalRemaining = SRS_QUEUE.length - state.reviewedIds.length;

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
        <RefreshCw className="size-4 text-primary" aria-hidden />
        Spaced repetition
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          {totalRemaining} due
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Review rings">
        {SRS_RINGS.map((ring) => {
          const Icon = RING_ICONS[ring.id];
          const remaining = srsRemaining(state, SRS_QUEUE, ring.id);
          const total = SRS_QUEUE.filter((i) => i.ring === ring.id).length;
          const selected = state.selected === ring.id;
          // Fill shrinks as cards in the ring are reviewed.
          const fill = total === 0 ? 0 : (remaining / total) * ring.fill;
          const circumference = 2 * Math.PI * 26;
          return (
            <button
              key={ring.id}
              type="button"
              onClick={() => setState((s) => selectSrsRing(s, ring.id))}
              aria-pressed={selected}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-primary bg-surface-2"
                  : "border-border bg-surface hover:bg-surface-hover",
              )}
            >
              <span className="relative inline-flex size-16 items-center justify-center">
                <svg viewBox="0 0 64 64" className="size-16 -rotate-90" aria-hidden>
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    strokeWidth="6"
                    className="stroke-muted"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={`${fill * circumference} ${circumference}`}
                    className={cn("transition-[stroke-dasharray] duration-(--motion-entrance) ease-(--ease-out-paper)", RING_COLORS[ring.id])}
                    stroke="currentColor"
                  />
                </svg>
                <Icon
                  className={cn("absolute size-5", RING_COLORS[ring.id])}
                  aria-hidden
                />
              </span>
              <span className="text-xs font-bold text-foreground">{ring.label}</span>
              <span className="text-[11px] leading-tight text-muted-foreground">
                {remaining} card{remaining === 1 ? "" : "s"} left
              </span>
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-xs font-semibold text-muted-foreground">
        {SRS_RINGS.find((r) => r.id === state.selected)?.blurb} — tap a card
        to mark it reviewed.
      </p>

      <ul className="mt-2 space-y-2">
        {queue.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setState((s) => markSrsReviewed(s, item.id))}
              className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-left text-sm transition-colors hover:border-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:anim-fade-in"
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-border bg-surface text-muted-foreground">
                <Check className="size-3.5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-foreground">
                  {item.title}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {item.deck}
                </span>
              </span>
              <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                Review
              </span>
            </button>
          </li>
        ))}
        {queue.length === 0 && (
          <li className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm font-semibold text-success motion-safe:anim-fade-in">
            <Check className="mr-1 inline size-4" aria-hidden />
            All caught up in this ring — nice work!
          </li>
        )}
      </ul>
    </div>
  );
}
