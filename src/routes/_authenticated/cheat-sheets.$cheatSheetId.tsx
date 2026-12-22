import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Plus,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CheatSheetPrintStudio } from "@/components/print/cheat-sheet-studio";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { buildCheatSheetShareSnapshot } from "@/lib/share-content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  blankCheatSheetPoint,
  blankCheatSheetSection,
  CHEAT_SHEET_COLORS,
  CHEAT_SHEET_MAX_POINTS_PER_SECTION,
  CHEAT_SHEET_MAX_SECTIONS,
  type CheatSheet,
} from "@/lib/cheat-sheets";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/cheat-sheets/$cheatSheetId")({
  validateSearch: (search: Record<string, unknown>): { print?: "1" } =>
    search["print"] === "1" ? { print: "1" } : {},
  head: () => ({ meta: [{ title: "Cheat Sheet · Edit & Print | Knowly" }] }),
  component: CheatSheetRoute,
});

// Keyed by sheet id so the draft never shows the previous sheet.
function CheatSheetRoute() {
  const { cheatSheetId } = Route.useParams();
  return <CheatSheetEditorPage key={cheatSheetId} />;
}

/**
 * The per-visit print choices (theme, palette, style, margins), persisted
 * to localStorage, live in CheatSheetPrintStudio. The theme is this
 * sheet's own choice — picking a marketplace theme there no longer
 * re-themes the module/course papers, which share only the
 * settings.documentTheme default. Corrupt or unknown values fall back
 * to the defaults.
 */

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
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { state, updateCheatSheet, deleteCheatSheet } = useKnowly();
  const stored = state.cheatSheets.find((sheet) => sheet.id === cheatSheetId);
  const [draft, setDraft] = useState<CheatSheet | null>(stored ?? null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // A new sheet id means a new draft; store updates from our own edits must
  // never clobber what is being typed. The editor mounts before the store
  // hydrates (AppPage is inside it), so the draft can seed null and must
  // re-seed when the sheet arrives — otherwise a direct load/refresh
  // says "not found" forever (found by Wave C click-through).
  useEffect(() => {
    setDraft((current) => (current && current.id === cheatSheetId ? current : (stored ?? null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cheatSheetId, stored?.id]);

  if (!stored || !draft) {
    return (
      <AppPage>
        <div className="empty-state mx-auto max-w-lg">
          <LayoutGrid className="size-8 text-primary" />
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

  return (
    <AppPage>
      <div className="print-hide">
        <Button variant="ghost" size="sm" asChild className="mb-4">
          <Link to="/cheat-sheets">
            <ArrowLeft /> Cheat Sheets
          </Link>
        </Button>
      </div>

      <CheatSheetPrintStudio
        sheet={draft}
        headerTitle="Edit cheat sheet"
        headerDescription="A dense reference card, not a notebook: short sections, tight key points, one page to print. Use **bold** for the key term in a point."
        headerExtraActions={
          <>
            <ShareButton
              resourceType="cheat_sheet"
              resourceId={draft.id}
              title={draft.title}
              payload={buildCheatSheetShareSnapshot(draft)}
            />
            <SendToChatButton
              resourceType="cheat_sheet"
              resourceId={draft.id}
              title={draft.title}
              payload={buildCheatSheetShareSnapshot(draft)}
            />
            <Button variant="outline" asChild>
              <Link to="/cheat-sheets/forge">
                <Wand2 /> Make one from Prompt Forge
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setDeleteOpen(true)}>
              <Trash2 /> Delete
            </Button>
          </>
        }
        editIntro={
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="cs-title" className="eyebrow">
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
              <label htmlFor="cs-subject" className="eyebrow">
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
              <span className="eyebrow">Colour</span>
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
                      "press hit-44 size-8 rounded-full border-2 transition-paper",
                      draft.color === c ? "scale-110 border-foreground" : "border-transparent",
                    )}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </div>
        }
        editSections={
          <div className="space-y-4">
            <p className="eyebrow">Sections</p>
            {draft.sections.map((section, sectionIndex) => (
              <div key={section.id} className="panel-quiet space-y-3 p-4">
                <div className="flex items-center gap-1.5">
                  <Input
                    value={section.title}
                    onChange={(e) => patchSection(section.id, { title: e.target.value })}
                    placeholder="Section title"
                    aria-label="Section title"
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
                          // A cheat sheet is a one-page card: no more points
                          // past the cap, here or on the Add point button.
                          if (section.points.length >= CHEAT_SHEET_MAX_POINTS_PER_SECTION) {
                            toast.warning(
                              `This section already has ${CHEAT_SHEET_MAX_POINTS_PER_SECTION} points — the most a cheat sheet holds.`,
                            );
                            return;
                          }
                          const nextPoint = blankCheatSheetPoint();
                          const points = [...section.points];
                          points.splice(pointIndex + 1, 0, nextPoint);
                          patchSection(section.id, { points });
                        }}
                        placeholder="Key point — **bold** the key term"
                        aria-label="Key point"
                        className="text-sm"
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
                  disabled={section.points.length >= CHEAT_SHEET_MAX_POINTS_PER_SECTION}
                  title={
                    section.points.length >= CHEAT_SHEET_MAX_POINTS_PER_SECTION
                      ? `This section already has ${CHEAT_SHEET_MAX_POINTS_PER_SECTION} points — the most a cheat sheet holds.`
                      : undefined
                  }
                  onClick={() => {
                    if (section.points.length >= CHEAT_SHEET_MAX_POINTS_PER_SECTION) {
                      toast.warning(
                        `This section already has ${CHEAT_SHEET_MAX_POINTS_PER_SECTION} points — the most a cheat sheet holds.`,
                      );
                      return;
                    }
                    patchSection(section.id, {
                      points: [...section.points, blankCheatSheetPoint()],
                    });
                  }}
                >
                  <Plus /> Add point
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              disabled={draft.sections.length >= CHEAT_SHEET_MAX_SECTIONS}
              title={
                draft.sections.length >= CHEAT_SHEET_MAX_SECTIONS
                  ? `This sheet already has ${CHEAT_SHEET_MAX_SECTIONS} sections — the most a cheat sheet holds.`
                  : undefined
              }
              onClick={() => {
                if (draft.sections.length >= CHEAT_SHEET_MAX_SECTIONS) {
                  toast.warning(
                    `This sheet already has ${CHEAT_SHEET_MAX_SECTIONS} sections — the most a cheat sheet holds.`,
                  );
                  return;
                }
                patch({ sections: [...draft.sections, blankCheatSheetSection()] });
              }}
            >
              <Plus /> Add section
            </Button>
            {draft.sections.length >= CHEAT_SHEET_MAX_SECTIONS && (
              <p className="text-[11px] leading-4 text-muted-foreground">
                {CHEAT_SHEET_MAX_SECTIONS} sections is the most a cheat sheet holds — split this
                into a second sheet to cover more.
              </p>
            )}
          </div>
        }
        autoPrint={search.print === "1"}
        onAutoPrintHandled={() =>
          navigate({ to: "/cheat-sheets/$cheatSheetId", params: { cheatSheetId }, search: {} })
        }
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
