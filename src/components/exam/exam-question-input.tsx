import { useMemo } from "react";
import type { Question } from "@/lib/types";
import { shuffleDisplayList, shuffleQuestionDisplay } from "@/lib/question-display";
import { isInteractive } from "@/lib/interactive";
import { InteractiveQuestion } from "@/components/questions/interactive-question";
import { ExamGradeInput } from "@/components/questions/exam-grade-input";
import { decodeCompoundAnswer, encodeCompoundAnswer } from "@/lib/compound-answer";
import { questionTypeDef } from "@/lib/question-types";
import { MathText } from "@/components/math/math-text";
import { cn } from "@/lib/utils";

/**
 * One exam item's answer space: exam-paper layout, but clickable.
 * Handles every question type through the shared shapes — new exam-grade
 * types render from stimulus/table/chart/parts/rubric/numeric payloads, so
 * they work here, in decks and in quizzes from one renderer.
 */
export function StimulusBlock({ question }: { question: Question }) {
  if (!question.stimulus && !question.stimulusTable && !question.stimulusChart) return null;
  const chart = question.stimulusChart;
  const max = chart ? Math.max(...chart.values, 1) : 1;
  return (
    <div className="mb-3 space-y-3">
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

export function ExamQuestionInput({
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
  seed?: string;
}) {
  // Answers shuffled wherever shown (Fred's standing rule), stable per sitting.
  const display = useMemo(
    () => shuffleQuestionDisplay(question, seed ?? question.id),
    [question, seed],
  );

  if (questionTypeDef(question.type).examGrade) {
    return (
      <ExamGradeInput
        question={question}
        value={value}
        onChange={onChange}
        disabled={disabled}
        revealed={revealed}
        seed={seed}
      />
    );
  }

  if (question.parts?.length) {
    const answers = decodeCompoundAnswer(value);
    return (
      <div className="space-y-4">
        <StimulusBlock question={question} />
        {question.parts.map((part, i) => (
          <div key={part.id}>
            <p className="text-[15px] leading-7">
              <span className="font-semibold">({part.label})</span>{" "}
              <MathText text={part.question} />{" "}
              <span className="opacity-60">[{part.points ?? 1}]</span>
            </p>
            {part.options?.length ? (
              <div className="mt-2 space-y-1" role="radiogroup" aria-label={`Part ${part.label}`}>
                {(seed
                  ? shuffleDisplayList(part.options, `${seed}-${question.id}-part-${i}`)
                  : part.options
                ).map((option) => (
                  <label
                    key={option}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-current/5"
                  >
                    <input
                      type="radio"
                      name={`${question.id}-${part.id}`}
                      checked={answers[i] === option}
                      disabled={disabled}
                      onChange={() => {
                        const next = [...answers];
                        next[i] = option;
                        onChange(encodeCompoundAnswer(next));
                      }}
                      className="size-4 shrink-0"
                    />
                    <MathText text={option} />
                  </label>
                ))}
              </div>
            ) : (
              <input
                value={answers[i] ?? ""}
                disabled={disabled}
                onChange={(e) => {
                  const next = [...answers];
                  next[i] = e.target.value;
                  onChange(encodeCompoundAnswer(next));
                }}
                aria-label={`Answer for part ${part.label}`}
                className="mt-1 min-h-11 w-full border-b border-current/40 bg-transparent px-1 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
              />
            )}
          </div>
        ))}
      </div>
    );
  }

  if (isInteractive(question.type)) {
    // Matching/ordering must receive the CANONICAL question (finding 6):
    // shuffleQuestionDisplay permutes pairs/items, and InteractiveQuestion
    // treats what it receives as the answer key (revealed mapping, correct
    // positions) while shuffling display internally. Other interactive
    // types only have options/pool permuted, which is display-only.
    const interactiveQuestion =
      question.type === "matching" || question.type === "ordering" ? question : display;
    return (
      <div>
        <StimulusBlock question={question} />
        <InteractiveQuestion
          key={seed ?? question.id}
          question={interactiveQuestion}
          value={value}
          onChange={onChange}
          disabled={disabled}
          revealed={revealed}
        />
      </div>
    );
  }

  if (question.type === "multiple-choice" || question.type === "true-false") {
    const options = question.type === "true-false" ? ["true", "false"] : (display.options ?? []);
    return (
      <div>
        <StimulusBlock question={question} />
        <div className="space-y-1" role="radiogroup" aria-label={question.question}>
          {options.map((option, i) => (
            <label
              key={option}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-current/5",
                revealed &&
                  option.trim().toLowerCase() === question.answer.trim().toLowerCase() &&
                  "bg-emerald-500/15",
              )}
            >
              <input
                type="radio"
                name={question.id}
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
      </div>
    );
  }

  const long = question.type === "flashcard" || (question.rubric?.length ?? 0) > 0;
  return (
    <div>
      <StimulusBlock question={question} />
      {long ? (
        <textarea
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`Your answer: ${question.question}`}
          rows={6}
          className="w-full bg-transparent px-1 py-2 leading-8 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current [background-image:repeating-linear-gradient(transparent,transparent_31px,currentColor_32px)] [background-size:100%_32px] opacity-100"
          style={{ backgroundBlendMode: "normal" }}
        />
      ) : (
        <div className="flex items-center gap-2">
          <input
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            aria-label={`Your answer: ${question.question}`}
            inputMode={question.numeric ? "decimal" : undefined}
            className="min-h-11 w-full max-w-md border-b border-current/40 bg-transparent px-1 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus:border-current"
          />
          {question.numeric?.unit && <span className="opacity-70">{question.numeric.unit}</span>}
        </div>
      )}
      {question.rubric && (
        <ul className="mt-2 list-disc pl-5 text-sm opacity-80">
          {question.rubric.map((r, i) => (
            <li key={i}>
              {r.criterion} [{r.points}]
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
