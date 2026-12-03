import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileDown,
  LayoutGrid,
  Plus,
  Printer,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { CheatSheetSheet } from "@/components/cheat-sheet/cheat-sheet-sheet";
import {
  CHEAT_SHEET_MARGINS,
  CHEAT_SHEET_PRINT_STORAGE_KEY,
  type CheatSheetMargin,
  type CheatSheetPrintOptions,
} from "@/components/cheat-sheet/cheat-sheet-sheet";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PaperThemePicker } from "@/components/print/paper-theme-picker";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { defaultCoursePrintOptions } from "@/components/print/course-paper";
import { PrintStyleMenu, type PrintStyle } from "@/components/print/print-style-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  blankCheatSheetPoint,
  blankCheatSheetSection,
  CHEAT_SHEET_COLORS,
  type CheatSheet,
} from "@/lib/cheat-sheets";
import { EXAM_PALETTES, EXAM_THEMES, type ExamPaletteId, type ExamTheme } from "@/lib/exam-print";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/cheat-sheets/$cheatSheetId")({
  head: () => ({ meta: [{ title: "Cheat Sheet · Edit & Print | Knowly" }] }),
  component: CheatSheetEditorPage,
});

/**
 * The per-visit print choices (theme, palette, style, margins), persisted
 * to localStorage. The theme is this sheet's own choice — picking a
 * marketplace theme here no longer re-themes the module/course papers,
 * which share only the settings.documentTheme default. Corrupt or unknown
 * values fall back to the defaults.
 */
type StoredCheatSheetPrint = Required<CheatSheetPrintOptions>;

function loadCheatSheetPrint(fallbackTheme: ExamTheme): StoredCheatSheetPrint {
  const fallback: StoredCheatSheetPrint = {
    theme: fallbackTheme,
    palette: "theme",
    printStyle: "design",
    margin: "standard",
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(CHEAT_SHEET_PRINT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredCheatSheetPrint>;
    return {
      theme:
        typeof parsed.theme === "string" &&
        EXAM_THEMES.some((item) => item.id === parsed.theme)
          ? (parsed.theme as ExamTheme)
          : fallbackTheme,
      palette:
        parsed.palette === "theme" ||
        (typeof parsed.palette === "string" &&
          EXAM_PALETTES.some((item) => item.id === parsed.palette))
          ? (parsed.palette as ExamPaletteId | "theme")
          : "theme",
      printStyle: parsed.printStyle === "friendly" ? "friendly" : "design",
      margin:
        typeof parsed.margin === "string" &&
        CHEAT_SHEET_MARGINS.some((item) => item.id === parsed.margin)
          ? (parsed.margin as CheatSheetMargin)
          : "standard",
    };
  } catch {
    return fallback;
  }
}

function move<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(index, 1);
  if (item === undefined) return items;
  next.splice(target, 0, item);
  return next;
}

function CheatSheetEditorPage() {
  const { cheatSheetId } = Route.useParams();
  const navigate = useNavigate();
  const { state, updateCheatSheet, deleteCheatSheet } = useKnowly();
  const stored = state.cheatSheets.find((sheet) => sheet.id === cheatSheetId);
  const [draft, setDraft] = useState<CheatSheet | null>(stored ?? null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [docxWorking, setDocxWorking] = useState(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  // Print options: theme, palette, style and margins are this visit's
  // choices, persisted to localStorage. The stored theme falls back to
  // the shared settings.documentTheme on a first visit.
  const [printOptions, setPrintOptions] = useState<StoredCheatSheetPrint>(() =>
    loadCheatSheetPrint(state.settings.documentTheme ?? "classic"),
  );

  useEffect(() => {
    window.localStorage.setItem(
      CHEAT_SHEET_PRINT_STORAGE_KEY,
      JSON.stringify(printOptions),
    );
  }, [printOptions]);

  const pickPrintTheme = (next: ExamTheme) => {
    setPrintOptions((current) => ({ ...current, theme: next }));
  };

  // A new sheet id means a new draft; store updates from our own edits must
  // never clobber what is being typed.
  useEffect(() => {
    setDraft(stored ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cheatSheetId]);

  if (!stored || !draft) {
    return (
      <AppPage>
        <div className="panel mx-auto max-w-lg p-8 text-center">
          <LayoutGrid className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Cheat sheet not found</h1>
          <Button asChild className="mt-5">
            <Link to="/cheat-sheets">Back to cheat sheets</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  // Every edit commits straight to the store; the provider autosaves the
  // whole library 400ms after the last change, so typing never loses work.
  const commit = (next: CheatSheet) => {
    setDraft(next);
    updateCheatSheet(next.id, next);
  };
  const patch = (changes: Partial<CheatSheet>) => commit({ ...draft, ...changes });
  const patchSection = (sectionId: string, changes: Partial<CheatSheet["sections"][number]>) =>
    patch({
      sections: draft.sections.map((section) =>
        section.id === sectionId ? { ...section, ...changes } : section,
      ),
    });

  const handlePrint = () => {
    const previousTitle = document.title;
    document.title = `${draft.title} — knowly cheat sheet`;
    window.print();
    window.setTimeout(() => {
      document.title = previousTitle;
    }, 600);
  };

  const handleExportDocx = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setDocxWorking(true);
    try {
      // docx is a ~1 MB library — keep it out of the route chunk and load it
      // only when a Word export is actually requested.
      const {
        cheatSheetDocxBlob,
        DocxExportWarnings,
        warningsToastDescription,
      } = await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await cheatSheetDocxBlob(
        draft,
        {
          paper: defaultCoursePrintOptions.paper,
          orientation: defaultCoursePrintOptions.orientation,
          fontScale: defaultCoursePrintOptions.fontScale,
          typeface: defaultCoursePrintOptions.typeface,
          spacing: defaultCoursePrintOptions.spacing,
          footerStyle: defaultCoursePrintOptions.footerStyle,
          theme: printOptions.theme,
          palette: printOptions.palette,
          printStyle: printOptions.printStyle,
        },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      downloadBlob(blob, `${sanitizeDocxFilename(draft.title, "cheat sheet")} — cheat sheet.docx`);
      toast.success("Word document downloaded", {
        description: warningsToastDescription(warnings),
      });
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

  return (
    <AppPage>
      <div className="print-hide">
        <PageHeader
          title="Edit cheat sheet"
          description="A dense reference card, not a notebook: short sections, tight key points, one page to print. Use **bold** for the key term in a point."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" asChild>
                <Link to="/cheat-sheets/forge">
                  <Wand2 /> Make one from Prompt Forge
                </Link>
              </Button>
              <Button variant="outline" onClick={() => setDeleteOpen(true)}>
                <Trash2 /> Delete
              </Button>
              <Button variant="outline" onClick={handleExportDocx} disabled={docxWorking}>
                <FileDown /> {docxWorking ? "Exporting…" : "Word (.docx)"}
              </Button>
              <Button onClick={handlePrint}>
                <Printer /> Print
              </Button>
            </div>
          }
        />
        <Button variant="ghost" size="sm" asChild className="mb-4">
          <Link to="/cheat-sheets">
            <ArrowLeft /> Cheat Sheets
          </Link>
        </Button>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="panel print-hide space-y-5 self-start p-5">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="cs-title" className="text-xs font-medium">
                Title
              </label>
              <Input
                id="cs-title"
                value={draft.title}
                onChange={(e) => patch({ title: e.target.value })}
                placeholder="Cheat sheet title"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="cs-subject" className="text-xs font-medium">
                Subject
              </label>
              <Input
                id="cs-subject"
                value={draft.subject}
                onChange={(e) => patch({ subject: e.target.value })}
                placeholder="Subject (optional)"
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs font-medium">Colour</span>
              <div className="flex items-center gap-1.5" role="group" aria-label="Colour">
                {CHEAT_SHEET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    aria-label={`Colour ${c}`}
                    aria-pressed={draft.color === c}
                    onClick={() => patch({ color: c })}
                    className={cn(
                      "press size-7 rounded-full border-2 transition-transform",
                      draft.color === c
                        ? "scale-110 border-foreground"
                        : "border-transparent hover:scale-105",
                    )}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Print options
            </p>
            <div className="space-y-2">
              <span className="text-xs font-medium">Paper theme</span>
              <PaperThemePicker
                theme={printOptions.theme}
                palette={printOptions.palette}
                baseAccent={draft.color}
                baseLabel="Sheet colour"
                onTheme={pickPrintTheme}
                onPalette={(palette) => setPrintOptions((current) => ({ ...current, palette }))}
                onBrowseMarketplace={() => setMarketplaceOpen(true)}
              />
            </div>
            <div className="space-y-2">
              <span className="text-xs font-medium">Print style</span>
              <PrintStyleMenu
                value={printOptions.printStyle}
                onChange={(printStyle: PrintStyle) =>
                  setPrintOptions((current) => ({ ...current, printStyle }))
                }
              />
            </div>
            <div className="space-y-2">
              <span className="text-xs font-medium">Print margins</span>
              <div className="flex gap-2">
                {CHEAT_SHEET_MARGINS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      setPrintOptions((current) => ({ ...current, margin: option.id }))
                    }
                    aria-pressed={printOptions.margin === option.id}
                    className={cn(
                      "rounded-full border border-border px-3 py-1.5 text-xs font-medium transition-colors",
                      printOptions.margin === option.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-4 text-muted-foreground">
                How much white space the printer leaves around the card. The theme applies on
                screen too — the sheet is paper, not app chrome.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Sections
            </p>
            {draft.sections.map((section, sectionIndex) => (
              <div key={section.id} className="space-y-2 rounded-xl border border-border p-3">
                <div className="flex items-center gap-1.5">
                  <Input
                    value={section.title}
                    onChange={(e) => patchSection(section.id, { title: e.target.value })}
                    placeholder="Section title"
                    aria-label="Section title"
                    className="h-9"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Move section up"
                    disabled={sectionIndex === 0}
                    onClick={() => patch({ sections: move(draft.sections, sectionIndex, -1) })}
                  >
                    <ChevronUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Move section down"
                    disabled={sectionIndex === draft.sections.length - 1}
                    onClick={() => patch({ sections: move(draft.sections, sectionIndex, 1) })}
                  >
                    <ChevronDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Delete section"
                    onClick={() =>
                      patch({
                        sections: draft.sections.filter((s) => s.id !== section.id),
                      })
                    }
                  >
                    <X />
                  </Button>
                </div>
                <div className="space-y-1.5">
                  {section.points.map((point, pointIndex) => (
                    <div key={point.id} className="flex items-center gap-1.5">
                      <Input
                        value={point.text}
                        onChange={(e) =>
                          patchSection(section.id, {
                            points: section.points.map((p) =>
                              p.id === point.id ? { ...p, text: e.target.value } : p,
                            ),
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          const nextPoint = blankCheatSheetPoint();
                          const points = [...section.points];
                          points.splice(pointIndex + 1, 0, nextPoint);
                          patchSection(section.id, { points });
                        }}
                        placeholder="Key point — **bold** the key term"
                        aria-label="Key point"
                        className="h-9 text-[13px]"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Move point up"
                        disabled={pointIndex === 0}
                        onClick={() =>
                          patchSection(section.id, {
                            points: move(section.points, pointIndex, -1),
                          })
                        }
                      >
                        <ChevronUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Move point down"
                        disabled={pointIndex === section.points.length - 1}
                        onClick={() =>
                          patchSection(section.id, {
                            points: move(section.points, pointIndex, 1),
                          })
                        }
                      >
                        <ChevronDown />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Delete point"
                        onClick={() =>
                          patchSection(section.id, {
                            points: section.points.filter((p) => p.id !== point.id),
                          })
                        }
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    patchSection(section.id, {
                      points: [...section.points, blankCheatSheetPoint()],
                    })
                  }
                >
                  <Plus /> Add point
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              onClick={() => patch({ sections: [...draft.sections, blankCheatSheetSection()] })}
            >
              <Plus /> Add section
            </Button>
          </div>
        </div>

        <div className="min-w-0">
          <CheatSheetSheet
            sheet={draft}
            theme={printOptions.theme}
            palette={printOptions.palette}
            printStyle={printOptions.printStyle}
            margin={printOptions.margin}
          />
        </div>
      </div>

      <PrintMarketplace
        open={marketplaceOpen}
        onOpenChange={setMarketplaceOpen}
        onSelectTheme={(themeId) => pickPrintTheme(themeId)}
        documentType="cheat-sheet"
        currentTheme={printOptions.theme}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this cheat sheet?"
        description={`“${draft.title}” and all of its sections will be removed from this device.`}
        confirmLabel="Delete cheat sheet"
        destructive
        onConfirm={() => {
          deleteCheatSheet(draft.id);
          toast.success("Cheat sheet deleted");
          navigate({ to: "/cheat-sheets" });
        }}
      />
    </AppPage>
  );
}
