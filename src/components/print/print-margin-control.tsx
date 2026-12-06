import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PRINT_MARGIN_MAX_MM,
  PRINT_MARGIN_MIN_MM,
  PRINT_MARGIN_PRESETS,
  normalizePrintMarginMm,
  printMarginPresetId,
} from "@/components/print/course-paper";
import { cn } from "@/lib/utils";

/**
 * Margin picker shared by the print studios: Small / Normal / Large preset
 * chips plus a custom numeric entry in millimetres, right in the options
 * panel. The value is the content margin inside the sheet — smaller
 * margins leave more room for the words. `value` is mm; `onChange`
 * receives the normalised mm (0–25, whole millimetres).
 */
export function MarginControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (mm: number) => void;
}) {
  const mm = normalizePrintMarginMm(value);
  const activePreset = printMarginPresetId(mm);
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shown = draft ?? String(mm);

  const commit = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) onChange(normalizePrintMarginMm(parsed));
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {PRINT_MARGIN_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={`${preset.mm} mm margin`}
            onClick={() => {
              setDraft(null);
              onChange(preset.mm);
            }}
            className={cn(
              "press rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              activePreset === preset.id
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border text-muted-foreground hover:border-primary/40",
            )}
          >
            {preset.label}
            <span className="ml-1.5 text-[10px] text-muted-foreground">{preset.mm} mm</span>
          </button>
        ))}
        <button
          type="button"
          title="Type a custom margin below"
          onClick={() => inputRef.current?.focus()}
          className={cn(
            "press rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
            activePreset === "custom"
              ? "border-primary bg-primary/15 text-foreground"
              : "border-border text-muted-foreground hover:border-primary/40",
          )}
        >
          Custom
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Label htmlFor="print-margin-mm" className="text-xs">
          Custom margin
        </Label>
        <Input
          ref={inputRef}
          id="print-margin-mm"
          type="number"
          min={PRINT_MARGIN_MIN_MM}
          max={PRINT_MARGIN_MAX_MM}
          step={1}
          value={shown}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => setDraft(null)}
          className="max-w-[90px]"
          aria-label="Custom margin in millimetres"
        />
        <span className="text-[11px] text-muted-foreground">mm</span>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
        Smaller margins fit more on each card — Small (6 mm) is the default.
      </p>
    </div>
  );
}
