import * as React from "react";
import { Slider as AstryxSlider } from "@astryxdesign/core/Slider";

import { cn } from "@/lib/utils";

/**
 * Astryx Slider behind the Radix-shaped API callers already use
 * (value: number[] / onValueChange). Single-thumb only — every Knowly
 * slider is one value. The row around it shows the number, so the
 * Astryx label/value display stay hidden but accessible.
 */
function Slider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  id,
  className,
  formatValue,
  ...props
}: {
  value?: number[];
  onValueChange?: (value: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Required: an unnamed slider announces only its number (audit A2). */
  "aria-label": string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  /** Human value text (e.g. "1.15×", "25 minutes") — Astryx maps it
   * to aria-valuetext so SR users hear the unit, not a bare number. */
  formatValue?: (value: number) => string;
}) {
  return (
    <AstryxSlider
      label={props["aria-label"]}
      isLabelHidden
      valueDisplay="none"
      value={value?.[0] ?? min}
      min={min}
      max={max}
      step={step}
      isDisabled={disabled}
      onChange={(next: number) => onValueChange?.([next])}
      id={id}
      formatValue={formatValue}
      aria-describedby={props["aria-describedby"]}
      aria-invalid={props["aria-invalid"]}
      containerClassName={cn("w-full", className)}
    />
  );
}

export { Slider };
