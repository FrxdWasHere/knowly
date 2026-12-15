import {
  formatInterval,
  GRADE_META,
  previewInterval,
  type SrsCard,
  type SrsConfig,
  type SrsGrade,
} from "@/lib/srs";
import { cn } from "@/lib/utils";

/** The four spaced-repetition grade buttons, with next-interval previews. */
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
          className={cn(
            "press group min-h-[44px] rounded-2xl border px-4 py-3.5 text-left shadow-sheet transition-paper hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            g.className,
          )}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">{g.label}</span>
            <kbd className="hidden rounded-md border border-current/25 bg-surface/50 px-1.5 py-0.5 font-mono text-[10px] opacity-70 sm:inline">
              {g.key}
            </kbd>
          </span>
          <span className="mt-1 block text-[11px] opacity-75">{g.hint}</span>
          <span className="mt-1.5 block font-mono text-[11px] font-semibold tabular-nums">
            {formatInterval(previewInterval(card, g.id, config))}
          </span>
        </button>
      ))}
    </div>
  );
}
