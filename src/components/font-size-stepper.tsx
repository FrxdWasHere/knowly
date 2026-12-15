import { FONT_SCALE_MAX, FONT_SCALE_MIN, fontScalePercent, stepFontScale } from "@/lib/theme-dom";

/**
 * Compact A− / A+ text-size control for the mobile menu. It writes the
 * same `settings.fontScale` the Settings → Appearance slider writes
 * (85%–130% in 5% steps, default 100%), so the two controls can never
 * disagree.
 *
 * `data-keep-menu-open` marks the row for the mobile "More" dropdown in
 * app-shell.tsx: that menu closes itself on any button tap, except taps
 * inside this row, so the user can tap A+ several times without the menu
 * vanishing after the first tap.
 */
export function FontSizeStepper({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const atMin = value <= FONT_SCALE_MIN;
  const atMax = value >= FONT_SCALE_MAX;
  return (
    <div
      data-keep-menu-open
      className="flex items-center justify-between gap-3"
      role="group"
      aria-label="Text size"
    >
      <button
        type="button"
        aria-label="Decrease text size"
        disabled={atMin}
        onClick={() => onChange(stepFontScale(value, -1))}
        className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-base font-semibold transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-30"
      >
        <span aria-hidden className="text-[13px] leading-none">
          A−
        </span>
      </button>
      <span
        aria-live="polite"
        className="min-w-16 text-center font-display text-sm font-semibold tabular-nums"
        title="App text size"
      >
        {fontScalePercent(value)}
      </span>
      <button
        type="button"
        aria-label="Increase text size"
        disabled={atMax}
        onClick={() => onChange(stepFontScale(value, 1))}
        className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-base font-semibold transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-30"
      >
        <span aria-hidden className="text-[17px] leading-none">
          A+
        </span>
      </button>
    </div>
  );
}
