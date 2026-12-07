import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PRINT_MARGIN_PRESETS,
  normalizePrintMarginMm,
  printMarginPresetId,
} from "@/components/print/course-paper";
import {
  marginsAreUniform,
  normalizePrintMarginSideMm,
  PRINT_MARGIN_SIDE_MAX_MM,
  PRINT_MARGIN_SIDE_MIN_MM,
  type PrintMarginsMm,
} from "@/lib/print-options";
import { cn } from "@/lib/utils";

const SIDES = [
  { id: "top", label: "Top" },
  { id: "right", label: "Right" },
  { id: "bottom", label: "Bottom" },
  { id: "left", label: "Left" },
] as const;

/**
 * Margin picker shared by the print studios: Small / Normal / Large preset
 * chips plus a custom numeric entry in millimetres, right in the options
 * panel — and one input per side, so a binding edge or a footer-heavy
 * page can have its own margin. The value is the content margin inside
 * the sheet, per side in mm; smaller margins leave more room for the
 * words. The presets and the "Custom margin" box set all four sides at
 * once; the side boxes set one side each. When the sides disagree the
 * uniform box reads "Mixed" instead of pretending one number fits all.
 */
export function MarginControl({
  value,
  onChange,
}: {
  value: PrintMarginsMm;
  onChange: (margins: PrintMarginsMm) => void;
}) {
  const uniform = marginsAreUniform(value);
  const activePreset = uniform === null ? "custom" : printMarginPresetId(uniform);
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shown = draft ?? (uniform === null ? "" : String(uniform));

  const commitUniform = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      const mm = normalizePrintMarginMm(parsed);
      onChange({ top: mm, right: mm, bottom: mm, left: mm });
    }
  };

  const setSide = (side: (typeof SIDES)[number]["id"], mm: number) =>
    onChange({ ...value, [side]: mm });

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {PRINT_MARGIN_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={`${preset.mm} mm margin on every side`}
            onClick={() => {
              setDraft(null);
              onChange({ top: preset.mm, right: preset.mm, bottom: preset.mm, left: preset.mm });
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
          min={PRINT_MARGIN_SIDE_MIN_MM}
          max={PRINT_MARGIN_SIDE_MAX_MM}
          step={1}
          value={shown}
          placeholder={uniform === null ? "Mixed" : undefined}
          onChange={(e) => commitUniform(e.target.value)}
          onBlur={() => setDraft(null)}
          className="max-w-[90px]"
          aria-label="Custom margin in millimetres, all sides"
        />
        <span className="text-[11px] text-muted-foreground">mm · all sides</span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {SIDES.map((side) => (
          <SideInput
            key={side.id}
            label={side.label}
            value={value[side.id]}
            onChange={(mm) => setSide(side.id, mm)}
          />
        ))}
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
        Smaller margins fit more on each page — pick a preset, or set each side
        below. The paper prints exactly these margins.
      </p>
    </div>
  );
}

function SideInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (mm: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <label className="space-y-1">
      <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <Input
        type="number"
        min={PRINT_MARGIN_SIDE_MIN_MM}
        max={PRINT_MARGIN_SIDE_MAX_MM}
        step={1}
        value={shown}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === "") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(normalizePrintMarginSideMm(parsed, value));
          }
        }}
        onBlur={() => setDraft(null)}
        aria-label={`${label} margin in millimetres`}
      />
    </label>
  );
}
