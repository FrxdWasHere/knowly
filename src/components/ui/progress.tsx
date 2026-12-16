import * as React from "react";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";

import { cn } from "@/lib/utils";

interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  "aria-label": string;
  value?: number;
  max?: number;
}

/** Astryx ProgressBar in Paper & Ink tokens: quiet track, coral fill.
 * The label stays accessible-only; callers name it via aria-label. */
const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value = 0, max = 100, ...props }, ref) => {
    const safeMax = max > 0 ? max : 100;
    const label = props["aria-label"];
    const { ["aria-label"]: _ariaLabel, ...rest } = props;
    return (
      <ProgressBar
        ref={ref}
        label={label}
        isLabelHidden
        value={Math.min(safeMax, Math.max(0, value))}
        max={safeMax}
        variant="accent"
        className={cn("w-full", className)}
        {...rest}
      />
    );
  },
);
Progress.displayName = "Progress";

export { Progress };
