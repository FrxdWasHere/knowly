import { useEffect, useRef } from "react";
import { PrintStudioSection } from "@/components/print/print-studio-layout";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { MarginControl } from "@/components/print/print-margin-control";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { EXAM_THEMES, type ExamTheme } from "@/lib/exam-print";
import {
  baseFieldsFrom,
  basePatchFor,
  loadPrintBase,
  patchPrintBase,
  type PrintBaseFields,
  type PrintBaseSettings,
} from "@/lib/print-base";
import {
  CUSTOM_PAPER_DEFAULT,
  FOOTER_OPTIONS,
  PAPER_COLUMN_OPTIONS,
  PAPER_SIZE_OPTIONS,
  PRINT_MARGIN_HALF_INCH_MM,
  SPACING_DEFAULT,
  SPACING_MAX,
  SPACING_MIN,
  SPACING_STEP,
  type PaperFooterStyle,
  type PaperOrientation,
  type PaperSizeId,
} from "@/lib/print-options";

export type PrintBaseCapabilities = Partial<Record<keyof PrintBaseSettings, boolean>>;

/**
 * Parity sync for one print studio. On mount, explicitly-set base
 * fields apply over the studio's saved options (unset fields never
 * overwrite). Afterwards both directions sync: base-panel patches
 * write the shared layer, and legacy-control changes to base fields
 * are diffed and written back, so the two control sets cannot fight.
 */
export function usePrintBaseSync<T extends object>(
  options: T,
  setOptions: (next: T | ((current: T) => T)) => void,
  capabilities: PrintBaseCapabilities,
  enabled = true,
  mountCapabilities?: PrintBaseCapabilities,
  /**
   * Whether the stored base applies when sync first enables. A studio
   * whose options hydrate asynchronously (flashcards, IndexedDB) keeps
   * sync disabled until hydration lands, then the base applies over the
   * hydrated options — unless the user already edited in the meantime,
   * in which case their pick wins and this is false at enable time.
   */
  applyOnEnable = true,
): ((partial: Partial<PrintBaseSettings>) => void) & {
  /**
   * Call before a wholesale options replacement that is NOT a base
   * change (a studio's Reset): the next diff is swallowed instead of
   * writing that studio's defaults into every other studio's setup.
   */
  suppressNextSync: () => void;
} {
  const capsRef = useRef(capabilities);
  capsRef.current = capabilities;
  const mountCapsRef = useRef(mountCapabilities);
  mountCapsRef.current = mountCapabilities;
  const applyOnEnableRef = useRef(applyOnEnable);
  applyOnEnableRef.current = applyOnEnable;
  const prevFields = useRef<Partial<PrintBaseSettings> | null>(null);
  const fromBase = useRef(false);
  const applied = useRef(false);

  useEffect(() => {
    if (!enabled || applied.current) return;
    applied.current = true;
    if (!applyOnEnableRef.current) return;
    const base = loadPrintBase();
    if (!base) return;
    fromBase.current = true;
    setOptions((current) => ({
      ...current,
      ...basePatchFor(base, mountCapsRef.current ?? capsRef.current),
    }));
    // First enable only (mount for most studios).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const fields = baseFieldsFrom(options as PrintBaseFields);
    const prev = prevFields.current;
    prevFields.current = fields;
    if (!enabled || prev === null) return;
    if (fromBase.current) {
      fromBase.current = false;
      return;
    }
    const diff: Partial<PrintBaseSettings> = {};
    for (const key of Object.keys(fields) as (keyof PrintBaseSettings)[]) {
      if (JSON.stringify(fields[key]) !== JSON.stringify(prev[key])) {
        (diff as Record<string, unknown>)[key] = fields[key];
      }
    }
    if (prev.fontSizePt !== undefined && fields.fontSizePt === undefined) {
      diff.fontSizePt = undefined;
    }
    // Only sync fields this studio supports in the base layer.
    for (const key of Object.keys(diff) as (keyof PrintBaseSettings)[]) {
      const optIn = [
        "spacing",
        "footerStyle",
        "runningHeader",
        "includeAnswerKey",
        "columns",
      ].includes(key);
      if (optIn ? capsRef.current[key] !== true : capsRef.current[key] === false) {
        delete diff[key];
      }
    }
    if (Object.keys(diff).length > 0) patchPrintBase(diff);
  }, [options, enabled]);

  const patch = (partial: Partial<PrintBaseSettings>) => {
    patchPrintBase(partial);
    fromBase.current = true;
    setOptions((current) => ({
      ...current,
      ...basePatchFor(partial, capsRef.current),
      ...(partial.fontSizePt === undefined && "fontSizePt" in partial
        ? { fontSizePt: undefined }
        : {}),
    }));
  };
  patch.suppressNextSync = () => {
    fromBase.current = true;
  };
  return patch;
}

/**
 * The shared base-layer panel rendered by every print subdivision:
 * theme + palette, print style, paper + orientation (+ custom size),
 * margins, font size, and — where the subdivision supports them —
 * density, footer, running header and answer key. Controls below this
 * panel in each studio are that type's unique options.
 */
export function PrintBasePanel({
  value,
  onPatch,
  capabilities = {},
  scalePt = 10,
  idPrefix,
}: {
  value: Omit<PrintBaseFields, "spacing"> & { spacing?: number | string };
  onPatch: (partial: Partial<PrintBaseSettings>) => void;
  capabilities?: PrintBaseCapabilities;
  scalePt?: number;
  idPrefix: string;
}) {
  const paper = value.paper ?? "a4";
  return (
    <PrintStudioSection label="Shared print settings">
      <div>
        <p className="eyebrow">Base layer</p>
        <h2 className="mt-1 font-display text-base font-semibold">Paper setup</h2>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          Same in every print studio — change it here and the other studios follow.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-base-theme`}>Doc theme</Label>
        <Select
          value={value.theme ?? "classic"}
          onValueChange={(v) => onPatch({ theme: v as ExamTheme })}
        >
          <SelectTrigger id={`${idPrefix}-base-theme`} className="min-h-11 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {EXAM_THEMES.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {capabilities.palette !== false && (
          <PaperThemePicker
            theme={value.theme ?? "classic"}
            palette={value.palette ?? "theme"}
            onTheme={(theme) => onPatch({ theme })}
            onPalette={(palette) => onPatch({ palette })}
          />
        )}
      </div>

      {capabilities.printStyle !== false && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-base-style`}>Print style</Label>
          <PrintStyleMenu
            id={`${idPrefix}-base-style`}
            value={value.printStyle ?? "design"}
            onChange={(printStyle) => onPatch({ printStyle })}
          />
        </div>
      )}

      {capabilities.paper !== false && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-base-paper`}>Paper size</Label>
            <Select value={paper} onValueChange={(v) => onPatch({ paper: v as PaperSizeId })}>
              <SelectTrigger id={`${idPrefix}-base-paper`} className="min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAPER_SIZE_OPTIONS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label} · {p.sub}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-base-orientation`}>Orientation</Label>
            <Select
              value={value.orientation ?? "portrait"}
              onValueChange={(v) => onPatch({ orientation: v as PaperOrientation })}
            >
              <SelectTrigger id={`${idPrefix}-base-orientation`} className="min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="portrait">Portrait</SelectItem>
                <SelectItem value="landscape">Landscape</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
      {capabilities.paper !== false && paper === "custom" && (
        <CustomPaperControl
          value={value.customPaper ?? CUSTOM_PAPER_DEFAULT}
          onChange={(customPaper) => onPatch({ customPaper })}
        />
      )}

      {capabilities.margins !== false && (
        <div className="space-y-2">
          <span className="eyebrow">Margins</span>
          <MarginControl
            id={`${idPrefix}-base-margin-mm`}
            value={
              value.margins ?? {
                top: PRINT_MARGIN_HALF_INCH_MM,
                right: PRINT_MARGIN_HALF_INCH_MM,
                bottom: PRINT_MARGIN_HALF_INCH_MM,
                left: PRINT_MARGIN_HALF_INCH_MM,
              }
            }
            onChange={(margins) => onPatch({ margins })}
          />
        </div>
      )}

      <FontSizeDropdown
        fontSizePt={value.fontSizePt}
        scalePt={scalePt}
        onPtChange={(fontSizePt) => onPatch({ fontSizePt })}
      />

      {capabilities.spacing && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor={`${idPrefix}-base-density`}>Density</Label>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {typeof value.spacing === "number" ? value.spacing : SPACING_DEFAULT}%
            </span>
          </div>
          <Slider
            id={`${idPrefix}-base-density`}
            min={SPACING_MIN}
            max={SPACING_MAX}
            step={SPACING_STEP}
            value={[typeof value.spacing === "number" ? value.spacing : SPACING_DEFAULT]}
            onValueChange={([spacing]) => spacing !== undefined && onPatch({ spacing })}
            aria-label="Density"
          />
          <p className="text-[11px] leading-4 text-muted-foreground">
            Lower is denser — more on each sheet.
          </p>
        </div>
      )}

      {capabilities.footerStyle && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-base-footer`}>Page footer</Label>
          <Select
            value={value.footerStyle ?? "count"}
            onValueChange={(v) => onPatch({ footerStyle: v as PaperFooterStyle })}
          >
            <SelectTrigger id={`${idPrefix}-base-footer`} className="min-h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FOOTER_OPTIONS.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {capabilities.runningHeader && (
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
          Running header
          <Switch
            checked={value.runningHeader ?? true}
            onCheckedChange={(runningHeader) => onPatch({ runningHeader })}
            aria-label="Running header"
          />
        </label>
      )}

      {capabilities.columns && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-base-columns`}>Columns</Label>
          <Select
            value={String(value.columns ?? 1)}
            onValueChange={(v) => onPatch({ columns: v === "2" ? 2 : 1 })}
          >
            <SelectTrigger id={`${idPrefix}-base-columns`} className="min-h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAPER_COLUMN_OPTIONS.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.label} · {c.sub}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[11px] leading-4 text-muted-foreground">
            Two columns flows the content newspaper-style; covers and section headings stay
            full-width.
          </p>
        </div>
      )}

      {capabilities.includeAnswerKey && (
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
          Include answer key
          <Switch
            checked={value.includeAnswerKey ?? true}
            onCheckedChange={(includeAnswerKey) => onPatch({ includeAnswerKey })}
            aria-label="Include answer key"
          />
        </label>
      )}
    </PrintStudioSection>
  );
}
