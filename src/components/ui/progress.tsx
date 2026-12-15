import * as React from "react";

import { cn } from "@/lib/utils";

interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number;
  max?: number;
}

/** A slim Bound Edition progress bar: quiet track, one accent fill. */
const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value = 0, max = 100, ...props }, ref) => {
    const safeMax = max > 0 ? max : 100;
    const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
    return (
      <div
        ref={ref}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={value}
        className={cn(
          "relative h-2 w-full overflow-hidden rounded-full bg-surface-hover",
          className,
        )}
        {...props}
      >
        <div
          className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-(--motion-emphasized) ease-(--ease-out-paper)"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    );
  },
);
Progress.displayName = "Progress";

export { Progress };
