import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileJson,
  Layers,
  LayoutGrid,
  Loader,
  NotebookText,
  Puzzle,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { TYPE_LABELS } from "@/lib/answers";
import {
  BULK_IMPORT_MAX_FILES,
  BULK_IMPORT_MAX_FILE_BYTES,
  classifyBulkFiles,
  runBulkImport,
  type BulkImportEntry,
  type BulkImportSummary,
} from "@/lib/bulk-import";
import { cheatSheetStats, validateCheatSheetJson } from "@/lib/cheat-sheets";
import { validateCourseJson } from "@/lib/course-schema";
import { detectImportKind, type ImportKind } from "@/lib/import-detect";
import { closeImportPanel, useImportPanel } from "@/lib/import-panel";
import { validateModuleJson } from "@/lib/module-schema";
import { importNotebookBundle } from "@/lib/notes/db";
import { validateDeckJson, validateQuestionsJson } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

const KIND_LABELS: Record<ImportKind, string> = {
  deck: "Deck",
  questions: "Questions",
  course: "Course",
  module: "Module",
  "cheat-sheet": "Cheat Sheet",
  notebook: "Notebook",
  backup: "Full backup",
};

const KIND_OPTIONS = [
  { id: "auto", label: "Auto-detect" },
  { id: "deck", label: "Deck" },
  { id: "questions", label: "Questions" },
  { id: "course", label: "Course" },
  { id: "module", label: "Module" },
  { id: "cheat-sheet", label: "Cheat Sheet" },
  { id: "notebook", label: "Notebook" },
  { id: "backup", label: "Backup" },
] as const;

type KindChoice = (typeof KIND_OPTIONS)[number]["id"];

type Parsed = { ok: true; value: unknown } | { ok: false };

const EMPTY_WARNINGS: string[] = [];
const EMPTY_ERRORS: string[] = [];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function ProblemList({ errors, warnings }: { errors: string[]; warnings: string[] }) {
  if (!errors.length && !warnings.length) return null;
  return (
    <div className="space-y-2">
      {errors.length > 0 && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
            <XCircle className="size-3.5" />
            {errors.length} thing{errors.length === 1 ? "" : "s"} to fix
          </p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-[11px] leading-5 text-destructive/90">
            {errors.slice(0, 12).map((error, index) => (
              <li key={index} className="rounded-md bg-background/40 px-2 py-1 font-mono">
                {error}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning">
            <AlertTriangle className="size-3.5" />
            {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </p>
          <ul className="mt-2 max-h-32 space-y-1 overflow-auto text-[11px] leading-5 text-warning/90">
            {warnings.slice(0, 8).map((warning, index) => (
              <li key={index} className="rounded-md bg-background/40 px-2 py-1">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ImportPanel() {
  const request = useImportPanel();
  const { state, addDeck, addQuestions, addCourse, addModule, addCheatSheet, importState } =
    useKnowly();
  const navigate = useNavigate();

  const [raw, setRaw] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [choice, setChoice] = useState<KindChoice>("auto");
  const [targetDeckId, setTargetDeckId] = useState("");
  const [newDeckTitle, setNewDeckTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmBackup, setConfirmBackup] = useState(false);
  const [bulkEntries, setBulkEntries] = useState<BulkImportEntry[]>([]);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<BulkImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bulkRawRef = useRef<{ name: string; raw: string; sizeBytes?: number }[]>([]);
  const bulkAbortRef = useRef<AbortController | null>(null);
  const dragDepthRef = useRef(0);

  const { open } = request;

  useEffect(() => {
    if (!open) return;
    setRaw("");
    setFileName(null);
    setChoice(request.kind ?? "auto");
    setTargetDeckId(request.deckId ?? "");
    setNewDeckTitle("");
    setDragging(false);
    setBusy(false);
    setBulkEntries([]);
    setBulkRunning(false);
    setBulkSummary(null);
    bulkRawRef.current = [];
    dragDepthRef.current = 0;
  }, [open, request.kind, request.deckId]);

  // A file dropped anywhere the panel doesn't claim must never navigate
  // the browser away to the file (that read as "drag and drop is broken").
  useEffect(() => {
    if (!open) return;
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, [open]);

  const parsed = useMemo<Parsed>(() => {
    if (!raw.trim() || raw.length > 50 * 1024 * 1024) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(raw) };
    } catch {
      return { ok: false };
    }
  }, [raw]);

  const detected = useMemo(() => (parsed.ok ? detectImportKind(parsed.value) : null), [parsed]);
  const kind: ImportKind | null = choice === "auto" ? detected : choice;

  const target = state.decks.find((deck) => deck.id === targetDeckId);

  const deckResult = useMemo(
    () => (kind === "deck" && raw.trim() ? validateDeckJson(raw) : null),
    [kind, raw],
  );
  const questionsResult = useMemo(
    () =>
      kind === "questions" && raw.trim() ? validateQuestionsJson(raw, target?.questions) : null,
    [kind, raw, target],
  );
  const courseResult = useMemo(
    () => (kind === "course" && raw.trim() ? validateCourseJson(raw) : null),
    [kind, raw],
  );
  const moduleResult = useMemo(
    () => (kind === "module" && raw.trim() ? validateModuleJson(raw) : null),
    [kind, raw],
  );
  const cheatSheetResult = useMemo(
    () => (kind === "cheat-sheet" && raw.trim() ? validateCheatSheetJson(raw) : null),
    [kind, raw],
  );

  const backupResult = useMemo(() => {
    if (kind !== "backup" || !parsed.ok) return null;
    const data = parsed.value as Record<string, unknown>;
    if (!Array.isArray(data.decks)) {
      return {
        ok: false,
        errors: ["This isn't a Knowly backup — it has no `decks` list."],
        warnings: EMPTY_WARNINGS,
        decks: 0,
        questions: 0,
        courses: 0,
        modules: 0,
        owner: "",
      };
    }
    const decks = data.decks.filter((deck): deck is { questions?: unknown[] } =>
      Boolean(deck && typeof deck === "object"),
    );
    const settings = data.settings as { displayName?: string } | undefined;
    return {
      ok: true,
      errors: EMPTY_ERRORS,
      warnings: [
        "A backup replaces your whole library — decks, courses, modules, progress and settings.",
      ],
      decks: decks.length,
      questions: decks.reduce(
        (sum, deck) => sum + (Array.isArray(deck.questions) ? deck.questions.length : 0),
        0,
      ),
      courses: Array.isArray(data.courses) ? data.courses.length : 0,
      modules: Array.isArray(data.modules) ? data.modules.length : 0,
      owner: settings?.displayName ?? "",
    };
  }, [kind, parsed]);

  const notebookResult = useMemo(() => {
    if (kind !== "notebook" || !parsed.ok) return null;
    const data = parsed.value as Record<string, unknown>;
    const notebook = data.notebook as { title?: string } | undefined;
    const pages = Array.isArray(data.pages) ? data.pages : [];
    const ok = Boolean(notebook) && Array.isArray(data.pages);
    return {
      ok,
      errors: ok ? EMPTY_ERRORS : ['Notebook files need a "notebook" object and a "pages" list.'],
      warnings: ok
        ? ["The copy is renamed “(imported)” so your original notebook stays untouched."]
        : EMPTY_WARNINGS,
      title: notebook?.title ?? "Notebook",
      pages: pages.length,
    };
  }, [kind, parsed]);

  const parseError = raw.trim() && !parsed.ok ? "That text isn't valid JSON yet." : null;

  const errors =
    parseError != null
      ? [parseError]
      : (deckResult?.errors ??
        questionsResult?.errors ??
        courseResult?.errors ??
        moduleResult?.errors ??
        cheatSheetResult?.errors ??
        backupResult?.errors ??
        notebookResult?.errors ??
        EMPTY_ERRORS);

  const warnings =
    deckResult?.warnings ??
    questionsResult?.warnings ??
    courseResult?.warnings ??
    moduleResult?.warnings ??
    cheatSheetResult?.warnings ??
    backupResult?.warnings ??
    notebookResult?.warnings ??
    EMPTY_WARNINGS;

  const deck = deckResult?.deck;
  const questions = questionsResult?.questions;
  const course = courseResult?.course;
  const module = moduleResult?.module;
  const sheet = cheatSheetResult?.sheet;

  const previewQuestions = deck?.questions ?? questions ?? [];
  const typeCounts = previewQuestions.reduce<Record<string, number>>((acc, question) => {
    acc[question.type] = (acc[question.type] ?? 0) + 1;
    return acc;
  }, {});

  const canImport =
    !busy &&
    !parseError &&
    Boolean(
      (kind === "deck" && deckResult?.ok && deck) ||
      (kind === "questions" && questionsResult?.ok && questions?.length) ||
      (kind === "course" && courseResult?.ok && course) ||
      (kind === "module" && moduleResult?.ok && module) ||
      (kind === "cheat-sheet" && cheatSheetResult?.ok && sheet) ||
      (kind === "backup" && backupResult?.ok) ||
      (kind === "notebook" && notebookResult?.ok),
    );

  const actionLabel =
    kind === "questions"
      ? target
        ? `Add to “${target.title}”`
        : "Create a deck"
      : kind === "backup"
        ? "Replace my library"
        : kind === "notebook"
          ? "Import notebook"
          : kind === "course"
            ? "Import course"
            : kind === "module"
              ? "Import module"
              : kind === "cheat-sheet"
                ? "Import cheat sheet"
                : kind === "deck"
                  ? "Import deck"
                  : "Import";

  const loadFile = async (file: File) => {
    // SEC-17: byte cap before reading/parsing an untrusted file.
    if (file.size > 50 * 1024 * 1024) {
      toast.error("That file is too big to import", {
        description: "Imports are capped at 50 MB.",
      });
      return;
    }
    try {
      const text = await file.text();
      setRaw(text);
      setFileName(file.name);
      setChoice("auto");
    } catch {
      toast.error("That file couldn't be read", {
        description: "It may have been moved or deleted — try choosing it again.",
      });
    }
  };

  const bulkMode = bulkEntries.length > 0;
  const bulkReady = bulkEntries.filter((entry) => entry.status === "ready").length;
  const bulkProcessed = bulkEntries.filter(
    (entry) => entry.status === "imported" || entry.status === "failed",
  ).length;

  const loadFiles = async (files: File[]) => {
    if (!files.length || bulkRunning) return;
    // One file keeps the classic single-import flow with its preview,
    // unless a bulk batch is already on screen.
    if (files.length === 1 && !bulkMode) {
      await loadFile(files[0]);
      return;
    }
    const room = BULK_IMPORT_MAX_FILES - bulkRawRef.current.length;
    const accepted = files.slice(0, Math.max(0, room));
    if (accepted.length < files.length) {
      toast.error(`Bulk import is capped at ${BULK_IMPORT_MAX_FILES} files`, {
        description: `${files.length - accepted.length} file(s) were left out.`,
      });
    }
    if (!accepted.length) return;
    setBusy(true);
    try {
      const read = await Promise.all(
        accepted.map(async (file) => {
          if (file.size > BULK_IMPORT_MAX_FILE_BYTES) {
            return { name: file.name, raw: "", sizeBytes: file.size };
          }
          try {
            return { name: file.name, raw: await file.text(), sizeBytes: file.size };
          } catch {
            return { name: file.name, raw: "", sizeBytes: file.size };
          }
        }),
      );
      bulkRawRef.current = [...bulkRawRef.current, ...read];
      setBulkSummary(null);
      setBulkEntries(classifyBulkFiles(bulkRawRef.current));
      setRaw("");
      setFileName(null);
    } finally {
      setBusy(false);
    }
  };

  const removeBulkEntry = (id: string) => {
    const index = bulkEntries.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    bulkRawRef.current = bulkRawRef.current.filter((_, i) => i !== index);
    setBulkEntries(classifyBulkFiles(bulkRawRef.current));
  };

  const clearBulk = () => {
    bulkRawRef.current = [];
    setBulkEntries([]);
    setBulkSummary(null);
  };

  const doBulkImport = async () => {
    if (!bulkReady || bulkRunning) return;
    const controller = new AbortController();
    bulkAbortRef.current = controller;
    setBulkRunning(true);
    setBulkSummary(null);
    const entries = bulkEntries;
    try {
      const summary = await runBulkImport(
        entries,
        {
          addDeck,
          addCourse,
          addModule,
          addCheatSheet,
          importNotebook: (rawText) => importNotebookBundle(rawText),
        },
        {
          signal: controller.signal,
          onUpdate: () => setBulkEntries([...entries]),
        },
      );
      setBulkSummary(summary);
      if (summary.imported > 0) {
        toast.success(`Imported ${summary.imported} file${summary.imported === 1 ? "" : "s"}`, {
          description:
            [
              summary.failed ? `${summary.failed} failed` : null,
              summary.skipped ? `${summary.skipped} skipped` : null,
              summary.cancelled ? "cancelled partway" : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Everything landed in your library.",
        });
      } else if (!summary.cancelled) {
        toast.error("Nothing could be imported", {
          description: "Check the errors on each file below.",
        });
      }
    } finally {
      setBulkRunning(false);
      bulkAbortRef.current = null;
    }
  };

  const doImport = async () => {
    if (!canImport) return;
    setBusy(true);
    try {
      if (kind === "deck" && deck) {
        addDeck(deck);
        toast.success(`Imported “${deck.title}”`, {
          description: `${deck.questions.length} questions added to your library.`,
        });
        closeImportPanel();
        navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });
        return;
      }

      if (kind === "questions" && questions?.length) {
        if (target) {
          addQuestions(target.id, questions);
          toast.success(`Added ${questions.length} questions`, {
            description: `“${target.title}” now has ${target.questions.length + questions.length} questions.`,
          });
          closeImportPanel();
          navigate({ to: "/decks/$deckId", params: { deckId: target.id } });
          return;
        }
        const bundled = validateDeckJson(
          JSON.stringify({
            title:
              newDeckTitle.trim() || questionsResult?.deckTitle?.trim() || "Imported questions",
            subject: "General",
            questions,
          }),
        );
        if (!bundled.ok || !bundled.deck) {
          toast.error("Those questions couldn't be turned into a deck", {
            description: bundled.errors[0],
          });
          return;
        }
        addDeck(bundled.deck);
        toast.success(`Created “${bundled.deck.title}”`, {
          description: `${bundled.deck.questions.length} questions added to your library.`,
        });
        closeImportPanel();
        navigate({ to: "/decks/$deckId", params: { deckId: bundled.deck.id } });
        return;
      }

      if (kind === "course" && course) {
        addCourse(course);
        const lessons = course.modules.reduce((sum, item) => sum + item.lessons.length, 0);
        toast.success(`Imported ${course.title}`, {
          description: `${course.modules.length} modules · ${lessons} lessons`,
        });
        closeImportPanel();
        navigate({ to: "/courses/$courseId", params: { courseId: course.id } });
        return;
      }

      if (kind === "module" && module) {
        addModule(module);
        toast.success(`Imported ${module.title}`, {
          description: `${module.blocks.length} blocks · ${module.questions.length} checkpoints`,
        });
        closeImportPanel();
        navigate({ to: "/modules/$moduleId", params: { moduleId: module.id } });
        return;
      }

      if (kind === "cheat-sheet" && sheet) {
        addCheatSheet(sheet);
        const stats = cheatSheetStats(sheet);
        toast.success(`Imported “${sheet.title}”`, {
          description: `${stats.sections} sections · ${stats.filledPoints} key points — ready to print.`,
        });
        closeImportPanel();
        navigate({ to: "/cheat-sheets/$cheatSheetId", params: { cheatSheetId: sheet.id } });
        return;
      }

      if (kind === "backup") {
        const ok = importState(raw);
        if (!ok) {
          toast.error("That backup couldn't be read");
          return;
        }
        toast.success("Library restored", {
          description: "Your decks, courses and progress are back.",
        });
        closeImportPanel();
        navigate({ to: "/dashboard" });
        return;
      }

      if (kind === "notebook") {
        const notebook = await importNotebookBundle(raw);
        if (!notebook) {
          toast.error("That notebook couldn't be read");
          return;
        }
        toast.success(`Imported ${notebook.title}`);
        closeImportPanel();
        navigate({ to: "/notes/$notebookId", params: { notebookId: notebook.id } });
      }
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setRaw("");
    setFileName(null);
    setChoice("auto");
    setNewDeckTitle("");
    clearBulk();
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          // Don't let an in-flight import be dismissed mid-write.
          if (busy || bulkRunning) return;
          closeImportPanel();
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onDragEnter={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            dragDepthRef.current += 1;
            setDragging(true);
          }}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDragging(true);
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepthRef.current = 0;
            setDragging(false);
            const files = Array.from(event.dataTransfer.files ?? []);
            if (files.length) void loadFiles(files);
          }}
          className="fixed inset-y-3 left-3 right-3 z-50 flex flex-col overflow-hidden rounded-[28px] border border-border bg-surface shadow-overlay outline-none sm:left-auto sm:w-full sm:max-w-[560px] data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:slide-in-from-right [--tw-ease:var(--ease-out-paper)] data-[state=open]:[--tw-animation-duration:var(--motion-emphasized)] data-[state=closed]:[--tw-animation-duration:var(--motion-exit)]"
        >
          <div className="flex shrink-0 items-start gap-4 border-b border-border px-6 py-6">
            <span className="icon-tile size-12 rounded-2xl bg-primary/10 text-primary">
              <Download className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="eyebrow mb-1.5">Import</p>
              <DialogPrimitive.Title className="font-display text-xl font-semibold leading-tight tracking-[-0.01em]">
                Bring it into Knowly
              </DialogPrimitive.Title>
              <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                One panel for every Knowly file — decks, question packs, courses, modules, cheat
                sheets, notebooks and full backups. We work out the format for you.
              </p>
            </div>
            <DialogPrimitive.Close
              aria-label="Close the importer"
              className="press grid size-11 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-6">
            <div
              className={cn(
                "flex flex-col items-center gap-2.5 rounded-3xl border-[1.5px] border-dashed border-border bg-surface-2/60 p-8 text-center transition-paper",
                dragging && "border-primary bg-primary/5 shadow-sheet",
              )}
            >
              <span className="icon-tile size-14 rounded-2xl bg-primary/10 text-primary">
                <UploadCloud className="size-7" />
              </span>
              <p className="font-display text-base font-semibold">
                {dragging
                  ? "Drop to add them"
                  : bulkMode
                    ? `${bulkEntries.length} file${bulkEntries.length === 1 ? "" : "s"} in this batch`
                    : (fileName ?? "Drop .json files here")}
              </p>
              <p className="max-w-xs text-[11px] leading-5 text-muted-foreground">
                Deck, questions, course, module, cheat sheet, notebook or full backup — drop one
                file, or a whole batch at once. Each file is checked on its own.
              </p>
              <div className="mt-1 flex gap-2">
                <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                  <FileJson className="size-4" /> Choose files
                </Button>
                {(raw || fileName || bulkMode) && !bulkRunning && (
                  <Button variant="ghost" size="sm" onClick={reset}>
                    Clear
                  </Button>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length) void loadFiles(files);
                }}
              />
            </div>

            {bulkMode && (
              <div className="space-y-3">
                {(bulkRunning || bulkSummary) && (
                  <div className="space-y-1.5">
                    <Progress
                      aria-label="Bulk import progress"
                      value={bulkProcessed}
                      max={Math.max(1, bulkEntries.length)}
                    />
                    <p className="text-[11px] text-muted-foreground" role="status">
                      {bulkRunning
                        ? `Importing… ${bulkProcessed} of ${bulkEntries.length} files done`
                        : bulkSummary
                          ? `${bulkSummary.imported} imported · ${bulkSummary.failed} failed · ${bulkSummary.skipped} skipped${bulkSummary.cancelled ? " · cancelled" : ""}`
                          : ""}
                    </p>
                  </div>
                )}
                <ul className="space-y-2">
                  {bulkEntries.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-2xl border border-border bg-surface-2/60 px-4 py-3"
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 shrink-0">
                          {entry.status === "imported" ? (
                            <CheckCircle2 className="size-4 text-success" />
                          ) : entry.status === "importing" ? (
                            <Loader className="size-4 animate-spin text-primary" />
                          ) : entry.status === "failed" || entry.status === "invalid" ? (
                            <XCircle className="size-4 text-destructive" />
                          ) : entry.status === "skipped" ? (
                            <AlertTriangle className="size-4 text-warning" />
                          ) : (
                            <FileJson className="size-4 text-muted-foreground" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold">{entry.title}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {entry.fileName}
                            {entry.kind ? ` · ${KIND_LABELS[entry.kind]}` : ""}
                            {entry.detail ? ` · ${entry.detail}` : ""}
                          </p>
                          {entry.errors.slice(0, 3).map((error, index) => (
                            <p key={index} className="mt-1 text-[11px] leading-5 text-destructive">
                              {error}
                            </p>
                          ))}
                          {entry.warnings.slice(0, 2).map((warning, index) => (
                            <p key={index} className="mt-1 text-[11px] leading-5 text-warning">
                              {warning}
                            </p>
                          ))}
                        </div>
                        {!bulkRunning && entry.status !== "imported" && (
                          <button
                            type="button"
                            aria-label={`Remove ${entry.fileName} from this batch`}
                            onClick={() => removeBulkEntry(entry.id)}
                            className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface hover:text-foreground"
                          >
                            <X className="size-4" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  Drop or choose more files to add them to this batch. Bad files are skipped — the
                  rest still import.
                </p>
              </div>
            )}

            {!bulkMode && (
              <>
            <div className="flex flex-wrap items-center gap-1.5">
              {KIND_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setChoice(option.id)}
                  className={cn(
                    "press min-h-11 rounded-full border px-4 py-1 text-[13px] font-semibold transition-paper",
                    choice === option.id
                      ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                      : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {raw.trim() && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                {kind ? (
                  <>
                    <CheckCircle2 className="size-3.5 text-success" />
                    Detected:{" "}
                    <span className="font-semibold text-foreground">{KIND_LABELS[kind]}</span>
                    {choice === "auto" && detected ? " (auto)" : ""}
                  </>
                ) : (
                  <>
                    <AlertTriangle className="size-3.5 text-warning" />
                    We couldn't tell what this file is — pick a format above.
                  </>
                )}
              </p>
            )}

            <Field label="Or paste it">
              <Textarea
                value={raw}
                onChange={(event) => setRaw(event.target.value)}
                placeholder='{ "title": "…", "questions": [ … ] }  ·  { "modules": [ … ] }  ·  { "blocks": [ … ] }  ·  { "sections": [ … ] }'
                className="min-h-40 font-mono text-xs leading-6"
                spellCheck={false}
              />
            </Field>

            {kind === "questions" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Add to deck">
                  <select
                    value={targetDeckId}
                    onChange={(event) => setTargetDeckId(event.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-sm"
                  >
                    <option value="">Create a new deck</option>
                    {state.decks.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} ({item.questions.length})
                      </option>
                    ))}
                  </select>
                </Field>
                {!targetDeckId && (
                  <Field label="New deck name">
                    <input
                      value={newDeckTitle}
                      onChange={(event) => setNewDeckTitle(event.target.value)}
                      placeholder={questionsResult?.deckTitle ?? "Imported questions"}
                      className="min-h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-sm"
                    />
                  </Field>
                )}
              </div>
            )}

            {(deck ||
              questions ||
              course ||
              module ||
              sheet ||
              backupResult?.ok ||
              notebookResult?.ok) && (
              <div className="panel-quiet p-6">
                {deck && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <Layers className="size-4 text-primary" /> {deck.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {deck.subject} · {deck.questions.length} questions
                    </p>
                    {deck.description && (
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">
                        {deck.description}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {Object.entries(typeCounts).map(([type, count]) => (
                        <Badge key={type} variant="secondary">
                          {TYPE_LABELS[type] ?? type}: {count}
                        </Badge>
                      ))}
                      {deck.tags.map((tag) => (
                        <Badge key={tag} variant="outline">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  </>
                )}

                {!deck && questions && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <Layers className="size-4 text-primary" />
                      {questionsResult?.deckTitle ||
                        `${questions.length} question${questions.length === 1 ? "" : "s"}`}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {target
                        ? `Appending to “${target.title}”`
                        : `Creates a new deck${newDeckTitle.trim() ? ` named “${newDeckTitle.trim()}”` : ""}`}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {Object.entries(typeCounts).map(([type, count]) => (
                        <Badge key={type} variant="secondary">
                          {TYPE_LABELS[type] ?? type}: {count}
                        </Badge>
                      ))}
                    </div>
                  </>
                )}

                {course && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <BookOpenCheck className="size-4 text-primary" /> {course.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {course.subject}
                      {course.level ? ` · ${course.level}` : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{course.modules.length} modules</Badge>
                      <Badge variant="secondary">
                            {course.modules.reduce((sum, item) => sum + item.lessons.length, 0)}{" "}
                            lessons
                      </Badge>
                      <Badge variant="secondary">
                        {course.modules.reduce(
                          (sum, item) =>
                            sum +
                            item.lessons.reduce(
                              (count, lesson) => count + lesson.questions.length,
                              0,
                            ),
                          0,
                        )}{" "}
                        questions
                      </Badge>
                      {course.finalExam && <Badge variant="secondary">Final exam</Badge>}
                    </div>
                  </>
                )}

                {module && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <Puzzle className="size-4 text-primary" /> {module.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {module.subject} · about {module.estimatedMinutes ?? 15} min
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{module.blocks.length} blocks</Badge>
                      <Badge variant="secondary">{module.questions.length} checkpoints</Badge>
                      {module.objectives.length > 0 && (
                        <Badge variant="secondary">{module.objectives.length} goals</Badge>
                      )}
                    </div>
                  </>
                )}

                {sheet && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <LayoutGrid className="size-4 text-primary" /> {sheet.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {sheet.subject || "Cheat sheet"} · one-page revision card
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                          <Badge variant="secondary">
                            {cheatSheetStats(sheet).sections} sections
                          </Badge>
                      <Badge variant="secondary">
                        {cheatSheetStats(sheet).filledPoints} key points
                      </Badge>
                    </div>
                  </>
                )}

                {backupResult?.ok && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <Download className="size-4 text-primary" />
                      {backupResult.owner ? `${backupResult.owner}'s library` : "Knowly backup"}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Replaces everything currently on this device.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{backupResult.decks} decks</Badge>
                      <Badge variant="secondary">{backupResult.questions} cards</Badge>
                      <Badge variant="secondary">{backupResult.courses} courses</Badge>
                      <Badge variant="secondary">{backupResult.modules} modules</Badge>
                    </div>
                  </>
                )}

                {notebookResult?.ok && (
                  <>
                    <p className="flex items-center gap-2 font-display text-sm font-semibold">
                      <NotebookText className="size-4 text-primary" /> {notebookResult.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                          {notebookResult.pages} page{notebookResult.pages === 1 ? "" : "s"} of
                          notes
                    </p>
                  </>
                )}
              </div>
            )}

            <ProblemList errors={errors} warnings={warnings} />
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-border bg-surface px-5 py-3">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p className="mr-auto text-[11px] text-muted-foreground">
                {bulkMode
                  ? bulkRunning
                    ? "Files already imported stay imported if you cancel."
                    : bulkSummary
                      ? "Done — anything that failed is listed above."
                      : `${bulkReady} of ${bulkEntries.length} files ready. Nothing is added until you press import.`
                  : raw.trim() && !canImport
                  ? "Fix the issues above before importing."
                  : "Nothing is added until you press import."}
              </p>
              {bulkRunning ? (
                <Button variant="ghost" onClick={() => bulkAbortRef.current?.abort()}>
                  Cancel import
                </Button>
              ) : (
              <Button variant="ghost" onClick={closeImportPanel} disabled={busy}>
                  {bulkSummary ? "Done" : "Cancel"}
                </Button>
              )}
              {bulkMode ? (
                <Button onClick={() => void doBulkImport()} disabled={!bulkReady || bulkRunning}>
                  <Download className="size-4" />
                  {bulkRunning
                    ? "Importing…"
                    : `Import ${bulkReady} file${bulkReady === 1 ? "" : "s"}`}
              </Button>
              ) : (
              <Button
                onClick={() => {
                  // A backup replaces the whole library, so it gets a
                  // confirmation step instead of importing on one click.
                  if (kind === "backup") setConfirmBackup(true);
                  else void doImport();
                }}
                disabled={!canImport}
              >
                <Download className="size-4" /> {busy ? "Importing…" : actionLabel}
              </Button>
              )}
            </div>
          </div>
          <ConfirmDialog
            open={confirmBackup}
            onOpenChange={setConfirmBackup}
            title="Replace your whole library?"
            description="This backup replaces your decks, courses, modules, progress and settings on this device. Export a backup first if you want to keep what you have now."
            confirmLabel="Replace my library"
            destructive
            onConfirm={() => {
              setConfirmBackup(false);
              void doImport();
            }}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
