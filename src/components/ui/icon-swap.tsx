import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Crossfading icon state swap (UI/UX motion audit M4): copy→check,
 * play→pause and friends settle through opacity + a small scale instead
 * of swapping instantly. Blur is deliberately not used — animating a
 * filter at 16px costs more than it communicates on Chromium 109 /
 * the Windows 8.1 laptop; opacity+scale reads the same.
 *
 * Both icons stay mounted in one grid cell, so the button never changes
 * size mid-swap. The whole swap is aria-hidden: the accessible name
 * belongs to the surrounding button's label or aria-label, which is
 * where state changes are announced.
 */
export function IconSwap({
  active,
  on,
  off,
  className,
}: {
  /** True shows `on`, false shows `off`. */
  active: boolean;
  on: React.ReactNode;
  off: React.ReactNode;
  className?: string;
}) {
  const layer =
    "col-start-1 row-start-1 grid place-items-center transition-[opacity,transform] duration-(--motion-fast) ease-(--ease-out-paper)";
  return (
    <span
      aria-hidden="true"
      data-icon-swap={active ? "on" : "off"}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
    >
      <span className={cn(layer, active ? "scale-100 opacity-100" : "scale-[0.85] opacity-0")}>
        {on}
      </span>
      <span className={cn(layer, active ? "scale-[0.85] opacity-0" : "scale-100 opacity-100")}>
        {off}
      </span>
    </span>
  );
}
