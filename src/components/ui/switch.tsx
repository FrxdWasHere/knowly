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
    /** Required: an unnamed switch announces only on/off (audit A1). */
    "aria-label": string;
    "aria-describedby"?: string;
    "aria-invalid"?: boolean;
  }
>(({ checked = false, onCheckedChange, disabled, id, className, ...props }, ref) => (
  <AstryxSwitch
    ref={ref}
    id={id}
    aria-describedby={props["aria-describedby"]}
    aria-invalid={props["aria-invalid"]}
    label={props["aria-label"]}
    isLabelHidden
    value={checked}
    isDisabled={disabled}
    onChange={(next) => onCheckedChange?.(next)}
    className={cn("shrink-0", className)}
  />
));
Switch.displayName = "Switch";

export { Switch };
