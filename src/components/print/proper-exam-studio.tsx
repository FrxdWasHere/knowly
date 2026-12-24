import {
  PrintStudioHeader,
  PrintStudioWorkspace,
  PrintStudioPreview,
  PrintStudioPreviewFrame,
  PrintStudioSettings,
} from "@/components/print/print-studio-layout";
import { Printer, Shuffle } from "lucide-react";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ExamPaper } from "@/components/exam/exam-paper";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { examStats, type Exam } from "@/lib/exams";
import { defaultPrintBaseSettings, loadPrintBase, type PrintBaseSettings } from "@/lib/print-base";
import { getPaperDims, printMarginsToPx } from "@/lib/print-options";
import { useKnowly } from "@/store/knowly";

/**
 * Exam Print studio for Proper Exams. Parity base layer first (theme,
 * palette, print style, paper, orientation, margins, font size,
 * density, answer key — shared with every other print subdivision),
 * then exam-unique options: answer shuffle seed and question columns.
 * Light paper always; the answer key prints after the paper, never mixed
 * into it.
 */
export function ProperExamPrintStudio({
  exam,
  sidebarTop,
}: {
  exam: Exam;
  sidebarTop?: ReactNode;
}) {
  const { updateExam } = useKnowly();
  const [base, setBase] = useState<PrintBaseSettings>(() => {
    const savedBase = loadPrintBase();
    return {
      ...defaultPrintBaseSettings,
      spacing: 75,
      ...(savedBase ?? {}),
      // The exam's own theme wins over the shared base on open; picking
      // a theme in the panel updates both. Answer key defaults OFF
      // unless explicitly enabled in the base layer.
      theme: exam.theme ?? savedBase?.theme ?? "classic",
      includeAnswerKey: savedBase?.includeAnswerKey ?? false,
    };
  });
  const [seedNonce, setSeedNonce] = useState(() => {
    try {
      return Number(window.localStorage.getItem(`knowly.exam-print-seed.${exam.id}`) ?? 0) || 0;
    } catch {
      return 0;
    }
  });
  const [examColumns, setExamColumns] = useState<1 | 2 | null>(() => {
    try {
      const saved = window.localStorage.getItem(`knowly.exam-print-columns.${exam.id}`);
      return saved === "2" ? 2 : saved === "1" ? 1 : null;
    } catch {
      return null;
    }
  });
  const changeExamColumns = (value: string) => {
    const next = value === "shared" ? null : value === "2" ? 2 : 1;
    setExamColumns(next);
    try {
      const key = `knowly.exam-print-columns.${exam.id}`;
      if (next === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, String(next));
    } catch {
      // Storage unavailable: the selected layout still applies this session.
    }
  };
  const columns = examColumns ?? base.columns ?? 1;
  const patchBase = usePrintBaseSync(
    base,
    setBase,
    { spacing: true, includeAnswerKey: true, columns: true, palette: false, printStyle: false },
    true,
    {
      spacing: true,
      includeAnswerKey: true,
      columns: true,
      palette: false,
      printStyle: false,
      theme: false,
    },
  );
  const onPatch = (partial: Partial<PrintBaseSettings>) => {
    patchBase(partial);
    if (partial.theme) updateExam(exam.id, { theme: partial.theme });
  };

  const stats = examStats(exam);
  const dims = getPaperDims(base.paper, base.orientation, base.customPaper);
  const marginsPx = printMarginsToPx(base.margins);
  // Single geometry owner (same model as course/module/exam-builder):
  // @page carries ONLY the sheet size with margin 0, and the sheet
  // element below carries the per-side margins as padding, cloned onto
  // every printed page (styles.css .proper-exam-sheet). Previously
  // @page carried the margins while the preview wrapper padded AND the
  // article padded again (px-10/py-8), so preview, print and the
  // chosen margins were three different geometries.
  const pageCss = useMemo(
    () => `@media print { @page { size: ${dims.width}px ${dims.height}px; margin: 0; } }`,
    [dims.width, dims.height],
  );

  return (
    <>
      <PrintStudioHeader
        title="Exam Print"
        description={`${exam.title} · ${stats.sections} sections · ${stats.questions} questions`}
        action={
          <Button onClick={() => window.print()}>
            <Printer /> Print / Save as PDF
          </Button>
        }
      />
      <PrintStudioWorkspace>
        <PrintStudioSettings>
          {sidebarTop}
          <PrintBasePanel
            value={base}
            onPatch={onPatch}
            scalePt={10}
            idPrefix="proper-exam"
            capabilities={{
              spacing: true,
              includeAnswerKey: true,
              columns: true,
              palette: false,
              printStyle: false,
            }}
          />
          <section className="panel p-5" aria-label="Exam print options">
            <p className="eyebrow">Exam only</p>
            <h2 className="mt-1 font-display text-base font-semibold">Paper options</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {stats.sections} sections · {stats.questions} questions · {stats.points} marks. Light
              paper in every app mode. Answers shuffle on the printed paper; reprints with the same
              seed match the key.
            </p>
            <div className="mt-4 space-y-2">
              <Label htmlFor="proper-exam-columns">Exam-specific question layout</Label>
              <Select
                value={examColumns === null ? "shared" : String(examColumns)}
                onValueChange={changeExamColumns}
              >
                <SelectTrigger id="proper-exam-columns" className="min-h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="shared">Use shared setting</SelectItem>
                  <SelectItem value="1">Single column</SelectItem>
                  <SelectItem value="2">Two columns</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs leading-5 text-muted-foreground">
                Override the shared column setting for this exam; applies to the questions and
                answer key.
              </p>
            </div>
            <Button
              variant="outline"
              className="mt-4 min-h-11 w-full"
              onClick={() =>
                setSeedNonce((n) => {
                  const next = n + 1;
                  try {
                    window.localStorage.setItem(`knowly.exam-print-seed.${exam.id}`, String(next));
                  } catch {
                    // Storage unavailable (private mode): seed still applies this session.
                  }
                  return next;
                })
              }
            >
              <Shuffle className="size-4" /> Reshuffle answers
            </Button>
          </section>
        </PrintStudioSettings>
        <PrintStudioPreview
          detail={
            <>
              {stats.questions} questions · {stats.points} marks
            </>
          }
        >
          <PrintStudioPreviewFrame>
            <style>{pageCss}</style>
            <div
              className="proper-exam-sheet mx-auto bg-white print:max-w-none"
              style={
                {
                  maxWidth: dims.width,
                  padding: `${marginsPx.top}px ${marginsPx.right}px ${marginsPx.bottom}px ${marginsPx.left}px`,
                  fontSize: `${base.fontSizePt ?? 10}pt`,
                  lineHeight: 1 + (base.spacing / 100) * 0.3,
                  "--proper-exam-density": base.spacing / 100,
                } as CSSProperties
              }
            >
              <ExamPaper
                exam={{ ...exam, theme: base.theme }}
                answers={{}}
                mode="paper"
                layout="standard"
                columns={columns}
                showAnswerKey={base.includeAnswerKey}
                seed={`print-${exam.id}-${seedNonce}`}
              />
            </div>
          </PrintStudioPreviewFrame>
        </PrintStudioPreview>
      </PrintStudioWorkspace>
    </>
  );
}
