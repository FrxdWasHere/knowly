import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Segmented control (shadcn/Radix Tabs pattern, reimplemented without a
 * new dependency): one quiet track, the active segment is a raised
 * sheet with a coral tick of colour in its label. Replaces the
 * hand-rolled pill rows scattered across routes so every either/or
 * choice in the app looks and behaves the same.
 *
 * Semantics stay honest: this is a radiogroup (pick one value), not a
 * tablist, unless the caller is really switching panels — arrow keys
 * move selection, Home/End jump, and only the checked segment is in
 * the tab order (roving tabindex), per the ARIA radio pattern.
 *
 * Motion is colour/shadow only on the motion tokens; Potato Mode and
 * reduced motion still it centrally. Dark mode: the track is a surface
 * step and the active segment matches the background with a hairline,
 * per the box rule — no grey rectangle.
 */
export interface SegmentedOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onValueChange,
  ariaLabel,
  className,
  size = "default",
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  size?: "default" | "sm";
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const move = (from: number, dir: 1 | -1) => {
    const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    if (!enabled.length) return;
    const pos = enabled.indexOf(from);
    const next = enabled[(pos + dir + enabled.length) % enabled.length]!;
    onValueChange(options[next]!.value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-slot="segmented-control"
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-border bg-surface-2 p-1 dark:bg-transparent",
        className,
      )}
    >
      {options.map((option, i) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={option.disabled}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                move(i, 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                move(i, -1);
              } else if (e.key === "Home") {
                e.preventDefault();
                const first = options.findIndex((o) => !o.disabled);
                if (first >= 0) {
                  onValueChange(options[first]!.value);
                  refs.current[first]?.focus();
                }
              } else if (e.key === "End") {
                e.preventDefault();
                const last =
                  options.length - 1 - [...options].reverse().findIndex((o) => !o.disabled);
                if (last >= 0 && last < options.length) {
                  onValueChange(options[last]!.value);
                  refs.current[last]?.focus();
                }
              }
            }}
            className={cn(
              "press inline-flex items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
              size === "sm" ? "min-h-9 px-3 text-[13px]" : "min-h-11 px-4 text-sm",
              active
                ? "bg-surface text-foreground shadow-sheet dark:border dark:border-border dark:shadow-none"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
