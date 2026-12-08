import {
  examOptionLabel,
  examQuestionLabel,
  paperThemeVars,
  printableAnswer,
  type ExamOptions,
  type QuestionEdit,
} from "@/lib/exam-print";
import {
  examFontPx,
  getPaperDims,
  PRINT_MARGIN_HALF_INCH_MM,
  resolvePrintMargins,
} from "@/lib/print-options";
import { DEFAULT_DOCUMENT_FONT, documentThemeStyle } from "@/lib/document-themes";
import { X } from "lucide-react";
import { useMemo } from "react";
import type { Question } from "@/lib/types";
import { seededShuffle, shuffleQuestionDisplay } from "@/lib/question-display";
import { MathText } from "@/components/math/math-text";
import { cn } from "@/lib/utils";

/**
 * The exam sheet prints as a full-bleed design at the chosen paper size.
 * Stylesheets can't scope an `@page` rule to one element, so the studio
 * removes the page margin here and lets `.exam-paper` carry the content
 * margin itself (see styles.css) — per side, from the saved margins, via
 * --exam-pad-* vars on the paper. Rendering it with the paper keeps the
 * rule out of every other print route. Item 2/4: the size used to be a
 * hardcoded A4 and the margin a hardcoded 0.5in; both now follow the
 * paper choices, custom sizes included.
 */
function examPrintStylesheet(dims: { width: number; height: number }): string {
  return `@media print {
  @page { size: ${dims.width}px ${dims.height}px; margin: 0; }
  /* Footer clearance: the exam paper flows across pages with its footer
     in-flow at the end, so the footer itself must never split across a
     page boundary — and the answer-key heading stays with its first line. */
  .exam-footer { break-inside: avoid; page-break-inside: avoid; }
  .exam-answer-key h3 { break-after: avoid; page-break-after: avoid; }
}`;
}

function Lines({ count }: { count: number }) {
  return (
    <div className="mt-2 space-y-4">
      {Array.from({ length: Math.max(1, count) }).map((_, i) => (
        <div key={i} className="border-b border-foreground/40 print:border-black/40" />
      ))}
    </div>
  );
}

function Blank({ width = "w-24" }: { width?: string }) {
  return (
    <span
      className={cn(
        "inline-block border-b border-foreground/60 align-baseline print:border-black/60",
        width,
      )}
    />
  );
}

/** Text that can be typed over directly on the paper when editing is on. */
function Editable({
  value,
  enabled,
  onCommit,
  className,
  placeholder,
  math,
}: {
  value: string;
  enabled: boolean;
  onCommit?: (v: string) => void;
  className?: string;
  placeholder?: string;
  /** typeset LaTeX ($…$) and $$…$$ when not editing */
  math?: boolean;
}) {
  if (!enabled || !onCommit)
    return math ? (
      <MathText text={value} className={className} />
    ) : (
      <span className={className}>{value}</span>
    );
  return (
    <span
      key={value}
      role="textbox"
      aria-label={placeholder ?? "Edit text"}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-placeholder={placeholder}
      className={cn(
        "inline-block min-w-[2ch] rounded-sm px-0.5 outline-none ring-1 ring-primary/30 hover:ring-primary/60 focus:bg-primary/5 focus:ring-2 focus:ring-primary print:ring-0",
        className,
      )}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).blur();
        }
      }}
      onBlur={(e) => {
        const next = (e.currentTarget.textContent ?? "").trim();
        if (next !== value) onCommit(next);
      }}
    >
      {value}
    </span>
  );
}

function QuestionBody({
  q,
  options,
  editing,
  onEditOption,
}: {
  q: Question;
  options: ExamOptions;
  editing: boolean;
  onEditOption?: (index: number, value: string) => void;
}) {
  switch (q.type) {
    case "multiple-choice":
    case "multiple-select":
      return (
        <ol className="mt-2 space-y-1.5">
          {(q.options ?? []).map((opt, i) => (
            <li key={`${opt}-${i}`} className="flex gap-2">
              {q.type === "multiple-select" ? (
                <span
                  aria-hidden
                  className="mt-0.5 inline-block size-3 shrink-0 border border-foreground/60"
                />
              ) : (
                <span className="font-semibold">{examOptionLabel(i, options.optionCase)}.</span>
              )}
              <Editable
                value={opt}
                enabled={editing}
                onCommit={onEditOption ? (v) => onEditOption(i, v) : undefined}
                placeholder={`Option ${examOptionLabel(i, options.optionCase)}`}
                math
              />
            </li>
          ))}
        </ol>
      );
    case "true-false":
      return (
        <p className="mt-2 tracking-wide">
          <span className="mr-6">◯ True</span>
          <span>◯ False</span>
        </p>
      );
    case "ordering":
      return (
        <ol className="mt-2 space-y-1.5">
          {(q.items ?? []).map((item, i) => (
            <li key={`${item}-${i}`} className="flex gap-2">
              <Blank width="w-8" />
              <span>
                <MathText text={item} />
              </span>
            </li>
          ))}
        </ol>
      );
    case "matching": {
      const pairs = q.pairs ?? [];
      const rights = pairs.map((p) => p.right);
      return (
        <div className="mt-2 grid grid-cols-1 gap-6 print:grid-cols-2">
          <ol className="space-y-1.5">
            {pairs.map((p, i) => (
              <li key={`${p.left}-${i}`} className="flex gap-2">
                <Blank width="w-8" />
                <span>
                  {i + 1}. <MathText text={p.left} />
                </span>
              </li>
            ))}
          </ol>
          <ol className="space-y-1.5">
            {rights.map((r, i) => (
              <li key={`${r}-${i}`}>
                <span className="font-semibold">{examOptionLabel(i, options.optionCase)}.</span>{" "}
                <MathText text={r} />
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "word-bank":
      return (
        <div className="mt-2">
          {!!q.wordBank?.length && (
            <p className="border border-foreground/50 px-3 py-2 text-[11px] leading-relaxed print:border-black/50">
              <span className="font-semibold">Word bank: </span>
              {q.wordBank.map((w, i) => (
                <span key={`${w}-${i}`}>
                  {i > 0 && " · "}
                  <MathText text={w} />
                </span>
              ))}
            </p>
          )}
          <Lines count={Math.max(1, q.blanks?.length ?? 1)} />
        </div>
      );
    case "fill-blank":
    case "short-answer":
    case "flashcard":
    default:
      return <Lines count={options.answerLines} />;
  }
}

export function ExamPaper({
  questions,
  options,
  editing = false,
  onChange,
  onEditQuestion,
}: {
  questions: Question[];
  options: ExamOptions;
  /** show type-over editing on the paper (preview only) */
  editing?: boolean;
  onChange?: (patch: Partial<ExamOptions>) => void;
  onEditQuestion?: (id: string, edit: QuestionEdit) => void;
}) {
  // Item 2/4 — paper size and per-side margins from the saved options
  // (0.5in on every side is the old fixed margin, kept as the default).
  // The @page rule below takes the size; the --exam-pad-* vars take the
  // margins, which the print stylesheet reads (see styles.css).
  const dims = getPaperDims(
    options.paper ?? "a4",
    options.orientation ?? "portrait",
    options.customPaper,
  );
  const margins = resolvePrintMargins(
    options.margins,
    undefined,
    PRINT_MARGIN_HALF_INCH_MM,
  );
  const totalMarks = questions.length * Math.max(0, options.pointsPerQuestion);
  const gap = options.spacing === "compact" ? "space-y-4" : "space-y-7";
  // A chosen point size wins; otherwise the historic small/normal/large
  // sizes (12 / 13 / 15px) apply unchanged — an old save prints identically.
  // No font picker: every paper prints in the default font (see themeStyle
  // below); this is size only.
  const fontPx = examFontPx(options.fontSize, options.fontSizePt);
  const centered = options.headerAlign === "center";
  // The same paper path course/module/flashcards use: paperThemeVars resolves
  // the theme + palette (palettes stay gated per theme), documentThemeStyle
  // in paper mode supplies the full document design — paper page/surface,
  // ink, fonts, heading rules, table style — as --document-* tokens, and
  // .paper-skin pins the sheet to light paper. Previously the exam paper
  // only set --exam-accent/--exam-soft/--exam-border, so the rich design
  // never reached it. (The soft/border tints now come from the same
  // resolution course/module use — a light mix off the accent — instead of
  // the theme's own soft/border values.)
  const skin = paperThemeVars(options.theme, options.palette);
  const theme = skin.theme;
  const themed = options.theme !== "classic";
  const themeStyle = {
    // One font: the paper always renders in the default Knowly font,
    // whatever theme is picked — the theme still owns colours, accents
    // and ornaments. options.fontFamily is deliberately ignored here: the
    // field stays on ExamOptions for saved-paper compat, and the Word
    // export still honours it (resolveDocxExamAppearance), but the printed
    // paper no longer changes typeface with it.
    fontFamily: DEFAULT_DOCUMENT_FONT,
    ...documentThemeStyle(skin.theme.id, "paper", skin.accent),
    "--document-body-font": DEFAULT_DOCUMENT_FONT,
    "--document-heading-font": DEFAULT_DOCUMENT_FONT,
    "--exam-accent": skin.accent,
    "--exam-soft": skin.soft,
    "--exam-border": skin.border,
    "--exam-pad-top": `${margins.top}mm`,
    "--exam-pad-right": `${margins.right}mm`,
    "--exam-pad-bottom": `${margins.bottom}mm`,
    "--exam-pad-left": `${margins.left}mm`,
  } as React.CSSProperties;
  const commit = (key: keyof ExamOptions) =>
    onChange ? (v: string) => onChange({ [key]: v } as Partial<ExamOptions>) : undefined;

  // Every display list prints in a seeded shuffle (seed = question id) so
  // a re-print shuffles identically: MC/MS options, ordering items,
  // matching lefts AND rights, and the word-bank pool. The answer key shows
  // answer text (printableAnswer, from the ORIGINAL question), so it needs
  // no change. `perm` is the permutation the helper applied — the same
  // seededShuffle call on indices, same seed — so a type-over edit on a
  // displayed MC/MS option maps back to the stored option index; null when
  // the question was not shuffled (and for non-MC/MS types, whose bodies
  // are not type-over editable).
  const displayQuestions = useMemo(
    () =>
      questions.map((q) => {
        const display = shuffleQuestionDisplay(q, q.id);
        const perm =
          display === q ||
          (q.type !== "multiple-choice" && q.type !== "multiple-select")
            ? null
            : seededShuffle((q.options ?? []).map((_, i) => i), q.id);
        return { original: q, display, perm };
      }),
    [questions],
  );

  return (
    <div
      className={cn(
        "exam-paper paper-skin bg-card p-8 leading-relaxed text-card-foreground md:p-10 print:bg-white print:text-black",
        `exam-theme-${options.theme ?? "classic"}`,
        `paper-theme-${skin.theme.id}`,
        themed && "exam-paper-themed",
        options.printStyle === "friendly" && "print-friendly",
      )}
      data-document-theme={skin.theme.id}
      style={{ ...themeStyle, fontSize: fontPx }}
    >
      <style>{examPrintStylesheet(dims)}</style>
      {options.headerText?.trim() && (
        <div
          className={cn(
            "exam-masthead mb-5 flex items-center justify-between gap-3 border-b-2 pb-2 text-[0.68em] font-bold uppercase tracking-[0.2em]",
            themed
              ? "border-[var(--exam-accent)] text-[var(--exam-accent)]"
              : "border-slate-300 text-slate-500",
          )}
        >
          <span>{options.headerText}</span>
          <span className="text-right">{options.subject || theme.label}</span>
        </div>
      )}
      <div
        className={cn(
          "exam-heading border-b-2 pb-4",
          themed ? "border-[var(--exam-accent)]" : "border-slate-300",
        )}
      >
        <div
          className={cn(
            "flex flex-wrap items-end justify-between gap-3",
            centered && "flex-col items-center text-center",
          )}
        >
          <div>
            <h2 className="text-[1.55em] font-bold tracking-tight">
              <Editable
                value={options.title || "Practice Exam"}
                enabled={editing}
                onCommit={commit("title")}
                placeholder="Exam title"
              />
            </h2>
            {(options.subject || editing) && (
              <p className="mt-1 text-[0.85em] uppercase tracking-wider">
                <Editable
                  value={options.subject}
                  enabled={editing}
                  onCommit={commit("subject")}
                  placeholder="Subject"
                />
              </p>
            )}
          </div>
          <div className={cn("text-[0.85em]", centered ? "text-center" : "text-right")}>
            {options.date && <p>Date: {options.date}</p>}
            {options.showPoints && (
              <p
                className={cn(
                  "font-semibold",
                  themed ? "text-[var(--exam-accent)]" : "text-slate-700",
                )}
              >
                Total: ____ / {totalMarks} marks
              </p>
            )}
            <p>{questions.length} questions</p>
          </div>
        </div>

        {options.showNameLines && (
          <div className="mt-4 flex items-baseline justify-between gap-6 text-[0.85em]">
            <p className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="shrink-0">Name:</span>
              {options.studentName ? (
                <span className="truncate font-medium">{options.studentName}</span>
              ) : (
                <Blank width="flex-1" />
              )}
            </p>
            <p className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="shrink-0">Class:</span>
              {options.studentClass ? (
                <span className="truncate font-medium">{options.studentClass}</span>
              ) : (
                <Blank width="flex-1" />
              )}
            </p>
            <p className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="shrink-0">Score:</span>
              <Blank width="flex-1" />
            </p>
          </div>
        )}
      </div>

      {options.showInstructions && (options.instructions.trim() || editing) && (
        <p
          className={cn(
            "exam-instructions mt-4 border-l-2 pl-3 text-[0.85em] italic",
            themed
              ? "border-[var(--exam-accent)] bg-[var(--exam-soft)] py-2 pr-3"
              : "border-foreground/70 print:border-black/70",
          )}
        >
          <Editable
            value={options.instructions}
            enabled={editing}
            onCommit={commit("instructions")}
            placeholder="Instructions"
          />
        </p>
      )}

      <ol
        className={cn(
          "mt-6",
          gap,
          options.columns === 2 && "md:columns-2 md:gap-10 md:[&>li]:mb-6",
        )}
      >
        {displayQuestions.map(({ original: q, display, perm }, i) => (
          <li
            key={q.id}
            className={cn(
              "exam-question group relative break-inside-avoid",
              themed &&
                "rounded-lg border border-[var(--exam-border)] bg-[var(--exam-soft)]/40 p-3",
            )}
          >
            <div className="flex gap-2">
              <span
                className={cn(
                  "exam-question-number shrink-0 font-bold",
                  themed && "text-[var(--exam-accent)]",
                )}
              >
                {examQuestionLabel(i, options.numberStyle)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="exam-question-prompt font-medium">
                  <Editable
                    value={q.question}
                    enabled={editing}
                    onCommit={
                      onEditQuestion ? (v) => onEditQuestion(q.id, { question: v }) : undefined
                    }
                    placeholder="Question"
                    math
                  />
                  {options.showPoints && (
                    <span className="ml-2 text-[0.85em] font-normal">
                      [{options.pointsPerQuestion}]
                    </span>
                  )}
                </p>
                <QuestionBody
                  q={display}
                  options={options}
                  editing={editing}
                  onEditOption={
                    onEditQuestion
                      ? (index, value) =>
                          onEditQuestion(q.id, {
                            options: { [perm?.[index] ?? index]: value },
                          })
                      : undefined
                  }
                />
              </div>
              {editing && onEditQuestion && (
                <button
                  type="button"
                  aria-label={`Remove question ${i + 1}`}
                  title="Remove from this paper"
                  onClick={() => onEditQuestion(q.id, { removed: true })}
                  className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive print:hidden"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>

      {options.footerText?.trim() && (
        <footer className="exam-footer mt-10 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 text-[0.72em] text-slate-500">
          <span>{options.footerText}</span>
          <span>{options.title || "Practice Exam"}</span>
        </footer>
      )}

      {options.includeAnswerKey && (
        <section
          className={cn(
            "exam-answer-key mt-10 border-t-2 pt-5",
            themed ? "border-[var(--exam-accent)]" : "border-foreground print:border-black",
          )}
        >
          <h3 className="text-[1.2em] font-bold">
            Answer key — {options.title || "Practice Exam"}
          </h3>
          <ol className="mt-3 space-y-2 text-[0.85em]">
            {questions.map((q, i) => (
              <li key={q.id} className="break-inside-avoid">
                <span className="font-bold">{examQuestionLabel(i, options.numberStyle)}</span>{" "}
                <MathText text={printableAnswer(q)} />
                {q.explanation && (
                  <span className="italic">
                    {" — "}
                    <MathText text={q.explanation} />
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
