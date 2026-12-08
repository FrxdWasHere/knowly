"use client";

import { useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  FONT_SIZE_PT_MAX,
  FONT_SIZE_PT_MIN,
  FONT_SIZE_PT_OPTIONS,
  formatFontSizePt,
  normalizeFontSizePt,
} from "@/lib/print-options";
import { cn } from "@/lib/utils";

/**
 * Font size, Word-style: a point-size dropdown plus a custom numeric
 * entry, shared by all five print modes.
 *
 * The dropdown always shows the size that is actually in effect: the
 * chosen point size when one is set, otherwise the effective size of the
 * current small / normal / large preset (9.5pt for a normal course paper,
 * 10pt for a normal exam — px converted back to points). Picking a size
 * applies it immediately; picking a Small / Normal / Large chip in the
 * studio clears the point size and goes back to preset sizes.
 *
 * This is size only — there is no font-family picker anywhere (Fred had
 * it removed); every paper still prints in the default Knowly font.
 */

const CUSTOM_VALUE = "custom";

export function FontSizeDropdown({
  fontSizePt,
  scalePt,
  onPtChange,
  label = "Font size",
  className,
}: {
  /** The chosen point size, if any — unset means the fontScale mapping rules. */
  fontSizePt?: number;
  /**
   * Effective point size of the current small / normal / large mapping,
   * for display when no point size is chosen.
   */
  scalePt: number;
  /** A picked point size, applied immediately. */
  onPtChange: (pt: number) => void;
  label?: string;
  className?: string;
}) {
  const effectivePt = fontSizePt ?? scalePt;
  const isPreset =
    fontSizePt !== undefined && FONT_SIZE_PT_OPTIONS.includes(fontSizePt);
  const [customOpen, setCustomOpen] = useState(false);
  const customInputRef = useRef<HTMLInputElement | null>(null);
  // A non-preset point size (typed earlier, or loaded from a save) shows
  // its own entry box; "Custom…" opens one for a fresh value.
  const showCustom = customOpen || (fontSizePt !== undefined && !isPreset);
  const selectValue = isPreset
    ? String(fontSizePt)
    : showCustom
      ? CUSTOM_VALUE
      : "";

  const applyCustom = () => {
    const raw = customInputRef.current?.value;
    const pt = normalizeFontSizePt(raw === undefined ? undefined : Number(raw));
    if (pt !== undefined && pt !== fontSizePt) onPtChange(pt);
    // An empty or invalid entry leaves the size alone — the box keeps
    // showing the last applied value on the next render.
  };

  return (
    <div className={cn("space-y-2", className)}>
      <span className="text-xs font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={selectValue}
          onValueChange={(value) => {
            if (value === CUSTOM_VALUE) {
              setCustomOpen(true);
              return;
            }
            setCustomOpen(false);
            const pt = normalizeFontSizePt(Number(value));
            if (pt !== undefined) onPtChange(pt);
          }}
        >
          <SelectTrigger
            className="w-[118px]"
            aria-label={label}
            title={
              fontSizePt !== undefined
                ? `Font size ${formatFontSizePt(fontSizePt)} pt`
                : `Font size ${formatFontSizePt(scalePt)} pt (from the text-size preset)`
            }
          >
            <span>{formatFontSizePt(effectivePt)} pt</span>
          </SelectTrigger>
          <SelectContent>
            {FONT_SIZE_PT_OPTIONS.map((pt) => (
              <SelectItem key={pt} value={String(pt)}>
                {pt} pt
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM_VALUE}>Custom…</SelectItem>
          </SelectContent>
        </Select>
        {showCustom && (
          <Input
            ref={customInputRef}
            type="number"
            className="w-[84px]"
            min={FONT_SIZE_PT_MIN}
            max={FONT_SIZE_PT_MAX}
            step={0.5}
            defaultValue={formatFontSizePt(effectivePt)}
            aria-label="Custom font size in points"
            title={`Custom size, ${FONT_SIZE_PT_MIN}–${FONT_SIZE_PT_MAX} pt`}
            onBlur={applyCustom}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyCustom();
                (event.target as HTMLInputElement).blur();
              }
            }}
          />
        )}
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Point size, like Word — applies at once. Pick a Small / Normal /
        Large preset to go back to preset sizes.
      </p>
    </div>
  );
}
