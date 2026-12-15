import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  addComparisonColumn,
  isContentBlockType,
  removeComparisonColumn,
  withEditedOptions,
} from "@/lib/content-blocks";
import type {
  BlockChoiceQuestion,
  ChartContent,
  ComparisonTableContent,
  ContentBlockData,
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
 * Structured form editor for the ten text/graphic content blocks.
 * Shared by the module editor and the course lesson editor; each
 * block edits its typed payload with add/remove row controls.
 * ------------------------------------------------------------------ */

export function ContentBlockEditor({
  block,
  onChange,
}: {
  block: CourseBlock;
  onChange: (patch: Partial<CourseBlock>) => void;
}) {
  if (!isContentBlockType(block.type) || !block.content) return null;
  const set = (content: ContentBlockData) => onChange({ content });
  return (
    <div className="space-y-4">
      <Field
        label="Block title"
        value={block.title ?? ""}
        onChange={(v) => onChange({ title: v })}
        placeholder="Block title"
      />
      <Field
        label="Intro line (optional)"
        value={block.markdown ?? ""}
        onChange={(v) => onChange({ markdown: v })}
        placeholder="Optional one-line intro"
      />
      {block.type === "timeline" && (
        <TimelineEditor content={block.content as TimelineContent} onChange={set} />
      )}
      {block.type === "worked-problem" && (
        <WorkedProblemEditor content={block.content as WorkedProblemContent} onChange={set} />
      )}
      {block.type === "comparison-table" && (
        <ComparisonTableEditor content={block.content as ComparisonTableContent} onChange={set} />
      )}
      {block.type === "flowchart" && (
        <FlowchartEditor content={block.content as FlowchartContent} onChange={set} />
      )}
      {block.type === "chart" && (
        <ChartEditor content={block.content as ChartContent} onChange={set} />
      )}
      {block.type === "reading-passage" && (
        <ReadingPassageEditor content={block.content as ReadingPassageContent} onChange={set} />
      )}
      {block.type === "vocabulary" && (
        <VocabularyEditor content={block.content as VocabularyContent} onChange={set} />
      )}
      {block.type === "formula" && (
        <FormulaEditor content={block.content as FormulaContent} onChange={set} />
      )}
      {block.type === "mind-map" && (
        <MindMapEditor content={block.content as MindMapContent} onChange={set} />
      )}
      {block.type === "scenario" && (
        <ScenarioEditor content={block.content as ScenarioContent} onChange={set} />
      )}
    </div>
  );
}

/* ------------------------------ primitives ------------------------------ */

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

function AreaField({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  onBlur?: () => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        rows={rows}
      />
    </div>
  );
}

/** Labelled select: the visible label is programmatically associated. */
function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[var(--control-h)] w-full rounded-lg border border-input bg-surface px-4 py-2 text-base font-medium transition-paper hover:border-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 sm:text-[15px]"
      >
        {children}
      </select>
    </div>
  );
}

function RowShell({
  label,
  onRemove,
  removeLabel,
  children,
}: {
  label: string;
  onRemove?: () => void;
  removeLabel: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="panel-quiet space-y-3 p-4">
      <legend className="eyebrow rounded-full bg-surface-2 px-2 py-0.5">
        {label}
        {onRemove && (
          <button
            type="button"
            aria-label={removeLabel}
            className="press ml-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full align-middle text-muted-foreground transition-paper hover:bg-destructive/10 hover:text-destructive"
            onClick={onRemove}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        )}
      </legend>
      {children}
    </fieldset>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={onClick}>
      <Plus className="size-4" aria-hidden /> {label}
    </Button>
  );
}

const lines = (value: string) => value.split("\n");
const joinLines = (values: string[]) => values.join("\n");

/* ------------------------------- timeline ------------------------------- */

function TimelineEditor({
  content,
  onChange,
}: {
  content: TimelineContent;
  onChange: (c: TimelineContent) => void;
}) {
  const patch = (index: number, p: Partial<TimelineContent["events"][number]>) =>
    onChange({ events: content.events.map((e, i) => (i === index ? { ...e, ...p } : e)) });
  return (
    <div className="space-y-3">
      {content.events.map((event, index) => (
        <RowShell
          key={index}
          label={`Event ${index + 1}`}
          removeLabel={`Remove event ${index + 1}`}
          onRemove={
            content.events.length > 2
              ? () => onChange({ events: content.events.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <Field label="Date" value={event.date} onChange={(v) => patch(index, { date: v })} />
            <Field label="Label" value={event.label} onChange={(v) => patch(index, { label: v })} />
          </div>
          <Field
            label="Detail (optional)"
            value={event.detail ?? ""}
            onChange={(v) => patch(index, { detail: v })}
          />
        </RowShell>
      ))}
      <AddButton
        label="Add event"
        onClick={() => onChange({ events: [...content.events, { date: "", label: "" }] })}
      />
    </div>
  );
}

/* ---------------------------- worked problem ---------------------------- */

function WorkedProblemEditor({
  content,
  onChange,
}: {
  content: WorkedProblemContent;
  onChange: (c: WorkedProblemContent) => void;
}) {
  const patchStep = (index: number, p: Partial<WorkedProblemContent["steps"][number]>) =>
    onChange({
      ...content,
      steps: content.steps.map((s, i) => (i === index ? { ...s, ...p } : s)),
    });
  return (
    <div className="space-y-3">
      <AreaField
        label="Problem"
        value={content.problem}
        onChange={(v) => onChange({ ...content, problem: v })}
      />
      <Field
        label="Hint (optional)"
        value={content.hint ?? ""}
        onChange={(v) => onChange({ ...content, hint: v })}
      />
      {content.steps.map((step, index) => (
        <RowShell
          key={index}
          label={`Step ${index + 1}`}
          removeLabel={`Remove step ${index + 1}`}
          onRemove={
            content.steps.length > 1
              ? () => onChange({ ...content, steps: content.steps.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <Field
            label="Step title (optional)"
            value={step.title ?? ""}
            onChange={(v) => patchStep(index, { title: v })}
          />
          <AreaField
            label="Step body"
            value={step.body}
            onChange={(v) => patchStep(index, { body: v })}
            rows={2}
          />
        </RowShell>
      ))}
      <AddButton
        label="Add step"
        onClick={() => onChange({ ...content, steps: [...content.steps, { title: "", body: "" }] })}
      />
      <Field
        label="Final answer (optional)"
        value={content.answer ?? ""}
        onChange={(v) => onChange({ ...content, answer: v })}
      />
    </div>
  );
}

/* --------------------------- comparison table --------------------------- */

function ComparisonTableEditor({
  content,
  onChange,
}: {
  content: ComparisonTableContent;
  onChange: (c: ComparisonTableContent) => void;
}) {
  return (
    <div className="space-y-3">
      {/* Explicit column controls: renaming a heading never removes a
          column, and removing one removes its cells from every row —
          neighbours never shift into the removed column's place. */}
      {content.columns.map((column, colIndex) => (
        <div key={colIndex} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field
              label={`Column ${colIndex + 1} heading`}
              value={column}
              onChange={(v) =>
                onChange({
                  ...content,
                  columns: content.columns.map((c, i) => (i === colIndex ? v : c)),
                })
              }
            />
          </div>
          {content.columns.length > 2 && (
            <button
              type="button"
              aria-label={`Remove column ${column || colIndex + 1}`}
              className="press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-paper hover:bg-destructive/10 hover:text-destructive"
              onClick={() => onChange(removeComparisonColumn(content, colIndex))}
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
      ))}
      {content.columns.length < 5 && (
        <AddButton label="Add column" onClick={() => onChange(addComparisonColumn(content))} />
      )}
      {content.rows.map((row, rowIndex) => (
        <RowShell
          key={rowIndex}
          label={`Row ${rowIndex + 1}`}
          removeLabel={`Remove row ${rowIndex + 1}`}
          onRemove={
            content.rows.length > 1
              ? () => onChange({ ...content, rows: content.rows.filter((_, i) => i !== rowIndex) })
              : undefined
          }
        >
          <Field
            label="Trait"
            value={row.label}
            onChange={(v) =>
              onChange({
                ...content,
                rows: content.rows.map((r, i) => (i === rowIndex ? { ...r, label: v } : r)),
              })
            }
          />
          {content.columns.map((column, colIndex) => (
            <Field
              key={colIndex}
              label={column || `Column ${colIndex + 1}`}
              value={row.cells[colIndex] ?? ""}
              onChange={(v) =>
                onChange({
                  ...content,
                  rows: content.rows.map((r, i) =>
                    i === rowIndex
                      ? { ...r, cells: r.cells.map((c, j) => (j === colIndex ? v : c)) }
                      : r,
                  ),
                })
              }
            />
          ))}
        </RowShell>
      ))}
      <AddButton
        label="Add row"
        onClick={() =>
          onChange({
            ...content,
            rows: [...content.rows, { label: "", cells: content.columns.map(() => "") }],
          })
        }
      />
    </div>
  );
}

/* ------------------------------ flowchart ------------------------------- */

function FlowchartEditor({
  content,
  onChange,
}: {
  content: FlowchartContent;
  onChange: (c: FlowchartContent) => void;
}) {
  const patch = (index: number, p: Partial<FlowchartContent["steps"][number]>) =>
    onChange({ steps: content.steps.map((s, i) => (i === index ? { ...s, ...p } : s)) });
  return (
    <div className="space-y-3">
      {content.steps.map((step, index) => (
        <RowShell
          key={index}
          label={`Step ${index + 1}`}
          removeLabel={`Remove step ${index + 1}`}
          onRemove={
            content.steps.length > 1
              ? () => onChange({ steps: content.steps.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <Field label="Label" value={step.label} onChange={(v) => patch(index, { label: v })} />
          <SelectField
            label="Kind"
            value={step.kind ?? "step"}
            onChange={(v) => patch(index, { kind: v as FlowchartContent["steps"][number]["kind"] })}
          >
            <option value="start">Start</option>
            <option value="step">Step</option>
            <option value="decision">Decision</option>
            <option value="end">End</option>
          </SelectField>
          <Field
            label="Detail (optional)"
            value={step.detail ?? ""}
            onChange={(v) => patch(index, { detail: v })}
          />
          {step.kind === "decision" && (
            <Field
              label="Branches (e.g. Yes → continue · No → review)"
              value={step.branch ?? ""}
              onChange={(v) => patch(index, { branch: v })}
            />
          )}
        </RowShell>
      ))}
      <AddButton
        label="Add step"
        onClick={() => onChange({ steps: [...content.steps, { label: "", kind: "step" }] })}
      />
    </div>
  );
}

/* ------------------------- choice question editor ------------------------ */

function ChoiceQuestionsEditor({
  questions,
  onChange,
  withLines,
}: {
  questions: (BlockChoiceQuestion & { lineStart?: number; lineEnd?: number })[];
  onChange: (q: (BlockChoiceQuestion & { lineStart?: number; lineEnd?: number })[]) => void;
  withLines?: boolean;
}) {
  const patch = (index: number, p: Partial<(typeof questions)[number]>) =>
    onChange(questions.map((q, i) => (i === index ? { ...q, ...p } : q)));
  return (
    <div className="space-y-3">
      {questions.map((question, index) => (
        <RowShell
          key={index}
          label={`Question ${index + 1}`}
          removeLabel={`Remove question ${index + 1}`}
          onRemove={() => onChange(questions.filter((_, i) => i !== index))}
        >
          <Field
            label="Question"
            value={question.question}
            onChange={(v) => patch(index, { question: v })}
          />
          <AreaField
            label="Options (one per line; the app shuffles them)"
            value={joinLines(question.options)}
            onChange={(v) =>
              onChange(questions.map((q, i) => (i === index ? withEditedOptions(q, lines(v)) : q)))
            }
            rows={3}
          />
          <SelectField
            label="Correct answer"
            value={question.answer}
            onChange={(v) => patch(index, { answer: v })}
          >
            {question.options.filter(Boolean).map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </SelectField>
          {withLines && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field
                label="Line from (optional)"
                value={question.lineStart?.toString() ?? ""}
                onChange={(v) => patch(index, { lineStart: Number(v) || undefined })}
              />
              <Field
                label="Line to (optional)"
                value={question.lineEnd?.toString() ?? ""}
                onChange={(v) => patch(index, { lineEnd: Number(v) || undefined })}
              />
            </div>
          )}
          <Field
            label="Explanation (optional)"
            value={question.explanation ?? ""}
            onChange={(v) => patch(index, { explanation: v })}
          />
        </RowShell>
      ))}
      <AddButton
        label="Add question"
        onClick={() =>
          onChange([...questions, { question: "", options: ["", ""], answer: "", explanation: "" }])
        }
      />
    </div>
  );
}

/* -------------------------------- chart --------------------------------- */

function ChartEditor({
  content,
  onChange,
}: {
  content: ChartContent;
  onChange: (c: ChartContent) => void;
}) {
  return (
    <div className="space-y-3">
      <SelectField
        label="Chart type"
        value={content.chartType}
        onChange={(v) => onChange({ ...content, chartType: v as ChartContent["chartType"] })}
      >
        <option value="bar">Bar</option>
        <option value="line">Line</option>
        <option value="pie">Pie</option>
      </SelectField>
      <AreaField
        label="Labels (one per line)"
        value={joinLines(content.labels)}
        onChange={(v) => onChange({ ...content, labels: lines(v) })}
        rows={3}
      />
      <ChartValuesField
        values={content.values}
        onCommit={(values) => onChange({ ...content, values })}
      />
      <Field
        label="Unit (optional)"
        value={content.unit ?? ""}
        onChange={(v) => onChange({ ...content, unit: v })}
      />
      <ChoiceQuestionsEditor
        questions={content.questions ?? []}
        onChange={(questions) => onChange({ ...content, questions })}
      />
    </div>
  );
}

/**
 * Chart values stay as a text draft while typing — converting on every
 * keystroke would rewrite "-" to 0 and "1." to 1, making negative and
 * decimal entry impossible. Numbers commit on blur; incomplete or
 * non-numeric lines commit as 0, matching the old paste behaviour.
 */
function ChartValuesField({
  values,
  onCommit,
}: {
  values: number[];
  onCommit: (values: number[]) => void;
}) {
  const [draft, setDraft] = useState(() => joinLines(values.map(String)));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(joinLines(values.map(String)));
  }, [values]);
  return (
    <div
      onFocus={() => {
        focused.current = true;
      }}
    >
      <AreaField
        label="Values (one number per line, same order as labels)"
        value={draft}
        onChange={setDraft}
        onBlur={() => {
          focused.current = false;
          const parsed = lines(draft).map((n) => {
            const value = Number(n.trim());
            return n.trim() !== "" && Number.isFinite(value) ? value : 0;
          });
          setDraft(joinLines(parsed.map(String)));
          onCommit(parsed);
        }}
        rows={3}
      />
    </div>
  );
}

/* ---------------------------- reading passage --------------------------- */

function ReadingPassageEditor({
  content,
  onChange,
}: {
  content: ReadingPassageContent;
  onChange: (c: ReadingPassageContent) => void;
}) {
  return (
    <div className="space-y-3">
      <AreaField
        label="Passage (one line per row; lines are numbered)"
        value={content.passage}
        onChange={(v) => onChange({ ...content, passage: v })}
        rows={6}
      />
      <ChoiceQuestionsEditor
        withLines
        questions={content.questions ?? []}
        onChange={(questions) => onChange({ ...content, questions })}
      />
    </div>
  );
}

/* ------------------------------ vocabulary ------------------------------ */

function VocabularyEditor({
  content,
  onChange,
}: {
  content: VocabularyContent;
  onChange: (c: VocabularyContent) => void;
}) {
  const patch = (index: number, p: Partial<VocabularyContent["entries"][number]>) =>
    onChange({ entries: content.entries.map((e, i) => (i === index ? { ...e, ...p } : e)) });
  return (
    <div className="space-y-3">
      {content.entries.map((entry, index) => (
        <RowShell
          key={index}
          label={`Word ${index + 1}`}
          removeLabel={`Remove word ${index + 1}`}
          onRemove={
            content.entries.length > 1
              ? () => onChange({ entries: content.entries.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Word" value={entry.word} onChange={(v) => patch(index, { word: v })} />
            <Field
              label="Pronunciation (optional)"
              value={entry.pronunciation ?? ""}
              onChange={(v) => patch(index, { pronunciation: v })}
            />
          </div>
          <Field
            label="Definition"
            value={entry.definition}
            onChange={(v) => patch(index, { definition: v })}
          />
          <Field
            label="Example (optional)"
            value={entry.example ?? ""}
            onChange={(v) => patch(index, { example: v })}
          />
        </RowShell>
      ))}
      <AddButton
        label="Add word"
        onClick={() => onChange({ entries: [...content.entries, { word: "", definition: "" }] })}
      />
    </div>
  );
}

/* ------------------------------- formula -------------------------------- */

function FormulaEditor({
  content,
  onChange,
}: {
  content: FormulaContent;
  onChange: (c: FormulaContent) => void;
}) {
  const patch = (index: number, p: Partial<FormulaContent["variables"][number]>) =>
    onChange({
      ...content,
      variables: content.variables.map((v, i) => (i === index ? { ...v, ...p } : v)),
    });
  return (
    <div className="space-y-3">
      <Field
        label="Formula (LaTeX, no $ delimiters)"
        value={content.latex}
        onChange={(v) => onChange({ ...content, latex: v })}
        placeholder="v = \frac{d}{t}"
      />
      {content.variables.map((variable, index) => (
        <RowShell
          key={index}
          label={`Variable ${index + 1}`}
          removeLabel={`Remove variable ${index + 1}`}
          onRemove={() =>
            onChange({ ...content, variables: content.variables.filter((_, i) => i !== index) })
          }
        >
          <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
            <Field
              label="Symbol"
              value={variable.symbol}
              onChange={(v) => patch(index, { symbol: v })}
            />
            <Field
              label="Meaning"
              value={variable.meaning}
              onChange={(v) => patch(index, { meaning: v })}
            />
          </div>
        </RowShell>
      ))}
      <AddButton
        label="Add variable"
        onClick={() =>
          onChange({ ...content, variables: [...content.variables, { symbol: "", meaning: "" }] })
        }
      />
      <AreaField
        label="Worked example (optional)"
        value={content.example ?? ""}
        onChange={(v) => onChange({ ...content, example: v })}
        rows={2}
      />
    </div>
  );
}

/* ------------------------------- mind map ------------------------------- */

function MindMapEditor({
  content,
  onChange,
}: {
  content: MindMapContent;
  onChange: (c: MindMapContent) => void;
}) {
  const patch = (index: number, p: Partial<MindMapContent["branches"][number]>) =>
    onChange({
      ...content,
      branches: content.branches.map((b, i) => (i === index ? { ...b, ...p } : b)),
    });
  return (
    <div className="space-y-3">
      <Field
        label="Center idea"
        value={content.center}
        onChange={(v) => onChange({ ...content, center: v })}
      />
      {content.branches.map((branch, index) => (
        <RowShell
          key={index}
          label={`Branch ${index + 1}`}
          removeLabel={`Remove branch ${index + 1}`}
          onRemove={
            content.branches.length > 1
              ? () =>
                  onChange({ ...content, branches: content.branches.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <Field
            label="Branch label"
            value={branch.label}
            onChange={(v) => patch(index, { label: v })}
          />
          <AreaField
            label="Details (one per line)"
            value={joinLines(branch.children ?? [])}
            onChange={(v) => patch(index, { children: lines(v) })}
            rows={3}
          />
        </RowShell>
      ))}
      <AddButton
        label="Add branch"
        onClick={() =>
          onChange({ ...content, branches: [...content.branches, { label: "", children: [] }] })
        }
      />
    </div>
  );
}

/* ------------------------------- scenario ------------------------------- */

function ScenarioEditor({
  content,
  onChange,
}: {
  content: ScenarioContent;
  onChange: (c: ScenarioContent) => void;
}) {
  const patch = (index: number, p: Partial<ScenarioContent["choices"][number]>) =>
    onChange({
      ...content,
      choices: content.choices.map((c, i) => (i === index ? { ...c, ...p } : c)),
    });
  return (
    <div className="space-y-3">
      <AreaField
        label="Situation"
        value={content.situation}
        onChange={(v) => onChange({ ...content, situation: v })}
      />
      {content.choices.map((choice, index) => (
        <RowShell
          key={index}
          label={`Choice ${index + 1}`}
          removeLabel={`Remove choice ${index + 1}`}
          onRemove={
            content.choices.length > 2
              ? () =>
                  onChange({ ...content, choices: content.choices.filter((_, i) => i !== index) })
              : undefined
          }
        >
          <Field label="Choice" value={choice.label} onChange={(v) => patch(index, { label: v })} />
          <AreaField
            label="Outcome"
            value={choice.outcome}
            onChange={(v) => patch(index, { outcome: v })}
            rows={2}
          />
          <SelectField
            label="Verdict"
            value={choice.verdict ?? "okay"}
            onChange={(v) =>
              patch(index, {
                verdict: v as ScenarioContent["choices"][number]["verdict"],
              })
            }
          >
            <option value="best">Best</option>
            <option value="okay">Okay</option>
            <option value="poor">Poor</option>
          </SelectField>
        </RowShell>
      ))}
      <AddButton
        label="Add choice"
        onClick={() =>
          onChange({ ...content, choices: [...content.choices, { label: "", outcome: "" }] })
        }
      />
    </div>
  );
}
