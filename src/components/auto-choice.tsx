import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The "let the AI choose" choice offered by every prompt-forge option.
 *
 * When it is active the forge drops that option's fixed value from the
 * instructions and asks the AI to pick whatever suits the material instead.
 */
export function AutoChoice({
  active,
  onToggle,
  className,
}: {
  active: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={cn(
        "press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        active
          ? "border-primary/60 bg-primary/10 font-semibold text-primary shadow-sheet"
          : "border-border bg-surface text-muted-foreground hover:border-primary/50 hover:bg-surface-2 hover:text-foreground",
        className,
      )}
    >
      <Sparkles className="size-3.5" aria-hidden />
      Whatever you see fit
    </button>
  );
}
