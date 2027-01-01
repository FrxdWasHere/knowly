import {
  PrintStudioHeader,
  PrintStudioNavigation,
  PrintStudioWorkspace,
  PrintStudioPreview,
  PrintStudioPreviewFrame,
  PrintStudioSettings,
} from "@/components/print/print-studio-layout";
import { PrintSelectionList } from "@/components/print/print-selection-list";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { copyText } from "@/lib/clipboard";
import {
  BookOpen,
  CheckCircle2,
  FileJson,
  FileText,
  FolderPlus,
  GraduationCap,
  Layers,
  LayoutGrid,
  Library,
  Printer,
  Search,
  Store,
  type LucideIcon,
  XCircle,
} from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDownToLine } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { ExamPaper } from "@/components/print/exam-paper";
import { CustomPaperControl } from "@/components/print/custom-paper-control";
import { MarginControl } from "@/components/print/print-margin-control";
import { MultiPaperConfig } from "@/components/print/multi-paper-config";
import { PrintMarketplace } from "@/components/print/print-marketplace";
import { PrintStyleMenu } from "@/components/print/print-style-menu";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
// One studio renders at a time; lazy-load each so the print route does
// not ship all four papers + markdown/KaTeX up front.
const CoursePrintStudio = lazy(() =>
  import("@/components/print/course-print-studio").then((m) => ({ default: m.CoursePrintStudio })),
);
const ModulePrintStudio = lazy(() =>
  import("@/components/print/module-print-studio").then((m) => ({ default: m.ModulePrintStudio })),
);
const DeckFlashcardsStudio = lazy(() =>
  import("@/components/print/deck-flashcards-studio").then((m) => ({
    default: m.DeckFlashcardsStudio,
  })),
);
const CheatSheetPrintStudio = lazy(() =>
  import("@/components/print/cheat-sheet-studio").then((m) => ({
    default: m.CheatSheetPrintStudio,
  })),
);
const ProperExamPrintStudio = lazy(() =>
  import("@/components/print/proper-exam-studio").then((m) => ({
    default: m.ProperExamPrintStudio,
  })),
);
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createId } from "@/lib/id";
import { decksForCourse } from "@/lib/courses";
import { cheatSheetStats, type CheatSheet } from "@/lib/cheat-sheets";
import { examStats, type Exam } from "@/lib/exams";
import {
  ALL_DIFFICULTIES,
  ALL_TYPES,
  applyQuestionEdit,
  defaultExamOptions,
  selectQuestions,
  EXAM_THEMES,
  EXAM_PALETTES,
  THEME_PALETTES,
  type ExamOptions,
  type ExamPaletteId,
  type QuestionEdit,
} from "@/lib/exam-print";
import { TYPE_LABELS } from "@/lib/answers";
import {
  CUSTOM_PAPER_DEFAULT,
  examFontPx,
  fontPxToPt,
  loadExamPrintPrefs,
  PAPER_SIZE_OPTIONS,
  PRINT_MARGIN_HALF_INCH_MM,
  resolvePrintMargins,
  saveExamPrintPrefs,
} from "@/lib/print-options";
import { FontSizeDropdown } from "@/components/print/font-size-dropdown";
import type { GeneratedBulkPaper } from "@/lib/exam-bulk";
import { validateDeckJson, validateQuestionsJson } from "@/lib/schema";
import { buildPrintExamShareSnapshot } from "@/lib/share-content";
import type { Difficulty, Question, QuestionType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/print")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    paper?: string;
    deckId?: string;
    type?: PrintType;
    id?: string;
  } => ({
    ...(typeof search["paper"] === "string" ? { paper: search["paper"] as string } : {}),
    ...(typeof search["deckId"] === "string" ? { deckId: search["deckId"] } : {}),
    // Unknown types fall back to the exam builder (the default tab).
    ...(typeof search["type"] === "string" &&
    (PRINT_TYPES as readonly string[]).includes(search["type"])
      ? { type: search["type"] as PrintType }
      : {}),
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Printable Exam Builder — Knowly" },
      {
        name: "description",
        content:
          "Turn any Knowly deck or pasted JSON into a clean printable exam paper with an optional answer key, then print or save it as a PDF.",
      },
      { property: "og:title", content: "Printable Exam Builder — Knowly" },
      {
        property: "og:description",
        content: "Build a printable exam paper from any deck or JSON, with an optional answer key.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <PrintHubPage />
    </AppPage>
  ),
});

export const PRINT_TYPES = [
  "exam",
  "proper-exam",
  "module",
  "course",
  "cheat-sheet",
  "flashcard",
] as const;
export type PrintType = (typeof PRINT_TYPES)[number];

const PRINT_TABS: { id: PrintType; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "exam", label: "Deck Print", icon: Layers, hint: "A deck as a paper exam + answer key" },
  {
    id: "proper-exam",
    label: "Exam Print",
    icon: FileText,
    hint: "Proper exams as printable papers + answer key",
  },
  { id: "module", label: "Module Print", icon: BookOpen, hint: "One module as a study sheet" },
  {
    id: "course",
    label: "Course Print",
    icon: GraduationCap,
    hint: "A whole course as a book set",
  },
  {
    id: "cheat-sheet",
    label: "Cheat Sheet Print",
    icon: LayoutGrid,
    hint: "Dense one-page revision cards",
  },
  {
    id: "flashcard",
    label: "Flashcard Print",
    icon: Layers,
    hint: "Front and back cards, down to A7",
  },
];

/**
 * The print hub: a type tab strip over the five print studios. The exam
 * builder is the default tab, so /print with no query renders exactly what
 * it rendered before the hub existed. The other four tabs preselect their
 * first item (like the exam builder preselects its first deck) and render
 * that item's studio at once, with the live preview on the right — the
 * same skeleton the exam builder already used. The item picker lives in
 * the studio's sidebar as its first panel (search + one item per row),
 * like the exam tab's deck picker; picking an item writes ?type=&id= to
 * the URL and renders that item's studio.
 */
function PrintHubPage() {
  const search = Route.useSearch();
  const activeType: PrintType = search.type ?? "exam";

  return (
    <div className="max-w-6xl">
      <PrintStudioNavigation>
        {PRINT_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeType;
          return (
            <Button
              key={tab.id}
              asChild
              variant={active ? "default" : "ghost"}
              className={
                active
                  ? "min-h-10 w-full justify-center"
                  : "min-h-10 w-full justify-center text-muted-foreground"
              }
              aria-current={active ? "page" : undefined}
              title={tab.hint}
            >
              <Link to="/print" search={tab.id === "exam" ? {} : { type: tab.id }}>
                <Icon /> {tab.label}
              </Link>
            </Button>
          );
        })}
      </PrintStudioNavigation>
      {activeType === "exam" ? <PrintExamPage /> : <PrintHubContent type={activeType} />}
    </div>
  );
}

type HubRow = {
  id: string;
  title: string;
  meta: string;
  color?: string;
  disabled?: boolean;
  disabledNote?: string;
};

/**
 * The exam builder preselects the first deck, so every other print menu
 * does the same: landing on a tab with no ?id= opens its first item
 * straight away instead of an empty picker. An explicit ?id= always
 * wins. Empty decks are disabled rows, so they are never preselected.
 */
export function resolvePreselectedRowId(
  rows: readonly { id: string; disabled?: boolean }[],
  pickedId: string | undefined,
): string | undefined {
  if (pickedId) return pickedId;
  return rows.find((row) => !row.disabled)?.id;
}

/**
 * The URL a sidebar picker row navigates to: the same tab, with that
 * item's studio open. The picker calls onSelect with the row id; the hub
 * turns it into this search object and navigates, so picking a row swaps
 * the studio without leaving the page.
 */
export function printHubItemSearch(
  type: Exclude<PrintType, "exam">,
  id: string,
): { type: Exclude<PrintType, "exam">; id: string } {
  return { type, id };
}

/**
 * The item picker shared by the four non-exam print tabs, rendered as
 * its own panel. In the hub it is the first item of the studio's left
 * rail, like the exam tab's deck picker is the first item of its rail;
 * when nothing is picked yet it is the left column of the empty state
 * instead. The current item is highlighted; clicking another row swaps
 * the studio via onSelect. Disabled rows (empty decks) cannot be picked.
 */
export function PrintHubPickerSection({
  rows,
  pickedId,
  query,
  onQueryChange,
  onSelect,
  singular,
  hint,
  emptyText,
  searchPlaceholder,
}: {
  rows: HubRow[];
  pickedId: string | undefined;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
  /** "module" / "course" / "cheat sheet" / "deck" — the thing being picked. */
  singular: string;
  hint: string;
  emptyText: string;
  searchPlaceholder: string;
}) {
  const needle = query.trim().toLowerCase();
  const visibleRows = needle
    ? rows.filter(
        (row) =>
          row.title.toLowerCase().includes(needle) || row.meta.toLowerCase().includes(needle),
      )
    : rows;

  return (
    <section className="panel print-hide p-6" aria-label={`Pick a ${singular} to print`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">Source</p>
        <span className="chip font-mono tabular-nums">
          {visibleRows.length} of {rows.length}
        </span>
      </div>
      <h2 className="mt-2 font-display text-lg font-semibold tracking-[-0.01em]">
        Pick a {singular} to print
      </h2>
      <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">{hint}</p>
      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="pl-9"
          aria-label="Search"
        />
      </div>
      <div className="mt-4">
        <PrintSelectionList label={`Printable ${singular} sources`}>
          {rows.length === 0 && (
            <p className="empty-state text-sm leading-6 text-muted-foreground">
              <Printer className="size-6 text-primary" aria-hidden />
              <span className="max-w-md">{emptyText}</span>
            </p>
          )}
          {rows.length > 0 && visibleRows.length === 0 && (
            <p className="empty-state text-sm leading-6 text-muted-foreground">
              <Search className="size-6 text-primary" aria-hidden />
              <span className="max-w-md">
                Nothing matches “{query.trim()}” — try a different search.
              </span>
            </p>
          )}
          {visibleRows.map((row) => {
            const active = row.id === pickedId;
            return (
              <button
                key={row.id}
                type="button"
                disabled={row.disabled}
                aria-current={active ? true : undefined}
                onClick={() => onSelect(row.id)}
                className={cn(
                  "press relative flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-paper",
                  row.disabled
                    ? "cursor-not-allowed border-border opacity-60"
                    : active
                      ? "border-primary bg-primary/10 shadow-sheet"
                      : "border-border bg-surface hover:border-primary/40 hover:shadow-sheet",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {active && (
                    <span aria-hidden className="h-8 w-1 shrink-0 rounded-full bg-primary" />
                  )}
                  {row.color && (
                    <span
                      aria-hidden
                      className="size-3 shrink-0 rounded-full border border-border"
                      style={{ backgroundColor: row.color }}
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{row.title}</span>
                    <span className="block truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                      {row.meta}
                    </span>
                  </span>
                </span>
                {row.disabled && row.disabledNote && (
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {row.disabledNote}
                  </span>
                )}
              </button>
            );
          })}
        </PrintSelectionList>
      </div>
    </section>
  );
}

function PrintHubContent({ type }: { type: Exclude<PrintType, "exam"> }) {
  const { state } = useKnowly();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  useEffect(() => {
    setQuery("");
  }, [type]);

  const pickedId = search.id;
  const tab = PRINT_TABS.find((t) => t.id === type)!;

  const rows: HubRow[] = useMemo(() => {
    if (type === "module") {
      return state.modules.map((module) => ({
        id: module.id,
        title: module.title,
        meta: `${module.subject} · ${module.blocks.length} block${module.blocks.length === 1 ? "" : "s"} · ${module.questions.length} question${module.questions.length === 1 ? "" : "s"}`,
        color: module.color,
      }));
    }
    if (type === "course") {
      return state.courses.map((course) => ({
        id: course.id,
        title: course.title,
        meta: `${course.modules.length} module${course.modules.length === 1 ? "" : "s"} · ${decksForCourse(course, state.decks).length} linked deck${decksForCourse(course, state.decks).length === 1 ? "" : "s"}`,
        color: course.color,
      }));
    }
    if (type === "proper-exam") {
      return state.exams.map((exam) => {
        const stats = examStats(exam);
        return {
          id: exam.id,
          title: exam.title,
          meta: `${exam.subject} · ${stats.sections} section${stats.sections === 1 ? "" : "s"} · ${stats.questions} question${stats.questions === 1 ? "" : "s"} · ${stats.points} marks`,
          color: exam.color,
          disabled: stats.questions === 0,
          disabledNote: "No questions yet",
        };
      });
    }
    if (type === "cheat-sheet") {
      return state.cheatSheets.map((sheet) => {
        const stats = cheatSheetStats(sheet);
        return {
          id: sheet.id,
          title: sheet.title,
          meta: `${sheet.subject} · ${stats.sections} section${stats.sections === 1 ? "" : "s"} · ${stats.points} key point${stats.points === 1 ? "" : "s"} · Updated ${new Date(sheet.updatedAt).toLocaleDateString()}`,
          color: sheet.color,
        };
      });
    }
    return state.decks.map((deck) => ({
      id: deck.id,
      title: deck.title,
      meta: `${deck.subject} · ${deck.questions.length} question${deck.questions.length === 1 ? "" : "s"}`,
      color: deck.color,
      disabled: deck.questions.length === 0,
      disabledNote: "No questions yet",
    }));
  }, [type, state.modules, state.courses, state.cheatSheets, state.decks, state.exams]);

  // First content preselected, like the exam tab's first deck: no ?id=
  // opens the first item's studio at once.
  const effectivePickedId = resolvePreselectedRowId(rows, pickedId);

  const pickedRow = effectivePickedId
    ? rows.find((row) => row.id === effectivePickedId)
    : undefined;
  const pickedModule =
    type === "module" ? state.modules.find((m) => m.id === effectivePickedId) : undefined;
  const pickedCourse =
    type === "course" ? state.courses.find((c) => c.id === effectivePickedId) : undefined;
  const pickedDeck =
    type === "flashcard" ? state.decks.find((d) => d.id === effectivePickedId) : undefined;
  const pickedSheet: CheatSheet | undefined =
    type === "cheat-sheet" ? state.cheatSheets.find((s) => s.id === effectivePickedId) : undefined;
  const pickedExam: Exam | undefined =
    type === "proper-exam" ? state.exams.find((e) => e.id === effectivePickedId) : undefined;

  const singular =
    type === "module"
      ? "module"
      : type === "course"
        ? "course"
        : type === "cheat-sheet"
          ? "cheat sheet"
          : type === "proper-exam"
            ? "exam"
            : "deck";
  const searchPlaceholder = `Search ${type === "flashcard" ? "decks" : type === "cheat-sheet" ? "cheat sheets" : `${type}s`}…`;

  const emptyText =
    type === "module"
      ? "No modules yet — forge one or import one first."
      : type === "course"
        ? "No courses yet."
        : type === "cheat-sheet"
          ? "No cheat sheets yet — make one from the Cheat Sheets page."
          : type === "proper-exam"
            ? "No exams yet — make one in Prompt Forge or from a deck, course or module."
            : "No decks yet — make one or bring one in first, or paste questions on the Deck Print tab.";

  const select = (id: string) => {
    void navigate({ to: "/print", search: printHubItemSearch(type, id) });
  };

  // One picker, two homes: the first item of the studio's left rail once
  // an item is picked (like the exam tab's deck picker), and the left
  // column of the empty state while nothing is picked yet.
  const picker = (hint: string) => (
    <PrintHubPickerSection
      rows={rows}
      pickedId={effectivePickedId}
      query={query}
      onQueryChange={setQuery}
      onSelect={select}
      singular={singular}
      hint={hint}
      emptyText={emptyText}
      searchPlaceholder={searchPlaceholder}
    />
  );

  return (
    <div>
      {!pickedRow ? (
        <>
          <PrintStudioHeader title={tab.label} description={tab.hint} />
          <PrintStudioWorkspace>
            {picker(
              `${tab.hint} — search, pick one, and the options appear below with a live preview.`,
            )}
            {/* Empty preview pane: same sticky wrapper and paper frame as the
              exam studio, until an item is picked. */}
            <div className="space-y-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
              <PrintStudioPreview detail={"Select a source to preview"}>
                <PrintStudioPreviewFrame>
                  <div className="empty-state bg-surface/70">
                    <Printer className="size-7 text-primary" aria-hidden />
                    <p className="max-w-md text-sm leading-6 text-muted-foreground">
                      Pick a {tab.label.toLowerCase().replace(" print", "")} to see its paper
                      preview here — controls dock on the left, the sheet sits on this desk.
                    </p>
                    <div aria-hidden className="w-full max-w-xs space-y-2">
                      <div className="skeleton h-4 w-2/5" />
                      <div className="skeleton h-3 w-4/5" />
                      <div className="skeleton h-3 w-3/5" />
                    </div>
                  </div>
                </PrintStudioPreviewFrame>
              </PrintStudioPreview>
            </div>
          </PrintStudioWorkspace>
        </>
      ) : (
        <>
          <Suspense
            fallback={
              <p role="status" className="panel p-5 text-sm text-muted-foreground">
                Loading studio…
              </p>
            }
          >
            {type === "module" && pickedModule && (
              <ModulePrintStudio module={pickedModule} sidebarTop={picker(tab.hint)} />
            )}
            {type === "course" && pickedCourse && (
              <CoursePrintStudio course={pickedCourse} sidebarTop={picker(tab.hint)} />
            )}
            {type === "flashcard" && pickedDeck && (
              <DeckFlashcardsStudio deck={pickedDeck} sidebarTop={picker(tab.hint)} />
            )}
            {type === "cheat-sheet" && pickedSheet && (
              <CheatSheetPrintStudio sheet={pickedSheet} sidebarTop={picker(tab.hint)} />
            )}
            {type === "proper-exam" && pickedExam && (
              <ProperExamPrintStudio
                key={pickedExam.id}
                exam={pickedExam}
                sidebarTop={picker(tab.hint)}
              />
            )}
          </Suspense>
        </>
      )}
    </div>
  );
}

function Chip({
  active,
  onClick,
  disabled,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "press min-h-11 rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-paper",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-sheet"
          : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
        disabled && "cursor-not-allowed opacity-50 hover:border-border",
      )}
    >
      {children}
    </button>
  );
}

function PrintExamPage() {
  const { state, addPaper } = useKnowly();
  const search = Route.useSearch();
  const decks = state.decks;
  const fromPaper = search.paper ? state.papers.find((p) => p.id === search.paper) : undefined;

  const [source, setSource] = useState<"decks" | "json">(fromPaper ? "json" : "decks");
  const [deckSearch, setDeckSearch] = useState("");
  const [deckIds, setDeckIds] = useState<string[]>(() =>
    search.deckId ? [search.deckId] : decks[0] ? [decks[0].id] : [],
  );
  const [raw, setRaw] = useState("");
  const [jsonQuestions, setJsonQuestions] = useState<Question[] | null>(
    fromPaper ? fromPaper.questions : null,
  );
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);

  const [types, setTypes] = useState<QuestionType[]>(ALL_TYPES);
  const [difficulties, setDifficulties] = useState<Difficulty[]>(ALL_DIFFICULTIES);
  const [count, setCount] = useState(fromPaper ? fromPaper.questions.length : 20);
  // Answers shuffled everywhere, print included: question order shuffles by
  // default, and ExamPaper always seeded-shuffles each question's options /
  // matching lists (shuffleQuestionDisplay) with the key by answer text.
  const [shuffle, setShuffle] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [options, setOptions] = useState<ExamOptions>(() => ({
    ...defaultExamOptions(),
    ...loadExamPrintPrefs(),
    studentName: state.settings.displayName,
    studentClass: [state.settings.gradeLevel, state.settings.school].filter(Boolean).join(" · "),
    ...(fromPaper ? fromPaper.options : {}),
  }));

  const set = (patch: Partial<ExamOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const patchBase = usePrintBaseSync(
    options,
    setOptions,
    { includeAnswerKey: true, columns: true },
    !fromPaper,
  );

  // The builder keeps nothing in localStorage except these paper choices:
  // a reload restores the paper size, margins and point size, while titles
  // and subjects still start fresh.
  useEffect(() => {
    saveExamPrintPrefs({
      paper: options.paper,
      orientation: options.orientation,
      margins: options.margins,
      customPaper: options.customPaper,
      fontSizePt: options.fontSizePt,
    });
  }, [
    options.paper,
    options.orientation,
    options.margins,
    options.customPaper,
    options.fontSizePt,
  ]);

  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [bulkPapers, setBulkPapers] = useState<GeneratedBulkPaper[] | null>(null);
  const [previewBulk, setPreviewBulk] = useState(0);
  const [draftShareId] = useState(() => createId());
  const [exportState, setExportState] = useState<
    { kind: "idle" } | { kind: "working"; message: string } | { kind: "error"; log: string }
  >({ kind: "idle" });
  const docxWorking = exportState.kind === "working";
  // The in-flight export's AbortController: the Cancel button aborts it,
  // and the exporter stops at the next chunk boundary.
  const exportAbortRef = useRef<AbortController | null>(null);
  const cancelExport = () => exportAbortRef.current?.abort();

  const pool = useMemo<Question[]>(() => {
    if (source === "json") return jsonQuestions ?? [];
    return decks.filter((d) => deckIds.includes(d.id)).flatMap((d) => d.questions);
  }, [source, jsonQuestions, decks, deckIds]);

  const questions = useMemo<Question[]>(
    () =>
      fromPaper
        ? fromPaper.questions
        : selectQuestions(pool, { types, difficulties, count, shuffle }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fromPaper, pool, types, difficulties, count, shuffle, nonce],
  );

  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, QuestionEdit>>({});
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const editQuestion = (id: string, edit: QuestionEdit) =>
    setEdits((all) => {
      const prev = all[id] ?? {};
      return {
        ...all,
        [id]: { ...prev, ...edit, options: { ...prev.options, ...edit.options } },
      };
    });

  const paperQuestions = useMemo<Question[]>(
    () =>
      questions
        .filter((q) => !edits[q.id]?.removed)
        .map((q) => {
          const e = edits[q.id];
          // applyQuestionEdit remaps correctOptions too — a multiple-select
          // key must follow the edited option text onto the printed paper.
          return e ? applyQuestionEdit(q, e) : q;
        }),
    [questions, edits],
  );
  const editCount = Object.keys(edits).length;
  const activeTheme = EXAM_THEMES.find((theme) => theme.id === options.theme) ?? EXAM_THEMES[0]!;
  const paletteChoices = EXAM_PALETTES.filter((palette) =>
    THEME_PALETTES[activeTheme.id].includes(palette.id),
  );
  const activePalette =
    options.palette && options.palette !== "theme"
      ? paletteChoices.find((palette) => palette.id === options.palette)
      : undefined;

  const toggle = <T,>(list: T[], value: T, setter: (v: T[]) => void) =>
    setter(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const parseJson = () => {
    const asDeck = validateDeckJson(raw);
    if (asDeck.ok && asDeck.deck) {
      setJsonQuestions(asDeck.deck.questions);
      setJsonErrors([]);
      set({ title: asDeck.deck.title, subject: asDeck.deck.subject });
      toast.success(`${asDeck.deck.questions.length} questions loaded`);
      return;
    }
    const asPack = validateQuestionsJson(raw);
    if (asPack.ok && asPack.questions) {
      setJsonQuestions(asPack.questions);
      setJsonErrors([]);
      if (asPack.deckTitle) set({ title: asPack.deckTitle });
      toast.success(`${asPack.questions.length} questions loaded`);
      return;
    }
    setJsonQuestions(null);
    setJsonErrors(asDeck.errors.length ? asDeck.errors : asPack.errors);
  };

  const applyDeckTitle = (ids: string[]) => {
    const first = decks.find((d) => d.id === ids[0]);
    if (first) set({ title: `${first.title} — Exam`, subject: first.subject });
  };

  const handleBulkGenerated = (papers: GeneratedBulkPaper[]) => {
    setBulkPapers(papers);
    setPreviewBulk(0);
    const total = papers.reduce((sum, paper) => sum + paper.questions.length, 0);
    toast.success(`${papers.length} papers ready`, {
      description: `${total} questions across ${papers.length} ${papers.length === 1 ? "paper" : "papers"}.`,
    });
  };

  const saveBulkPapers = () => {
    if (!bulkPapers?.length) return;
    const savedAt = Date.now();
    bulkPapers.forEach((paper) => {
      addPaper({
        id: createId(),
        title: paper.title,
        createdAt: savedAt,
        options: { ...options, title: paper.title },
        questions: paper.questions,
        deckIds: source === "decks" ? deckIds : undefined,
        sittings: [],
      });
    });
    toast.success(`${bulkPapers.length} papers added to your shelf`, {
      description: "Find them under Paper Shelf — reprint any paper or log its sitting.",
    });
  };

  const handleExportDocx = async () => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportState({ kind: "working", message: "Preparing the export…" });
    try {
      const { examDocxBlob, DocxExportWarnings, warningsToastDescription } =
        await import("@/lib/docx-export");
      const { defaultCoursePrintOptions } = await import("@/lib/print-options");
      const { downloadBlob, sanitizeDocxFilename } = await import("@/lib/docx-utils");
      const warnings = new DocxExportWarnings();
      const blob = await examDocxBlob(
        options.title || "Exam",
        paperQuestions,
        options,
        defaultCoursePrintOptions,
        undefined,
        (message) => setExportState({ kind: "working", message }),
        warnings,
        { signal: controller.signal },
      );
      const result = await downloadBlob(
        blob,
        `${sanitizeDocxFilename(options.title || "exam")}.docx`,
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
      const message = error instanceof Error ? error.message : String(error);
      setExportState({ kind: "error", log: message });
      toast.error("The Word file didn't download", { description: message.slice(0, 200) });
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
    }
  };

  const bulkPreviewPaper = bulkPapers?.length
    ? bulkPapers[Math.min(previewBulk, bulkPapers.length - 1)]
    : undefined;

  return (
    <div className="max-w-6xl">
      <div className="print-hide">
        <PrintStudioHeader
          title={fromPaper ? "Reprint Paper" : "Deck Print"}
          description={
            mode === "bulk"
              ? "Build a batch of numbered papers from the same pool — one for each class, version or sitting."
              : "Pick a deck or paste in questions, shape the paper, then print it or save it as a PDF."
          }
          action={
            mode === "single" ? (
              <div className="flex flex-wrap gap-2">
                {paperQuestions.length > 0 && (
                  <>
                    <ShareButton
                      resourceType="print_exam"
                      resourceId={fromPaper?.id ?? draftShareId}
                      title={options.title || "Practice Exam"}
                      payload={buildPrintExamShareSnapshot(
                        options.title || "Practice Exam",
                        options.subject,
                        paperQuestions,
                        options,
                      )}
                      variant="outline"
                      size="default"
                    />
                    <SendToChatButton
                      resourceType="print_exam"
                      resourceId={fromPaper?.id ?? draftShareId}
                      title={options.title || "Practice Exam"}
                      payload={buildPrintExamShareSnapshot(
                        options.title || "Practice Exam",
                        options.subject,
                        paperQuestions,
                        options,
                      )}
                      variant="outline"
                      size="default"
                    />
                  </>
                )}
                <Button
                  variant="outline"
                  onClick={handleExportDocx}
                  disabled={!paperQuestions.length || docxWorking}
                >
                  <ArrowDownToLine /> Save as Word file
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    addPaper({
                      id: createId(),
                      title: options.title || "Practice paper",
                      createdAt: Date.now(),
                      options,
                      questions: paperQuestions,
                      deckIds: source === "decks" ? deckIds : undefined,
                      sittings: [],
                    });
                    toast.success("Added to your paper shelf", {
                      description:
                        "Find it under Paper Shelf — reprint it any time or log a sitting's score.",
                    });
                  }}
                  disabled={!paperQuestions.length}
                >
                  <FolderPlus /> Save to paper shelf
                </Button>
                <Button onClick={() => window.print()} disabled={!paperQuestions.length}>
                  <Printer /> Print / Save as PDF
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={saveBulkPapers} disabled={!bulkPapers?.length}>
                  <FolderPlus /> Save all to shelf
                </Button>
                <Button onClick={() => window.print()} disabled={!bulkPapers?.length}>
                  <Printer /> Print all papers
                </Button>
              </div>
            )
          }
        />

        {exportState.kind === "error" && (
          <div className="print-hide mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-destructive">Word export failed</p>
                <p className="mt-1 text-xs text-muted-foreground">{exportState.log}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleExportDocx}>
                  <ArrowDownToLine /> Retry export
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void copyText(exportState.log).then((ok) =>
                      ok
                        ? toast.success("Details copied")
                        : toast.error("Couldn't copy — copy the details by hand"),
                    );
                  }}
                >
                  Copy details
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setExportState({ kind: "idle" })}>
                  Dismiss
                </Button>
              </div>
            </div>
          </div>
        )}

        {exportState.kind === "working" && (
          <div className="print-hide mb-4 rounded-2xl border border-border bg-surface/50 p-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                <span className="text-sm font-medium">{exportState.message}</span>
                <Button variant="outline" size="sm" className="ml-auto" onClick={cancelExport}>
                  Cancel export
                </Button>
              </div>
              {/* Extract percentage from message like "50% ..." or "Rendering (20%)..." */}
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
                    <div className="text-right text-xs text-muted-foreground tabular-nums">
                      {percent}%
                    </div>
                  </div>
                ) : null;
              })()}
            </div>
          </div>
        )}

        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={mode === "single" ? "default" : "outline"}
            onClick={() => setMode("single")}
          >
            <FileText /> Single paper
          </Button>
          <Button
            size="sm"
            variant={mode === "bulk" ? "default" : "outline"}
            onClick={() => setMode("bulk")}
          >
            <Layers /> Multiple papers
          </Button>
          <span className="text-xs text-muted-foreground">
            {mode === "single"
              ? "One paper, shaped and edited by hand."
              : "A numbered batch from the same question pool."}
          </span>
        </div>
      </div>

      <PrintStudioWorkspace>
        <PrintStudioSettings>
          <section className="panel p-6">
            {fromPaper ? (
              <p className="mt-4 text-xs leading-5 text-muted-foreground">
                Reprinting “{fromPaper.title}” — this saved paper always prints exactly as it was,
                so the deck picker is hidden here. Build a new paper to choose different questions.
              </p>
            ) : (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={source === "decks" ? "default" : "outline"}
                  onClick={() => setSource("decks")}
                >
                  <Library /> My decks
                </Button>
                {!search.deckId && (
                  <Button
                    size="sm"
                    variant={source === "json" ? "default" : "outline"}
                    onClick={() => setSource("json")}
                  >
                    <FileJson /> Paste questions
                  </Button>
                )}
              </div>
            )}

            {fromPaper ? null : source === "decks" ? (
              <div className="mt-4 space-y-2">
                {decks.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No decks yet — make one or bring one in first, or paste questions here.
                  </p>
                )}
                {!search.deckId && decks.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={deckSearch}
                      onChange={(e) => setDeckSearch(e.target.value)}
                      placeholder="Search decks…"
                      className="pl-9"
                      aria-label="Search decks"
                    />
                  </div>
                )}
                <PrintSelectionList label="Decks to print">
                  {(search.deckId ? decks.filter((deck) => deck.id === search.deckId) : decks)
                    .filter((d) => {
                      const needle = deckSearch.trim().toLowerCase();
                      if (!needle) return true;
                      return (
                        d.title.toLowerCase().includes(needle) ||
                        d.subject.toLowerCase().includes(needle) ||
                        d.tags.some((tag) => tag.toLowerCase().includes(needle))
                      );
                    })
                    .map((d) => {
                      const active = deckIds.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          disabled={Boolean(search.deckId)}
                          onClick={() => {
                            if (search.deckId) return;
                            const next = active
                              ? deckIds.filter((x) => x !== d.id)
                              : [...deckIds, d.id];
                            setDeckIds(next);
                            if (!active) applyDeckTitle(next);
                          }}
                          className={cn(
                            "press relative flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-paper",
                            active
                              ? "border-primary bg-primary/10 shadow-sheet"
                              : "border-border bg-surface hover:border-primary/40 hover:shadow-sheet",
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{d.title}</span>
                            <span className="text-[11px] text-muted-foreground">{d.subject}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {d.questions.length}q
                          </span>
                        </button>
                      );
                    })}
                </PrintSelectionList>
              </div>
            ) : (
              <div className="mt-4">
                <Textarea
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  placeholder="Paste the questions your AI made, or any question list…"
                  className="min-h-40 font-mono text-xs"
                />
                <div className="mt-3 flex items-center gap-2">
                  <Button size="sm" onClick={parseJson} disabled={!raw.trim()}>
                    Load questions
                  </Button>
                  {jsonQuestions && (
                    <span className="flex items-center gap-1.5 text-xs text-success">
                      <CheckCircle2 className="size-3.5" /> {jsonQuestions.length} questions
                    </span>
                  )}
                </div>
                {jsonErrors.slice(0, 5).map((e) => (
                  <p
                    key={e}
                    className="mt-2 flex items-start gap-1.5 rounded-md bg-destructive/10 px-3 py-2 font-mono text-[11px] text-destructive"
                  >
                    <XCircle className="mt-0.5 size-3.5 shrink-0" />
                    {e}
                  </p>
                ))}
              </div>
            )}
          </section>

          <PrintBasePanel
            value={options}
            onPatch={patchBase}
            scalePt={fontPxToPt(examFontPx(options.fontSize))}
            idPrefix="deck-print"
            capabilities={{ includeAnswerKey: true, columns: true }}
          />

          <section className="panel space-y-4 p-6">
            <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">
              What goes on the paper
            </h2>
            {fromPaper && (
              <p className="text-xs leading-5 text-muted-foreground">
                A saved paper reprints exactly as it was — question count, types, difficulty and
                shuffling don’t change it.
              </p>
            )}

            {mode === "single" && (
              <div className="space-y-2">
                <Label htmlFor="question-count" className="text-xs">
                  Questions
                </Label>
                <Input
                  id="question-count"
                  type="number"
                  min={1}
                  step={1}
                  value={count}
                  disabled={Boolean(fromPaper)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      setCount(1);
                      return;
                    }
                    const n = parseInt(raw, 10);
                    setCount(Math.max(1, n));
                  }}
                  className="max-w-[120px]"
                />
                {!fromPaper && pool.length > 0 && count > pool.length && (
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    Only {pool.length} questions match your filters — the paper will use all of
                    them.
                  </p>
                )}
              </div>
            )}

            <div>
              <Label className="text-xs">Question types</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {ALL_TYPES.map((t) => (
                  <Chip
                    key={t}
                    active={types.includes(t)}
                    disabled={Boolean(fromPaper)}
                    onClick={() => toggle(types, t, setTypes)}
                  >
                    {TYPE_LABELS[t]}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <Label className="text-xs">Difficulty</Label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {ALL_DIFFICULTIES.map((d) => (
                  <Chip
                    key={d}
                    active={difficulties.includes(d)}
                    disabled={Boolean(fromPaper)}
                    onClick={() => toggle(difficulties, d, setDifficulties)}
                  >
                    {d}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-xs">Shuffle questions</Label>
                <p className="text-[11px] text-muted-foreground">
                  Answer options and matching lists always print shuffled; the key follows the
                  answer text.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {shuffle && (
                  <Button size="sm" variant="ghost" onClick={() => setNonce((n) => n + 1)}>
                    Reshuffle
                  </Button>
                )}
                <Switch
                  aria-label="Shuffle questions"
                  checked={shuffle}
                  disabled={Boolean(fromPaper)}
                  onCheckedChange={setShuffle}
                />
              </div>
            </div>
          </section>

          {mode === "bulk" && (
            <MultiPaperConfig
              pool={pool}
              filters={{ types, difficulties, count, shuffle }}
              baseOptions={options}
              onGenerate={handleBulkGenerated}
            />
          )}

          <section className="panel space-y-4 p-6">
            <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">Look & style</h2>
            <div className="space-y-2">
              <Label className="text-xs">Paper</Label>
              <div className="flex flex-wrap gap-1.5">
                {PAPER_SIZE_OPTIONS.map((size) => (
                  <Chip
                    key={size.id}
                    active={(options.paper ?? "a4") === size.id}
                    onClick={() => set({ paper: size.id })}
                  >
                    {size.label}
                    <span className="ml-1.5 text-[10px] text-muted-foreground">{size.sub}</span>
                  </Chip>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Chip
                  active={(options.orientation ?? "portrait") === "portrait"}
                  onClick={() => set({ orientation: "portrait" })}
                >
                  Portrait
                </Chip>
                <Chip
                  active={(options.orientation ?? "portrait") === "landscape"}
                  onClick={() => set({ orientation: "landscape" })}
                >
                  Landscape
                </Chip>
              </div>
              {options.paper === "custom" && (
                <div className="mt-3">
                  <CustomPaperControl
                    value={options.customPaper ?? CUSTOM_PAPER_DEFAULT}
                    onChange={(customPaper) => set({ customPaper })}
                  />
                </div>
              )}
              <div className="mt-3">
                <MarginControl
                  value={resolvePrintMargins(options.margins, undefined, PRINT_MARGIN_HALF_INCH_MM)}
                  onChange={(margins) => set({ margins })}
                />
              </div>
              <p className="text-[11px] leading-4 text-muted-foreground">
                The margins above are the margins that print — pick “Margins: None” when printing
                and the paper still sits inside them.
              </p>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Print style</Label>
              <PrintStyleMenu
                value={options.printStyle}
                onChange={(printStyle) => set({ printStyle })}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Document theme</Label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <div className="px-3 py-2 rounded-lg border border-border bg-muted/30">
                    <p className="text-xs font-medium text-foreground">{activeTheme.label}</p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1">
                      {activeTheme.description}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMarketplaceOpen(true)}
                  className="flex-shrink-0"
                >
                  <Store className="w-4 h-4" />
                  Browse
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Colour palette</Label>
              <Select
                value={activePalette?.id ?? "theme"}
                onValueChange={(value) => set({ palette: value as ExamPaletteId | "theme" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  <SelectItem value="theme">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-full border"
                        style={{
                          backgroundColor: activeTheme.accent,
                          borderColor: activeTheme.border,
                        }}
                      />
                      Theme default · {activeTheme.label}
                    </span>
                  </SelectItem>
                  {paletteChoices.map((palette) => (
                    <SelectItem key={palette.id} value={palette.id}>
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="size-3 shrink-0 rounded-full border border-border"
                          style={{ backgroundColor: palette.accent }}
                        />
                        {palette.label}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] leading-4 text-muted-foreground">
                {paletteChoices.length} palettes suit the {activeTheme.label.toLowerCase()} theme —
                the layout stays the same.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMarketplaceOpen(true)}
                className="w-full mt-2"
              >
                <Store className="w-4 h-4" />
                Browse marketplace
              </Button>
            </div>
            {/* No font picker: every paper prints in the default font (see
                ExamPaper); fontFamily stays on saved papers and the Word
                export, but no longer changes the paper. The chips pick a
                preset size; the dropdown picks an exact point size, which
                wins while it is set — picking a chip clears it again. */}
            <div className="space-y-2">
              <Label className="text-xs">Text size</Label>
              <div className="flex flex-wrap gap-1.5">
                {(["small", "normal", "large"] as const).map((v) => (
                  <Chip
                    key={v}
                    active={options.fontSize === v && options.fontSizePt === undefined}
                    onClick={() => set({ fontSize: v, fontSizePt: undefined })}
                  >
                    <span className="capitalize">{v}</span>
                  </Chip>
                ))}
              </div>
              <FontSizeDropdown
                fontSizePt={options.fontSizePt}
                scalePt={fontPxToPt(examFontPx(options.fontSize))}
                onPtChange={(fontSizePt) => set({ fontSizePt })}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Title position</Label>
              <div className="flex flex-wrap gap-1.5">
                <Chip
                  active={options.headerAlign === "left"}
                  onClick={() => set({ headerAlign: "left" })}
                >
                  Left
                </Chip>
                <Chip
                  active={options.headerAlign === "center"}
                  onClick={() => set({ headerAlign: "center" })}
                >
                  Centred
                </Chip>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Question numbers</Label>
              <div className="flex flex-wrap gap-1.5">
                <Chip
                  active={options.numberStyle === "dot"}
                  onClick={() => set({ numberStyle: "dot" })}
                >
                  1.
                </Chip>
                <Chip
                  active={options.numberStyle === "q"}
                  onClick={() => set({ numberStyle: "q" })}
                >
                  Q1.
                </Chip>
                <Chip
                  active={options.numberStyle === "paren"}
                  onClick={() => set({ numberStyle: "paren" })}
                >
                  (1)
                </Chip>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Answer choice letters</Label>
              <div className="flex flex-wrap gap-1.5">
                <Chip
                  active={options.optionCase === "upper"}
                  onClick={() => set({ optionCase: "upper" })}
                >
                  A. B. C.
                </Chip>
                <Chip
                  active={options.optionCase === "lower"}
                  onClick={() => set({ optionCase: "lower" })}
                >
                  a. b. c.
                </Chip>
              </div>
            </div>
          </section>

          <section className="panel space-y-4 p-6">
            <h2 className="font-display text-lg font-semibold tracking-[-0.01em]">
              Header & layout
            </h2>

            <div className="space-y-2">
              <Label className="text-xs">Exam title</Label>
              <Input value={options.title} onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs">Subject</Label>
                <Input value={options.subject} onChange={(e) => set({ subject: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">Date</Label>
                <Input
                  value={options.date}
                  placeholder="e.g. 14 Sep"
                  onChange={(e) => set({ date: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs">Header label</Label>
                <Input
                  value={options.headerText ?? ""}
                  placeholder="Leave blank to hide"
                  onChange={(e) => set({ headerText: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">Footer note</Label>
                <Input
                  value={options.footerText ?? ""}
                  placeholder="Leave blank to hide"
                  onChange={(e) => set({ footerText: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs">Student name</Label>
                <Input
                  value={options.studentName}
                  placeholder="Leave blank for a line"
                  onChange={(e) => set({ studentName: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">Class</Label>
                <Input
                  value={options.studentClass}
                  placeholder="Leave blank for a line"
                  onChange={(e) => set({ studentClass: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Instructions</Label>
              <Textarea
                value={options.instructions}
                onChange={(e) => set({ instructions: e.target.value })}
                className="min-h-20 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs">Points per question</Label>
                <Input
                  type="number"
                  min={0}
                  value={options.pointsPerQuestion}
                  onChange={(e) =>
                    set({ pointsPerQuestion: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">Answer lines: {options.answerLines}</Label>
                <Slider
                  aria-label="Answer lines"
                  className="mt-3"
                  min={1}
                  max={8}
                  step={1}
                  value={[options.answerLines]}
                  onValueChange={([v]) => set({ answerLines: v ?? 1 })}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Chip active={options.columns === 1} onClick={() => set({ columns: 1 })}>
                One column
              </Chip>
              <Chip active={options.columns === 2} onClick={() => set({ columns: 2 })}>
                Two columns
              </Chip>
              <Chip
                active={options.spacing === "compact"}
                onClick={() => set({ spacing: "compact" })}
              >
                Compact
              </Chip>
              <Chip active={options.spacing === "roomy"} onClick={() => set({ spacing: "roomy" })}>
                Roomy
              </Chip>
            </div>

            {(
              [
                ["showNameLines", "Name / class / score lines"],
                ["showInstructions", "Show instructions"],
                ["showPoints", "Show points & total marks"],
                ["includeAnswerKey", "Include answer key page"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between">
                <Label className="text-xs">{label}</Label>
                <Switch
                  aria-label={label}
                  checked={options[key]}
                  onCheckedChange={(v) => set({ [key]: v } as Partial<ExamOptions>)}
                />
              </div>
            ))}
          </section>
        </PrintStudioSettings>

        {/* Frozen preview: stays put while the settings column scrolls, and
            scrolls on its own when the paper is taller than the screen. */}
        {mode === "single" ? (
          <div className="min-w-0">
            <PrintStudioPreview
              detail={`${paperQuestions.length} of ${pool.length} available questions`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {editCount > 0 && (
                  <p className="text-xs text-muted-foreground">{editCount} edited</p>
                )}
                <div className="flex items-center gap-2">
                  {editCount > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setEdits({})}>
                      Undo all edits
                    </Button>
                  )}
                  <Label onClick={() => setEditing(!editing)} className="cursor-pointer text-xs">
                    Edit on paper
                  </Label>
                  <Switch
                    aria-label="Edit on paper"
                    checked={editing}
                    onCheckedChange={setEditing}
                  />
                </div>
              </div>
              {editing && (
                <p className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                  Click any title, instruction, question or answer choice on the paper and type over
                  it. Press Enter to finish. Use the × beside a question to drop it from this paper.
                  Your decks aren't changed.
                </p>
              )}
              <PrintStudioPreviewFrame>
                {paperQuestions.length ? (
                  <ExamPaper
                    questions={paperQuestions}
                    options={options}
                    editing={editing}
                    onChange={set}
                    onEditQuestion={editQuestion}
                  />
                ) : (
                  <p className="p-10 text-center text-sm text-muted-foreground">
                    Choose a deck or paste questions to see the paper.
                  </p>
                )}
              </PrintStudioPreviewFrame>
            </PrintStudioPreview>
          </div>
        ) : (
          <div className="min-w-0">
            <PrintStudioPreview
              detail={bulkPapers?.length ? `${bulkPapers.length} papers` : "Bulk preview"}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {bulkPapers?.length
                    ? `${bulkPapers.length} ${bulkPapers.length === 1 ? "paper" : "papers"} · ${bulkPapers.reduce((sum, paper) => sum + paper.questions.length, 0)} questions in total`
                    : "Bulk preview"}
                </p>
                {!!bulkPapers?.length && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      Click a paper to preview it
                    </span>
                    {bulkPreviewPaper && (
                      <>
                        <ShareButton
                          resourceType="print_exam"
                          resourceId={bulkPreviewPaper.paperId}
                          title={bulkPreviewPaper.title}
                          payload={buildPrintExamShareSnapshot(
                            bulkPreviewPaper.title,
                            options.subject,
                            bulkPreviewPaper.questions,
                            { ...options, title: bulkPreviewPaper.title },
                          )}
                        />
                        <SendToChatButton
                          resourceType="print_exam"
                          resourceId={bulkPreviewPaper.paperId}
                          title={bulkPreviewPaper.title}
                          payload={buildPrintExamShareSnapshot(
                            bulkPreviewPaper.title,
                            options.subject,
                            bulkPreviewPaper.questions,
                            { ...options, title: bulkPreviewPaper.title },
                          )}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
              {!bulkPapers?.length ? (
                <div className="empty-state">
                  <Layers className="size-7 text-muted-foreground" />
                  <p className="mt-3 max-w-sm text-sm text-muted-foreground">
                    Choose how many papers you need, then generate them. Every paper gets its own
                    numbered title and its own set of questions.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {bulkPapers.map((paper, index) => (
                      <button
                        key={paper.paperId}
                        type="button"
                        onClick={() => setPreviewBulk(index)}
                        aria-pressed={previewBulk === index}
                        className={cn(
                          "press rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                          previewBulk === index
                            ? "border-primary bg-primary/10 shadow-sheet"
                            : "border-border bg-surface hover:border-primary/40 hover:shadow-sheet",
                        )}
                      >
                        <span className="block font-semibold">Paper {paper.paperNumber}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {paper.questions.length}q
                        </span>
                      </button>
                    ))}
                  </div>
                  {bulkPreviewPaper && (
                    <PrintStudioPreviewFrame>
                      <ExamPaper
                        questions={bulkPreviewPaper.questions}
                        options={{ ...options, title: bulkPreviewPaper.title }}
                      />
                    </PrintStudioPreviewFrame>
                  )}
                </>
              )}
            </PrintStudioPreview>
          </div>
        )}
      </PrintStudioWorkspace>

      {/* Print-only clean copies */}
      {mode === "single" && !!paperQuestions.length && (
        <div className="print-only hidden">
          <ExamPaper questions={paperQuestions} options={options} />
        </div>
      )}
      {mode === "bulk" &&
        bulkPapers?.map((paper) => (
          <div key={paper.paperId} className="print-only bulk-paper-sheet hidden">
            <ExamPaper questions={paper.questions} options={{ ...options, title: paper.title }} />
          </div>
        ))}
      <PrintMarketplace
        open={marketplaceOpen}
        onOpenChange={setMarketplaceOpen}
        onSelectTheme={(themeId, palette) => {
          set({ theme: themeId });
          if (palette) set({ palette });
        }}
        documentType="exam"
        currentTheme={options.theme}
      />
    </div>
  );
}
