import * as React from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Checkbox (shadcn pattern over a native input): the real
 * <input type="checkbox"> stays in the DOM — form semantics, label
 * association and keyboard behaviour are the browser's — dressed as a
 * Paper & Ink tile that fills coral with a Lucide check when on.
 * Replaces bare accent-coloured boxes so every checkbox in the app
 * shares one size, radius, focus ring and disabled state.
 */
const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "type">>(
  ({ className, ...props }, ref) => (
    <span data-slot="checkbox" className={cn("relative inline-flex shrink-0", className)}>
      <input
        ref={ref}
        type="checkbox"
        className="peer size-5 cursor-pointer appearance-none rounded-[calc(var(--radius)-10px)] border border-input bg-surface transition-paper checked:border-primary checked:bg-primary hover:border-primary/60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
      <Check
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 m-auto size-3.5 text-primary-foreground opacity-0 transition-paper peer-checked:opacity-100"
        strokeWidth={3}
      />
    </span>
  ),
);
Checkbox.displayName = "Checkbox";

export { Checkbox };
