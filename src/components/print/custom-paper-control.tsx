import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CUSTOM_PAPER_MAX_IN,
  CUSTOM_PAPER_MAX_MM,
  CUSTOM_PAPER_MIN_IN,
  CUSTOM_PAPER_MIN_MM,
  normalizeCustomPaperSize,
  type CustomPaperSize,
  type CustomPaperUnit,
} from "@/lib/print-options";
import { cn } from "@/lib/utils";

/**
 * Custom paper size picker, shared by the print studios: width × height
 * plus a millimetres / inches switch, shown when the "Custom" paper size
 * is picked. Switching units converts the numbers so the physical sheet
 * stays the same size; the paper components and the @page rule read the
 * same setting, so the printed sheet is exactly this size.
 */
export function CustomPaperControl({
  value,
  onChange,
}: {
  value: CustomPaperSize;
  onChange: (size: CustomPaperSize) => void;
}) {
  const size = normalizeCustomPaperSize(value);
  const unitLabel = size.unit === "in" ? "in" : "mm";
  const min = size.unit === "in" ? CUSTOM_PAPER_MIN_IN : CUSTOM_PAPER_MIN_MM;
  const max = size.unit === "in" ? CUSTOM_PAPER_MAX_IN : CUSTOM_PAPER_MAX_MM;
  const step = size.unit === "in" ? 0.25 : 1;

  const setUnit = (unit: CustomPaperUnit) => {
    if (unit === size.unit) return;
    if (unit === "in") {
      onChange({
        width: Math.round((size.width / 25.4) * 100) / 100,
        height: Math.round((size.height / 25.4) * 100) / 100,
        unit,
      });
    } else {
      onChange({
        width: Math.round(size.width * 25.4),
        height: Math.round(size.height * 25.4),
        unit,
      });
    }
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <SizeInput
          label="Width"
          value={size.width}
          min={min}
          max={max}
          step={step}
          onChange={(width) => onChange({ ...size, width })}
        />
        <SizeInput
          label="Height"
          value={size.height}
          min={min}
          max={max}
          step={step}
          onChange={(height) => onChange({ ...size, height })}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(["mm", "in"] as const).map((unit) => (
          <button
            key={unit}
            type="button"
            onClick={() => setUnit(unit)}
            aria-pressed={size.unit === unit}
            className={cn(
              "press min-h-11 rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-paper",
              size.unit === unit
                ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            {unit === "mm" ? "Millimetres" : "Inches"}
          </button>
        ))}
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        {size.width} × {size.height} {unitLabel} — the sheet prints at exactly this size. Pick the
        matching size in the print dialog, or the printer will scale it.
      </p>
    </div>
  );
}

function SizeInput({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        min={min}
        max={max}
        step={step}
        value={shown}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === "") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            // Clamp here so the committed size is always printable; the
            // shared normaliser re-clamps on load too.
            onChange(Math.min(max, Math.max(min, parsed)));
          }
        }}
        onBlur={() => setDraft(null)}
        aria-label={`Custom paper ${label.toLowerCase()}`}
      />
    </div>
  );
}
