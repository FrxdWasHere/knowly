import { createFileRoute, Link } from "@tanstack/react-router";
import { LayoutGrid, Plus, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

function CheatSheetsPage() {
  const { state, addCheatSheet, deleteCheatSheet } = useKnowly();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [color, setColor] = useState(CHEAT_SHEET_COLORS[0] ?? "#6d8cff");
  const [deleteTarget, setDeleteTarget] = useState<CheatSheet | null>(null);

  const create = () => {
    const sheet = createCheatSheet(title, subject, color);
    addCheatSheet(sheet);
    setTitle("");
    setSubject("");
    toast.success("Cheat sheet created", {
      description: "Add sections and points, then print it.",
    });
  };

  return (
    <AppPage>
      <PageHeader
        title="Cheat Sheets"
        description="Dense one-page revision cards — short titled sections with tight key points, made to print."
      />

      <div className="panel space-y-3 p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          New cheat sheet
        </p>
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
                  "press size-7 rounded-full border-2 transition-transform",
                  color === c
                    ? "scale-110 border-foreground"
                    : "border-transparent hover:scale-105",
                )}
                style={{ background: c }}
              />
            ))}
          </div>
          <Button onClick={create}>
            <Plus /> Create
          </Button>
        </div>
      </div>

      {state.cheatSheets.length === 0 ? (
        <div className="panel mt-4 p-8 text-center">
          <LayoutGrid className="mx-auto size-8 text-muted-foreground" />
          <h2 className="mt-4 font-display text-lg font-semibold">No cheat sheets yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A cheat sheet is a compact reference card, not a notebook: a few sections, a few key
            points each, printed on one page.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {state.cheatSheets.map((sheet) => {
            const stats = cheatSheetStats(sheet);
            return (
              <article key={sheet.id} className="panel flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-semibold">
                      {hasLatex(sheet.title) ? <MathText text={sheet.title} /> : sheet.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {[
                        sheet.subject,
                        `${stats.sections} sections`,
                        `${stats.filledPoints} key points`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span
                    aria-hidden
                    className="mt-1 size-3.5 shrink-0 rounded-full"
                    style={{ background: sheet.color }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Updated {new Date(sheet.updatedAt).toLocaleDateString()}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <Button asChild size="sm" className="flex-1">
                    <Link to="/cheat-sheets/$cheatSheetId" params={{ cheatSheetId: sheet.id }}>
                      <Printer /> Open & print
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteTarget(sheet)}
                    aria-label={`Delete ${sheet.title}`}
                  >
                    <Trash2 />
                  </Button>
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
