import { Printer, Shuffle } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ExamPaper } from "@/components/exam/exam-paper";
import { PrintBasePanel, usePrintBaseSync } from "@/components/print/print-base-panel";
import { Button } from "@/components/ui/button";
import { examStats, type Exam } from "@/lib/exams";
import { defaultPrintBaseSettings, loadPrintBase, type PrintBaseSettings } from "@/lib/print-base";
import { fontPxToPt, getPaperDims, printMarginsToPx } from "@/lib/print-options";
import { useKnowly } from "@/store/knowly";

/**
 * Exam Print studio for Proper Exams. Parity base layer first (theme,
 * palette, print style, paper, orientation, margins, font size,
 * density, answer key — shared with every other print subdivision),
 * then exam-unique options: answer shuffle seed. Light paper always;
 * the answer key prints after the paper, never mixed into it.
 */
export function ProperExamPrintStudio({
  exam,
  sidebarTop,
}: {
  exam: Exam;
  sidebarTop?: ReactNode;
}) {
  const { updateExam } = useKnowly();
  const [base, setBase] = useState<PrintBaseSettings>(() => ({
    ...defaultPrintBaseSettings,
    ...(loadPrintBase() ?? {}),
    // The exam's own theme wins over the shared base on open; picking
    // a theme in the panel updates both. Answer key defaults OFF
    // unless explicitly enabled in the base layer.
    theme: exam.theme ?? loadPrintBase()?.theme ?? "classic",
    includeAnswerKey: loadPrintBase()?.includeAnswerKey ?? false,
  }));
  const [seedNonce, setSeedNonce] = useState(() => {
    try {
      return Number(window.localStorage.getItem(`knowly.exam-print-seed.${exam.id}`) ?? 0) || 0;
    } catch {
      return 0;
    }
  });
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
    <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] print:block">
      <div className="space-y-4 print:hidden">
        {sidebarTop}
        <PrintBasePanel
          value={base}
          onPatch={onPatch}
          scalePt={fontPxToPt(15)}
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
          <Button className="mt-3 min-h-11 w-full" onClick={() => window.print()}>
            <Printer className="size-4" /> Print / save PDF
          </Button>
        </section>
      </div>
      <div className="preview-stage dot-grid-soft rounded-[28px] border border-border bg-surface-2/50 p-4 sm:p-8 print:border-0 print:bg-white print:p-0">
        <style>{pageCss}</style>
        <div
          className="proper-exam-sheet mx-auto bg-white print:max-w-none"
          style={{
            maxWidth: dims.width,
            padding: `${marginsPx.top}px ${marginsPx.right}px ${marginsPx.bottom}px ${marginsPx.left}px`,
            fontSize: base.fontSizePt ? `${base.fontSizePt}pt` : undefined,
            lineHeight: base.spacing / 100 + 0.6,
          }}
        >
          <ExamPaper
            exam={{ ...exam, theme: base.theme }}
            answers={{}}
            mode="paper"
            showAnswerKey={base.includeAnswerKey}
            seed={`print-${exam.id}-${seedNonce}`}
            columns={base.columns}
          />
        </div>
      </div>
    </div>
  );
}
