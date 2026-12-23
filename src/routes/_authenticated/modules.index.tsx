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
  Copy,
  X,
} from "lucide-react";
import {
  MultiSelectToolbar,
  SelectToggleButton,
  SelectionCheckbox,
  SelectionOverlay,
} from "@/components/multi-select";
import { downloadSelectedJson, selectedInOrder, selectionCardClass } from "@/lib/multi-select";
import { useMultiSelect } from "@/lib/use-multi-select";
import { duplicateModule } from "@/lib/duplicate";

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
import { FacetChips, FancyEmpty, ScaleProgress, SearchChip, ViewToggle } from "./library-study-ui";
import {
  buildFacets,
  facetMatches,
  matchesQuery,
  useLibraryView,
  type LibraryView,
} from "./library-study-logic";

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
  const { state, deleteModule, addModule } = useKnowly();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ModuleSort>("recent");
  const [subject, setSubject] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [labelFilter, setLabelFilter] = useState("all");
  const [view, setView] = useLibraryView("knowly.library-view.modules.v1");
  const subjectFacets = useMemo(
    () => buildFacets(state.modules, (module) => [module.subject]),
    [state.modules],
  );
  const tagFacets = useMemo(
    () => buildFacets(state.modules, (module) => module.tags),
    [state.modules],
  );
  const filtersActive =
    query !== "" || sort !== "recent" || subject !== null || tag !== null || labelFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setSort("recent");
    setSubject(null);
    setTag(null);
    setLabelFilter("all");
  };

  const filtered = useMemo(() => {
    const list = state.modules.filter(
      (module) =>
        facetMatches(subject, [module.subject]) &&
        facetMatches(tag, module.tags) &&
        matchesLabelFilter(module.labelIds, labelFilter) &&
        matchesQuery(query, [module.title, module.subject, module.tags.join(" ")]),
    );
    return sortModules(list, state.moduleProgress, sort);
  }, [state.modules, state.moduleProgress, query, sort, subject, tag, labelFilter]);

  const selection = useMultiSelect(filtered.map((m) => m.id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectedModules = selectedInOrder(filtered, selection.selected);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Library"
        title="Modules"
        description="Standalone one-off lessons — a single idea, fully editable, with blurbs, checkpoints and activity squares."
        action={
          <>
            <SelectToggleButton selection={selection} total={filtered.length} />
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
        className="mb-6 space-y-3 rounded-[calc(var(--radius)+10px)] border-[1.5px] border-border bg-surface p-4 shadow-sheet sm:p-5"
        role="search"
        aria-label="Module filters"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 basis-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              type="search"
              aria-label="Search modules"
              placeholder="Search modules, subjects or tags…"
              className="pl-9 pr-11"
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) setQuery("");
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear module search"
                onClick={() => setQuery("")}
                className="press absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
          <Select value={sort} onValueChange={(value) => setSort(value as ModuleSort)}>
            <SelectTrigger className="w-52" aria-label="Sort modules">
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
          <ViewToggle view={view} onChange={setView} label="Module library layout" />
        </div>
        <FacetChips
          label="Subject"
          facets={subjectFacets}
          selected={subject}
          onSelect={setSubject}
          totalCount={state.modules.length}
          allLabel="All subjects"
        />
        <FacetChips
          label="Tags"
          facets={tagFacets}
          selected={tag}
          onSelect={setTag}
          totalCount={state.modules.length}
          allLabel="All tags"
          prefix="#"
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchChip query={query} onClear={() => setQuery("")} />
          <p
            className="font-mono text-[11px] tabular-nums text-muted-foreground"
            aria-live="polite"
          >
            Showing {filtered.length} of {state.modules.length} modules
          </p>
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="press min-h-11 rounded-full px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              Clear all filters
            </button>
          )}
        </div>
      </div>

      <MultiSelectToolbar
        selection={selection}
        noun="modules"
        total={filtered.length}
        actions={[
          {
            label: "Duplicate",
            icon: <Copy aria-hidden />,
            onClick: () => {
              selectedModules.forEach((m) => addModule(duplicateModule(m)));
              toast.success(`${selectedModules.length} module(s) duplicated`);
              selection.exit();
            },
          },
          {
            label: "Export JSON",
            icon: <Download aria-hidden />,
            onClick: () => downloadSelectedJson("knowly-modules.json", "module", selectedModules),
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
        title={`Delete ${selection.count} module(s)?`}
        description="The selected modules and their progress will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          selectedModules.forEach((m) => deleteModule(m.id));
          toast.success(`${selectedModules.length} module(s) deleted`);
          selection.exit();
        }}
      />
      {filtered.length === 0 ? (
        <EmptyModules
          hasModules={state.modules.length > 0}
          onClear={filtersActive ? clearFilters : undefined}
        />
      ) : (
        <div
          className={cn(
            "stagger",
            view === "grid" ? "grid gap-5 md:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3",
          )}
        >
          {filtered.map((module) => (
            <div
              key={module.id}
              className={`relative h-full rounded-[calc(var(--radius)+2px)] ${selectionCardClass(selection, module.id)}`}
            >
              <SelectionOverlay selection={selection} id={module.id} label={module.title} />
              <SelectionCheckbox selection={selection} id={module.id} label={module.title} />
              <ModuleCard module={module} onDelete={deleteModule} view={view} />
            </div>
          ))}
        </div>
      )}
    </AppPage>
  );
}

function ModuleCard({
  module,
  onDelete,
  view,
}: {
  module: Module;
  onDelete: (id: string) => void;
  view: LibraryView;
}) {
  const { state, updateModule } = useKnowly();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const progress = state.moduleProgress[module.id];
  const percent = moduleProgressPercent(module, progress);
  const activityCount = module.blocks.filter((block) => block.type === "activity").length;
  const blurbCount = module.blocks.filter((block) => block.type === "callout").length;

  return (
    <div
      className={cn(
        "sticker-card group relative flex min-w-0 overflow-hidden",
        view === "grid" ? "flex-col" : "flex-col sm:flex-row",
      )}
    >
      <div
        className={cn("shrink-0", view === "grid" ? "h-2 w-full" : "h-2 w-full sm:h-auto sm:w-2")}
        style={{ background: module.color }}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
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
                <h2
                  className="truncate font-display text-lg font-semibold tracking-tight"
                  title={module.title}
                >
                  <MathText text={module.title} />
                </h2>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform motion-safe:group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden
                />
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="sticker-chip bg-surface-2 text-foreground">{module.subject}</span>
                <span>{DIFFICULTY_LABEL[module.difficulty]}</span>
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
          {module.tags.slice(0, 3).map((t) => (
            <span key={t} className="sticker-chip bg-surface text-muted-foreground">
              #{t}
            </span>
          ))}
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
          <ScaleProgress
            value={percent}
            minFillPercent={6}
            label={`${module.title} progress`}
            barStyle={{ background: module.color }}
          />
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

function EmptyModules({ hasModules, onClear }: { hasModules: boolean; onClear?: () => void }) {
  return (
    <FancyEmpty
      icon={hasModules ? <Search className="size-7" /> : <BookOpen className="size-7" />}
      title={hasModules ? "No modules match those filters" : "Your first module starts here"}
      action={
        hasModules && onClear ? (
          <Button className="mt-2 press" variant="outline" onClick={onClear}>
            Clear search &amp; filters
          </Button>
        ) : undefined
      }
    >
      {hasModules
        ? "Try a different search, subject, tag or label."
        : "Get instructions for your AI with Module Prompter, bring a module file in, or hand-build one block by block."}
      {!hasModules && (
        <span className="mt-3 flex flex-wrap justify-center gap-2">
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
        </span>
      )}
    </FancyEmpty>
  );
}
