import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";

import { cn } from "@/lib/utils";

/* Badges are quiet pills: solid only when the state itself is the accent.
 * Rendered by Astryx Badge (Paper & Ink shim tokens); Knowly variant
 * classes ride on top so the coral/neutral language is unchanged. */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border-[1.5px] border-transparent px-2 py-1 font-mono text-[11px] font-semibold uppercase leading-none tracking-wide transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-surface-2 text-muted-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        outline: "border-border bg-transparent text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant = "default", children, ...props }: BadgeProps) {
  return (
    <AstryxBadge
      variant={variant === "destructive" ? "error" : "neutral"}
      // Icon + text children need their own inline-flex row: as a bare
      // label node the svg sat on the text baseline and poked over the
      // pill's top border (lesson "25 min" pill, 23 Dec 2026).
      label={<span className="inline-flex items-center gap-1">{children}</span>}
      className={cn(badgeVariants({ variant }), className)}
      {...(props as React.HTMLAttributes<HTMLSpanElement>)}
    />
  );
}

export { Badge, badgeVariants };
