import { useMemo, useState } from "react";
import {
  ArrowDown,
  BookOpen,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  Lightbulb,
  RotateCcw,
  X,
} from "lucide-react";
import { MathText } from "@/components/math/math-text";
import { ModuleMarkdownText } from "@/components/module-markdown-lazy";
import { Button } from "@/components/ui/button";
import { CONTENT_BLOCK_LABELS, isContentBlockType } from "@/lib/content-blocks";
import { shuffleDisplayList } from "@/lib/question-display";
import { cn } from "@/lib/utils";
import type {
  BlockChoiceQuestion,
  ChartContent,
  ComparisonTableContent,
  CourseBlock,
  FlowchartContent,
  FormulaContent,
  MindMapContent,
  ReadingPassageContent,
  ScenarioContent,
  TimelineContent,
  VocabularyContent,
  WorkedProblemContent,
} from "@/lib/types";

/* ------------------------------------------------------------------ *
 * Renderer for the ten text/graphic content blocks.
 *
 * One component, three surfaces: course lessons, module reading and
 * shared resources use the interactive screen variant; print papers
 * use the print variant, where every reveal is open and answers are
 * marked (the answer-key form). All state is local; nothing here
 * touches the network. Motion is transform/opacity only through the
 * shared motion tokens, so reduced-motion and Potato Mode govern it.
 * ------------------------------------------------------------------ */

export function ContentBlockView({
  block,
  variant = "screen",
}: {
  block: CourseBlock;
  variant?: "screen" | "print";
}) {
  if (!isContentBlockType(block.type) || !block.content) return null;
  const print = variant === "print";
  return (
    <section
      aria-label={block.title || CONTENT_BLOCK_LABELS[block.type]}
      className={cn(
        print
          ? "rounded-lg border border-border p-4"
          : "panel border-t-4 border-t-primary/50 p-5 sm:p-6",
      )}
    >
      <p
        className={
          print
            ? "mb-1 text-xs font-semibold text-primary"
            : "eyebrow mb-2 inline-flex -rotate-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-primary shadow-sheet"
        }
      >
        {CONTENT_BLOCK_LABELS[block.type]}
      </p>
      {block.title && (
        <h3
          className={
            print
              ? "mb-2 font-sans text-base font-semibold tracking-normal"
              : "mb-2 font-display text-lg font-semibold tracking-tight"
          }
        >
          <MathText text={block.title} />
        </h3>
      )}
      {block.markdown && (
        <ModuleMarkdownText
          markdown={block.markdown}
          variant={print ? "paper" : "screen"}
          className={
            print
              ? "mb-3 text-sm leading-6 text-foreground/90"
              : "mb-4 text-[15px] leading-7 text-foreground/90"
          }
        />
      )}
      {block.type === "timeline" && (
        <TimelineView content={block.content as TimelineContent} print={print} />
      )}
      {block.type === "worked-problem" && (
        <WorkedProblemView content={block.content as WorkedProblemContent} print={print} />
      )}
      {block.type === "comparison-table" && (
        <ComparisonTableView content={block.content as ComparisonTableContent} print={print} />
      )}
      {block.type === "flowchart" && (
        <FlowchartView content={block.content as FlowchartContent} print={print} />
      )}
      {block.type === "chart" && (
        <ChartView blockId={block.id} content={block.content as ChartContent} print={print} />
      )}
      {block.type === "reading-passage" && (
        <ReadingPassageView
          blockId={block.id}
          content={block.content as ReadingPassageContent}
          print={print}
        />
      )}
      {block.type === "vocabulary" && (
        <VocabularyView content={block.content as VocabularyContent} print={print} />
      )}
      {block.type === "formula" && (
        <FormulaView content={block.content as FormulaContent} print={print} />
      )}
      {block.type === "mind-map" && (
        <MindMapView content={block.content as MindMapContent} print={print} />
      )}
      {block.type === "scenario" && (
        <ScenarioView content={block.content as ScenarioContent} print={print} />
      )}
    </section>
  );
}

/* ------------------------------- timeline ------------------------------- */

function TimelineView({ content, print }: { content: TimelineContent; print: boolean }) {
  return (
    <ol
      className={cn(
        "relative ml-2 pl-5",
        print
          ? "space-y-4 border-l-2 border-border"
          : "space-y-4 border-l-2 border-dashed border-primary/45 pl-6",
      )}
    >
      {content.events.map((event, index) => (
        <li
          key={index}
          className={cn(
            "relative",
            !print && "rounded-2xl border border-border bg-surface-2/50 px-4 py-3 shadow-sheet",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "absolute bg-primary",
              print
                ? "-left-[1.65rem] top-1 size-3 rotate-45 rounded-[2px] border-2 border-background"
                : "-left-[2.0625rem] top-4 size-3 rounded-full border-2 border-surface shadow-sheet ring-2 ring-primary/30",
            )}
          />
          <p
            className={cn(
              "font-mono text-xs font-semibold tabular-nums text-primary",
              !print &&
                "inline-block rounded-full bg-primary/10 px-2 py-0.5 ring-1 ring-primary/20",
            )}
          >
            <MathText text={event.date} />
          </p>
          <p className={print ? "font-medium" : "font-display font-semibold"}>
            <MathText text={event.label} />
          </p>
          {event.detail && (
            <p className="text-sm leading-6 text-muted-foreground">
              <MathText text={event.detail} />
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/* ---------------------------- worked problem ---------------------------- */

function WorkedProblemView({ content, print }: { content: WorkedProblemContent; print: boolean }) {
  const [revealed, setRevealed] = useState(print ? content.steps.length : 0);
  const [hintShown, setHintShown] = useState(print);
  const done = revealed >= content.steps.length;
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6">
        <MathText text={content.problem} />
      </p>
      {content.hint &&
        (hintShown ? (
          <p
            className={cn(
              "bg-primary/[0.06] text-sm",
              print ? "rounded-lg bg-primary/5 px-3 py-2" : "rounded-2xl px-4 py-3 leading-6",
            )}
          >
            <Lightbulb className="mr-1.5 inline size-4 text-primary" aria-hidden />
            <MathText text={content.hint} />
          </p>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={() => setHintShown(true)}
          >
            Show hint
          </Button>
        ))}
      <ol className="space-y-2">
        {content.steps.slice(0, revealed).map((step, index) => (
          <li
            key={index}
            className={
              print
                ? "rounded-lg border border-border bg-surface-2/50 px-3 py-2"
                : "panel-quiet px-4 py-3"
            }
          >
            <p className={print ? "text-xs font-semibold text-primary" : "eyebrow mb-1"}>
              <MathText text={step.title || `Step ${index + 1}`} />
            </p>
            <p className="text-sm leading-6">
              <MathText text={step.body} />
            </p>
          </li>
        ))}
      </ol>
      {!print && !done && (
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          onClick={() => setRevealed((n) => Math.min(n + 1, content.steps.length))}
        >
          Reveal step {revealed + 1} of {content.steps.length}
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      )}
      {(done || print) && content.answer && (
        <p
          className={cn(
            "border bg-success/[0.07] text-sm font-medium",
            print
              ? "rounded-lg border-success/50 px-3 py-2"
              : "rounded-2xl border-success/40 px-4 py-3",
          )}
        >
          Answer: <MathText text={content.answer} />
        </p>
      )}
      {!print && done && content.steps.length > 0 && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11"
          onClick={() => setRevealed(0)}
        >
          <RotateCcw className="size-4" aria-hidden /> Hide steps and retry
        </Button>
      )}
    </div>
  );
}

/* --------------------------- comparison table --------------------------- */

function ComparisonTableView({
  content,
  print,
}: {
  content: ComparisonTableContent;
  print: boolean;
}) {
  const [recall, setRecall] = useState(false);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const cellKey = (row: number, col: number) => `${row}:${col}`;
  const toggleCell = (key: string) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div className="space-y-3">
      {!print && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          aria-pressed={recall}
          onClick={() => {
            setRecall((v) => !v);
            setShown(new Set());
          }}
        >
          {recall ? (
            <Eye className="size-4" aria-hidden />
          ) : (
            <EyeOff className="size-4" aria-hidden />
          )}
          {recall ? "Show all cells" : "Hide cells for recall"}
        </Button>
      )}
      <div
        className={cn("overflow-x-auto", !print && "rounded-2xl border border-border shadow-sheet")}
        tabIndex={0}
        role="region"
        aria-label="Comparison table"
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th
                scope="col"
                className={cn(
                  "border border-border px-3 text-left font-semibold",
                  print
                    ? "bg-surface-2/60 py-2"
                    : // The empty corner matches the row-header surface:
                      // bg-foreground painted a bright cream rectangle
                      // in dark mode (ink is near-white there).
                      "bg-surface-2 py-2.5 font-display text-foreground",
                )}
              />
              {content.columns.map((column, index) => (
                <th
                  key={index}
                  scope="col"
                  className={cn(
                    "border border-border px-3 text-left font-semibold",
                    print
                      ? "bg-surface-2/60 py-2"
                      : index % 2 === 0
                        ? "bg-primary/10 py-2.5 font-display"
                        : "bg-accent/10 py-2.5 font-display",
                  )}
                >
                  <MathText text={column} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {content.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <th
                  scope="row"
                  className={cn(
                    "border border-border px-3 text-left font-medium",
                    print ? "py-2" : "bg-surface-2 py-2.5 font-semibold",
                  )}
                >
                  <MathText text={row.label} />
                </th>
                {content.columns.map((_, colIndex) => {
                  const value = row.cells[colIndex] ?? "";
                  const hidden =
                    recall && !print && value !== "" && !shown.has(cellKey(rowIndex, colIndex));
                  return (
                    <td
                      key={colIndex}
                      className={cn(
                        "border border-border px-3 align-top",
                        print
                          ? "py-2"
                          : rowIndex % 2 === 1
                            ? "bg-surface-2/40 py-2.5"
                            : "bg-surface py-2.5",
                      )}
                    >
                      {hidden ? (
                        <button
                          type="button"
                          className="press min-h-11 w-full rounded-xl bg-surface-2 px-2 text-xs font-semibold text-muted-foreground transition-paper hover:bg-surface-hover hover:text-foreground"
                          aria-label={`Reveal ${row.label}, ${content.columns[colIndex]}`}
                          onClick={() => toggleCell(cellKey(rowIndex, colIndex))}
                        >
                          Tap to reveal
                        </button>
                      ) : (
                        <MathText text={value} />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------ flowchart ------------------------------- */

function FlowchartView({ content, print }: { content: FlowchartContent; print: boolean }) {
  return (
    <ol className="flex flex-col items-stretch gap-0 sm:items-center">
      {content.steps.map((step, index) => (
        <li key={index} className="flex flex-col items-stretch sm:items-center">
          {index > 0 && (
            <ArrowDown className="mx-auto my-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <div
            className={cn(
              "w-full max-w-md text-center",
              print ? "border-2 px-4 py-2.5" : "border px-5 py-3 shadow-sheet",
              step.kind === "decision"
                ? cn(
                    "bg-primary/[0.06] [clip-path:polygon(12px_0,calc(100%-12px)_0,100%_50%,calc(100%-12px)_100%,12px_100%,0_50%)]",
                    print ? "border-primary/60" : "border-primary/50 shadow-none",
                  )
                : step.kind === "start" || step.kind === "end"
                  ? print
                    ? "rounded-full border-foreground/40 bg-surface-2/60"
                    : "rounded-full border-input bg-surface-2"
                  : print
                    ? "rounded-lg border-border bg-surface"
                    : "rounded-2xl border-border bg-surface",
            )}
          >
            <p className="text-sm font-medium">
              {step.kind === "decision" && (
                <GitBranch className="mr-1.5 inline size-4 text-primary" aria-hidden />
              )}
              <MathText text={step.label} />
            </p>
            {step.detail && (
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                <MathText text={step.detail} />
              </p>
            )}
            {step.branch && (
              <p className="mt-1 font-mono text-xs text-primary">
                <MathText text={step.branch} />
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------- chart --------------------------------- */

/* Theme chart tokens, not fixed hex: the dark values are lifted so
 * bars/slices keep graphical contrast on night surfaces too. */
const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

/* Printed papers keep the pre-redo fixed palette — print output does not
 * follow the screen redesign (or the app theme). */
const PRINT_CHART_COLORS = [
  "#c1282e",
  "#8a4ada",
  "#1f7a5c",
  "#d97706",
  "#2563eb",
  "#db2777",
  "#0f766e",
  "#7c3aed",
];

function chartColor(index: number, print: boolean): string {
  const palette = print ? PRINT_CHART_COLORS : CHART_COLORS;
  return palette[index % palette.length];
}

function ChartView({
  blockId,
  content,
  print,
}: {
  blockId: string;
  content: ChartContent;
  print: boolean;
}) {
  const total = content.values.reduce((sum, v) => sum + Math.max(v, 0), 0) || 1;
  // Signed bar geometry around a zero baseline: negatives extend left
  // of zero, positives right, and zero is zero width.
  const barMin = Math.min(0, ...content.values);
  const barMax = Math.max(0, ...content.values);
  const barSpan = barMax - barMin || 1;
  const zeroPct = ((0 - barMin) / barSpan) * 100;
  return (
    <div className="space-y-4">
      {content.chartType === "bar" && (
        <div className="space-y-2" role="img" aria-label={chartSummary(content)}>
          {content.labels.map((label, index) => {
            const value = content.values[index] ?? 0;
            const valuePct = ((value - barMin) / barSpan) * 100;
            return (
              <div key={index} className="flex items-center gap-3 text-sm">
                <span className="w-28 shrink-0 truncate text-right font-medium">
                  <MathText text={label} />
                </span>
                <span
                  className={cn(
                    "relative h-6 flex-1 overflow-hidden",
                    print ? "rounded-md bg-muted/50" : "rounded-full bg-surface-2",
                  )}
                >
                  {barMin < 0 && (
                    <span
                      aria-hidden
                      className="absolute inset-y-0 w-px bg-foreground/40"
                      style={{ left: `${zeroPct}%` }}
                    />
                  )}
                  <span
                    className={cn("absolute inset-y-0", print ? "rounded-md" : "rounded-full")}
                    style={{
                      left: `${Math.min(zeroPct, valuePct)}%`,
                      width: `${Math.abs(valuePct - zeroPct)}%`,
                      background: chartColor(index, print),
                    }}
                  />
                </span>
                <span className="w-16 shrink-0 font-mono text-xs tabular-nums">
                  {content.values[index]}
                  {content.unit ? ` ${content.unit}` : ""}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {content.chartType === "line" && <LineChart content={content} print={print} />}
      {content.chartType === "pie" && (
        <div className="flex flex-wrap items-center gap-5">
          <svg
            viewBox="0 0 100 100"
            className="size-36 shrink-0"
            role="img"
            aria-label={chartSummary(content)}
          >
            {pieSlices(content.values, total).map((slice, index) => (
              <path
                key={index}
                d={slice}
                style={{ fill: chartColor(index, print) }}
                stroke="var(--surface)"
                strokeWidth="1"
              />
            ))}
          </svg>
          <ul className="space-y-1 text-sm">
            {content.labels.map((label, index) => (
              <li key={index} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn("size-3 shrink-0", print ? "rounded-[3px]" : "rounded")}
                  style={{ background: chartColor(index, print) }}
                />
                <MathText text={label} />
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {content.values[index]}
                  {content.unit ? ` ${content.unit}` : ""} ·{" "}
                  {Math.round((Math.max(content.values[index], 0) / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(content.questions ?? []).map((question, index) => (
        <ChoiceQuestion
          key={index}
          seed={`${blockId}-chart-${index}`}
          question={question}
          print={print}
        />
      ))}
    </div>
  );
}

function chartSummary(content: ChartContent): string {
  return content.labels
    .map((label, i) => `${label}: ${content.values[i]}${content.unit ? ` ${content.unit}` : ""}`)
    .join(", ");
}

function pieSlices(values: number[], total: number): string[] {
  let angle = -90;
  return values.map((value) => {
    const sweep = (Math.max(value, 0) / total) * 360;
    const start = polar(50, 50, 48, angle);
    angle += sweep;
    const end = polar(50, 50, 48, angle);
    const large = sweep > 180 ? 1 : 0;
    return sweep >= 359.9
      ? `M 50 2 A 48 48 0 1 1 49.9 2 Z`
      : `M 50 50 L ${start.x} ${start.y} A 48 48 0 ${large} 1 ${end.x} ${end.y} Z`;
  });
}

function polar(cx: number, cy: number, r: number, degrees: number) {
  const rad = (degrees * Math.PI) / 180;
  return { x: (cx + r * Math.cos(rad)).toFixed(2), y: (cy + r * Math.sin(rad)).toFixed(2) };
}

function LineChart({ content, print }: { content: ChartContent; print: boolean }) {
  const width = 560;
  const height = 220;
  const pad = 36;
  const min = Math.min(0, ...content.values);
  const max = Math.max(...content.values, min + 1);
  const x = (i: number) => pad + (i / Math.max(content.values.length - 1, 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - min) / (max - min)) * (height - pad * 2);
  const points = content.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      role="img"
      aria-label={chartSummary(content)}
    >
      <line
        x1={pad}
        y1={height - pad}
        x2={width - pad}
        y2={height - pad}
        stroke="currentColor"
        strokeOpacity="0.35"
      />
      <line
        x1={pad}
        y1={pad}
        x2={pad}
        y2={height - pad}
        stroke="currentColor"
        strokeOpacity="0.35"
      />
      <polyline
        points={points}
        fill="none"
        style={{ stroke: chartColor(0, print) }}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {content.values.map((value, index) => (
        <g key={index}>
          <circle cx={x(index)} cy={y(value)} r="4" style={{ fill: chartColor(1, print) }} />
          <text
            x={x(index)}
            y={y(value) - 10}
            textAnchor="middle"
            fontSize="12"
            fill="currentColor"
          >
            {value}
            {content.unit ?? ""}
          </text>
          <text
            x={x(index)}
            y={height - pad + 18}
            textAnchor="middle"
            fontSize="12"
            fill="currentColor"
            opacity="0.7"
          >
            {content.labels[index]}
          </text>
        </g>
      ))}
    </svg>
  );
}

/* --------------------------- choice questions --------------------------- */

function ChoiceQuestion({
  seed,
  question,
  print,
}: {
  seed: string;
  question: BlockChoiceQuestion;
  print: boolean;
}) {
  const options = useMemo(
    () => shuffleDisplayList(question.options, seed),
    [question.options, seed],
  );
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <fieldset
      className={
        print
          ? "rounded-lg border border-border bg-surface-2/40 px-3 py-3"
          : "panel-quiet px-4 py-3"
      }
    >
      <legend className="px-1 text-sm font-medium">
        <MathText text={question.question} />
      </legend>
      <div className="mt-1 space-y-1.5">
        {options.map((option) => {
          const isAnswer = option === question.answer;
          const isPicked = picked === option;
          const revealed = print || picked !== null;
          return (
            <button
              key={option}
              type="button"
              disabled={print}
              aria-pressed={isPicked}
              onClick={() => setPicked(option)}
              className={cn(
                "press flex min-h-11 w-full items-center gap-2 border text-left text-sm transition-paper",
                print ? "rounded-md px-3 py-2" : "rounded-xl px-3.5 py-2.5",
                revealed && isAnswer
                  ? "border-success/60 bg-success/[0.08] font-medium"
                  : revealed && isPicked
                    ? "border-destructive/60 bg-destructive/[0.06]"
                    : print
                      ? "border-border bg-surface"
                      : "border-border bg-surface hover:border-primary/50 hover:bg-surface-2/60",
              )}
            >
              {revealed && isAnswer ? (
                <Check className="size-4 shrink-0 text-success" aria-hidden />
              ) : revealed && isPicked ? (
                <X className="size-4 shrink-0 text-destructive" aria-hidden />
              ) : (
                <span aria-hidden className="size-4 shrink-0" />
              )}
              <MathText text={option} />
              {revealed && isAnswer && <span className="sr-only">(correct answer)</span>}
              {revealed && isPicked && !isAnswer && <span className="sr-only">(incorrect)</span>}
            </button>
          );
        })}
      </div>
      {(print || picked !== null) && (
        <p className="mt-2 text-sm leading-6 text-muted-foreground" role="status">
          {!print &&
            (picked === question.answer ? (
              <span className="font-medium text-success">Correct. </span>
            ) : (
              <span className="font-medium text-destructive">
                Incorrect — the correct answer is <MathText text={question.answer} />.{" "}
              </span>
            ))}
          {question.explanation && <MathText text={question.explanation} />}
        </p>
      )}
    </fieldset>
  );
}

/* ---------------------------- reading passage --------------------------- */

function ReadingPassageView({
  blockId,
  content,
  print,
}: {
  blockId: string;
  content: ReadingPassageContent;
  print: boolean;
}) {
  const lines = content.passage.split("\n");
  const [active, setActive] = useState<number | null>(null);
  const activeQuestion = active !== null ? content.questions?.[active] : undefined;
  return (
    <div className="space-y-4">
      <div
        className={
          print
            ? "rounded-lg border border-border bg-surface-2/40 px-4 py-3"
            : "panel-quiet px-4 py-4 sm:px-5"
        }
      >
        <p
          className={
            print
              ? "mb-2 flex items-center gap-1.5 text-xs font-semibold text-primary"
              : "eyebrow mb-3 flex items-center gap-1.5"
          }
        >
          <BookOpen className="size-4" aria-hidden /> Passage
        </p>
        <ol className="space-y-1 text-sm leading-6">
          {lines.map((line, index) => {
            const lineNumber = (content.lineOffset ?? 0) + index + 1;
            const highlighted =
              activeQuestion?.lineStart !== undefined &&
              lineNumber >= activeQuestion.lineStart &&
              lineNumber <= (activeQuestion.lineEnd ?? activeQuestion.lineStart);
            return (
              <li
                key={index}
                className={cn(
                  "flex gap-3",
                  print ? "rounded px-1" : "rounded-md px-1.5 py-0.5",
                  highlighted && "bg-primary/10",
                )}
              >
                <span
                  aria-hidden
                  className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground"
                >
                  {lineNumber}
                </span>
                <span>
                  <MathText text={line} />
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      {(content.questions ?? []).map((question, index) => (
        <div key={index} onFocus={() => setActive(index)} onClick={() => setActive(index)}>
          {question.lineStart !== undefined && (
            <p className="mb-1 font-mono text-xs text-muted-foreground">
              Lines {question.lineStart}
              {question.lineEnd && question.lineEnd !== question.lineStart
                ? `–${question.lineEnd}`
                : ""}
            </p>
          )}
          <ChoiceQuestion seed={`${blockId}-passage-${index}`} question={question} print={print} />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ vocabulary ------------------------------ */

function VocabularyView({ content, print }: { content: VocabularyContent; print: boolean }) {
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const toggle = (index: number) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  return (
    <ul className="divide-y divide-border">
      {content.entries.map((entry, index) => {
        const isHidden = !print && hidden.has(index);
        return (
          <li key={index} className="py-3 first:pt-0 last:pb-0">
            <p className="font-semibold">
              <MathText text={entry.word} />
              {entry.pronunciation && (
                <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">
                  {entry.pronunciation}
                </span>
              )}
              {!print && (
                <button
                  type="button"
                  className="press ml-3 inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold text-primary transition-paper hover:bg-primary/10"
                  aria-pressed={isHidden}
                  onClick={() => toggle(index)}
                >
                  {isHidden ? (
                    <Eye className="size-3.5" aria-hidden />
                  ) : (
                    <EyeOff className="size-3.5" aria-hidden />
                  )}
                  {isHidden ? "Show meaning" : "Hide meaning"}
                </button>
              )}
            </p>
            {isHidden ? (
              <p className="text-sm text-muted-foreground">Say the meaning out loud, then check.</p>
            ) : (
              <>
                <p className="text-sm leading-6">
                  <MathText text={entry.definition} />
                </p>
                {entry.example && (
                  <p className="text-sm italic leading-6 text-muted-foreground">
                    <MathText text={entry.example} />
                  </p>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------- formula -------------------------------- */

function FormulaView({ content, print }: { content: FormulaContent; print: boolean }) {
  return (
    <div className="space-y-3">
      <p
        className={cn(
          "px-4 text-center text-lg",
          print ? "rounded-lg border border-border bg-surface-2/50 py-4" : "panel-quiet py-5",
        )}
      >
        <MathText text={`$$${content.latex}$$`} />
      </p>
      {content.variables.length > 0 && (
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {content.variables.map((variable, index) => (
            <div key={index} className="flex items-baseline gap-2">
              <dt className="shrink-0 font-medium">
                <MathText text={`$${variable.symbol}$`} />
              </dt>
              <dd className="text-muted-foreground">
                <MathText text={variable.meaning} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {content.example && (
        <p className="text-sm leading-6">
          <span className="font-semibold">Example: </span>
          <MathText text={content.example} />
        </p>
      )}
    </div>
  );
}

/* ------------------------------- mind map ------------------------------- */

function MindMapView({ content, print }: { content: MindMapContent; print: boolean }) {
  return (
    <div className="space-y-4">
      <p
        className={cn(
          "mx-auto w-fit max-w-full rounded-full text-center font-semibold",
          print && "bg-primary/[0.07]",
          print
            ? "border-2 border-primary/60 px-5 py-2"
            : "-rotate-1 border-2 border-surface bg-accent px-6 py-2.5 font-display text-accent-foreground shadow-lift ring-1 ring-accent/40",
        )}
      >
        <MathText text={content.center} />
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {content.branches.map((branch, index) => (
          <li
            key={index}
            className={cn(
              print
                ? "rounded-lg border border-border bg-surface-2/40 px-4 py-3"
                : "rounded-3xl border border-border bg-surface px-4 py-3.5 shadow-sheet transition-paper hover:-translate-y-0.5 hover:shadow-lift",
              !print && (index % 2 === 0 ? "-rotate-[0.4deg]" : "rotate-[0.4deg]"),
            )}
            style={{
              borderTop: `${print ? 4 : 3}px solid ${chartColor(index, print)}`,
            }}
          >
            <p
              className={
                print ? "font-medium" : "flex items-center gap-2 font-display font-semibold"
              }
            >
              {!print && (
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full ring-2 ring-surface"
                  style={{ background: chartColor(index, print) }}
                />
              )}
              <MathText text={branch.label} />
            </p>
            {branch.children && branch.children.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm leading-6 text-muted-foreground">
                {branch.children.map((child, childIndex) => (
                  <li key={childIndex}>
                    <MathText text={child} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------- scenario ------------------------------- */

function ScenarioView({ content, print }: { content: ScenarioContent; print: boolean }) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6">
        <MathText text={content.situation} />
      </p>
      <div className="space-y-2">
        {content.choices.map((choice, index) => {
          const isPicked = picked === index;
          const showOutcome = print || isPicked;
          return (
            <div key={index}>
              <button
                type="button"
                disabled={print}
                aria-pressed={isPicked}
                onClick={() => setPicked(index)}
                className={cn(
                  "press min-h-11 w-full border text-left text-sm font-medium transition-paper",
                  print ? "rounded-md px-3 py-2" : "rounded-xl px-4 py-2.5",
                  isPicked
                    ? print
                      ? "border-primary/70 bg-primary/[0.07]"
                      : "border-primary/60 bg-primary/[0.07] font-semibold"
                    : print
                      ? "border-border bg-surface"
                      : "border-border bg-surface hover:border-primary/50 hover:bg-surface-2/60",
                )}
              >
                <MathText text={choice.label} />
                {print && choice.verdict && (
                  <span className="ml-2 font-mono text-xs text-muted-foreground">
                    ({choice.verdict})
                  </span>
                )}
              </button>
              {showOutcome && (
                <p
                  role="status"
                  className={cn(
                    "mt-1.5 text-sm leading-6",
                    print ? "rounded-lg px-3 py-2" : "rounded-xl px-4 py-3",
                    choice.verdict === "best"
                      ? "bg-success/[0.08]"
                      : choice.verdict === "poor"
                        ? "bg-destructive/[0.06]"
                        : print
                          ? "bg-surface-2/60"
                          : "bg-surface-2",
                  )}
                >
                  <MathText text={choice.outcome} />
                </p>
              )}
            </div>
          );
        })}
      </div>
      {!print && picked !== null && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11"
          onClick={() => setPicked(null)}
        >
          <RotateCcw className="size-4" aria-hidden /> Try another choice
        </Button>
      )}
    </div>
  );
}
