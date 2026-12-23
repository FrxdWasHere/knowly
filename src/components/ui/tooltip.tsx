import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Tooltip (Radix Tooltip pattern, reimplemented in CSS so no new
 * dependency): a small espresso label that appears on hover *and* on
 * keyboard focus, replacing native `title=` attributes on icon-only
 * controls — those are invisible to keyboard and touch users and
 * arrive on the browser's schedule, not the design system's.
 *
 * The wrapped control must already carry an accessible name
 * (aria-label); the tooltip is a visual echo of it, marked
 * aria-hidden so screen readers never hear it twice. It never
 * contains interactive content. Escape is not needed: moving focus
 * or the pointer away dismisses it, and it cannot trap anything.
 *
 * Motion is a 4px rise + fade on the motion tokens; Potato Mode and
 * reduced motion still it centrally (the label simply appears).
 */
export function Tooltip({
  label,
  side = "bottom",
  className,
  children,
}: {
  label: string;
  side?: "top" | "bottom";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span data-slot="tooltip" className={cn("group/tooltip relative inline-flex", className)}>
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 rounded-full bg-foreground px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-background opacity-0 shadow-float transition-paper group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100",
          side === "bottom"
            ? "top-[calc(100%+8px)] translate-y-1 group-hover/tooltip:translate-y-0 group-focus-within/tooltip:translate-y-0"
            : "bottom-[calc(100%+8px)] -translate-y-1 group-hover/tooltip:translate-y-0 group-focus-within/tooltip:translate-y-0",
        )}
      >
        {label}
      </span>
    </span>
  );
}
