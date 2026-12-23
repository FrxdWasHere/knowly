import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { EmptyState as AstryxEmptyState } from "@astryxdesign/core/EmptyState";

import { cn } from "@/lib/utils";

/**
 * Empty state — Astryx EmptyState inside Knowly's dashed paper frame.
 * One anatomy everywhere a panel can be empty: a tinted icon tile, a
 * title that says what is missing, one honest line about what fills
 * it, and at most one action. The copy stays factual — an empty panel
 * is information, not a sales pitch.
 *
 * `compact` is the in-panel form (dashboard widgets, list wells);
 * the default size is for a whole empty page or library. Nothing here
 * animates, so Potato Mode and reduced motion need no special case.
 * Rich (non-string) descriptions keep the Knowly markup, since Astryx
 * takes a plain string.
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
  const iconTile = Icon ? (
    <span
      className={cn(
        "icon-tile border-[1.5px] border-foreground bg-foreground text-background shadow-[3px_3px_0_var(--primary)] dark:shadow-none",
        compact ? "size-10" : "size-12",
      )}
      aria-hidden="true"
    >
      <Icon className={compact ? "size-5" : "size-6"} />
    </span>
  ) : undefined;
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "empty-state",
        compact && "gap-2 rounded-[calc(var(--radius)+2px)] px-4 py-6",
        className,
      )}
      {...props}
    >
      {typeof description === "string" || description === undefined ? (
        <AstryxEmptyState
          title={title}
          description={description}
          icon={iconTile}
          actions={action}
          isCompact={compact}
        />
      ) : (
        <>
          {iconTile}
          <p
            className={cn(
              "font-display font-semibold text-foreground",
              compact ? "text-lg" : "text-2xl tracking-[-0.03em]",
            )}
          >
            {title}
          </p>
          <p className={cn("max-w-sm text-sm leading-relaxed", compact && "text-[13px]")}>
            {description}
          </p>
          {action && (
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">{action}</div>
          )}
        </>
      )}
    </div>
  );
}

export { EmptyState };
