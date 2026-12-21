import { Printer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ExamPaper } from "@/components/exam/exam-paper";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { EXAM_THEMES, type ExamTheme } from "@/lib/exam-print";
import type { Exam } from "@/lib/exams";
import { useKnowly } from "@/store/knowly";

/**
 * Exam Print studio for Proper Exams: pick any doc theme (all EXAM_THEMES),
 * toggle the separate answer key, print on light paper always. Answers are
 * shuffled on the printed paper with a fixed seed per exam so reprints match
 * the key.
 */
export function ProperExamPrintStudio({
  exam,
  sidebarTop,
}: {
  exam: Exam;
  sidebarTop?: ReactNode;
}) {
  const { updateExam } = useKnowly();
  const [showKey, setShowKey] = useState(false);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <div className="space-y-4 print:hidden">
        {sidebarTop}
        <section className="panel p-5" aria-label="Exam print options">
          <h2 className="font-semibold">Exam Print</h2>
          <p className="mt-1 text-sm opacity-70">
            Light paper in every app mode. The answer key prints after the paper, never mixed into
            it.
          </p>
          <div className="mt-4">
            <Label htmlFor="proper-exam-theme">Doc theme</Label>
            <Select
              value={exam.theme ?? "classic"}
              onValueChange={(v) => updateExam(exam.id, { theme: v as ExamTheme })}
            >
              <SelectTrigger id="proper-exam-theme" className="min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXAM_THEMES.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="mt-4 flex min-h-11 items-center justify-between gap-3 text-sm">
            Include answer key
            <Switch
              checked={showKey}
              onCheckedChange={setShowKey}
              aria-label="Include answer key"
            />
          </label>
          <Button className="mt-4 min-h-11 w-full" onClick={() => window.print()}>
            <Printer className="size-4" /> Print / save PDF
          </Button>
        </section>
      </div>
      <div className="preview-stage dot-grid-soft rounded-[28px] border border-border bg-surface-2/50 p-4 sm:p-8 print:border-0 print:bg-white print:p-0">
        <ExamPaper
          exam={exam}
          answers={{}}
          mode="paper"
          showAnswerKey={showKey}
          seed={`print-${exam.id}`}
        />
      </div>
    </div>
  );
}
