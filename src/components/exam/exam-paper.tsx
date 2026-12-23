import { useMemo, type CSSProperties } from "react";
import type { Exam, ExamAttemptItem } from "@/lib/exams";
import { examTotalPoints } from "@/lib/exams";
import { documentThemeStyle } from "@/lib/document-themes";
import { EXAM_THEMES } from "@/lib/exam-print";
import { displayAnswer } from "@/lib/interactive";
import { shuffleQuestionDisplay } from "@/lib/question-display";
import { MathText } from "@/components/math/math-text";
import { ExamQuestionInput } from "./exam-question-input";
import { cn } from "@/lib/utils";

/** Own-property read: a question id like "toString"/"__proto__" must not
 *  resolve through Object.prototype into a function (finding 24). */
const own = <T,>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

/** Preserve fractional marks (0.25 stays 0.25, finding 26), trim float dust. */
const formatMarks = (value: number): string => String(Math.round(value * 1e6) / 1e6);

/**
 * The simulated paper: exam-paper layout, but clickable. On screen it wears
 * the exam's doc theme (all EXAM_THEMES; dark app = box matches background
 * exactly, per Fred's dark-mode rule via documentThemeStyle). In print mode
 * it is always light paper, whatever the app mode.
 */
export function ExamPaper({
  exam,
  answers,
  onAnswer,
  submitted,
  items,
  selfMarks,
  onSelfMark,
  mode = "screen",
  showAnswerKey = false,
  studentName,
  seed,
  layout = "standard",
  columns = 1,
}: {
  exam: Exam;
  answers: Record<string, string>;
  onAnswer?: (questionId: string, value: string) => void;
  submitted?: boolean;
  items?: ExamAttemptItem[];
  selfMarks?: Record<string, number>;
  onSelfMark?: (questionId: string, fraction: number) => void;
  mode?: "screen" | "paper";
  showAnswerKey?: boolean;
  studentName?: string;
  seed?: string;
  layout?: "standard" | "academic";
  /** Paper-mode question flow: 2 = newspaper columns under each full-width section heading. Screen sitting always stays single-column. */
  columns?: 1 | 2;
}) {
  const theme = exam.theme ?? "classic";
  const style = useMemo(() => {
    const documentStyle = documentThemeStyle(theme, mode === "paper" ? "paper" : "screen");
    if (layout !== "academic") return documentStyle;
    return {
      ...documentStyle,
      "--document-body-font": 'Georgia, Cambria, "Times New Roman", serif',
      "--document-heading-font": 'Georgia, Cambria, "Times New Roman", serif',
    } as CSSProperties;
  }, [theme, mode, layout]);
  const total = examTotalPoints(exam);
  const itemById = new Map((items ?? []).map((i) => [i.questionId, i]));
  let number = 0;

  return (
    <article
      className={cn(
        "exam-sheet mx-auto w-full max-w-[820px] px-5 py-8 sm:px-10",
        // Paper mode: the studio sheet owns ALL geometry (size +
        // margins); the article adds no padding of its own, on screen
        // or in print, so preview content width == print content width.
        mode === "paper" && "bg-white text-black px-0 py-0 sm:px-0 print:max-w-none print:p-0",
        layout === "academic" && "exam-sheet-academic",
      )}
      style={{ ...style, fontFamily: "var(--document-body-font)" }}
      data-exam-theme={theme}
      data-paper-layout={layout}
      data-columns={columns}
      aria-label={`${exam.title} exam paper`}
    >
      {/* div, not header: global print CSS hides <header> (app chrome). */}
      <div
        className={cn("pb-5 text-center", layout === "academic" && "text-left")}
        style={{ borderBottom: "var(--document-rule-width, 2px) solid var(--document-ink)" }}
      >
        {layout === "academic" ? (
          <div className="exam-academic-masthead flex items-center justify-between gap-3 border-b pb-2 text-[0.68em] font-semibold uppercase tracking-[0.16em]">
            <span>Knowly · Learning Paper</span>
            <span>{exam.subject || "Exam paper"}</span>
          </div>
        ) : (
          <p>
            <span
              className="inline-block px-3 py-1 text-xs font-semibold"
              style={{
                background: "var(--document-accent-block, var(--document-accent))",
                color: "var(--document-accent-block-ink, var(--document-page))",
                fontFamily: "var(--document-mono-font)",
              }}
            >
              {exam.subject}
            </span>
          </p>
        )}
        <h1
          className={cn(
            "mt-3 text-3xl font-bold leading-tight",
            layout === "academic" && "mt-2 text-2xl font-semibold",
          )}
          style={{ fontFamily: "var(--document-heading-font)" }}
        >
          {exam.title}
        </h1>
        <div
          className={cn(
            "mt-4 grid gap-2 text-left text-sm sm:grid-cols-3",
            layout === "academic" && "mt-2 gap-x-4 gap-y-1 text-xs",
          )}
        >
          <p>
            Name:{" "}
            <span className="inline-block min-w-32 border-b border-current/50">
              {studentName ?? "\u00a0"}
            </span>
          </p>
          <p>
            Date:{" "}
            <span className="inline-block min-w-24 border-b border-current/50">{"\u00a0"}</span>
          </p>
          <p className="sm:text-right">
            Score:{" "}
            <span className="inline-block min-w-16 border-b border-current/50 text-center">
              {submitted && items
                ? `${formatMarks(items.reduce((s, i) => s + i.earned, 0))} / ${formatMarks(total)}`
                : `\u00a0 / ${formatMarks(total)}`}
            </span>
          </p>
        </div>
        <p
          className={cn("mt-3 text-sm", layout === "academic" && "mt-2 text-xs")}
          style={{
            fontFamily:
              layout === "academic" ? "var(--document-heading-font)" : "var(--document-mono-font)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {exam.timeLimitMinutes ? `Time allowed: ${exam.timeLimitMinutes} minutes · ` : ""}
          {formatMarks(total)} marks
        </p>
      </div>

      {exam.instructions && (
        <section
          aria-label="Instructions"
          className={cn(
            "mt-6 p-4 text-[15px] leading-7",
            layout === "academic" && "mt-3 p-3 text-[13px] leading-5",
          )}
          style={{
            border:
              layout === "academic"
                ? "0"
                : "var(--document-rule-width, 2px) solid var(--document-ink)",
            borderLeft: layout === "academic" ? "2px solid var(--document-accent)" : undefined,
            background: layout === "academic" ? "transparent" : "var(--document-surface)",
            boxShadow: layout === "academic" ? "none" : "var(--document-shadow, none)",
          }}
        >
          <h2
            className={cn("font-bold", layout === "academic" && "text-[0.95em]")}
            style={{ fontFamily: "var(--document-heading-font)" }}
          >
            Instructions
          </h2>
          <p className={cn("mt-1 whitespace-pre-line", layout === "academic" && "italic")}>
            {exam.instructions}
          </p>
        </section>
      )}

      {exam.sections.map((section) => (
        <section
          key={section.id}
          aria-label={section.title}
          className={cn("mt-8", layout === "academic" && "mt-5")}
        >
          <h2
            className={cn(
              "flex items-baseline justify-between gap-3 px-3 py-2 text-lg font-bold",
              layout === "academic" &&
                "border-b border-current/70 px-0 py-1 text-sm font-semibold uppercase tracking-wide",
              "[break-after:avoid]",
            )}
            style={{
              background:
                layout === "academic"
                  ? "transparent"
                  : "var(--document-block, var(--document-ink))",
              color:
                layout === "academic"
                  ? "var(--document-ink)"
                  : "var(--document-block-ink, var(--document-page))",
              fontFamily: "var(--document-heading-font)",
            }}
          >
            <span>{section.title}</span>
            <span
              className="shrink-0 text-xs font-semibold"
              style={{
                fontFamily:
                  layout === "academic"
                    ? "var(--document-heading-font)"
                    : "var(--document-mono-font)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {section.questions.length} {section.questions.length === 1 ? "question" : "questions"}
            </span>
          </h2>
          {section.instructions && (
            <p
              className={cn(
                "mt-2 text-[15px] italic leading-7 opacity-90",
                layout === "academic" && "mt-1 text-[13px] leading-5",
              )}
            >
              {section.instructions}
            </p>
          )}
          {section.stimulus && (
            <div
              className={cn(
                "mt-3 p-3 text-[15px] leading-7",
                layout === "academic" && "mt-2 p-2 text-[13px] leading-5",
              )}
              style={{
                border:
                  layout === "academic"
                    ? "1px solid var(--document-muted)"
                    : "2px solid var(--document-ink)",
                background: layout === "academic" ? "transparent" : "var(--document-surface)",
                boxShadow: layout === "academic" ? "none" : "var(--document-shadow, none)",
              }}
            >
              <MathText text={section.stimulus} />
            </div>
          )}
          <ol
            className={cn(
              "mt-4",
              layout === "academic" && "mt-3",
              mode === "paper" && columns === 2
                ? "exam-questions-two-col [column-count:2] [column-gap:2rem] [&>li]:mb-7 [&>li]:[overflow-wrap:break-word] [&_img]:max-w-full [&_table]:w-full [&_table]:[table-layout:fixed] [&_td]:[overflow-wrap:break-word] [&_th]:[overflow-wrap:break-word] [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden"
                : cn("space-y-7", layout === "academic" && "space-y-4"),
            )}
          >
            {section.questions.map((q) => {
              number += 1;
              const item = itemById.get(q.id);
              const points = q.points ?? 1;
              return (
                <li
                  key={q.id}
                  className={
                    q.type === "essay" ||
                    q.parts?.length ||
                    q.stimulus ||
                    q.stimulusTable ||
                    q.stimulusChart ||
                    q.diagram
                      ? "break-inside-auto"
                      : "break-inside-avoid"
                  }
                >
                  <div className="flex items-start justify-between gap-4">
                    <p
                      className={cn(
                        "flex items-start gap-3 text-[15px] font-medium leading-7",
                        layout === "academic" && "gap-2 text-[13px] leading-5",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 grid h-7 min-w-7 shrink-0 place-items-center px-1 text-sm font-bold",
                          layout === "academic" &&
                            "h-6 min-w-6 rounded-full border border-current px-0 text-xs font-semibold",
                        )}
                        style={{
                          background:
                            layout === "academic"
                              ? "transparent"
                              : "var(--document-accent-block, var(--document-accent))",
                          color:
                            layout === "academic"
                              ? "var(--document-ink)"
                              : "var(--document-accent-block-ink, var(--document-page))",
                          border:
                            layout === "academic"
                              ? "1px solid var(--document-ink)"
                              : "2px solid var(--document-ink)",
                          fontFamily:
                            layout === "academic"
                              ? "var(--document-heading-font)"
                              : "var(--document-mono-font)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {number}
                      </span>
                      <span>
                        <span className="sr-only">Question {number}. </span>
                        <MathText text={q.question} />
                      </span>
                    </p>
                    <span
                      className="shrink-0 px-2 py-0.5 text-xs font-semibold"
                      style={{
                        border: layout === "academic" ? "none" : "2px solid var(--document-ink)",
                        background:
                          layout === "academic" ? "transparent" : "var(--document-surface)",
                        fontFamily:
                          layout === "academic"
                            ? "var(--document-heading-font)"
                            : "var(--document-mono-font)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {layout === "academic"
                        ? `[${points}]`
                        : `${points} ${points === 1 ? "mark" : "marks"}`}
                    </span>
                  </div>
                  <div className={cn("mt-2 pl-10", layout === "academic" && "mt-1 pl-8")}>
                    {mode === "paper" ? (
                      // Paper always prints the answer space (finding 2):
                      // with the key on, the key is appended after the
                      // paper below — never swap in screen inputs, which
                      // lose ruled lines and show ranking in key order.
                      // Error-spotting segments keep their order.
                      <PrintAnswerSpace
                        question={
                          q.type === "error-spotting"
                            ? q
                            : shuffleQuestionDisplay(q, seed ?? `print-${exam.id}`)
                        }
                      />
                    ) : (
                      <ExamQuestionInput
                        question={q}
                        value={own(answers, q.id) ?? ""}
                        onChange={(v) => onAnswer?.(q.id, v)}
                        disabled={submitted}
                        revealed={submitted}
                        seed={seed}
                      />
                    )}
                    {submitted && item && (
                      <div
                        className={cn(
                          "mt-3 border-l-2 pl-3 text-sm leading-6",
                          item.correct ? "border-emerald-600" : "border-red-600",
                        )}
                        role="status"
                      >
                        <p className="font-semibold">
                          {formatMarks(item.earned)} / {formatMarks(item.possible)} marks
                          {item.selfMarked ? " (self-marked)" : ""}
                        </p>
                        <p>
                          Answer: <MathText text={displayAnswer(q)} />
                        </p>
                        {q.explanation && (
                          <p className="opacity-85">
                            <MathText text={q.explanation} />
                          </p>
                        )}
                        {(q.rubric?.length ||
                          q.type === "flashcard" ||
                          q.type === "essay" ||
                          q.type === "short-response" ||
                          q.type === "odd-one-out") &&
                          onSelfMark && (
                            <label className="mt-2 flex items-center gap-2">
                              Self-mark:
                              <input
                                type="range"
                                min={0}
                                max={100}
                                value={Math.round((own(selfMarks, q.id) ?? 0) * 100)}
                                onChange={(e) => onSelfMark(q.id, Number(e.target.value) / 100)}
                                aria-label={`Self-mark for question ${number}`}
                                className="min-h-11"
                              />
                              <span className="tabular-nums">
                                {formatMarks((own(selfMarks, q.id) ?? 0) * points)} /{" "}
                                {formatMarks(points)}
                              </span>
                            </label>
                          )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <footer
        className={cn(
          "mt-10 pt-3 text-center text-sm font-semibold",
          layout === "academic" && "mt-6 pt-2 text-xs font-normal",
        )}
        style={{
          borderTop:
            layout === "academic"
              ? "1px solid var(--document-muted)"
              : "var(--document-rule-width, 2px) solid var(--document-ink)",
          fontFamily:
            layout === "academic" ? "var(--document-heading-font)" : "var(--document-mono-font)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        End of paper · Total: {formatMarks(total)} marks
      </footer>

      {showAnswerKey && (
        <section
          aria-label="Answer key"
          className={cn("exam-answer-key mt-10 break-before-page", layout === "academic" && "mt-4")}
        >
          <h2
            className={cn(
              "px-3 py-2 text-lg font-bold",
              layout === "academic" &&
                "border-b border-current/70 px-0 py-1 text-sm font-semibold uppercase tracking-wide",
            )}
            style={{
              background:
                layout === "academic"
                  ? "transparent"
                  : "var(--document-accent-2, var(--document-accent))",
              color: layout === "academic" ? "var(--document-ink)" : "var(--document-page)",
              fontFamily: "var(--document-heading-font)",
            }}
          >
            Answer key
          </h2>
          <ol
            className={cn(
              "mt-3 text-[15px] leading-7",
              layout === "academic" && "mt-2 text-[13px] leading-5",
              mode === "paper" && columns === 2
                ? "[column-count:2] [column-gap:2rem] [&>li]:mb-2 [&>li]:[overflow-wrap:break-word]"
                : layout === "academic"
                  ? "space-y-1"
                  : "space-y-2",
            )}
          >
            {exam.sections
              .flatMap((s) => s.questions)
              .map((q, i) => (
                <li key={q.id}>
                  <span className="font-bold">{i + 1}.</span> <MathText text={displayAnswer(q)} />
                  {q.explanation && (
                    <span className="opacity-80">
                      {" "}
                      — <MathText text={q.explanation} />
                    </span>
                  )}
                </li>
              ))}
          </ol>
        </section>
      )}
    </article>
  );
}

function PrintAnswerSpace({
  question,
}: {
  question: Exam["sections"][number]["questions"][number];
}) {
  if (question.stimulus || question.stimulusTable || question.stimulusChart || question.diagram) {
    return (
      <div>
        <PrintStimulus question={question} />
        <PrintAnswerSpaceInner
          question={{
            ...question,
            // Cloze: the stimulus IS the passage with blanks — stripping it
            // left nothing to fill in (finding 3). PrintStimulus already
            // skips it for cloze, so no duplicate.
            stimulus: question.type === "cloze-passage" ? question.stimulus : undefined,
            stimulusTable: undefined,
            stimulusChart: undefined,
            diagram: undefined,
          }}
        />
      </div>
    );
  }
  return <PrintAnswerSpaceInner question={question} />;
}

function PrintStimulus({ question }: { question: Exam["sections"][number]["questions"][number] }) {
  const chart = question.stimulusChart;
  const max = chart ? Math.max(...chart.values, 1) : 1;
  return (
    <div className="mb-3 space-y-3">
      {question.diagram && (
        <div className="border border-current/30 p-3 text-[15px] leading-7">
          <MathText text={question.diagram} />
        </div>
      )}
      {question.stimulus && question.type !== "cloze-passage" && (
        <div className="border-l-2 border-current/30 pl-3 text-[15px] leading-7">
          <MathText text={question.stimulus} />
        </div>
      )}
      {question.stimulusTable && (
        <table className="w-full table-fixed border-collapse text-sm [overflow-wrap:anywhere]">
          <thead>
            <tr>
              {question.stimulusTable.columns.map((c, i) => (
                <th key={i} className="border border-current/30 px-2 py-1 text-left font-semibold">
                  <MathText text={c} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {question.stimulusTable.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} className="border border-current/30 px-2 py-1">
                    <MathText text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {chart && (
        <div className="space-y-1">
          {chart.labels.map((label, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span className="w-24 shrink-0 truncate">
                <MathText text={label} />
              </span>
              <span
                className="h-4 bg-current/50"
                style={{ width: `${Math.max(2, (chart.values[i] / max) * 60)}%` }}
              />
              <span className="tabular-nums">
                {chart.values[i]}
                {chart.unit ? (
                  <>
                    {" "}
                    <MathText text={chart.unit} />
                  </>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PrintAnswerSpaceInner({
  question,
}: {
  question: Exam["sections"][number]["questions"][number];
}) {
  if (question.type === "assertion-reason") {
    return (
      <div className="space-y-2 text-[15px] leading-7">
        <p>
          <span className="font-semibold">Assertion (A):</span>{" "}
          <MathText text={question.assertion ?? ""} />
        </p>
        <p>
          <span className="font-semibold">Reason (R):</span>{" "}
          <MathText text={question.reason ?? ""} />
        </p>
        {[
          "Both true, and the reason correctly explains the assertion",
          "Both true, but the reason does not explain the assertion",
          "Assertion true, reason false",
          "Assertion false, reason true",
          "Both false",
        ].map((option, i) => (
          <p key={option}>
            <span className="mr-2 inline-block size-3.5 rounded-full border border-current align-middle" />
            <span className="font-semibold">{String.fromCharCode(65 + i)}.</span> {option}
          </p>
        ))}
      </div>
    );
  }
  if (question.type === "two-tier") {
    // Both tiers print (finding 4): tier-1 options and tier-2 prompt +
    // options, each already display-shuffled by shuffleQuestionDisplay.
    const tier = (options: string[]) => (
      <div className="space-y-1.5">
        {options.map((option, i) => (
          <p key={`${option}-${i}`} className="text-[15px] leading-7">
            <span className="mr-2 inline-block size-3.5 rounded-full border border-current align-middle" />
            <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>{" "}
            <MathText text={option} />
          </p>
        ))}
      </div>
    );
    return (
      <div className="space-y-4">
        {tier(question.options ?? [])}
        {question.tier2 && (
          <div>
            <p className="text-[15px] font-medium leading-7">
              <MathText text={question.tier2.question} />
            </p>
            <div className="mt-1.5">{tier(question.tier2.options)}</div>
          </div>
        )}
      </div>
    );
  }
  if (question.parts?.length) {
    return (
      <div className="space-y-4">
        {question.parts.map((part) => (
          <div key={part.id}>
            <p className="text-[15px] leading-7">
              <span className="font-semibold">({part.label})</span>{" "}
              <MathText text={part.question} />{" "}
              <span className="opacity-60">[{part.points ?? 1}]</span>
            </p>
            {part.options?.length ? (
              part.options.map((option, i) => (
                <p key={option} className="pl-6 text-[15px] leading-7">
                  <span className="mr-2 inline-block size-3.5 rounded-full border border-current align-middle" />
                  <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>{" "}
                  <MathText text={option} />
                </p>
              ))
            ) : (
              <div aria-hidden className="space-y-7 pt-2 pl-6">
                <div className="border-b border-current/40" />
                <div className="border-b border-current/40" />
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (question.type === "cloze-passage") {
    return (
      <p className="text-[15px] leading-9">
        {(question.stimulus ?? question.question).split("___").map((segment, i, all) => (
          <span key={i}>
            <MathText text={segment} />
            {i < all.length - 1 && (
              <span className="mx-1 inline-block w-28 border-b border-current/60 align-baseline" />
            )}
          </span>
        ))}
      </p>
    );
  }
  if (question.type === "grid-selection" && question.grid) {
    return (
      <table className="w-full table-fixed border-collapse text-sm [overflow-wrap:anywhere]">
        <thead>
          <tr>
            <th className="border border-current/30 px-2 py-1" />
            {question.grid.columns.map((col) => (
              <th key={col} className="border border-current/30 px-2 py-1 font-semibold">
                <MathText text={col} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {question.grid.rows.map((row) => (
            <tr key={row}>
              <th className="border border-current/30 px-2 py-1 text-left font-semibold">
                <MathText text={row} />
              </th>
              {question.grid!.columns.map((col) => (
                <td key={col} className="border border-current/30 px-4 py-2 text-center">
                  ☐
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (question.type === "practical-task") {
    return (
      <div className="space-y-2 text-[15px] leading-7">
        {(question.checklist ?? []).map((item, i) => (
          <p key={i}>
            ☐ <MathText text={item.step} /> <span className="opacity-60">[{item.points}]</span>
          </p>
        ))}
      </div>
    );
  }
  if (question.type === "diagram-labelling") {
    return (
      <div className="space-y-3 text-[15px] leading-7">
        {(question.pairs ?? []).map((pair) => (
          <p key={pair.left}>
            <span className="font-semibold">
              <MathText text={pair.left} />
            </span>{" "}
            <span className="inline-block w-48 border-b border-current/50 align-baseline" />
          </p>
        ))}
      </div>
    );
  }
  if (question.type === "ranking" || question.type === "ordering") {
    return (
      <div className="space-y-2 text-[15px] leading-7">
        {(question.items ?? []).map((item) => (
          <p key={item}>
            <span className="mr-2 inline-block w-10 border-b border-current/50 align-baseline" />
            <MathText text={item} />
          </p>
        ))}
      </div>
    );
  }
  if (question.type === "matching") {
    // Display copy already shuffled both sides (shuffleQuestionDisplay).
    return (
      <div className="grid gap-6 text-[15px] leading-7 sm:grid-cols-2">
        <div className="space-y-2">
          {(question.pairs ?? []).map((pair, i) => (
            <p key={pair.left}>
              <span className="font-semibold">{i + 1}.</span> <MathText text={pair.left} />{" "}
              <span className="inline-block w-16 border-b border-current/50 align-baseline" />
            </p>
          ))}
        </div>
        <div className="space-y-2">
          {(question.pairs ?? []).map((pair, i) => (
            <p key={pair.right}>
              <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>{" "}
              <MathText text={pair.right} />
            </p>
          ))}
        </div>
      </div>
    );
  }
  if (question.type === "word-bank") {
    const pool = question.wordBank?.length ? question.wordBank : (question.blanks ?? []);
    return (
      <div className="space-y-3 text-[15px] leading-8">
        <p className="border border-current/30 px-3 py-2">
          <span className="font-semibold">Word bank:</span>{" "}
          {pool.map((w, i) => (
            <span key={`${w}-${i}`}>
              {i > 0 && " · "}
              <MathText text={w} />
            </span>
          ))}
        </p>
        <p>
          {question.question.split("___").map((segment, i, all) => (
            <span key={i}>
              <MathText text={segment} />
              {i < all.length - 1 && (
                <span className="mx-1 inline-block w-28 border-b border-current/60 align-baseline" />
              )}
            </span>
          ))}
        </p>
      </div>
    );
  }
  if (question.type === "confidence-mc" || question.type === "odd-one-out") {
    // Print must keep the second half of the task (CodeRabbit PR #94
    // round 2, m1/m2): confidence levels for confidence-mc, the justify
    // prompt + ruled space for odd-one-out. Mirrors print/exam-paper.tsx;
    // no answers — the key stays separate.
    return (
      <div>
        <div className="space-y-1.5">
          {(question.options ?? []).map((option, i) => (
            <p key={`${option}-${i}`} className="text-[15px] leading-7">
              <span className="mr-2 inline-block size-3.5 rounded-full border border-current align-middle" />
              <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>{" "}
              <MathText text={option} />
            </p>
          ))}
        </div>
        {question.type === "confidence-mc" ? (
          <div className="mt-3 text-[15px] leading-7">
            <p className="font-medium">How confident are you?</p>
            <p className="mt-1">
              {["Guessing", "Fairly sure", "Certain"].map((level) => (
                <span key={level} className="mr-5">
                  <span className="mr-1.5 inline-block size-3.5 rounded-full border border-current align-middle" />
                  {level}
                </span>
              ))}
            </p>
            <p className="mt-1 text-sm opacity-70">
              Confidence weights the mark: certain and right earns most; certain and wrong earns
              least.
            </p>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-[15px] font-medium leading-7">Justify your choice:</p>
            <div aria-hidden className="space-y-7 pt-2">
              <div className="border-b border-current/40" />
              <div className="border-b border-current/40" />
              <div className="border-b border-current/40" />
            </div>
          </div>
        )}
      </div>
    );
  }
  if (question.options?.length || question.type === "true-false") {
    const options = question.type === "true-false" ? ["true", "false"] : question.options!;
    return (
      <div className="space-y-1.5">
        {options.map((option, i) => (
          <p key={option} className="text-[15px] leading-7">
            <span className="mr-2 inline-block size-3.5 rounded-full border border-current align-middle" />
            <span className="font-semibold">{String.fromCharCode(65 + i)}.</span>{" "}
            <MathText text={option} />
          </p>
        ))}
      </div>
    );
  }
  const lines =
    question.type === "essay"
      ? 14
      : question.rubric?.length ||
          question.type === "flashcard" ||
          question.type === "short-response"
        ? 6
        : 2;
  return (
    <div aria-hidden className="space-y-7 pt-2">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="border-b border-current/40" />
      ))}
    </div>
  );
}

export const EXAM_THEME_IDS = EXAM_THEMES.map((t) => t.id);
