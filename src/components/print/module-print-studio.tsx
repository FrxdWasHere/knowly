import {
  ArrowDownToLine,
  Columns2,
  Edit3,
  FileText,
  Heading1,
  ListChecks,
  MoveVertical,
  Palette,
  Printer,
  RotateCcw,
  Ruler,
  ScrollText,
  Sparkles,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import {
  ModulePaper,
  STORAGE_KEY_MODULE_PRINT,
  defaultModulePrintOptions,
  FOOTER_OPTIONS,
  PAPER_SIZE_OPTIONS,
  FONT_SCALE_OPTIONS,
  type ModulePrintOptions,
} from "@/components/print/module-paper";
import {
  CUSTOM_PAPER_DEFAULT,
  HERO_LAYOUT_OPTIONS,
  PAPER_COLUMN_OPTIONS,
  PRINT_MARGIN_HALF_INCH_MM,
  SPACING_MAX,
  SPACING_MIN,
  SPACING_STEP,
  fontPxToPt,
  getPaperDims,
  normalizeFontSizePt,
  normalizeSpacing,
  printFontPx,
  resolvePrintMargins,
} from "@/lib/print-options";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import { MarginControl } from "@/components/print/print-margin-control";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { COLOR_THEMES, getColorTheme } from "@/lib/themes";
import type { Module } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

/**
 * The module print studio: option rail + live preview + header actions.
 * Extracted from the /modules/$moduleId/print route so the print hub
 * (/print?type=module&id=…) renders the same studio below its picker;
 * the route is now a thin wrapper that loads the module and renders this.
 * The live-edit pages key (knowly.module-print-pages.<moduleId>) lives in
 * ModulePaper and is untouched by this move.
 */

function Chip({
  active,
  onClick,
  label,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  sub?: string;
}) {
  return (
    <button
      type="button"
      title={sub}
      onClick={onClick}
      className={cn(
        "press min-h-11 rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-paper",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-sheet"
          : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      {label}
      {sub && (
        <span
          className={cn("ml-1.5 text-[11px]", active ? "text-primary-foreground" : "opacity-70")}
        >
          {sub}
        </span>
      )}
    </button>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-[11px] leading-4 text-muted-foreground">{description}</p>
      </div>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function SliderRow({
  label,
  description,
  value,
  labels,
  onChange,
}: {
  label: string;
  description: string;
  value: number;
  /** wording for a positive / negative drag, e.g. header: down / up */
  labels: { positive: string; negative: string };
  onChange: (value: number) => void;
}) {
  const amount = Math.abs(value);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-medium">{label}</p>
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
          {value === 0
            ? "At the margin"
            : `${amount.toFixed(1)}% ${value > 0 ? labels.positive : labels.negative}`}
        </span>
      </div>
      <Slider
        aria-label={label}
        className="mt-2.5"
        min={-4}
        max={4}
        step={0.5}
        value={[value]}
        onValueChange={(values) => onChange(values[0] ?? 0)}
      />
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{description}</p>
    </div>
  );
}

const clampInset = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(4, Math.max(-4, value)) : 0;

function loadOptions(): ModulePrintOptions {
  if (typeof window === "undefined") return defaultModulePrintOptions;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MODULE_PRINT);
    if (!raw) return defaultModulePrintOptions;
    const parsed = JSON.parse(raw) as Partial<ModulePrintOptions>;
    return {
      ...defaultModulePrintOptions,
      ...parsed,
      // older builds stored 0…6 (one-directional); re-centre so the slider has
      // room on both sides again
      headerInset: clampInset(parsed.headerInset),
      footerInset: clampInset(parsed.footerInset),
      // A corrupt or out-of-range saved point size falls back to the
      // fontScale mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(parsed.fontSizePt),
    };
  } catch {
    return defaultModulePrintOptions;
  }
}

export function ModulePrintStudio({
  module,
  sidebarTop,
}: {
  module: Module;
  /**
   * Optional panel rendered above the print-options panel in the left
   * rail — the print hub passes its item picker here, so the picker is
   * the rail's first item like the exam tab's deck picker. Per-item
   * print routes don't pass it and render exactly as before.
   */
  sidebarTop?: ReactNode;
}) {
  const { state, updateSettings } = useKnowly();
  const [options, setOptions] = useState<ModulePrintOptions>(loadOptions);
  const [docxWorking, setDocxWorking] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  // The in-flight export's AbortController: the Cancel button aborts it,
  // and the exporter stops at the next chunk boundary.
  const exportAbortRef = useRef<AbortController | null>(null);
  const cancelExport = () => exportAbortRef.current?.abort();
  const dims = getPaperDims(options.paper, options.orientation, options.customPaper);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_MODULE_PRINT, JSON.stringify(options));
    } catch {
      // storage may be unavailable; options simply don't persist
    }
  }, [options]);

  useEffect(() => {
    if (state.settings.documentTheme) {
      setOptions((current) =>
        current.theme === state.settings.documentTheme
          ? current
          : { ...current, theme: state.settings.documentTheme },
      );
    } else {
      updateSettings({ documentTheme: options.theme ?? "classic" });
    }
  }, [options.theme, state.settings.documentTheme, updateSettings]);

  const patch = (changes: Partial<ModulePrintOptions>) =>
    setOptions((current) => ({ ...current, ...changes }));
  const patchBaseRaw = usePrintBaseSync(
    options,
    setOptions,
    {
      spacing: true,
      footerStyle: true,
      runningHeader: true,
      includeAnswerKey: true,
      columns: true,
    },
    true,
    // Theme follows settings.documentTheme on open — see course studio.
    {
      spacing: true,
      footerStyle: true,
      runningHeader: true,
      includeAnswerKey: true,
      columns: true,
      theme: false,
    },
  );
  const patchBase = (partial: Parameters<typeof patchBaseRaw>[0]) => {
    patchBaseRaw(partial);
    if (partial.theme) updateSettings({ documentTheme: partial.theme });
  };
  const handleExportDocx = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setDocxWorking(true);
    try {
      // docx is a ~1 MB library — keep it out of the route chunk and load it
      // only when a Word export is actually requested.
      const { moduleDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await moduleDocxBlob(
        module,
        state.decks,
        state.moduleProgress[module.id]?.notes,
        {
          paper: options.paper,
          orientation: options.orientation,
          customPaper: options.customPaper,
          margins: options.margins,
          fontScale: options.fontScale,
          fontSizePt: options.fontSizePt,
          typeface: options.typeface,
          spacing: options.spacing,
          footerStyle: options.footerStyle,
          columns: options.columns,
          includeTitlePage: options.includeTitlePage,
          heroLayout: options.heroLayout,
          includeAnswerKey: options.includeAnswerKey,
          includeNotes: options.includeNotes,
          theme: options.theme,
          palette: options.palette,
          printStyle: options.printStyle,
        },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(module.title, "module")} — study sheet.docx`,
      );
      if (result === "cancelled") return;
      toast.success(
        result === "shared"
          ? "Word document shared"
          : result === "downloaded"
            ? "Word document downloaded"
            : "Word document download requested — check your files",
        {
          description: warningsToastDescription(warnings),
        },
      );
    } catch (error) {
      if (error instanceof Error && error.name === "DocxExportAbortedError") {
        toast.info("Word export cancelled");
        return;
      }
      console.error("DOCX export failed:", error);
      const message = error instanceof Error ? error.message : String(error);
      toast.error("The Word file didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
      setDocxWorking(false);
    }
  };

  const handleSavePdf = () => {
    // Browsers offer "Save as PDF" in the print dialog; title sets the filename.
    const previousTitle = document.title;
    document.title = `${module.title} — knowly module`;
    window.print();
    window.setTimeout(() => {
      document.title = previousTitle;
    }, 600);
    toast.info('Choose "Save as PDF" in the print dialog');
  };

  return (
    <>
      <div className="mx-auto w-full">
        <div className="print-hide">
          <PageHeader
            title="Module Print Studio"
            description="The whole module as one colorful study sheet — a full-page title sheet, then the lesson, notes and answer key."
            action={
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={handleExportDocx} disabled={docxWorking}>
                  <FileText /> {docxWorking ? "Preparing…" : "Save as Word file"}
                </Button>
                {docxWorking && (
                  <Button variant="outline" onClick={cancelExport}>
                    Cancel export
                  </Button>
                )}
                <Button variant="outline" onClick={handleSavePdf}>
                  <ArrowDownToLine /> Save as PDF
                </Button>
                <Button size="lg" className="shadow-lift" onClick={() => window.print()}>
                  <Printer /> Print
                </Button>
              </div>
            }
          />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <div className="space-y-6 self-start print-hide lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1 lg:pb-1">
            {sidebarTop}
            <PrintBasePanel
              value={options}
              onPatch={patchBase}
              scalePt={fontPxToPt(printFontPx(options.fontScale))}
              idPrefix="module"
              capabilities={{
                spacing: true,
                footerStyle: true,
                runningHeader: true,
                includeAnswerKey: true,
                columns: true,
              }}
            />
            <div className="panel space-y-5 p-6">
              {/* Phase 6 studio chrome: docked controls rail header.
                    Screen only (the rail is print-hide); print output
                    and pagination are untouched. */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                <p className="eyebrow">Print controls</p>
                <span className="chip font-mono tabular-nums">
                  {module.blocks.length} blocks · {module.questions.length} questions
                </span>
              </div>
              <OptionGroup icon={<Ruler className="size-4 text-primary" />} label="Paper">
                <div className="flex flex-wrap gap-1.5">
                  {PAPER_SIZE_OPTIONS.map((size) => (
                    <Chip
                      key={size.id}
                      active={options.paper === size.id}
                      onClick={() => patch({ paper: size.id })}
                      label={size.label}
                      sub={size.sub}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Chip
                    active={options.orientation === "portrait"}
                    onClick={() => patch({ orientation: "portrait" })}
                    label="Portrait"
                  />
                  <Chip
                    active={options.orientation === "landscape"}
                    onClick={() => patch({ orientation: "landscape" })}
                    label="Landscape"
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {PAPER_COLUMN_OPTIONS.map((column) => (
                    <Chip
                      key={column.id}
                      active={(options.columns ?? 1) === column.id}
                      onClick={() => patch({ columns: column.id })}
                      label={column.label}
                      sub={column.sub}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  Two columns flows the lesson into a dense newspaper-style layout — same content,
                  about half the pages, in Word export too (the title stays full-width).
                </p>
                {options.paper === "custom" && (
                  <div className="mt-3">
                    <CustomPaperControl
                      value={options.customPaper ?? CUSTOM_PAPER_DEFAULT}
                      onChange={(customPaper) => patch({ customPaper })}
                    />
                  </div>
                )}
                <div className="mt-3">
                  <MarginControl
                    value={resolvePrintMargins(
                      options.margins,
                      undefined,
                      PRINT_MARGIN_HALF_INCH_MM,
                    )}
                    onChange={(margins) => patch({ margins })}
                  />
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  The margins above are the margins that print — pick “Margins: None” when printing
                  and the paper art still runs edge to edge.
                </p>
              </OptionGroup>

              <OptionGroup icon={<Type className="size-4 text-primary" />} label="Typography">
                {/* One font: the paper always prints in the default font, so
                    there is no typeface picker here any more. The saved
                    typeface field stays for old saves and the Word export. */}
                <div className="flex flex-wrap gap-1.5">
                  {FONT_SCALE_OPTIONS.map((scale) => (
                    <Chip
                      key={scale.id}
                      active={options.fontScale === scale.id && options.fontSizePt === undefined}
                      onClick={() => patch({ fontScale: scale.id, fontSizePt: undefined })}
                      label={scale.label}
                    />
                  ))}
                </div>
                <div className="mt-3">
                  <FontSizeDropdown
                    fontSizePt={options.fontSizePt}
                    scalePt={fontPxToPt(printFontPx(options.fontScale))}
                    onPtChange={(fontSizePt) => patch({ fontSizePt })}
                  />
                </div>
                <div className="mt-3">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-[12px] font-medium">Spacing</span>
                    <span className="text-[12px] font-semibold tabular-nums text-foreground">
                      {normalizeSpacing(options.spacing)}%
                    </span>
                  </div>
                  <Slider
                    value={[normalizeSpacing(options.spacing)]}
                    min={SPACING_MIN}
                    max={SPACING_MAX}
                    step={SPACING_STEP}
                    onValueChange={([value]) =>
                      patch({ spacing: value ?? normalizeSpacing(options.spacing) })
                    }
                    aria-label="Spacing"
                  />
                  <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                    Lower is denser — tightens line and paragraph gaps. 85% is the default.
                  </p>
                </div>
              </OptionGroup>

              <OptionGroup icon={<ListChecks className="size-4 text-primary" />} label="Questions">
                <p className="text-[11px] leading-4 text-muted-foreground">
                  The same question options as exam print — numbering, choice letters and ruled
                  lines for open questions.
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Chip
                    active={(options.numberStyle ?? "dot") === "dot"}
                    onClick={() => patch({ numberStyle: "dot" })}
                    label="1."
                  />
                  <Chip
                    active={(options.numberStyle ?? "dot") === "q"}
                    onClick={() => patch({ numberStyle: "q" })}
                    label="Q1."
                  />
                  <Chip
                    active={(options.numberStyle ?? "dot") === "paren"}
                    onClick={() => patch({ numberStyle: "paren" })}
                    label="(1)"
                  />
                  <Chip
                    active={(options.optionCase ?? "upper") === "upper"}
                    onClick={() => patch({ optionCase: "upper" })}
                    label="A. B. C."
                  />
                  <Chip
                    active={(options.optionCase ?? "upper") === "lower"}
                    onClick={() => patch({ optionCase: "lower" })}
                    label="a. b. c."
                  />
                </div>
                <div className="mt-3">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-[12px] font-medium">
                      Answer lines: {options.answerLines ?? 2}
                    </span>
                  </div>
                  <Slider
                    value={[options.answerLines ?? 2]}
                    min={1}
                    max={8}
                    step={1}
                    onValueChange={([value]) => patch({ answerLines: value ?? 2 })}
                    aria-label="Answer lines"
                  />
                  <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                    Ruled lines after fill-in-the-blank, short-answer and flashcard questions.
                  </p>
                </div>
              </OptionGroup>

              <OptionGroup icon={<Heading1 className="size-4 text-primary" />} label="Header">
                <div className="space-y-3">
                  <ToggleRow
                    label="Hero"
                    description="Show the hero at all — as a full cover page or the compact hero picked below."
                    checked={options.includeTitlePage}
                    onChange={(value) => patch({ includeTitlePage: value })}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {HERO_LAYOUT_OPTIONS.map((hero) => (
                      <Chip
                        key={hero.id}
                        active={(options.heroLayout ?? "page") === hero.id}
                        onClick={() => patch({ heroLayout: hero.id })}
                        label={hero.label}
                        sub={hero.sub}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    {(options.heroLayout ?? "page") === "compact"
                      ? "The hero sits at the top of page 1, sized to its own content up to about a third of the page; the lesson starts underneath it."
                      : "The hero gets sheet 1 to itself and the lesson proper starts on page 2."}
                  </p>
                  <ToggleRow
                    label="Page header"
                    description="Quick switch: module name in small caps on later pages."
                    checked={options.runningHeader}
                    onChange={(value) => patch({ runningHeader: value })}
                  />
                </div>
              </OptionGroup>

              <OptionGroup icon={<Palette className="size-4 text-primary" />} label="Cover colour">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    title="Module color"
                    aria-label="Module color"
                    onClick={() => patch({ coverTheme: "module" })}
                    aria-pressed={options.coverTheme === "module"}
                    className={cn(
                      "press flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                      options.coverTheme === "module"
                        ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                        : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className="size-3.5 rounded-full"
                      style={{ background: module.color || "#3b5bdb" }}
                    />
                    Module color
                  </button>
                  {COLOR_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      title={`${theme.label} — ${theme.blurb}`}
                      aria-label={theme.label}
                      aria-pressed={options.coverTheme === theme.id}
                      onClick={() => patch({ coverTheme: theme.id })}
                      className={cn(
                        "press size-7 rounded-full border-2 transition-transform",
                        options.coverTheme === theme.id
                          ? "scale-110 border-foreground"
                          : "border-transparent",
                      )}
                      style={{
                        background: `linear-gradient(135deg, ${theme.colors.primary}, ${theme.colors.accent})`,
                      }}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  {options.coverTheme === "module"
                    ? "Hue of the cover page, and of the compact or in-flow hero. The paper theme below designs it."
                    : `${getColorTheme(options.coverTheme)?.label ?? "Palette"} sets the cover's hue; the paper theme below designs it.`}
                </p>
              </OptionGroup>

              <OptionGroup icon={<Palette className="size-4 text-primary" />} label="Paper theme">
                <div className="flex gap-2 mb-3">
                  <div className="flex-1">
                    <PaperThemePicker
                      theme={options.theme}
                      palette={options.palette}
                      baseAccent={module.color || "#3b5bdb"}
                      baseLabel="Module colour"
                      onTheme={(theme) => {
                        patch({ theme });
                        updateSettings({ documentTheme: theme });
                      }}
                      onPalette={(palette) => patch({ palette })}
                      onBrowseMarketplace={() => setMarketplaceOpen(true)}
                    />
                  </div>
                </div>
              </OptionGroup>

              <OptionGroup icon={<Printer className="size-4 text-primary" />} label="Print style">
                <PrintStyleMenu
                  value={options.printStyle}
                  onChange={(printStyle) => patch({ printStyle })}
                />
              </OptionGroup>

              <OptionGroup
                icon={<Columns2 className="size-4 text-primary" />}
                label="Page furniture"
              >
                <div className="flex flex-wrap gap-1.5">
                  {FOOTER_OPTIONS.map((footer) => (
                    <Chip
                      key={footer.id}
                      active={options.footerStyle === footer.id}
                      onClick={() => patch({ footerStyle: footer.id })}
                      label={footer.label}
                      sub={footer.sub}
                    />
                  ))}
                </div>
              </OptionGroup>

              <OptionGroup
                icon={<MoveVertical className="size-4 text-primary" />}
                label="Header & footer position"
              >
                <div className="space-y-4">
                  <SliderRow
                    label="Header"
                    description="Starts at the margin (the middle of the range) — drag either way to move the header up towards the edge or down into the page. The content makes room automatically."
                    value={options.headerInset ?? 0}
                    labels={{ positive: "down", negative: "up" }}
                    onChange={(value) => patch({ headerInset: value })}
                  />
                  <SliderRow
                    label="Footer"
                    description="Starts at the margin (the middle of the range) — drag either way to lift the footer up or drop it towards the edge. The content makes room automatically."
                    value={options.footerInset ?? 0}
                    labels={{ positive: "up", negative: "down" }}
                    onChange={(value) => patch({ footerInset: value })}
                  />
                </div>
              </OptionGroup>

              <OptionGroup
                icon={<ScrollText className="size-4 text-primary" />}
                label="Study sheet"
              >
                <div className="space-y-3">
                  <ToggleRow
                    label="Answer key"
                    description="Every checkpoint answer, printed at the end."
                    checked={options.includeAnswerKey}
                    onChange={(value) => patch({ includeAnswerKey: value })}
                  />
                  <ToggleRow
                    label="My notes"
                    description="Include your personal notes under the lesson."
                    checked={options.includeNotes}
                    onChange={(value) => patch({ includeNotes: value })}
                  />
                </div>
              </OptionGroup>

              <OptionGroup icon={<Edit3 className="size-4 text-primary" />} label="Edit">
                <ToggleRow
                  label="Live edit"
                  description="Edit right on the preview. Press Enter to start a new page or Shift+Enter for a line break. Changes are kept in this browser for this module."
                  checked={options.editMode === true}
                  onChange={(value) => patch({ editMode: value })}
                />
              </OptionGroup>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3 font-mono text-[11px] leading-5 tabular-nums text-muted-foreground">
                <span>
                  {PAPER_SIZE_OPTIONS.find((s) => s.id === options.paper)?.label} ·{" "}
                  {Math.round((dims.width / 96) * 10) / 10}" ×{" "}
                  {Math.round((dims.height / 96) * 10) / 10}" — full-page title sheet, then the
                  lesson flow.
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    patchBaseRaw.suppressNextSync();
                    setOptions(defaultModulePrintOptions);
                  }}
                  title="Reset all options"
                >
                  <RotateCcw /> Reset
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
            <div className="preview-stage dot-grid-soft min-w-0 rounded-[28px] border border-border bg-surface-2/50 p-6 print:border-0 sm:p-8">
              {/* Phase 6 desk header: screen-only chrome above the sheet.
                  print-hide, so the printed page is byte-identical. */}
              <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-2">
                <p className="eyebrow">Preview desk</p>
                <span className="chip font-mono tabular-nums">
                  {PAPER_SIZE_OPTIONS.find((s) => s.id === options.paper)?.label} ·{" "}
                  {options.orientation}
                </span>
                <span className="chip font-mono">Exactly what prints</span>
              </div>
              <div className="anim-fade-in">
                <ModulePaper module={module} decks={state.decks} options={options} />
              </div>
            </div>
          </div>
        </div>
      </div>

      <PrintMarketplace
        open={marketplaceOpen}
        onOpenChange={setMarketplaceOpen}
        onSelectTheme={(themeId, palette) => {
          patch({ theme: themeId });
          updateSettings({ documentTheme: themeId });
          if (palette) patch({ palette });
        }}
        documentType="module"
        currentTheme={options.theme}
        heroLayout={options.heroLayout}
      />
    </>
  );
}

function OptionGroup({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        {icon}
        <p className="eyebrow">{label}</p>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}
