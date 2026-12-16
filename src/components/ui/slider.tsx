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
  "aria-label"?: string;
}) {
  return (
    <AstryxSlider
      label={props["aria-label"] ?? "Value"}
      isLabelHidden
      valueDisplay="none"
      value={value?.[0] ?? min}
      min={min}
      max={max}
      step={step}
      isDisabled={disabled}
      onChange={(next: number) => onValueChange?.([next])}
      id={id}
      containerClassName={cn("w-full", className)}
    />
  );
}

export { Slider };
