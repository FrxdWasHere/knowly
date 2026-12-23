import { createFileRoute, Link } from "@tanstack/react-router";
import { Copy, Download, FileText, Plus, Printer, Search, Trash2, Wand2 } from "lucide-react";
import {
  MultiSelectToolbar,
  SelectToggleButton,
  SelectionCheckbox,
  SelectionOverlay,
} from "@/components/multi-select";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { downloadSelectedJson, selectedInOrder, selectionCardClass } from "@/lib/multi-select";
import { useMultiSelect } from "@/lib/use-multi-select";
import { duplicateExam } from "@/lib/duplicate";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildSampleExam,
  examAttemptCountsForPaper,
  examPaperFingerprint,
  examStats,
  type Exam,
} from "@/lib/exams";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/exams/")({
  head: () => ({ meta: [{ title: "Exams | Knowly" }] }),
  component: ExamsPage,
});

function ExamsPage() {
  const { state, addExam, deleteExam } = useKnowly();
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const tags = useMemo(
    () => [...new Set(state.exams.flatMap((e) => e.tags))].sort(),
    [state.exams],
  );
  // A tag whose last exam was deleted must not keep filtering invisibly:
  // the chip row disappears with the tag, so derive the effective filter
  // (and clear the stale state) instead of trapping the list at empty.
  const effectiveTag = tag && tags.includes(tag) ? tag : "";
  useEffect(() => {
    if (tag && !tags.includes(tag)) setTag("");
  }, [tag, tags]);
  const exams = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return state.exams
      .filter(
        (e) =>
          (!effectiveTag || e.tags.includes(effectiveTag)) &&
          (needle === "" ||
            e.title.toLowerCase().includes(needle) ||
            e.subject.toLowerCase().includes(needle) ||
            e.tags.some((t) => t.toLowerCase().includes(needle))),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [state.exams, q, effectiveTag]);

  // Best score per exam, memoised on the library (performance hire):
  // fingerprinting a paper is O(paper), so doing it per attempt per
  // card per render — including every search keystroke — is jank on
  // old hardware. Only attempts marked against this paper revision
  // count (round 5); unstamped pre-round-5 attempts keep counting.
  const bestByExamId = useMemo(() => {
    const best = new Map<string, number>();
    for (const exam of state.exams) {
      const fingerprint = examPaperFingerprint(exam);
      for (const attempt of state.examAttempts) {
        if (attempt.examId !== exam.id) continue;
        if (!examAttemptCountsForPaper(attempt, exam, fingerprint)) continue;
        const current = best.get(exam.id);
        if (current === undefined || attempt.percentage > current) {
          best.set(exam.id, attempt.percentage);
        }
      }
    }
    return best;
  }, [state.exams, state.examAttempts]);
  const best = (exam: Exam) => bestByExamId.get(exam.id) ?? null;

  const selection = useMultiSelect(exams.map((e) => e.id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);
  const selectedExams = selectedInOrder(exams, selection.selected);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Library"
        title="Exams"
        description="Proper exams: simulated papers you sit on screen, mark, and print in any doc theme."
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 opacity-60" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search exams, subjects, tags"
            aria-label="Search exams"
            className="min-h-11 pl-9"
          />
        </div>
        <SelectToggleButton selection={selection} total={exams.length} />
        <Button asChild className="min-h-11">
          <Link to="/exams/forge">
            <Wand2 className="size-4" /> Prompt Forge
          </Link>
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          onClick={() => {
            addExam(buildSampleExam());
            toast.success("Sample exam added");
          }}
        >
          <Plus className="size-4" /> Sample exam
        </Button>
        <Button asChild variant="outline" className="min-h-11">
          <Link to="/print" search={{ type: "proper-exam" }}>
            <Printer className="size-4" /> Exam Print
          </Link>
        </Button>
      </div>
      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Filter by tag">
          <button
            onClick={() => setTag("")}
            aria-pressed={effectiveTag === ""}
            className={
              effectiveTag === ""
                ? "min-h-11 rounded-full border border-current bg-foreground px-3 text-sm font-semibold text-background"
                : "min-h-11 rounded-full border px-3 text-sm"
            }
          >
            All tags
          </button>
          {tags.map((t) => (
            <button
              key={t}
              onClick={() => setTag(effectiveTag === t ? "" : t)}
              aria-pressed={effectiveTag === t}
              className={
                effectiveTag === t
                  ? "min-h-11 rounded-full border border-current bg-foreground px-3 text-sm font-semibold text-background"
                  : "min-h-11 rounded-full border px-3 text-sm"
              }
            >
              {t}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4">
        <MultiSelectToolbar
          selection={selection}
          noun="exams"
          total={exams.length}
          actions={[
            {
              label: "Duplicate",
              icon: <Copy aria-hidden />,
              onClick: () => {
                selectedExams.forEach((e) => addExam(duplicateExam(e)));
                toast.success(`${selectedExams.length} exam(s) duplicated`);
                selection.exit();
              },
            },
            {
              label: "Export JSON",
              icon: <Download aria-hidden />,
              onClick: () => downloadSelectedJson("knowly-exams.json", "exam", selectedExams),
            },
            {
              label: "Delete",
              icon: <Trash2 aria-hidden />,
              destructive: true,
              onClick: () => setConfirmBulkDelete(true),
            },
          ]}
        />
      </div>
      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Delete ${selection.count} exam(s)?`}
        description="The selected exams and their attempts will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          selectedExams.forEach((e) => deleteExam(e.id));
          toast.success(`${selectedExams.length} exam(s) deleted`);
          selection.exit();
        }}
      />
      <ConfirmDialog
        open={examToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setExamToDelete(null);
        }}
        title={examToDelete ? `Delete “${examToDelete.title}”?` : "Delete exam?"}
        description="The exam and its attempts will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (!examToDelete) return;
          deleteExam(examToDelete.id);
          toast.success("Exam deleted");
          setExamToDelete(null);
        }}
      />
      {exams.length === 0 ? (
        <div className="mt-10 text-center">
          <p className="opacity-70">
            {state.exams.length > 0
              ? "No exams match the current search or tag filter."
              : "No exams yet. Make one in Prompt Forge, from a deck, course or module — or add the sample exam to see the paper."}
          </p>
          {(q || effectiveTag) && (
            <Button
              variant="outline"
              className="mt-3 min-h-11"
              onClick={() => {
                setQ("");
                setTag("");
              }}
            >
              Clear search and tag filter
            </Button>
          )}
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {exams.map((exam) => {
            const stats = examStats(exam);
            const bestScore = best(exam);
            return (
              <li
                key={exam.id}
                className={`panel block-hover relative p-5 ${selectionCardClass(selection, exam.id)}`}
              >
                <SelectionOverlay selection={selection} id={exam.id} label={exam.title} />
                <SelectionCheckbox selection={selection} id={exam.id} label={exam.title} />
                <p className="eyebrow">{exam.subject}</p>
                <h2 className="mt-2 font-display text-[22px] font-bold leading-tight tracking-[-0.03em]">
                  {exam.title}
                </h2>
                <p className="mt-1 text-sm opacity-70">
                  {stats.sections} sections · {stats.questions} questions · {stats.points} marks
                  {exam.timeLimitMinutes ? ` · ${exam.timeLimitMinutes} min` : ""}
                  {bestScore !== null ? ` · best ${Math.round(bestScore)}%` : ""}
                </p>
                {exam.tags.length > 0 && (
                  <p className="mt-2 flex flex-wrap gap-1">
                    {exam.tags.slice(0, 3).map((t) => (
                      <span key={t} className="chip">
                        {t}
                      </span>
                    ))}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button asChild size="sm" className="min-h-11">
                    <Link to="/exams/$examId" params={{ examId: exam.id }}>
                      <FileText className="size-4" /> Sit exam
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="min-h-11">
                    <Link to="/print" search={{ type: "proper-exam", id: exam.id }}>
                      <Printer className="size-4" /> Print
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-11 min-w-11"
                    aria-label={`Delete ${exam.title}`}
                    onClick={() => setExamToDelete(exam)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </AppPage>
  );
}
