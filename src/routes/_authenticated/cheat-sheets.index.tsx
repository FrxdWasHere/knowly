import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Copy,
  Download,
  FileDown,
  LayoutGrid,
  Plus,
  Printer,
  Search,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  MultiSelectToolbar,
  SelectToggleButton,
  SelectionCheckbox,
  SelectionOverlay,
} from "@/components/multi-select";
import { downloadSelectedJson, selectedInOrder, selectionCardClass } from "@/lib/multi-select";
import { useMultiSelect } from "@/lib/use-multi-select";
import { duplicateCheatSheet } from "@/lib/duplicate";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { buildCheatSheetShareSnapshot } from "@/lib/share-content";
import { loadStoredCheatSheetPrint } from "@/components/cheat-sheet/cheat-sheet-sheet";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MathText } from "@/components/math/math-text";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  cheatSheetStats,
  createCheatSheet,
  CHEAT_SHEET_COLORS,
  type CheatSheet,
} from "@/lib/cheat-sheets";
import { hasLatex } from "@/lib/math";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/cheat-sheets/")({
  head: () => ({ meta: [{ title: "Cheat Sheets | Knowly" }] }),
  component: CheatSheetsPage,
});

type CheatSheetSort = "recent" | "title" | "sections" | "points";

function CheatSheetsPage() {
  const { state, addCheatSheet, deleteCheatSheet } = useKnowly();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [color, setColor] = useState(CHEAT_SHEET_COLORS[0] ?? "#6d8cff");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<CheatSheetSort>("recent");
  const [deleteTarget, setDeleteTarget] = useState<CheatSheet | null>(null);
  const [docxWorkingId, setDocxWorkingId] = useState<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const create = () => {
    const sheet = createCheatSheet(title, subject, color);
    addCheatSheet(sheet);
    setTitle("");
    setSubject("");
    toast.success("Cheat sheet created", {
      description: "Add sections and points, then print it.",
    });
  };

  const filtersActive = q !== "" || sort !== "recent";
  const clearFilters = () => {
    setQ("");
    setSort("recent");
  };

  const sheets = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = state.cheatSheets.filter(
      (sheet) =>
        needle === "" ||
        sheet.title.toLowerCase().includes(needle) ||
        sheet.subject.toLowerCase().includes(needle),
    );
    return [...list].sort((a, b) => {
      switch (sort) {
        case "title":
          return a.title.localeCompare(b.title);
        case "sections":
          return cheatSheetStats(b).sections - cheatSheetStats(a).sections;
        case "points":
          return cheatSheetStats(b).filledPoints - cheatSheetStats(a).filledPoints;
        default:
          return b.updatedAt - a.updatedAt;
      }
    });
  }, [state.cheatSheets, q, sort]);

  // Word export straight from the list, with the sheet's stored print
  // options (theme, palette, print style) — the same call the editor
  // makes, without opening the editor.
  const exportDocx = async (sheet: CheatSheet) => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setDocxWorkingId(sheet.id);
    try {
      // docx is a ~1 MB library — keep it out of the route chunk and load it
      // only when a Word export is actually requested.
      const { cheatSheetDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const stored = loadStoredCheatSheetPrint(state.settings.documentTheme ?? "classic");
      const warnings = new DocxExportWarnings();
      const blob = await cheatSheetDocxBlob(
        sheet,
        {
          paper: stored.paper ?? defaultCoursePrintOptions.paper,
          orientation: stored.orientation ?? defaultCoursePrintOptions.orientation,
          customPaper: stored.customPaper,
          margins: stored.margins,
          marginMm: stored.marginMm,
          fontScale: stored.fontSize,
          fontSizePt: stored.fontSizePt,
          typeface: defaultCoursePrintOptions.typeface,
          spacing: defaultCoursePrintOptions.spacing,
          footerStyle: defaultCoursePrintOptions.footerStyle,
          theme: stored.theme,
          palette: stored.palette,
          printStyle: stored.printStyle,
          columns: stored.columns,
        },
        undefined,
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(sheet.title, "cheat sheet")} — cheat sheet.docx`,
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
      setDocxWorkingId((current) => (current === sheet.id ? null : current));
    }
  };

  const selection = useMultiSelect(sheets.map((sh) => sh.id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectedSheets = selectedInOrder(sheets, selection.selected);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Revision"
        title="Cheat Sheets"
        description="Dense one-page revision cards — short titled sections with tight key points, made to print."
      />

      <div className="panel space-y-4 p-6 sm:p-7">
        <div>
          <p className="eyebrow">Create</p>
          <h2 className="mt-2 font-display text-xl font-semibold tracking-[-0.01em]">
            New cheat sheet
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
            }}
            placeholder="Title — e.g. Photosynthesis"
            aria-label="Cheat sheet title"
            className="min-w-52 flex-1"
          />
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
            }}
            placeholder="Subject (optional)"
            aria-label="Subject"
            className="min-w-40 flex-1"
          />
          <div className="flex items-center gap-1.5" role="group" aria-label="Colour">
            {CHEAT_SHEET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn(
                  "press hit-44 size-8 rounded-full border-2 transition-paper",
                  color === c ? "scale-110 border-foreground" : "border-transparent",
                )}
                style={{ background: c }}
              />
            ))}
          </div>
          <Button onClick={create}>
            <Plus /> Create
          </Button>
          <Button variant="outline" asChild>
            <Link to="/cheat-sheets/forge">
              <Wand2 /> Forge
            </Link>
          </Button>
        </div>
      </div>

      <div className="mb-6 mt-5 flex flex-wrap gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search cheat sheets, subjects…"
            aria-label="Search cheat sheets, subjects"
            className="pl-9"
          />
        </div>
        <Select value={sort} onValueChange={(value) => setSort(value as CheatSheetSort)}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Recently updated</SelectItem>
            <SelectItem value="title">Title A–Z</SelectItem>
            <SelectItem value="sections">Most sections</SelectItem>
            <SelectItem value="points">Most key points</SelectItem>
          </SelectContent>
        </Select>
        {filtersActive && (
          <Button variant="outline" onClick={clearFilters}>
            Clear search &amp; filters
          </Button>
        )}
        <SelectToggleButton selection={selection} total={sheets.length} />
      </div>
      <MultiSelectToolbar
        selection={selection}
        noun="cheat sheets"
        total={sheets.length}
        actions={[
          {
            label: "Duplicate",
            icon: <Copy aria-hidden />,
            onClick: () => {
              selectedSheets.forEach((sh) => addCheatSheet(duplicateCheatSheet(sh)));
              toast.success(`${selectedSheets.length} cheat sheet(s) duplicated`);
              selection.exit();
            },
          },
          {
            label: "Export JSON",
            icon: <Download aria-hidden />,
            onClick: () =>
              downloadSelectedJson("knowly-cheat-sheets.json", "cheat-sheet", selectedSheets),
          },
          {
            label: "Delete",
            icon: <Trash2 aria-hidden />,
            destructive: true,
            onClick: () => setConfirmBulkDelete(true),
          },
        ]}
      />
      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Delete ${selection.count} cheat sheet(s)?`}
        description="The selected cheat sheets will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          selectedSheets.forEach((sh) => deleteCheatSheet(sh.id));
          toast.success(`${selectedSheets.length} cheat sheet(s) deleted`);
          selection.exit();
        }}
      />

      {state.cheatSheets.length === 0 ? (
        <div className="empty-state">
          <span className="icon-tile size-14 rounded-2xl bg-primary/10 text-primary">
            <LayoutGrid className="size-7" />
          </span>
          <h2 className="mt-4 font-display text-lg font-semibold">No cheat sheets yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A cheat sheet is a compact reference card, not a notebook: a few sections, a few key
            points each, printed on one page.
          </p>
        </div>
      ) : sheets.length === 0 ? (
        <div className="empty-state">
          <span className="icon-tile size-14 rounded-2xl bg-primary/10 text-primary">
            <LayoutGrid className="size-7" />
          </span>
          <p className="mt-4 font-medium">No cheat sheets match those filters</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Try a different search term, or clear the filters to see the whole library.
          </p>
          <Button className="mt-5" variant="outline" onClick={clearFilters}>
            Clear search &amp; filters
          </Button>
        </div>
      ) : (
        <div className="bento-grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {sheets.map((sheet) => {
            const stats = cheatSheetStats(sheet);
            return (
              <article
                key={sheet.id}
                className={`panel block-hover group relative overflow-hidden p-0 ${selectionCardClass(selection, sheet.id)}`}
              >
                <SelectionOverlay selection={selection} id={sheet.id} label={sheet.title} />
                <SelectionCheckbox selection={selection} id={sheet.id} label={sheet.title} />
                <div className="h-1.5 w-full" style={{ background: sheet.color }} aria-hidden />
                <div className="p-6">
                  <Link
                    to="/cheat-sheets/$cheatSheetId"
                    params={{ cheatSheetId: sheet.id }}
                    className="font-display text-lg font-semibold tracking-[-0.01em] transition-colors hover:text-primary"
                  >
                    {hasLatex(sheet.title) ? <MathText text={sheet.title} /> : sheet.title}
                  </Link>
                  <p className="mt-1.5 text-[13px] text-muted-foreground">
                    {[
                      sheet.subject,
                      `${stats.sections} sections`,
                      `${stats.filledPoints} key points`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Updated {new Date(sheet.updatedAt).toLocaleDateString()}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
                    <Button size="sm" asChild className="flex-1">
                      <Link to="/cheat-sheets/$cheatSheetId" params={{ cheatSheetId: sheet.id }}>
                        Edit
                      </Link>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link
                        to="/cheat-sheets/$cheatSheetId"
                        params={{ cheatSheetId: sheet.id }}
                        search={{ print: "1" }}
                      >
                        <Printer /> Print
                      </Link>
                    </Button>
                    <ShareButton
                      resourceType="cheat_sheet"
                      resourceId={sheet.id}
                      title={sheet.title}
                      payload={buildCheatSheetShareSnapshot(sheet)}
                    />
                    <SendToChatButton
                      resourceType="cheat_sheet"
                      resourceId={sheet.id}
                      title={sheet.title}
                      payload={buildCheatSheetShareSnapshot(sheet)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => exportDocx(sheet)}
                      disabled={docxWorkingId === sheet.id}
                      aria-label={`Download ${sheet.title} as a Word file`}
                    >
                      <FileDown /> {docxWorkingId === sheet.id ? "Exporting…" : "Word"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeleteTarget(sheet)}
                      aria-label={`Delete ${sheet.title}`}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this cheat sheet?"
        description={
          deleteTarget
            ? `“${deleteTarget.title}” and all of its sections will be removed from this device.`
            : undefined
        }
        confirmLabel="Delete cheat sheet"
        destructive
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteCheatSheet(deleteTarget.id);
          setDeleteTarget(null);
          toast.success("Cheat sheet deleted");
        }}
      />
    </AppPage>
  );
}
