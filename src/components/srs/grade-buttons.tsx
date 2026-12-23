import {
  formatInterval,
  GRADE_META,
  previewInterval,
  type SrsCard,
  type SrsConfig,
  type SrsGrade,
} from "@/lib/srs";
import { cn } from "@/lib/utils";

/** The four spaced-repetition grade buttons, with next-interval previews.
 * Sticker treatment (HyperUI neobrutalism, MIT — reimplemented): ink
 * border, hard offset shadow, 56px targets, mono key hints for the
 * 1-4 keyboard grading the sessions already implement. */
export function GradeButtons({
  card,
  onGrade,
  config,
  className,
}: {
  card: SrsCard | undefined;
  onGrade: (grade: SrsGrade) => void;
  /** scheduler tuning, so previews match what will be scheduled */
  config?: Partial<SrsConfig>;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-2.5 sm:grid-cols-4", className)}>
      {GRADE_META.map((g) => (
        <button
          key={g.id}
          type="button"
          onClick={() => onGrade(g.id)}
          aria-label={`${g.label} — ${g.hint}. Next review ${formatInterval(previewInterval(card, g.id, config), config?.learningStepMinutes)}. Press ${g.key}.`}
          className={cn(
            "press group min-h-[56px] rounded-[calc(var(--radius)*0.6)] border-[1.5px] px-4 py-3.5 text-left shadow-[3px_3px_0_var(--shadow-ink)] transition-paper hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:translate-y-0 active:shadow-[1px_1px_0_var(--shadow-ink)]",
            g.className,
          )}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">{g.label}</span>
            <kbd
              aria-hidden
              className="hidden rounded-md border-[1.5px] border-current/40 bg-surface/70 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums shadow-[2px_2px_0_var(--shadow-ink)] sm:inline"
            >
              {g.key}
            </kbd>
          </span>
          <span className="mt-1 block text-[11px] opacity-75">{g.hint}</span>
          <span className="mt-1.5 block font-mono text-[11px] font-semibold tabular-nums">
            {formatInterval(previewInterval(card, g.id, config), config?.learningStepMinutes)}
          </span>
        </button>
      ))}
    </div>
  );
}
