/**
 * Print / DOCX parity dashboard (feature 135) — dev hatch only.
 *
 * Renders the same course through course print and DOCX (and the same
 * standalone module through module print and DOCX), then diffs the unit
 * inventories — objectives, lessons, checkpoints, activity decks, images,
 * assessments — flagging any unit present in one output and missing in
 * another. The next divergence is caught here, not by a user noticing a
 * missing section in a handout.
 *
 * A course and a standalone module are different shapes (a course's
 * modules are CourseModule, not Module), so the dashboard runs two
 * checks: course → course print + course DOCX, and module → module
 * print + module DOCX. Heavy work (docx is a ~1 MB library) is loaded
 * only when Run is clicked, and rendering happens in the browser — the
 * print papers need layout effects the server render does not run.
 */
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Gauge } from "lucide-react";
import { toast } from "sonner";
import { CoursePaper } from "./print/course-paper";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import { ModulePaper, defaultModulePrintOptions } from "./print/module-paper";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import {
  courseUnitInventory,
  diffParityReport,
  docxBlobText,
  moduleUnitInventory,
  type ParityReport,
} from "@/lib/print-parity";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export function PrintParityDashboard() {
  const { state } = useKnowly();
  const [courseId, setCourseId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [running, setRunning] = useState(false);
  const [courseReport, setCourseReport] = useState<ParityReport | null>(null);
  const [moduleReport, setModuleReport] = useState<ParityReport | null>(null);

  const runCourseCheck = async () => {
    const course = state.courses.find((item) => item.id === courseId);
    if (!course) return;
    setRunning(true);
    try {
      const inventory = courseUnitInventory(course, state.decks);
      const printHtml = renderToStaticMarkup(
        <CoursePaper
          course={course}
          progress={undefined}
          decks={state.decks}
          options={defaultCoursePrintOptions}
        />,
      );
      const { courseDocxBlob } = await import("@/lib/docx-export");
      const blob = await courseDocxBlob(course, undefined, state.decks, defaultCoursePrintOptions);
      const docxText = await docxBlobText(blob);
      setCourseReport(diffParityReport(inventory, { "Course print": printHtml, DOCX: docxText }));
    } catch (error) {
      console.error("Parity check failed:", error);
      toast.error("The parity check failed", {
        description: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      setRunning(false);
    }
  };

  const runModuleCheck = async () => {
    const module = state.modules.find((item) => item.id === moduleId);
    if (!module) return;
    setRunning(true);
    try {
      const inventory = moduleUnitInventory(module, state.decks);
      const printHtml = renderToStaticMarkup(
        <ModulePaper module={module} decks={state.decks} options={defaultModulePrintOptions} />,
      );
      const { moduleDocxBlob } = await import("@/lib/docx-export");
      const blob = await moduleDocxBlob(
        module,
        state.decks,
        state.moduleProgress[module.id]?.notes,
        {
          paper: defaultModulePrintOptions.paper,
          orientation: defaultModulePrintOptions.orientation,
          fontScale: defaultModulePrintOptions.fontScale,
          typeface: defaultModulePrintOptions.typeface,
          spacing: defaultModulePrintOptions.spacing,
          footerStyle: defaultModulePrintOptions.footerStyle,
          includeTitlePage: defaultModulePrintOptions.includeTitlePage,
          heroLayout: defaultModulePrintOptions.heroLayout,
          includeAnswerKey: true,
          includeNotes: true,
          theme: defaultModulePrintOptions.theme,
          palette: defaultModulePrintOptions.palette,
          printStyle: defaultModulePrintOptions.printStyle,
        },
      );
      const docxText = await docxBlobText(blob);
      setModuleReport(diffParityReport(inventory, { "Module print": printHtml, DOCX: docxText }));
    } catch (error) {
      console.error("Parity check failed:", error);
      toast.error("The parity check failed", {
        description: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-labelledby="dev-parity-heading">
      <div className="mb-2 flex items-center gap-2">
        <Gauge className="size-4 text-primary" />
        <h2 id="dev-parity-heading" className="text-sm font-semibold">
          Print &amp; DOCX parity
        </h2>
      </div>
      <p className="mb-3 text-xs leading-5 text-muted-foreground">
        Renders a course through course print and DOCX (and a module through module print and DOCX)
        and flags any unit — objective, lesson, checkpoint, activity deck, image, assessment —
        present in one output and missing in another. Dev only.
      </p>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseId}
            onChange={(event) => {
              setCourseId(event.target.value);
              setCourseReport(null);
            }}
            aria-label="Course to check"
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="">Pick a course…</option>
            {state.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            disabled={!courseId || running}
            onClick={() => void runCourseCheck()}
          >
            {running ? "Checking…" : "Run course check"}
          </Button>
        </div>
        {courseReport && <ParityReportView report={courseReport} />}

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={moduleId}
            onChange={(event) => {
              setModuleId(event.target.value);
              setModuleReport(null);
            }}
            aria-label="Module to check"
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="">Pick a module…</option>
            {state.modules.map((module) => (
              <option key={module.id} value={module.id}>
                {module.title}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            disabled={!moduleId || running}
            onClick={() => void runModuleCheck()}
          >
            {running ? "Checking…" : "Run module check"}
          </Button>
        </div>
        {moduleReport && <ParityReportView report={moduleReport} />}
      </div>
    </section>
  );
}

function ParityReportView({ report }: { report: ParityReport }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{report.courseTitle}</span>
        <Badge variant={report.inSync ? "default" : "destructive"}>
          {report.inSync
            ? `In sync — ${report.totalUnits} units in every output`
            : `${report.outputs.reduce((sum, output) => sum + output.missing.length, 0)} missing units`}
        </Badge>
        <span className="text-xs text-muted-foreground">{report.totalUnits} units total</span>
      </div>
      <div className="space-y-3">
        {report.outputs.map((output) => (
          <div key={output.output}>
            <p className="text-xs font-semibold">
              {output.output} — {output.present.length} present, {output.missing.length} missing
            </p>
            {output.missing.length > 0 && (
              <ul className="mt-1 space-y-1">
                {output.missing.map((unit) => (
                  <li key={`${unit.kind}-${unit.ref}-${unit.label}`} className="text-xs leading-5">
                    <span
                      className={cn(
                        "mr-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                        "bg-destructive/10 text-destructive",
                      )}
                    >
                      missing
                    </span>
                    <span className="font-medium">{unit.kind}</span> — {unit.label.slice(0, 80)}
                    <span className="text-muted-foreground"> ({unit.ref})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
