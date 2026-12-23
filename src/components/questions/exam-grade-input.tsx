import { useMemo } from "react";
import type { Question } from "@/lib/types";
import { shuffleArray } from "@/lib/answers";
import { shuffleDisplayList } from "@/lib/question-display";
import {
  decodeCompoundAnswer,
  decodePairAnswer,
  encodeCompoundAnswer,
  encodePairAnswer,
} from "@/lib/compound-answer";
import { MathText } from "@/components/math/math-text";
import { cn } from "@/lib/utils";

/**
 * Renderer for the twenty exam-grade question types (Fred approved all,
 * 21 Dec 2026). One shared input used by the quiz engine, study, course
 * checkpoints and the simulated exam paper — no exam-only orphans.
 * Serialised answers follow lib/interactive.ts conventions.
 */

export const ASSERTION_REASON_OPTIONS = [
  "Both true, and the reason correctly explains the assertion",
  "Both true, but the reason does not explain the assertion",
  "Assertion true, reason false",
  "Assertion false, reason true",
  "Both false",
];

function Stimulus({ question }: { question: Question }) {
  const chart = question.stimulusChart;
  const max = chart ? Math.max(...chart.values, 1) : 1;
  if (!question.stimulus && !question.stimulusTable && !chart && !question.diagram) return null;
  return (
    <div className="mb-3 space-y-3">
      {question.diagram && (
        <div
          className="border border-current/25 p-3 text-[15px] leading-7"
          role="img"
          aria-label={question.diagram}
        >
          <MathText text={question.diagram} />
        </div>
      )}
      {question.stimulus && (
        <div className="border-l-2 border-current/30 pl-3 text-[15px] leading-7 opacity-90">
          <MathText text={question.stimulus} />
        </div>
      )}
      {question.stimulusTable && (
        <div
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          tabIndex={0}
          role="region"
          aria-label="Question table"
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {question.stimulusTable.columns.map((c, i) => (
                  <th
                    key={i}
                    className="border border-current/25 px-2 py-1 text-left font-semibold"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {question.stimulusTable.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} className="border border-current/25 px-2 py-1">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {chart && (
        <div aria-label={`${chart.chartType} chart`} className="space-y-1">
          {chart.labels.map((label, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span className="w-24 shrink-0 truncate">{label}</span>
              <span
                className="h-4 bg-current/60"
                style={{ width: `${Math.max(2, (chart.values[i] / max) * 60)}%` }}
              />
              <span className="tabular-nums">
                {chart.values[i]}
                {chart.unit ? ` ${chart.unit}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ChoiceList({
  name,
  label,
  options,
  value,
  onChange,
  disabled,
  revealed,
  answer,
}: {
  name: string;
  label?: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  revealed?: boolean;
  answer?: string;
}) {
  return (
    <div className="space-y-1" role="radiogroup" aria-label={label ?? "Answer choices"}>
      {options.map((option, i) => (
        <label
          key={option}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-current/5",
            revealed &&
              answer &&
              option.trim().toLowerCase() === answer.trim().toLowerCase() &&
              "bg-emerald-500/15",
          )}
        >
          <input
            type="radio"
            name={name}
            checked={value === option}
            disabled={disabled}
            onChange={() => onChange(option)}
            className="size-4 shrink-0"
          />
          <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>
          <MathText text={option} />
        </label>
      ))}
    </div>
  );
}

export function ExamGradeInput({
  question,
  value,
  onChange,
  disabled,
  revealed,
  seed,
}: {
  question: Question;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  revealed?: boolean;
  /** Sitting seed: a retake reshuffles; without one, shuffle per mount. */
  seed?: string;
}) {
  // Every hook runs unconditionally at the top (finding 8): the diagram
  // labels used to be a useMemo inside the switch, so switching question
  // type on a mounted component changed the hook count and crashed.
  const shuffledOptions = useMemo(
    () =>
      question.options
        ? seed
          ? shuffleDisplayList(question.options, `${seed}-${question.id}-options`)
          : shuffleArray(question.options)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, seed],
  );
  const shuffledTier2Options = useMemo(
    () =>
      question.tier2
        ? seed
          ? shuffleDisplayList(question.tier2.options, `${seed}-${question.id}-tier2`)
          : shuffleArray(question.tier2.options)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, seed],
  );
  const shuffledPartOptions = useMemo(
    () =>
      (question.parts ?? []).map((part, i) =>
        part.options?.length
          ? seed
            ? shuffleDisplayList(part.options, `${seed}-${question.id}-part-${i}`)
            : shuffleArray(part.options)
          : [],
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, seed],
  );
  const diagramLabels = useMemo(
    () => {
      const rights = (question.pairs ?? []).map((pair) => pair.right);
      return seed
        ? shuffleDisplayList(rights, `${seed}-${question.id}-labels`)
        : shuffleArray(rights);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, seed],
  );
  // Ranking opens shuffled, never in canonical (correct) order (finding 9);
  // the stored key in question.items is untouched.
  const rankingInitial = useMemo(
    () => {
      const items = question.items ?? [];
      return seed
        ? shuffleDisplayList(items, `${seed}-${question.id}-ranking`)
        : shuffleDisplayList(items);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, seed],
  );
  const parts = decodeCompoundAnswer(value);

  switch (question.type) {
    case "passage-set":
    case "case-set":
    case "source-analysis":
    case "multi-part": {
      return (
        <div className="space-y-4">
          <Stimulus question={question} />
          {(question.parts ?? []).map((part, i) => (
            <div key={part.id}>
              <p className="text-[15px] leading-7">
                <span className="font-semibold">({part.label})</span>{" "}
                <MathText text={part.question} />{" "}
                <span className="opacity-60">[{part.points ?? 1}]</span>
              </p>
              {part.options?.length ? (
                <ChoiceList
                  name={`${question.id}-${part.id}`}
                  label={part.question}
                  options={shuffledPartOptions[i]?.length ? shuffledPartOptions[i] : part.options}
                  value={parts[i] ?? ""}
                  disabled={disabled}
                  revealed={revealed}
                  answer={part.answer}
                  onChange={(v) => {
                    const next = [...parts];
                    next[i] = v;
                    onChange(encodeCompoundAnswer(next));
                  }}
                />
              ) : (
                <input
                  value={parts[i] ?? ""}
                  disabled={disabled}
                  aria-label={`Answer for part ${part.label}`}
                  onChange={(e) => {
                    const next = [...parts];
                    next[i] = e.target.value;
                    onChange(encodeCompoundAnswer(next));
                  }}
                  className="mt-1 min-h-11 w-full border-b border-current/40 bg-transparent px-1 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
                />
              )}
            </div>
          ))}
        </div>
      );
    }
    case "cloze-passage": {
      const segments = (question.stimulus ?? question.question).split("___");
      return (
        <div className="text-[15px] leading-9">
          {segments.map((segment, i) => (
            <span key={i}>
              <MathText text={segment} />
              {i < segments.length - 1 && (
                <input
                  value={parts[i] ?? ""}
                  disabled={disabled}
                  aria-label={`Blank ${i + 1}`}
                  onChange={(e) => {
                    const next = [...parts];
                    next[i] = e.target.value;
                    onChange(encodeCompoundAnswer(next));
                  }}
                  className="mx-1 min-h-11 w-28 border-b border-current/50 bg-transparent px-1 text-center outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
                />
              )}
            </span>
          ))}
        </div>
      );
    }
    case "table-interpretation":
    case "chart-reading":
    case "error-spotting":
      return (
        <div>
          <Stimulus question={question} />
          <ChoiceList
            name={question.id}
            label={question.question}
            options={
              question.type === "error-spotting" ? (question.options ?? []) : shuffledOptions
            }
            value={value}
            onChange={onChange}
            disabled={disabled}
            revealed={revealed}
            answer={question.answer}
          />
        </div>
      );
    case "assertion-reason":
      return (
        <div>
          <p className="text-[15px] leading-7">
            <span className="font-semibold">Assertion (A):</span>{" "}
            <MathText text={question.assertion ?? ""} />
          </p>
          <p className="mt-1 text-[15px] leading-7">
            <span className="font-semibold">Reason (R):</span>{" "}
            <MathText text={question.reason ?? ""} />
          </p>
          <div className="mt-3">
            <ChoiceList
              name={question.id}
              label={question.question}
              options={ASSERTION_REASON_OPTIONS}
              value={value}
              onChange={onChange}
              disabled={disabled}
              revealed={revealed}
              answer={question.answer}
            />
          </div>
        </div>
      );
    case "computation":
      return (
        <div>
          <Stimulus question={question} />
          <div className="flex items-center gap-2">
            <input
              value={value}
              disabled={disabled}
              inputMode="decimal"
              aria-label={`Numeric answer: ${question.question}`}
              onChange={(e) => onChange(e.target.value)}
              className="min-h-11 w-full max-w-xs border-b border-current/40 bg-transparent px-1 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
            />
            {question.numeric?.unit && <span className="opacity-70">{question.numeric.unit}</span>}
          </div>
        </div>
      );
    case "sentence-correction":
    case "short-response":
    case "essay": {
      const rows = question.type === "essay" ? 10 : question.type === "short-response" ? 4 : 2;
      return (
        <div>
          <Stimulus question={question} />
          <textarea
            value={value}
            disabled={disabled}
            rows={rows}
            aria-label={`Your answer: ${question.question}`}
            onChange={(e) => onChange(e.target.value)}
            className="w-full border-b border-current/30 bg-transparent px-1 py-2 leading-8 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
          />
          {question.rubric && (
            <div className="mt-2 text-sm opacity-80">
              <p className="font-semibold">Marking rubric (self-mark after submitting)</p>
              <ul className="list-disc pl-5">
                {question.rubric.map((r, i) => (
                  <li key={i}>
                    {r.criterion} [{r.points}]
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }
    case "diagram-labelling": {
      const labels = diagramLabels;
      const chosen = new Map(
        decodePairAnswer(value).map((pair) => [pair.left, pair.right] as const),
      );
      return (
        <div>
          <Stimulus question={question} />
          <div className="space-y-2">
            {(question.pairs ?? []).map((pair) => (
              <label
                key={pair.left}
                className="flex min-h-11 flex-wrap items-center gap-2 text-[15px]"
              >
                <span className="font-semibold">{pair.left}</span>
                <select
                  value={chosen.get(pair.left) ?? ""}
                  disabled={disabled}
                  aria-label={`Label for ${pair.left}`}
                  onChange={(e) => {
                    const next = new Map(chosen);
                    next.set(pair.left, e.target.value);
                    onChange(encodePairAnswer([...next].map(([left, right]) => ({ left, right }))));
                  }}
                  className="min-h-11 rounded border border-current/30 bg-transparent px-2"
                >
                  <option value="">Choose label…</option>
                  {labels.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      );
    }
    case "odd-one-out":
      return (
        <div>
          <Stimulus question={question} />
          <ChoiceList
            name={question.id}
            label={question.question}
            options={shuffledOptions}
            value={parts[0] ?? ""}
            disabled={disabled}
            revealed={revealed}
            answer={question.answer}
            onChange={(v) => onChange(encodeCompoundAnswer([v, parts[1] ?? ""]))}
          />
          <label className="mt-3 block text-sm font-medium">
            Justify your choice
            <textarea
              value={parts[1] ?? ""}
              disabled={disabled}
              rows={2}
              onChange={(e) => onChange(encodeCompoundAnswer([parts[0] ?? "", e.target.value]))}
              className="mt-1 w-full border-b border-current/30 bg-transparent px-1 py-2 leading-7 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
            />
          </label>
        </div>
      );
    case "ranking": {
      const items = question.items ?? [];
      const isPermutation =
        parts.length === items.length &&
        JSON.stringify([...parts].sort()) === JSON.stringify([...items].sort());
      const order = isPermutation ? parts : rankingInitial;
      const move = (index: number, dir: -1 | 1) => {
        const next = [...order];
        const target = index + dir;
        if (target < 0 || target >= next.length) return;
        [next[index], next[target]] = [next[target], next[index]];
        onChange(encodeCompoundAnswer(next));
      };
      return (
        <div>
          <Stimulus question={question} />
          <ol className="space-y-1">
            {order.map((item, i) => (
              <li
                key={`${item}-${i}`}
                className="flex min-h-11 items-center gap-2 rounded px-2 py-1 hover:bg-current/5"
              >
                <span className="font-bold tabular-nums">{i + 1}.</span>
                <span className="flex-1">
                  <MathText text={item} />
                </span>
                <button
                  type="button"
                  disabled={disabled || i === 0}
                  aria-label={`Move ${item} up`}
                  onClick={() => move(i, -1)}
                  className="min-h-11 min-w-11 rounded border border-current/25"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={disabled || i === order.length - 1}
                  aria-label={`Move ${item} down`}
                  onClick={() => move(i, 1)}
                  className="min-h-11 min-w-11 rounded border border-current/25"
                >
                  ↓
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-1 text-xs opacity-70">
            Partial credit for pairs in the correct relative order.
          </p>
        </div>
      );
    }
    case "two-tier":
      return (
        <div className="space-y-4">
          <Stimulus question={question} />
          <ChoiceList
            name={`${question.id}-tier1`}
            label={question.question}
            options={shuffledOptions}
            value={parts[0] ?? ""}
            disabled={disabled}
            revealed={revealed}
            answer={question.answer}
            onChange={(v) => onChange(encodeCompoundAnswer([v, parts[1] ?? ""]))}
          />
          {question.tier2 && (
            <div>
              <p className="text-[15px] font-medium leading-7">
                <MathText text={question.tier2.question} />
              </p>
              <ChoiceList
                name={`${question.id}-tier2`}
                label={question.tier2.question}
                options={shuffledTier2Options}
                value={parts[1] ?? ""}
                disabled={disabled}
                revealed={revealed}
                answer={question.tier2.answer}
                onChange={(v) => onChange(encodeCompoundAnswer([parts[0] ?? "", v]))}
              />
            </div>
          )}
        </div>
      );
    case "confidence-mc":
      return (
        <div>
          <Stimulus question={question} />
          <ChoiceList
            name={question.id}
            label={question.question}
            options={shuffledOptions}
            value={parts[0] ?? ""}
            disabled={disabled}
            revealed={revealed}
            answer={question.answer}
            onChange={(v) => onChange(encodeCompoundAnswer([v, parts[1] ?? "2"]))}
          />
          <fieldset className="mt-3">
            <legend className="text-sm font-medium">How confident are you?</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {[
                ["1", "Guessing"],
                ["2", "Fairly sure"],
                ["3", "Certain"],
              ].map(([level, label]) => (
                <label
                  key={level}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-current/25 px-3 text-sm"
                >
                  <input
                    type="radio"
                    name={`${question.id}-confidence`}
                    checked={(parts[1] ?? "2") === level}
                    disabled={disabled}
                    onChange={() => onChange(encodeCompoundAnswer([parts[0] ?? "", level]))}
                    className="size-4"
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs opacity-70">
              Confidence weights the mark: certain and right earns most; certain and wrong earns
              least.
            </p>
          </fieldset>
        </div>
      );
    case "grid-selection": {
      const grid = question.grid;
      if (!grid) return null;
      let selected: string[] = [];
      try {
        const parsed: unknown = JSON.parse(value);
        selected = Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        selected = [];
      }
      const toggle = (cell: string) => {
        const next = selected.includes(cell)
          ? selected.filter((c) => c !== cell)
          : [...selected, cell];
        onChange(JSON.stringify(next));
      };
      return (
        <div>
          <Stimulus question={question} />
          <div
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            tabIndex={0}
            role="region"
            aria-label="Answer grid"
          >
            <table className="border-collapse text-sm">
              <thead>
                <tr>
                  <th className="border border-current/25 px-2 py-1" />
                  {grid.columns.map((col) => (
                    <th key={col} className="border border-current/25 px-2 py-1 font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((row) => (
                  <tr key={row}>
                    <th className="border border-current/25 px-2 py-1 text-left font-semibold">
                      {row}
                    </th>
                    {grid.columns.map((col) => {
                      const cell = `${row} × ${col}`;
                      return (
                        <td key={col} className="border border-current/25 p-0 text-center">
                          <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              checked={selected.includes(cell)}
                              disabled={disabled}
                              aria-label={cell}
                              onChange={() => toggle(cell)}
                              className="size-5"
                            />
                          </label>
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
    case "practical-task": {
      let checked: number[] = [];
      try {
        const parsed: unknown = JSON.parse(value);
        checked = Array.isArray(parsed) ? parsed.map(Number) : [];
      } catch {
        checked = [];
      }
      return (
        <div>
          <Stimulus question={question} />
          <p className="text-sm opacity-80">
            Do the task, then honestly tick each step you completed.
          </p>
          <div className="mt-2 space-y-1">
            {(question.checklist ?? []).map((item, i) => (
              <label
                key={i}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-current/5"
              >
                <input
                  type="checkbox"
                  checked={checked.includes(i)}
                  disabled={disabled}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...checked, i]
                      : checked.filter((c) => c !== i);
                    onChange(JSON.stringify(next));
                  }}
                  className="size-5 shrink-0"
                />
                <span className="flex-1">
                  <MathText text={item.step} />
                </span>
                <span className="opacity-60">[{item.points}]</span>
              </label>
            ))}
          </div>
        </div>
      );
    }
    default:
      return null;
  }
}
