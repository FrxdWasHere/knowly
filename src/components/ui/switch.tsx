import * as React from "react";
import { Switch as AstryxSwitch } from "@astryxdesign/core/Switch";

import { cn } from "@/lib/utils";

/**
 * Astryx Switch behind the Radix-shaped API callers already use
 * (checked / onCheckedChange). The visible label lives in the row
 * around it, so Astryx's own label is hidden but accessible.
 */
const Switch = React.forwardRef<
  HTMLInputElement,
  {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
    disabled?: boolean;
    id?: string;
    className?: string;
    "aria-label"?: string;
  }
>(({ checked = false, onCheckedChange, disabled, id, className, ...props }, ref) => (
  <AstryxSwitch
    ref={ref}
    id={id}
    label={props["aria-label"] ?? "Toggle"}
    isLabelHidden
    value={checked}
    isDisabled={disabled}
    onChange={(next) => onCheckedChange?.(next)}
    className={cn("shrink-0", className)}
  />
));
Switch.displayName = "Switch";

export { Switch };
