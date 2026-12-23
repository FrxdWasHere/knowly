import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * NativeSelect: a real <select> wearing the Input field's clothes —
 * same control-ladder height, radius, hairline-strong boundary and
 * coral focus halo — for the places a native picker is the right tool
 * (long option lists, phone OS pickers, print/forge settings) and the
 * Radix Select menu would be heavier than the job. Replaces bare
 * unstyled selects so no form control in the app looks like it escaped
 * the design system.
 */
const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.ComponentProps<"select"> & { wrapperClassName?: string }
>(({ className, wrapperClassName, children, ...props }, ref) => (
  <span data-slot="native-select" className={cn("relative block w-full min-w-0", wrapperClassName)}>
    <select
      ref={ref}
      className={cn(
        "min-h-[var(--control-h)] w-full min-w-0 cursor-pointer appearance-none rounded-[calc(var(--radius)-6px)] border border-input bg-surface py-2 pr-10 pl-4 text-base font-medium text-foreground transition-paper hover:border-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/15 disabled:cursor-not-allowed disabled:opacity-50 sm:text-[15px]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
    <ChevronDown
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground"
    />
  </span>
));
NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
