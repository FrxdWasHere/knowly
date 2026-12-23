import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Separator (shadcn/Radix pattern): the one hairline rule, horizontal
 * or vertical, decorative by default. Replaces ad-hoc border divs so
 * section breaks share the border token everywhere.
 */
const Separator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { orientation?: "horizontal" | "vertical" }
>(({ className, orientation = "horizontal", ...props }, ref) => (
  <div
    ref={ref}
    data-slot="separator"
    role="separator"
    aria-orientation={orientation}
    className={cn(
      "shrink-0 bg-border",
      orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
      className,
    )}
    {...props}
  />
));
Separator.displayName = "Separator";

export { Separator };
