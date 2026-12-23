import {
  ArrowDownToLine,
  BookOpenCheck,
  Columns2,
  Copy,
  ListChecks,
  Loader2,
  Palette,
  Printer,
  RotateCcw,
  Ruler,
  ScrollText,
  Signature,
  Sparkles,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { copyText } from "@/lib/clipboard";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import {
  BREAK_OPTIONS,
  COVER_OPTIONS,
  CUSTOM_PAPER_DEFAULT,
  FONT_SCALE_OPTIONS,
  FOOTER_OPTIONS,
  HERO_LAYOUT_OPTIONS,
  PAPER_COLUMN_OPTIONS,
  PAPER_SIZE_OPTIONS,
  PRINT_MARGIN_HALF_INCH_MM,
  SPACING_MAX,
  SPACING_MIN,
  SPACING_STEP,
  STORAGE_KEY_COURSE_PRINT,
  defaultCoursePrintOptions,
  fontPxToPt,
  getPaperDims,
  normalizeFontSizePt,
  normalizeSpacing,
  printFontPx,
  resolvePrintMargins,
  type CoursePrintOptions,
} from "@/lib/print-options";
import { CoursePaper } from "@/components/print/course-paper";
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
import { decksForCourse } from "@/lib/courses";
import type { Course } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

/**
 * The course print studio: option rail + live preview + header actions.
 * Extracted from the /courses/$courseId/print route so the print hub
 * (/print?type=course&id=…) renders the same studio below its picker;
 * the route is now a thin wrapper that loads the course and renders this.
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

// Sync load for useState. Exported for the persistence round-trip tests.
export function loadCoursePrintOptionsSync(): CoursePrintOptions {
  if (typeof window === "undefined") return defaultCoursePrintOptions;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_COURSE_PRINT);
    if (!raw) return defaultCoursePrintOptions;
    const parsed = JSON.parse(raw) as CoursePrintOptions;
    return {
      ...defaultCoursePrintOptions,
      ...parsed,
      // A corrupt or out-of-range saved point size falls back to the
      // fontScale mapping instead of printing at a wild size.
      fontSizePt: normalizeFontSizePt(parsed.fontSizePt),
    };
  } catch {
    return defaultCoursePrintOptions;
  }
}

/**
 * Persist course print options. The localStorage mirror is what
 * loadCoursePrintOptionsSync reads synchronously on the next mount —
 * the storage layer writes IndexedDB, which a sync load cannot see —
 * so without it every choice reset on reload (the same bug PR #68
 * fixed for flashcard print). Exported for the round-trip tests.
 */
export function saveCoursePrintOptions(options: CoursePrintOptions): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_COURSE_PRINT, JSON.stringify(options));
  } catch {
    // storage may be unavailable; options simply don't persist
  }
  void (async () => {
    try {
      const storage = await import("@/lib/storage");
      await storage.setItem(STORAGE_KEY_COURSE_PRINT, JSON.stringify(options));
    } catch {
      // storage may be unavailable; options simply don't persist
    }
  })();
}

type ExportState =
  { kind: "idle" } | { kind: "working"; message: string } | { kind: "error"; log: string };

function buildErrorLog(error: unknown): string {
  const e = error as { name?: string; message?: string; stack?: string; cause?: unknown };
  const head = [e?.name ?? "Error", e?.message ?? String(error)].filter(Boolean).join(": ");
  const cause = e?.cause
    ? `\nCaused by: ${e.cause instanceof Error ? `${e.cause.name}: ${e.cause.message}` : String(e.cause)}`
    : "";
  const stack = e?.stack ? `\n\n${e.stack}` : "";
  return `${head}${cause}${stack}`;
}

export function CoursePrintStudio({
  course,
  sidebarTop,
}: {
  course: Course;
  /**
   * Optional panel rendered above the print-options panel in the left
   * rail — the print hub passes its item picker here, so the picker is
   * the rail's first item like the exam tab's deck picker. Per-item
   * print routes don't pass it and render exactly as before.
   */
  sidebarTop?: ReactNode;
}) {
  const { state, updateSettings } = useKnowly();
  const [options, setOptions] = useState<CoursePrintOptions>(loadCoursePrintOptionsSync);
  const [exportState, setExportState] = useState<ExportState>({ kind: "idle" });
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  // The in-flight export's AbortController: the working overlay's Cancel
  // button aborts it, and the exporter stops at the next chunk boundary.
  const exportAbortRef = useRef<AbortController | null>(null);
  const cancelExport = () => exportAbortRef.current?.abort();
  const docxWorking = exportState.kind === "working";
  const dims = getPaperDims(options.paper, options.orientation, options.customPaper);

  useEffect(() => {
    saveCoursePrintOptions(options);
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

  const linkedDecks = decksForCourse(course, state.decks);
  const progress = state.courseProgress[course.id];
  const patch = (changes: Partial<CoursePrintOptions>) =>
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
    // Theme follows settings.documentTheme on open (effect above): a
    // stale base theme must neither fight it nor be overwritten by the
    // revert diff. Picking a theme in either control still updates
    // base + documentTheme + options together.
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
    setExportState({ kind: "working", message: "Preparing the export…" });
    try {
      // docx is a ~1 MB library — keep it out of the route chunk and load it
      // only when a Word export is actually requested.
      const { courseDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      // Pass ALL decks, not just linkedDecks: activity squares link decks by
      // id in their blocks, and the exporter only prints decks it is given.
      // Passing the full list is safe — it prints only decks the course
      // references (linked ids + activity ids).
      const blob = await courseDocxBlob(
        course,
        progress,
        state.decks,
        options,
        (message) => setExportState({ kind: "working", message }),
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(course.title, "course")} — study pack.docx`,
      );
      setExportState({ kind: "idle" });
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
        setExportState({ kind: "idle" });
        toast.info("Word export cancelled");
        return;
      }
      console.error("DOCX export failed:", error);
      setExportState({ kind: "error", log: buildErrorLog(error) });
      const message = error instanceof Error ? error.message : String(error);
      toast.error("The Word file didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
    }
  };

  // Split export for very large courses: one Word file per module, zipped.
  // Offered when the preflight estimate recommends splitting (or whenever
  // the course has more than one module — the button stays hidden for
  // single-module courses, where splitting is meaningless).
  const handleExportSplit = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportState({ kind: "working", message: "Preparing the split export…" });
    try {
      const { courseDocxSplitZip, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await courseDocxSplitZip(
        course,
        progress,
        state.decks,
        options,
        (message) => setExportState({ kind: "working", message }),
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(course.title, "course")} — split study pack.zip`,
      );
      setExportState({ kind: "idle" });
      if (result === "cancelled") return;
      toast.success(
        result === "shared"
          ? "Split Word files shared"
          : result === "downloaded"
            ? "Split Word files downloaded"
            : "Split Word files download requested — check your files",
        {
          description:
            warningsToastDescription(warnings) ??
            `One Word file per module (${course.modules.length} parts) in a single zip.`,
        },
      );
    } catch (error) {
      if (error instanceof Error && error.name === "DocxExportAbortedError") {
        setExportState({ kind: "idle" });
        toast.info("Split export cancelled");
        return;
      }
      console.error("DOCX split export failed:", error);
      setExportState({ kind: "error", log: buildErrorLog(error) });
      const message = error instanceof Error ? error.message : String(error);
      toast.error("The split files didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
    }
  };

  return (
    <>
      <div className="mx-auto w-full">
        <div className="print-hide">
          <PageHeader
            title="Course Publishing Studio"
            description="Assemble the whole course into a book set — cover, contents, lessons, assessments, practice and answers — then print it or export it as a Word document."
            action={
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={handleExportDocx} disabled={docxWorking}>
                  <ArrowDownToLine /> Save as Word file
                </Button>
                {course.modules.length > 1 && (
                  <Button
                    variant="outline"
                    onClick={handleExportSplit}
                    disabled={docxWorking}
                    title="One Word file per module, in a single zip — for very large courses"
                  >
                    <Columns2 /> Split into Word files
                  </Button>
                )}
                <Button size="lg" className="shadow-lift" onClick={() => window.print()}>
                  <Printer /> Print / Save as PDF
                </Button>
              </div>
            }
          />
        </div>

        {exportState.kind === "error" && (
          <div className="print-hide mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-destructive">
                  The Word file didn't download
                </p>
                <p className="text-[11px] text-muted-foreground">
                  The technical details are below — copy them if you want to tell someone what
                  happened.
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleExportDocx}>
                  <RotateCcw /> Retry export
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void copyText(exportState.log).then((ok) =>
                      ok
                        ? toast.success("Details copied")
                        : toast.error("Couldn't copy — copy the details by hand"),
                    );
                  }}
                >
                  <Copy /> Copy details
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setExportState({ kind: "idle" })}>
                  Dismiss
                </Button>
              </div>
            </div>
            <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-destructive/25 bg-background/60 p-3 text-left text-[11px] leading-4 text-muted-foreground">
              {exportState.log}
            </pre>
          </div>
        )}

        {exportState.kind === "working" && (
          <div
            role="status"
            aria-live="polite"
            className="print-hide fixed inset-0 z-[80] grid place-items-center bg-black/55 p-6"
          >
            <div className="panel w-full max-w-sm p-7 text-center">
              <BookOpenCheck className="mx-auto size-8 animate-pulse text-primary" />
              <h2 className="mt-4 font-display text-lg font-semibold">Building your book set…</h2>
              <p className="mt-1.5 truncate text-sm text-muted-foreground">{course.title}</p>

              <div className="mt-4 space-y-3 rounded-xl border bg-surface/50 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
                  <span className="min-w-0 truncate">{exportState.message}</span>
                </div>

                {/* Progress bar with percentage extraction */}
                {(() => {
                  const match = exportState.message.match(/(\d+)%/);
                  const percent = match ? parseInt(match[1], 10) : 0;
                  return percent > 0 ? (
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                        <div
                          className="h-full w-full origin-left bg-primary transition-transform duration-(--motion-emphasized) ease-(--ease-out-paper)"
                          style={{ transform: `scaleX(${percent / 100})` }}
                        />
                      </div>
                      <div className="text-right font-mono text-[10px] tabular-nums text-muted-foreground">
                        {percent}%
                      </div>
                    </div>
                  ) : null;
                })()}
              </div>

              <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
                Everything is created on this device — larger courses take a few seconds.
              </p>

              <Button variant="outline" size="sm" className="mt-4" onClick={cancelExport}>
                Cancel export
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <div className="space-y-6 self-start print-hide lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1 lg:pb-1">
            {sidebarTop}
            <PrintBasePanel
              value={options}
              onPatch={patchBase}
              scalePt={fontPxToPt(printFontPx(options.fontScale))}
              idPrefix="course"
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
                  {course.modules.length} modules · {linkedDecks.length} decks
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
                  and the paper art still runs edge to edge. Two columns flows the lessons into a
                  dense newspaper-style layout, in Word export too (the cover stays full-width).
                </p>
              </OptionGroup>

              <OptionGroup icon={<Type className="size-4 text-primary" />} label="Typography">
                {/* One font: the paper always prints in the default font, so
                    there is no typeface picker here any more. The saved
                    typeface field stays for old saves and the Word export.
                    The chips pick a preset size; the dropdown picks an exact
                    point size, which wins while it is set — picking a chip
                    clears it again. */}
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

              <OptionGroup icon={<Columns2 className="size-4 text-primary" />} label="Sections">
                <div className="flex flex-wrap gap-1.5">
                  {BREAK_OPTIONS.map((breakOption) => (
                    <Chip
                      key={breakOption.id}
                      active={options.breaks === breakOption.id}
                      onClick={() => patch({ breaks: breakOption.id })}
                      label={breakOption.label}
                    />
                  ))}
                </div>
              </OptionGroup>

              <OptionGroup icon={<BookOpenCheck className="size-4 text-primary" />} label="Cover">
                <div className="flex flex-wrap gap-1.5">
                  {COVER_OPTIONS.map((cover) => (
                    <Chip
                      key={cover.id}
                      active={options.coverStyle === cover.id}
                      onClick={() => patch({ coverStyle: cover.id })}
                      label={cover.label}
                      sub={cover.sub}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {HERO_LAYOUT_OPTIONS.map((hero) => (
                    <Chip
                      key={hero.id}
                      active={options.heroLayout === hero.id}
                      onClick={() => patch({ heroLayout: hero.id })}
                      label={hero.label}
                      sub={hero.sub}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Chip
                    active={(options.headerAlign ?? "left") === "left"}
                    onClick={() => patch({ headerAlign: "left" })}
                    label="Title left"
                  />
                  <Chip
                    active={(options.headerAlign ?? "left") === "center"}
                    onClick={() => patch({ headerAlign: "center" })}
                    label="Title centred"
                  />
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  {options.heroLayout === "compact"
                    ? "The hero stays at the top of page 1, sized to its own content up to about a third of the page; the contents follow underneath."
                    : "The hero gets sheet 1 to itself and the contents start on page 2."}
                </p>
              </OptionGroup>

              <OptionGroup icon={<Palette className="size-4 text-primary" />} label="Paper theme">
                <div className="flex gap-2 mb-3">
                  <div className="flex-1">
                    <PaperThemePicker
                      theme={options.theme}
                      palette={options.palette}
                      baseAccent={course.color || "#3b5bdb"}
                      baseLabel="Course colour"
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
                icon={<Signature className="size-4 text-primary" />}
                label="Page furniture"
              >
                <div className="flex flex-wrap gap-1.5">
                  {FOOTER_OPTIONS.map((footer) => (
                    <Chip
                      key={footer.id}
                      active={options.footerStyle === footer.id}
                      onClick={() => patch({ footerStyle: footer.id })}
                      label={footer.label}
                    />
                  ))}
                </div>
                <div className="mt-3 space-y-3">
                  <ToggleRow
                    label="Running header"
                    description="Course name in small caps at the top of each page."
                    checked={options.runningHeader}
                    onChange={(value) => patch({ runningHeader: value })}
                  />
                  <ToggleRow
                    label="Table of contents"
                    description="Contents page with real page numbers."
                    checked={options.includeToc}
                    onChange={(value) => patch({ includeToc: value })}
                  />
                  <ToggleRow
                    label="Cover / hero"
                    description="Show the hero at all — as a cover sheet or the compact hero picked above."
                    checked={options.includeCover}
                    onChange={(value) => patch({ includeCover: value })}
                  />
                </div>
              </OptionGroup>

              <OptionGroup icon={<ScrollText className="size-4 text-primary" />} label="Study pack">
                <div className="space-y-3">
                  <ToggleRow
                    label="Answer key"
                    description="Every checkpoint, quiz, deck and exam answer, printed at the end."
                    checked={options.includeAnswerKey}
                    onChange={(value) => patch({ includeAnswerKey: value })}
                  />
                  <ToggleRow
                    label="Lesson notes"
                    description="Include your personal notes under each lesson."
                    checked={options.includeNotes}
                    onChange={(value) => patch({ includeNotes: value })}
                  />
                </div>
              </OptionGroup>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3 font-mono text-[11px] leading-5 tabular-nums text-muted-foreground">
                <span>
                  {PAPER_SIZE_OPTIONS.find((s) => s.id === options.paper)?.label} ·{" "}
                  {Math.round((dims.width / 96) * 10) / 10}" ×{" "}
                  {Math.round((dims.height / 96) * 10) / 10}" — footer numbers match the printed
                  pages.
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    patchBaseRaw.suppressNextSync();
                    setOptions(defaultCoursePrintOptions);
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
                <CoursePaper
                  course={course}
                  progress={progress}
                  decks={linkedDecks}
                  options={options}
                />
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
        documentType="course"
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
