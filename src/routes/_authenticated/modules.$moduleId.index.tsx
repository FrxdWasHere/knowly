import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { MathText } from "@/components/math/math-text";
import { ContentBlockView } from "@/components/blocks/content-block-view";
import { ContentBlockEditor } from "@/components/blocks/content-block-editor";
import {
  CONTENT_BLOCK_LABELS,
  CONTENT_BLOCK_TYPES,
  defaultContentFor,
  isContentBlockType,
} from "@/lib/content-blocks";
import { QuestionPractice } from "@/components/questions/question-practice";
import { ModuleMarkdownText } from "@/components/module-markdown-lazy";
import { OutlineList } from "@/components/reading-outline";
import { DocumentThemePicker } from "@/components/reading/document-theme-picker";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { PopoutButton } from "@/components/popout-button";
import {
  ArrowLeft,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Download,
  Flag,
  FileText,
  LayoutGrid,
  Lightbulb,
  List,
  Pencil,
  Plus,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestCheatSheetPrompt } from "@/lib/cheat-sheet-prefill";
import { requestExamPrompt } from "@/lib/exam-prefill";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import { computeHeadingFractions, extractModuleHeadings } from "@/lib/module-headings";
import {
  READ_COMPLETE_THRESHOLD,
  SHORT_CONTENT_DWELL_MS,
  bucketReadFraction,
  contentFitsViewport,
  readFractionForScroll,
} from "@/lib/courses";
import type { ExamTheme } from "@/lib/exam-print";
import { serializeModuleJson } from "@/lib/module-schema";
import { downloadOrShare } from "@/lib/download-or-share";
import { buildModuleShareSnapshot } from "@/lib/share-content";
import { createId } from "@/lib/id";
import { documentThemeStyle, getDocumentThemeDesign } from "@/lib/document-themes";
import { useAppliedDark } from "@/hooks/use-applied-dark";
import type { ReadingHighlightAnchor } from "@/lib/reading-highlights";
import type { CourseBlock, Module, ReadingHighlight } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/modules/$moduleId/")({
  head: () => ({
    meta: [{ title: "Module — Knowly" }],
  }),
  component: ModuleRoute,
});

// Keyed by module id: editing/scroll/outline state is per-module.
function ModuleRoute() {
  const { moduleId } = Route.useParams() as { moduleId: string };
  return (
    <AppPage>
      <ModuleEditor key={moduleId} />
    </AppPage>
  );
}

const DIFFICULTY_LABEL = ["", "Intro", "Core", "Advanced"] as const;

function ModuleEditor() {
  const { moduleId } = Route.useParams() as { moduleId: string };
  const appDark = useAppliedDark();
  const navigate = useNavigate();
  const {
    state,
    updateModule,
    deleteModule,
    updateModuleProgress,
    recordModuleQuestion,
    recordSession,
    setState,
    updateSettings,
  } = useKnowly();
  const module = state.modules.find((m) => m.id === moduleId);
  const progress = module ? state.moduleProgress[module.id] : undefined;
  const [editing, setEditing] = useState(false);
  const documentTheme = state.settings.documentTheme ?? "classic";
  const moduleHeadings = useMemo(
    () =>
      module
        ? module.blocks.flatMap((block) =>
            block.type === "markdown"
              ? extractModuleHeadings(block.markdown ?? "", `module-${module.id}-block-${block.id}`)
              : [],
          )
        : [],
    [module],
  );

  const readingRef = useRef<HTMLDivElement>(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  // Latest module status / read fraction, for the completion guard — the
  // scroll handler's closure is stale, so it reads these refs instead.
  const moduleStatusRef = useRef(progress?.status);
  moduleStatusRef.current = progress?.status;
  const moduleReadFractionRef = useRef(progress?.readFraction ?? 0);
  moduleReadFractionRef.current = progress?.readFraction ?? 0;
  const moduleXpAwardedRef = useRef<string | null>(null);
  const moduleAutoCompletedRef = useRef<string | null>(null);
  const moduleScrolledRef = useRef(false);
  const moduleDwellTimerRef = useRef<number | null>(null);
  const moduleLastWrittenFractionRef = useRef(0);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  // Feature 134: per-section read fractions for the outline — id -> 0–1,
  // bucketed to 5% so the outline does not re-render on every pixel.
  const [headingFractions, setHeadingFractions] = useState<Record<string, number>>({});
  const headingFractionsRef = useRef<Record<string, number>>({});
  const showOutline =
    !editing && ((module?.objectives.length ?? 0) > 0 || moduleHeadings.length > 0);

  // Scroll-spy: highlight the outline entry for the heading nearest the top
  // of the viewport (objectives included).
  useEffect(() => {
    if (editing) return;
    const root = readingRef.current;
    if (!root) return;
    const targets = [
      ...(module && module.objectives.length > 0 ? [root.querySelector("#objectives")] : []),
      ...moduleHeadings.map((heading) => document.getElementById(heading.id)),
    ].filter((el): el is HTMLElement => el instanceof HTMLElement);
    if (targets.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveHeadingId(entry.target.id);
        }
      },
      { rootMargin: "-96px 0px -70% 0px" },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [editing, module, moduleHeadings]);

  /**
   * Complete this module. The +25 XP is awarded ONCE per module, ever:
   * the persisted status blocks a second award after a reload, and
   * moduleXpAwardedRef blocks one inside this mount. Auto-complete stays
   * on the page — it never navigates away from the reader.
   */
  const completeModule = () => {
    // Lives before the early return (hooks cannot sit after it), so guard
    // here: it is only ever called when the module exists.
    if (!module) return;
    const alreadyComplete = moduleStatusRef.current === "completed";
    const alreadyAwarded = moduleXpAwardedRef.current === module.id;
    if (!alreadyComplete) {
      updateModuleProgress(module.id, (p) => ({
        ...p,
        status: "completed",
        completedAt: Date.now(),
      }));
    }
    if (!alreadyComplete && !alreadyAwarded && state.settings.xpEnabled) {
      moduleXpAwardedRef.current = module.id;
      // Award XP without fabricating a fake answered session — xpOnly
      // grants the +25 XP and records no history, totals or streak
      // (report item #15).
      recordSession({
        mode: "study",
        deckIds: module.linkedDeckIds,
        deckTitles: [module.title],
        answered: 0,
        correct: 0,
        skipped: 0,
        durationMs: 0,
        xpEarned: 25,
        bestCombo: 0,
        masteredIds: {},
        conceptStats: {},
        xpOnly: true,
      });
    }
    if (!alreadyComplete) {
      toast.success("Module complete — +25 XP");
    }
  };

  const markComplete = () => completeModule();

  // Reading progress: track scroll depth through the module, store the max
  // fraction reached (bucketed), mark in-progress on first read, and
  // auto-complete once the reader reaches the end. A real scroll is
  // required first — except for a module shorter than the viewport, which
  // has no scrollbar and so can never scroll: once it has been fully
  // visible for SHORT_CONTENT_DWELL_MS it counts as read instead, so
  // merely opening it still never awards XP.
  useEffect(() => {
    if (editing || !module) return;
    moduleAutoCompletedRef.current = null;
    moduleScrolledRef.current = false;
    moduleLastWrittenFractionRef.current = moduleReadFractionRef.current;
    const root = readingRef.current;
    if (!root) return;
    let raf = 0;
    const clearDwell = () => {
      if (moduleDwellTimerRef.current !== null) {
        window.clearTimeout(moduleDwellTimerRef.current);
        moduleDwellTimerRef.current = null;
      }
    };
    const measure = () => {
      raf = 0;
      const rect = root.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const fraction = readFractionForScroll(window.scrollY + window.innerHeight, top, rect.height);
      const bucketed = bucketReadFraction(fraction);
      const prev = Math.max(moduleReadFractionRef.current, moduleLastWrittenFractionRef.current);
      if (bucketed > prev && moduleStatusRef.current !== "completed") {
        moduleLastWrittenFractionRef.current = bucketed;
        updateModuleProgress(module.id, (p) => ({
          ...p,
          status: p.status === "completed" ? "completed" : "in-progress",
          readFraction: Math.max(p.readFraction ?? 0, bucketed),
        }));
      }
      // Short module: no scrollbar, no scroll event — start the dwell
      // timer while the whole article fits in the viewport; a resize that
      // makes it taller again cancels it.
      if (contentFitsViewport(root.scrollHeight, window.innerHeight)) {
        if (moduleDwellTimerRef.current === null && !moduleScrolledRef.current) {
          moduleDwellTimerRef.current = window.setTimeout(() => {
            moduleDwellTimerRef.current = null;
            moduleScrolledRef.current = true;
            schedule();
          }, SHORT_CONTENT_DWELL_MS);
        }
      } else {
        clearDwell();
      }
      if (
        fraction >= READ_COMPLETE_THRESHOLD &&
        moduleScrolledRef.current &&
        moduleAutoCompletedRef.current !== moduleId
      ) {
        moduleAutoCompletedRef.current = moduleId;
        completeModule();
      }
      // Feature 134: per-section read fractions for the outline. A
      // section runs from its heading to the next heading (the last one
      // to the end of the document); the fractions are bucketed, and the
      // outline only re-renders when one actually changes.
      const viewportBottom = window.scrollY + window.innerHeight;
      const tops = moduleHeadings.map((heading) => {
        const el = document.getElementById(heading.id);
        return el ? el.getBoundingClientRect().top + window.scrollY : null;
      });
      const rootBottom = rect.bottom + window.scrollY;
      const spans = moduleHeadings.flatMap((heading, index) => {
        const top = tops[index];
        if (top === null) return [];
        const nextTop = tops.slice(index + 1).find((t): t is number => t !== null) ?? rootBottom;
        return [{ id: heading.id, top, height: Math.max(0, nextTop - top) }];
      });
      const nextFractions = computeHeadingFractions(viewportBottom, spans);
      if (JSON.stringify(nextFractions) !== JSON.stringify(headingFractionsRef.current)) {
        headingFractionsRef.current = nextFractions;
        setHeadingFractions(nextFractions);
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const onScroll = () => {
      clearDwell();
      moduleScrolledRef.current = true;
      schedule();
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      clearDwell();
      if (raf) cancelAnimationFrame(raf);
    };
    // Only re-run per module / edit mode; completeModule reads the latest
    // status and settings via refs, so the stale closure is safe here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId, editing]);

  if (!module) {
    return (
      <div className="grid min-h-64 place-items-center text-muted-foreground">
        Module not found.{" "}
        <Link to={"/modules" as never} className="ml-2 text-primary underline">
          Back to modules
        </Link>
      </div>
    );
  }

  const patch = (p: Partial<Module>) => updateModule(module.id, p);
  const blockPatch = (id: string, p: Partial<CourseBlock>) =>
    patch({ blocks: module.blocks.map((b) => (b.id === id ? { ...b, ...p } : b)) });

  const addBlock = (type: CourseBlock["type"]) => {
    const id = `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const block: CourseBlock =
      type === "markdown"
        ? { id, type: "markdown", markdown: "" }
        : type === "callout"
          ? { id, type: "callout", tone: "info", title: "Note", markdown: "" }
          : type === "example"
            ? { id, type: "example", title: "Example", markdown: "" }
            : type === "checkpoint"
              ? { id, type: "checkpoint", questionId: `q_${id}` }
              : type === "divider"
                ? { id, type: "divider" }
                : isContentBlockType(type)
                  ? {
                      id,
                      type,
                      title: CONTENT_BLOCK_LABELS[type],
                      content: defaultContentFor(type),
                    }
                  : { id, type: "image", url: "", alt: "", caption: "" };
    patch({ blocks: [...module.blocks, block] });
    // ensure a checkpoint question exists
    if (type === "checkpoint") {
      const qId = (block as { questionId: string }).questionId;
      if (!module.questions.some((q) => q.id === qId)) {
        patch({
          questions: [
            ...module.questions,
            {
              id: qId,
              type: "short-answer",
              question: "Checkpoint question",
              answer: "",
              explanation: "",
              difficulty: "medium",
            },
          ],
        });
      }
    }
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    const idx = module.blocks.findIndex((b) => b.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= module.blocks.length) return;
    const next = [...module.blocks];
    [next[idx], next[target]] = [next[target], next[idx]];
    patch({ blocks: next });
  };

  const removeBlock = (id: string) => {
    patch({ blocks: module.blocks.filter((b) => b.id !== id) });
  };

  const importActivity = () => {
    const deck = state.decks[0];
    if (!deck) {
      toast.info("Create a deck first, then import it here.");
      return;
    }
    const id = `b_${Date.now()}`;
    patch({
      blocks: [
        ...module.blocks,
        {
          id,
          type: "activity" as CourseBlock["type"],
          markdown: deck.id,
          title: deck.title,
        } as CourseBlock,
      ],
      linkedDeckIds: Array.from(new Set([...module.linkedDeckIds, deck.id])),
    });
    toast.success(`Imported ΓÇ£${deck.title}ΓÇ¥ as an activity square`);
  };

  const objectivesDone = progress?.status === "completed" ? module.objectives.length : 0;
  const addHighlight = (locationId: string, anchor: ReadingHighlightAnchor) => {
    setState((current) => {
      const location = {
        documentType: "module" as const,
        documentId: module.id,
        locationId,
      };
      const duplicate = current.readingHighlights.some(
        (item) =>
          item.documentType === location.documentType &&
          item.documentId === location.documentId &&
          item.locationId === locationId &&
          item.quote === anchor.quote &&
          item.prefix === anchor.prefix,
      );
      if (duplicate) return current;
      const highlight: ReadingHighlight = {
        ...location,
        ...anchor,
        id: createId(),
        createdAt: Date.now(),
      };
      return { ...current, readingHighlights: [...current.readingHighlights, highlight] };
    });
  };
  const removeHighlight = (id: string) =>
    setState((current) => ({
      ...current,
      readingHighlights: current.readingHighlights.filter((item) => item.id !== id),
    }));

  return (
    <div
      ref={readingRef}
      className="reader-root document-reading mx-auto w-full max-w-[1720px] space-y-8"
      data-document-theme={documentTheme}
      data-document-table-style={getDocumentThemeDesign(documentTheme).tableStyle}
      style={documentThemeStyle(documentTheme, "screen", undefined, { appDark })}
    >
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
        <Button variant="ghost" size="sm" onClick={() => navigate({ to: "/modules" } as never)}>
          <ArrowLeft className="size-4" /> Modules
        </Button>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ShareButton
            resourceType="module"
            resourceId={module.id}
            title={module.title}
            payload={buildModuleShareSnapshot(module, documentTheme)}
          />
          <SendToChatButton
            resourceType="module"
            resourceId={module.id}
            title={module.title}
            payload={buildModuleShareSnapshot(module, documentTheme)}
          />
          <PopoutButton />
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const json = serializeModuleJson(module);
              const blob = new Blob([json], { type: "application/json" });
              const result = await downloadOrShare(
                blob,
                `${module.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "module"} — knowly module.json`,
              );
              if (result === "cancelled") return;
              toast.success(
                result === "shared"
                  ? "Module file shared"
                  : result === "downloaded"
                    ? "Module file downloaded"
                    : "Module file download requested — check your files",
              );
            }}
          >
            <Download className="size-4" /> <span className="hidden sm:inline">Export JSON</span>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/modules/$moduleId/print" params={{ moduleId: module.id }}>
              <Printer className="size-4" /> <span className="hidden sm:inline">Print</span>
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              requestCheatSheetPrompt({ sourceType: "module", sourceId: module.id });
              navigate({ to: "/cheat-sheets/forge" });
            }}
          >
            <LayoutGrid className="size-4" /> <span className="hidden sm:inline">Cheat sheet</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              requestExamPrompt({ sourceType: "module", sourceId: module.id });
              navigate({ to: "/exams/forge" });
            }}
          >
            <FileText className="size-4" /> <span className="hidden sm:inline">Exam</span>
          </Button>
          <DocumentThemePicker
            value={documentTheme}
            onChange={(theme) => updateSettings({ documentTheme: theme })}
          />
          <Label className="eyebrow">Edit</Label>
          <Switch aria-label="Edit" checked={editing} onCheckedChange={setEditing} />
        </div>
      </div>

      <PageHeader eyebrow={module.subject} title={module.title} />
      {module.notes && (
        <p className="-mt-6 max-w-[65ch] text-[15px] leading-7 text-muted-foreground">
          {module.notes}
        </p>
      )}
      <div className="-mt-4">
        <span className="chip">
          {module.emoji} Module ┬╖ {DIFFICULTY_LABEL[module.difficulty]}
        </span>
      </div>

      {/* Meta strip — quiet well under the header */}
      <div className="panel-quiet flex flex-wrap items-center gap-2 p-3 sm:px-4">
        <span className="chip">
          <Clock3 className="size-3.5" /> {module.estimatedMinutes} min
        </span>
        <span
          className={cn(
            "chip capitalize",
            progress?.status === "completed" && "border-success/30 bg-success/10 text-success",
            progress?.status === "in-progress" && "border-accent/30 bg-accent/10 text-accent",
          )}
        >
          {(progress?.status ?? "not-started").replace("-", " ")}
        </span>
        {(progress?.readFraction ?? 0) > 0 && progress?.status !== "completed" && (
          <span
            className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-surface-hover sm:block"
            role="progressbar"
            aria-label="Reading progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((progress?.readFraction ?? 0) * 100)}
          >
            <span
              className="block h-full origin-left rounded-full bg-primary transition-transform duration-(--motion-entrance) ease-(--ease-out-paper)"
              style={{ transform: `scaleX(${progress?.readFraction ?? 0})` }}
            />
          </span>
        )}
        {progress?.status === "in-progress" && (progress?.readFraction ?? 0) > 0 && (
          <span className="chip">Read {Math.round((progress?.readFraction ?? 0) * 100)}%</span>
        )}
        {module.linkedDeckIds.length > 0 && (
          <span className="chip">{module.linkedDeckIds.length} activities</span>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={markComplete}
          className="press ml-auto min-h-11"
        >
          <CheckCircle2 className="size-4" /> Mark complete
        </Button>
      </div>

      {/* Reading layout: sticky outline + flowing document (Moodle-style).
          In edit mode the grid is off and this collapses to the existing
          single-column editing UI. */}
      <div
        className={cn(
          showOutline && "lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-6",
        )}
      >
        {showOutline && (
          <aside className="mb-6 lg:sticky lg:top-20 lg:mb-0">
            {/* Mobile: collapsible contents above the document */}
            <div className="lg:hidden">
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 w-full justify-between"
                onClick={() => setContentsOpen((open) => !open)}
                aria-expanded={contentsOpen}
              >
                <span className="inline-flex items-center gap-2">
                  <List className="size-4" /> Contents
                </span>
                <ChevronDown
                  className={cn("size-4 transition-transform", contentsOpen && "rotate-180")}
                />
              </Button>
              {contentsOpen && (
                <nav className="panel mt-2 p-2.5" aria-label="Module contents">
                  <OutlineList
                    headings={moduleHeadings}
                    showObjectives={module.objectives.length > 0}
                    activeId={activeHeadingId}
                    fractions={headingFractions}
                    onNavigate={() => setContentsOpen(false)}
                  />
                </nav>
              )}
            </div>
            {/* Desktop: sticky outline */}
            <nav className="panel hidden p-3 lg:block" aria-label="Module contents">
              <h2 className="eyebrow mb-3 px-2">In this module</h2>
              <OutlineList
                headings={moduleHeadings}
                showObjectives={module.objectives.length > 0}
                activeId={activeHeadingId}
                fractions={headingFractions}
              />
            </nav>
          </aside>
        )}

        {/* Editing gets the same 92ch cap as reading: uncapped, the
            editor column stretched to the full 1720px shell. */}
        <div className="min-w-0 max-w-[92ch] space-y-8">
          {/* Objectives — flowing section, no card */}
          <section className="panel-quiet p-5 sm:p-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow">By the end</p>
              {module.objectives.length > 0 && (
                <span className="chip font-mono tabular-nums">
                  {objectivesDone}/{module.objectives.length} done
                </span>
              )}
            </div>
            <h2
              id="objectives"
              className="scroll-mt-24 font-display text-xl font-semibold tracking-tight"
            >
              Objectives
            </h2>
            {editing ? (
              <Textarea
                value={module.objectives.join("\n")}
                onChange={(e) =>
                  patch({
                    objectives: e.target.value
                      .split("\n")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="One objective per line"
                className="mt-4 min-h-20"
              />
            ) : module.objectives.length ? (
              <ul className="mt-4 space-y-2 text-sm leading-6">
                {module.objectives.map((o, i) => {
                  const done = i < objectivesDone;
                  return (
                    <li
                      key={i}
                      className={cn(
                        "flex items-start gap-3 rounded-2xl border px-3.5 py-2.5 transition-paper",
                        done ? "border-success/25 bg-success/5" : "border-border bg-surface",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 font-mono text-[11px] font-bold tabular-nums",
                          done
                            ? "border-success bg-success text-success-foreground"
                            : "border-border bg-surface-2 text-muted-foreground",
                        )}
                      >
                        {done ? <Check className="size-3.5" /> : i + 1}
                      </span>
                      <span className={cn("min-w-0", done && "text-muted-foreground line-through")}>
                        <span className="sr-only">{done ? "Done: " : "To do: "}</span>
                        <MathText text={o} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No objectives yet — add some in Edit mode.
              </p>
            )}
          </section>

          {/* Title + subject (edit) */}
          {editing && (
            <section className="panel grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              <div className="space-y-1.5">
                <Label>Title</Label>
                <Input value={module.title} onChange={(e) => patch({ title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input
                  value={module.subject}
                  onChange={(e) => patch({ subject: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Description</Label>
                <Textarea
                  value={module.notes ?? ""}
                  onChange={(e) => patch({ notes: e.target.value })}
                  className="min-h-16"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Emoji</Label>
                <Input value={module.emoji} onChange={(e) => patch({ emoji: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Color</Label>
                <Input value={module.color} onChange={(e) => patch({ color: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Difficulty</Label>
                <Select
                  value={String(module.difficulty)}
                  onValueChange={(v) => patch({ difficulty: Number(v) as 1 | 2 | 3 })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Intro</SelectItem>
                    <SelectItem value="2">Core</SelectItem>
                    <SelectItem value="3">Advanced</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Estimated minutes</Label>
                <Input
                  type="number"
                  value={module.estimatedMinutes}
                  onChange={(e) => patch({ estimatedMinutes: Number(e.target.value) || 15 })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Tags (comma separated)</Label>
                <Input
                  value={module.tags.join(", ")}
                  onChange={(e) =>
                    patch({
                      tags: e.target.value
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
            </section>
          )}

          {/* Blocks — flowing document in reading mode, edit panels in edit mode */}
          <section className={cn("space-y-4", !editing && "space-y-8")}>
            {module.blocks.map((block, idx) => (
              <BlockView
                key={block.id}
                block={block}
                headingPrefix={`module-${module.id}-block-${block.id}`}
                editing={editing}
                module={module}
                onChange={(p) => blockPatch(block.id, p)}
                onMove={(dir) => moveBlock(block.id, dir)}
                onRemove={() => removeBlock(block.id)}
                isFirst={idx === 0}
                isLast={idx === module.blocks.length - 1}
                decks={state.decks}
                onAnswer={(qid, correct) => recordModuleQuestion(module.id, qid, correct)}
                onQuestionChange={(qid, p) => {
                  updateModule(module.id, {
                    questions: module.questions.map((qq) => (qq.id === qid ? { ...qq, ...p } : qq)),
                  });
                }}
                documentTheme={documentTheme}
                highlights={state.readingHighlights.filter(
                  (item) =>
                    item.documentType === "module" &&
                    item.documentId === module.id &&
                    item.locationId === block.id,
                )}
                onAddHighlight={(anchor) => addHighlight(block.id, anchor)}
                onRemoveHighlight={removeHighlight}
              />
            ))}
          </section>
        </div>
      </div>

      {editing && (
        <div className="panel-quiet flex flex-wrap gap-2 p-4" aria-label="Add a block">
          <Button size="sm" variant="outline" onClick={() => addBlock("markdown")}>
            <Plus className="size-4" /> Note
          </Button>
          <Button size="sm" variant="outline" onClick={() => addBlock("callout")}>
            <Plus className="size-4" /> Callout
          </Button>
          <Button size="sm" variant="outline" onClick={() => addBlock("example")}>
            <Plus className="size-4" /> Example
          </Button>
          <Button size="sm" variant="outline" onClick={() => addBlock("checkpoint")}>
            <Plus className="size-4" /> Checkpoint
          </Button>
          <Button size="sm" variant="outline" onClick={() => addBlock("divider")}>
            <Plus className="size-4" /> Divider
          </Button>
          <Button size="sm" variant="outline" onClick={importActivity}>
            <Plus className="size-4" /> Activity square
          </Button>
          {CONTENT_BLOCK_TYPES.map((type) => (
            <Button key={type} size="sm" variant="outline" onClick={() => addBlock(type)}>
              <Plus className="size-4" /> {CONTENT_BLOCK_LABELS[type]}
            </Button>
          ))}
        </div>
      )}

      {editing && (
        <div className="flex justify-end">
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              deleteModule(module.id);
              navigate({ to: "/modules" } as never);
            }}
          >
            <Trash2 className="size-4" /> Delete module
          </Button>
        </div>
      )}
    </div>
  );
}

interface BlockViewProps {
  block: CourseBlock;
  headingPrefix: string;
  editing: boolean;
  module: Module;
  onChange: (p: Partial<CourseBlock>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  isFirst: boolean;
  isLast: boolean;
  decks: { id: string; title: string; questions: { id: string }[] }[];
  onAnswer: (qid: string, correct: boolean) => void;
  onQuestionChange: (
    qid: string,
    patch: { question?: string; answer?: string; explanation?: string },
  ) => void;
  documentTheme: ExamTheme;
  highlights: ReadingHighlight[];
  onAddHighlight: (anchor: ReadingHighlightAnchor) => void;
  onRemoveHighlight: (id: string) => void;
}

function BlockView({
  block,
  headingPrefix,
  editing,
  module,
  onChange,
  onMove,
  onRemove,
  isFirst,
  isLast,
  decks,
  onAnswer,
  onQuestionChange,
  documentTheme,
  highlights,
  onAddHighlight,
  onRemoveHighlight,
}: BlockViewProps) {
  const q =
    block.type === "checkpoint"
      ? module.questions.find((qq) => qq.id === block.questionId)
      : undefined;

  if (editing) {
    return (
      <div className="panel space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="chip capitalize">{block.type}</span>
          <div className="flex gap-1">
            <Button
              size="icon"
              variant="ghost"
              className="press size-11 rounded-full"
              disabled={isFirst}
              aria-label="Move block up"
              onClick={() => onMove(-1)}
            >
              <ChevronUp className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="press size-11 rounded-full"
              disabled={isLast}
              aria-label="Move block down"
              onClick={() => onMove(1)}
            >
              <ChevronDown className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="press size-11 rounded-full"
              aria-label="Remove block"
              onClick={onRemove}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
        {block.type === "markdown" && (
          <Textarea
            value={block.markdown ?? ""}
            onChange={(e) => onChange({ markdown: e.target.value })}
            placeholder="Write markdown (LaTeX with $ΓÇª$ supported)ΓÇª"
            className="min-h-28 font-mono text-sm"
          />
        )}
        {(block.type === "callout" || block.type === "example") && (
          <>
            <Input
              value={block.title ?? ""}
              onChange={(e) => onChange({ title: e.target.value })}
              placeholder="Title"
            />
            <Textarea
              value={block.markdown ?? ""}
              onChange={(e) => onChange({ markdown: e.target.value })}
              placeholder="Body markdownΓÇª"
              className="min-h-24"
            />
            {block.type === "callout" && (
              <Select
                value={block.tone ?? "info"}
                onValueChange={(v) =>
                  onChange({ tone: v as "info" | "tip" | "warning" | "definition" })
                }
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="tip">Tip</SelectItem>
                  <SelectItem value="warning">Warn</SelectItem>
                  <SelectItem value="definition">Key</SelectItem>
                </SelectContent>
              </Select>
            )}
          </>
        )}
        {block.type === "checkpoint" && q && (
          <>
            <Input
              value={q.question}
              onChange={(e) => onQuestionChange(q.id, { question: e.target.value })}
              placeholder="Question"
            />
            <Textarea
              value={q.answer ?? ""}
              onChange={(e) => onQuestionChange(q.id, { answer: e.target.value })}
              placeholder="Expected answer / explanation"
              className="min-h-16"
            />
          </>
        )}
        {block.type === "image" && (
          <>
            <Input
              value={block.url ?? ""}
              onChange={(e) => onChange({ url: e.target.value })}
              placeholder="Image URL or data URL"
            />
            <Input
              value={block.alt ?? ""}
              onChange={(e) => onChange({ alt: e.target.value })}
              placeholder="Alt text"
            />
          </>
        )}
        {block.type === "activity" && (
          <Input
            value={block.title ?? ""}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="Activity title"
          />
        )}
        {isContentBlockType(block.type) && <ContentBlockEditor block={block} onChange={onChange} />}
      </div>
    );
  }

  // View mode
  if (block.type === "markdown") {
    return (
      <ModuleMarkdownText
        variant="screen"
        accent={module.color}
        theme={documentTheme}
        headingPrefix={headingPrefix}
        markdown={block.markdown || "_Empty note_"}
        highlights={highlights}
        suggestedHighlights={block.highlightedText}
        onAddHighlight={onAddHighlight}
        onRemoveHighlight={onRemoveHighlight}
      />
    );
  }
  // Callout/example blocks get the same headingPrefix as markdown blocks,
  // so headings inside them are linkable too (per-block prefix, so no id
  // collisions). The outline still lists markdown blocks only — these
  // headings are reachable from in-content anchors, not from the outline.
  if (block.type === "callout") {
    const tone = block.tone ?? "info";
    const cls =
      tone === "warning"
        ? "border-warning/70 bg-warning/5"
        : tone === "definition"
          ? "border-primary/70 bg-primary/5"
          : tone === "tip"
            ? "border-success/70 bg-success/5"
            : "border-foreground/20 bg-foreground/[0.03]";
    return (
      <div className={`rounded-3xl border border-l-4 p-5 shadow-sheet sm:p-6 ${cls}`}>
        {block.title && (
          <p className="eyebrow mb-2 text-foreground/70">
            <MathText text={block.title} />
          </p>
        )}
        <ModuleMarkdownText
          variant="screen"
          accent={module.color}
          theme={documentTheme}
          headingPrefix={headingPrefix}
          markdown={block.markdown || ""}
          highlights={highlights}
          suggestedHighlights={block.highlightedText}
          onAddHighlight={onAddHighlight}
          onRemoveHighlight={onRemoveHighlight}
        />
      </div>
    );
  }
  if (block.type === "example") {
    return (
      <div className="rounded-3xl border border-l-4 border-primary/40 bg-primary/5 p-5 shadow-sheet sm:p-6">
        <p className="eyebrow mb-2 inline-flex items-center gap-1.5 text-foreground/70">
          <Lightbulb className="size-3.5" /> <MathText text={block.title || "Example"} />
        </p>
        <ModuleMarkdownText
          variant="screen"
          accent={module.color}
          theme={documentTheme}
          headingPrefix={headingPrefix}
          markdown={block.markdown || ""}
          highlights={highlights}
          suggestedHighlights={block.highlightedText}
          onAddHighlight={onAddHighlight}
          onRemoveHighlight={onRemoveHighlight}
        />
      </div>
    );
  }
  if (block.type === "divider") {
    return (
      <div aria-hidden className="flex items-center justify-center gap-2 py-2">
        <span className="h-px flex-1 bg-border" />
        <span className="size-1.5 rotate-45 rounded-[0.1em] bg-primary" />
        <span className="h-px flex-1 bg-border" />
      </div>
    );
  }
  if (block.type === "image") {
    return block.url ? (
      <figure className="overflow-hidden rounded-2xl border border-border shadow-sheet">
        <img
          src={block.url}
          alt={block.alt ?? ""}
          referrerPolicy="no-referrer"
          className="w-full"
        />
        {block.caption && (
          <figcaption className="p-3 text-sm text-muted-foreground">
            <MathText text={block.caption} />
          </figcaption>
        )}
      </figure>
    ) : null;
  }
  if (block.type === "checkpoint") {
    const question = q;
    return (
      <div className="panel border-primary/25 bg-primary/5 p-5 shadow-lift sm:p-6">
        <p className="eyebrow mb-3 inline-flex items-center gap-1.5 text-primary">
          <Flag className="size-3.5" /> Checkpoint
        </p>
        <p className="mb-4 text-[15px] font-medium leading-7">
          <MathText text={question?.question ?? "Checkpoint"} />
        </p>
        {question ? (
          <QuestionPractice
            question={question}
            onAnswered={(correct) => onAnswer(question.id, correct)}
          />
        ) : (
          <p className="text-sm text-muted-foreground">This checkpoint has no question yet.</p>
        )}
      </div>
    );
  }
  if (isContentBlockType(block.type)) {
    return <ContentBlockView block={block} />;
  }
  if (block.type === "activity") {
    const deck = decks.find((d) => d.id === block.markdown);
    return (
      <div className="panel border-dashed border-primary/40 bg-primary/5 p-5 shadow-sheet sm:p-6">
        <p className="eyebrow mb-3 inline-flex items-center gap-1.5 text-primary">
          <BookOpenCheck className="size-3.5" /> Activity square
        </p>
        <p className="mb-4 text-[15px] font-medium leading-7">
          <MathText text={block.title || "Imported activity"} />
        </p>
        {deck ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip">{deck.title}</span>
            <span className="chip">{deck.questions.length} cards</span>
            <Button size="sm" asChild>
              <Link to={"/study/$deckId" as never} params={{ deckId: deck.id } as never}>
                Start session
              </Link>
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No deck linked yet. Add one in Edit mode.</p>
        )}
      </div>
    );
  }
  return null;
}
