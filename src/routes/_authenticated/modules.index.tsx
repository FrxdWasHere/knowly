import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Download,
  Hammer,
  Layers,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { openImportPanel } from "@/lib/import-panel";
import {
  matchesLabelFilter,
  moduleProgressPercent,
  sortModules,
  type ModuleSort,
} from "@/lib/library-sort";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { Module } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/modules/")({
  head: () => ({
    meta: [
      { title: "Modules — Standalone Lessons | Knowly" },
      {
        name: "description",
        content:
          "Your library of standalone one-off lessons: notes, blurbs, checkpoint questions and activity squares that launch your decks.",
      },
    ],
  }),
  component: ModulesIndex,
});

const DIFFICULTY_LABEL = ["", "Intro", "Core", "Advanced"] as const;

function ModulesIndex() {
  const { state, deleteModule } = useKnowly();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ModuleSort>("recent");
  const [labelFilter, setLabelFilter] = useState("all");

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = state.modules.filter(
      (module) =>
        matchesLabelFilter(module.labelIds, labelFilter) &&
        (!term ||
          [module.title, module.subject, module.tags.join(" ")]
            .join(" ")
            .toLowerCase()
            .includes(term)),
    );
    return sortModules(list, state.moduleProgress, sort);
  }, [state.modules, state.moduleProgress, query, sort, labelFilter]);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Library"
        title="Modules"
        description="Standalone one-off lessons — a single idea, fully editable, with blurbs, checkpoints and activity squares."
        action={
          <>
            <Button variant="outline" onClick={() => openImportPanel({ kind: "module" })}>
              <Download className="size-4" /> Import module
            </Button>
            <Button asChild>
              <Link to="/modules/prompter">
                <Plus className="size-4" /> Module Prompter
              </Link>
            </Button>
          </>
        }
      />

      <div
        className="panel-quiet mb-6 flex flex-wrap items-center gap-3 p-4 sm:p-5"
        role="search"
        aria-label="Module filters"
      >
        <div className="relative min-w-0 flex-1 basis-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search modules, subjects or tags…"
            className="pl-9"
          />
        </div>
        <Select value={sort} onValueChange={(value) => setSort(value as ModuleSort)}>
          <SelectTrigger className="w-44" aria-label="Sort modules">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Recently updated</SelectItem>
            <SelectItem value="title">Title A–Z</SelectItem>
            <SelectItem value="most-progress">Most progress</SelectItem>
            <SelectItem value="least-progress">Least progress</SelectItem>
          </SelectContent>
        </Select>
        {state.labels.length > 0 && (
          <Select value={labelFilter} onValueChange={setLabelFilter}>
            <SelectTrigger className="w-44" aria-label="Filter modules by label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All labels</SelectItem>
              {state.labels.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.emoji ? `${l.emoji} ` : ""}
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <span className="chip">{state.modules.length} modules</span>
      </div>

      {filtered.length === 0 ? (
        <EmptyModules hasModules={state.modules.length > 0} />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 stagger">
          {filtered.map((module) => (
            <ModuleCard key={module.id} module={module} onDelete={deleteModule} />
          ))}
        </div>
      )}
    </AppPage>
  );
}

function ModuleCard({ module, onDelete }: { module: Module; onDelete: (id: string) => void }) {
  const { state, updateModule } = useKnowly();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const progress = state.moduleProgress[module.id];
  const percent = moduleProgressPercent(module, progress);
  const activityCount = module.blocks.filter((block) => block.type === "activity").length;
  const blurbCount = module.blocks.filter((block) => block.type === "callout").length;

  return (
    <div className="panel block-hover group relative flex min-w-0 flex-col overflow-hidden">
      <div className="h-1.5 w-full" style={{ background: module.color }} />
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <Link
            to="/modules/$moduleId"
            params={{ moduleId: module.id }}
            className="flex min-w-0 flex-1 items-start gap-3"
          >
            <span className="icon-tile size-12 shrink-0 border border-border text-2xl">
              {module.emoji || "📘"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-display text-lg font-semibold tracking-tight">
                  <MathText text={module.title} />
                </h2>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {module.subject} · {DIFFICULTY_LABEL[module.difficulty]}
              </p>
            </div>
          </Link>
          <button
            type="button"
            aria-label={`Toggle favorite for ${module.title}`}
            aria-pressed={module.favorite ?? false}
            onClick={() => updateModule(module.id, { favorite: !module.favorite })}
            className="press grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-2"
          >
            <Star
              className={cn(
                "size-4",
                module.favorite ? "fill-primary text-primary" : "text-muted-foreground",
              )}
            />
          </button>
          <Button
            size="icon"
            variant="ghost"
            className="-mr-2 size-11 shrink-0 rounded-full opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
            aria-label={`Delete ${module.title}`}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="size-3.5" />
          </Button>
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title={`Delete “${module.title}”?`}
            description="This module and its progress will be removed from your library. This cannot be undone."
            confirmLabel="Delete module"
            destructive
            onConfirm={() => {
              onDelete(module.id);
              toast.success("Module deleted");
            }}
          />
        </div>

        {module.objectives[0] && (
          <p className="mt-4 line-clamp-2 text-sm leading-6 text-muted-foreground">
            <MathText text={module.objectives[0]} />
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-1.5">
          <span className="chip">{module.blocks.length} blocks</span>
          {blurbCount > 0 && <span className="chip">{blurbCount} blurbs</span>}
          <span className="chip">{module.questions.length} checkpoints</span>
          {activityCount > 0 && <span className="chip">{activityCount} activities</span>}
        </div>

        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              {progress?.status === "completed"
                ? "Complete"
                : progress?.status === "in-progress"
                  ? "In progress"
                  : "Not started"}
            </span>
            <span className="font-semibold">{percent}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full transition-paper"
              style={{ width: `${Math.max(percent, percent ? 6 : 0)}%`, background: module.color }}
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-4 text-sm">
          <span className="truncate text-muted-foreground">{module.estimatedMinutes} min</span>
          <Button size="sm" variant="ghost" className="press min-h-11" asChild>
            <Link to="/modules/$moduleId" params={{ moduleId: module.id }}>
              Open module
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function EmptyModules({ hasModules }: { hasModules: boolean }) {
  return (
    <div className="empty-state">
      <span className="icon-tile size-14 bg-primary/10 text-primary">
        {hasModules ? <Search className="size-7" /> : <BookOpen className="size-7" />}
      </span>
      <h2 className="font-display text-xl font-semibold text-foreground">
        {hasModules ? "No modules match that search" : "Your first module starts here"}
      </h2>
      <p className="max-w-md text-sm leading-6">
        {hasModules
          ? "Try a different search, sort or label."
          : "Get instructions for your AI with Module Prompter, bring a module file in, or hand-build one block by block."}
      </p>
      {!hasModules && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/modules/prompter">
              <Plus className="size-4" /> Module Prompter
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/modules/forge">
              <Hammer className="size-4" /> Module Forge
            </Link>
          </Button>
          <Button variant="outline" onClick={() => openImportPanel({ kind: "module" })}>
            <Layers className="size-4" /> Add a module file
          </Button>
        </div>
      )}
    </div>
  );
}
