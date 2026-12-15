import * as React from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Empty state (21st Empty State id 1435 + Keyframery Empty anatomy,
 * MIT — inspiration only, reimplemented on Knowly's `.empty-state`
 * utility: dashed hairline, generous air, centred).
 *
 * One anatomy everywhere a panel can be empty: a tinted icon tile, a
 * display-font title that says what is missing, one honest line about
 * what fills it, and at most one action. The copy stays factual — an
 * empty panel is information, not a sales pitch — and the action is
 * the caller's real next step (a link or button), never decoration.
 *
 * `compact` is the in-panel form (dashboard widgets, list wells);
 * the default size is for a whole empty page or library. Nothing here
 * animates, so Potato Mode and reduced motion need no special case.
 */
export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  /** The one next step, e.g. a Button or Link. Rendered below the copy. */
  action?: React.ReactNode;
  compact?: boolean;
}

function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "empty-state",
        compact && "gap-2 rounded-[calc(var(--radius)+6px)] px-4 py-6",
        className,
      )}
      {...props}
    >
      {Icon && (
        <span
          className={cn("icon-tile bg-primary/10 text-primary", compact ? "size-10" : "size-12")}
          aria-hidden="true"
        >
          <Icon className={compact ? "size-5" : "size-6"} />
        </span>
      )}
      <p
        className={cn(
          "font-display font-semibold tracking-tight text-foreground",
          compact ? "text-base" : "text-lg",
        )}
      >
        {title}
      </p>
      {description && (
        <p className={cn("max-w-sm text-sm leading-relaxed", compact && "text-[13px]")}>
          {description}
        </p>
      )}
      {action && (
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </div>
  );
}

export { EmptyState };
