import { z } from "zod";
import { DECK_COLORS } from "./defaults";
import {
  BLANK_TOKEN,
  canonicalAnswer,
  countBlanks,
  serializeMatching,
  serializeMultipleSelect,
  serializeOrdering,
  serializeWordBank,
} from "./interactive";
import type { Deck, Question } from "./types";
import { buildLearningPath, parseLearningPath } from "./learning-paths";
import { createId } from "./id";

export const questionTypes = [
  "flashcard",
  "multiple-choice",
  "multiple-select",
  "true-false",
  "fill-blank",
  "short-answer",
  "ordering",
  "matching",
  "word-bank",
  "passage-set",
  "cloze-passage",
  "table-interpretation",
  "chart-reading",
  "multi-part",
  "computation",
  "error-spotting",
  "sentence-correction",
  "assertion-reason",
  "case-set",
  "source-analysis",
  "diagram-labelling",
  "odd-one-out",
  "ranking",
  "two-tier",
  "confidence-mc",
  "grid-selection",
  "short-response",
  "essay",
  "practical-task",
] as const;

export const questionSchema = z.object({
  id: z.string().optional(),
  type: z.enum(questionTypes),
  question: z.string().min(1, "Question text is required").max(20000),
  answer: z
    .union([z.string(), z.boolean(), z.number()])
    .optional()
    .transform((v) => (v === undefined ? undefined : String(v))),
  options: z.array(z.string().max(5000)).max(50).optional(),
  correctOptions: z.array(z.string().max(5000)).max(50).optional(),
  explanation: z.string().max(20000).optional(),
  incorrectExplanation: z.string().optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  concept: z.string().optional(),
  hint: z.string().optional(),
  tags: z.array(z.string().max(200)).max(100).optional(),
  items: z.array(z.string().max(5000)).max(100).optional(),
  pairs: z
    .array(z.object({ left: z.string().max(5000), right: z.string().max(5000) }))
    .max(100)
    .optional(),
  blanks: z.array(z.string().max(5000)).max(100).optional(),
  wordBank: z.array(z.string().max(5000)).max(200).optional(),
  stimulus: z.string().max(50000).optional(),
  stimulusTable: z
    .object({
      columns: z.array(z.string().max(500)).max(20),
      rows: z.array(z.array(z.string().max(2000)).max(20)).max(100),
    })
    .optional(),
  stimulusChart: z
    .object({
      chartType: z.enum(["bar", "line", "pie"]),
      labels: z.array(z.string().max(500)).max(50),
      values: z.array(z.number().finite()).max(50),
      unit: z.string().max(100).optional(),
    })
    .optional(),
  numeric: z
    .object({
      value: z.number().finite(),
      tolerance: z.number().finite().min(0).optional(),
      unit: z.string().max(100).optional(),
    })
    .optional(),
  rubric: z
    .array(z.object({ criterion: z.string().max(2000), points: z.number().positive().max(1000) }))
    .max(50)
    .optional(),
  parts: z
    .array(
      z.object({
        id: z.string().max(200).optional(),
        label: z.string().max(50),
        question: z.string().max(20000),
        answer: z.string().max(20000),
        options: z.array(z.string().max(5000)).max(50).optional(),
        points: z.number().positive().max(1000).optional(),
      }),
    )
    .max(50)
    .optional(),
  points: z.number().positive().max(1000).optional(),
  assertion: z.string().max(20000).optional(),
  reason: z.string().max(20000).optional(),
  diagram: z.string().max(20000).optional(),
  grid: z
    .object({
      rows: z.array(z.string().max(500)).min(1).max(50),
      columns: z.array(z.string().max(500)).min(1).max(50),
      correct: z.array(z.string().max(1000)).min(1).max(2500),
    })
    .optional(),
  checklist: z
    .array(z.object({ step: z.string().max(2000), points: z.number().positive().max(1000) }))
    .max(100)
    .optional(),
  tier2: z
    .object({
      question: z.string().max(20000),
      options: z.array(z.string().max(5000)).min(2).max(50),
      answer: z.string().max(5000),
    })
    .optional(),
  tutor: z
    .object({
      simple: z.string().optional(),
      whyCorrect: z.string().optional(),
      mnemonic: z.string().optional(),
      example: z.string().optional(),
      whyWrong: z.array(z.object({ option: z.string().min(1), why: z.string().min(1) })).optional(),
    })
    .optional(),
});

type RawQuestion = z.infer<typeof questionSchema>;

/** The fixed verdicts an assertion-reason answer must use (input + print offer exactly these). */
export const ASSERTION_REASON_VERDICTS = [
  "Both true, and the reason correctly explains the assertion",
  "Both true, but the reason does not explain the assertion",
  "Assertion true, reason false",
  "Assertion false, reason true",
  "Both false",
] as const;

/**
 * Case-insensitive option uniqueness (the 27 Dec duplicate-option lesson):
 * grading, shuffling and answer-keying all identify an option by its text,
 * so "Punctuation" and "punctuation" in one list are the same option twice
 * and break every surface that keys by text. Every options-bearing branch
 * must call this — including parts and both two-tier tiers.
 */
function assertUniqueOptions(
  options: readonly string[] | undefined,
  label: string,
  i: number,
  errors: string[],
): void {
  if (!options?.length) return;
  if (options.some((option) => !option.trim())) {
    errors.push(`questions[${i}]: ${label} options cannot be blank.`);
  }
  if (new Set(options.map((option) => option.trim().toLowerCase())).size !== options.length) {
    errors.push(`questions[${i}]: ${label} options must be unique (case-insensitively).`);
  }
}

/** Turns a validated raw payload into a Question, collecting per-type problems. */
function buildQuestion(
  q: RawQuestion,
  i: number,
  errors: string[],
  warnings: string[],
  id: string,
): Question {
  let answer = q.answer ?? "";

  switch (q.type) {
    case "multiple-choice": {
      if (!q.options || q.options.length < 2) {
        errors.push(`questions[${i}]: multiple-choice questions need at least 2 answer options.`);
      } else if (!q.options.includes(answer)) {
        errors.push(`questions[${i}]: the correct answer isn't one of the options you listed.`);
      }
      if ((q.options ?? []).some((option) => !option.trim())) {
        errors.push(`questions[${i}]: multiple-choice options cannot be blank.`);
      }
      if (
        new Set((q.options ?? []).map((option) => option.trim().toLowerCase())).size !==
        (q.options ?? []).length
      ) {
        errors.push(`questions[${i}]: multiple-choice options must be unique.`);
      }
      if (!q.tutor?.whyCorrect?.trim()) {
        warnings.push(
          `questions[${i}]: multiple-choice questions should explain why the correct option is right.`,
        );
      }
      const wrongOptions = (q.options ?? []).filter((option) => option !== answer);
      const missingReasons = wrongOptions.filter(
        (option) =>
          !q.tutor?.whyWrong?.some((entry) => entry.option === option && entry.why.trim()),
      );
      if (missingReasons.length) {
        warnings.push(
          `questions[${i}]: add a tutor.whyWrong explanation for every incorrect option.`,
        );
      }
      break;
    }
    case "multiple-select": {
      const options = q.options ?? [];
      const correctOptions = q.correctOptions ?? [];
      if (options.length < 3) {
        errors.push(`questions[${i}]: multiple-select questions need at least 3 options.`);
      }
      if (options.length > 6) {
        errors.push(`questions[${i}]: multiple-select questions can have at most 6 options.`);
      }
      if (options.some((option) => !option.trim())) {
        errors.push(`questions[${i}]: multiple-select options cannot be blank.`);
      }
      if (correctOptions.length < 2) {
        errors.push(`questions[${i}]: multiple-select questions need at least 2 correctOptions.`);
      }
      if (correctOptions.some((option) => !option.trim())) {
        errors.push(`questions[${i}]: correctOptions entries cannot be blank.`);
      }
      if (new Set(options.map((option) => option.trim().toLowerCase())).size !== options.length) {
        errors.push(`questions[${i}]: multiple-select options must be unique.`);
      }
      if (
        new Set(correctOptions.map((option) => option.trim().toLowerCase())).size !==
        correctOptions.length
      ) {
        errors.push(`questions[${i}]: correctOptions must not contain duplicates.`);
      }
      if (correctOptions.some((option) => !options.includes(option))) {
        errors.push(`questions[${i}]: every correctOptions entry must exactly match an option.`);
      }
      if (correctOptions.length >= options.length) {
        errors.push(
          `questions[${i}]: multiple-select questions need at least one incorrect option.`,
        );
      }
      answer = serializeMultipleSelect(correctOptions);
      if (!q.tutor?.whyCorrect?.trim()) {
        warnings.push(
          `questions[${i}]: multiple-select questions should explain why the correct options are right.`,
        );
      }
      const wrongOptions = options.filter((option) => !correctOptions.includes(option));
      const missingReasons = wrongOptions.filter(
        (option) =>
          !q.tutor?.whyWrong?.some((entry) => entry.option === option && entry.why.trim()),
      );
      if (missingReasons.length) {
        warnings.push(
          `questions[${i}]: add a tutor.whyWrong explanation for every incorrect option.`,
        );
      }
      break;
    }
    case "true-false": {
      if (!["true", "false"].includes(answer.toLowerCase())) {
        errors.push(`questions[${i}]: a true/false answer must be exactly "true" or "false".`);
      }
      if (!q.tutor?.whyCorrect?.trim()) {
        warnings.push(
          `questions[${i}]: true/false questions should explain why the correct option is right.`,
        );
      }
      const wrongOption = answer.toLowerCase() === "true" ? "false" : "true";
      if (!q.tutor?.whyWrong?.some((entry) => entry.option.toLowerCase() === wrongOption)) {
        warnings.push(
          `questions[${i}]: add a tutor.whyWrong explanation for the incorrect true/false option.`,
        );
      }
      break;
    }
    case "ordering": {
      if (!q.items || q.items.length < 2) {
        errors.push(
          `questions[${i}]: ordering questions need at least 2 items, listed in the correct order.`,
        );
      } else if (q.items.some((item) => !item.trim())) {
        errors.push(`questions[${i}]: ordering items cannot be blank.`);
      } else if (
        new Set(q.items.map((item) => item.trim().toLowerCase())).size !== q.items.length
      ) {
        errors.push(`questions[${i}]: ordering items must be unique.`);
      } else {
        answer = serializeOrdering(q.items);
      }
      break;
    }
    case "matching": {
      if (!q.pairs || q.pairs.length < 2) {
        errors.push(
          `questions[${i}]: matching questions need at least 2 pairs — each with a question side and an answer side.`,
        );
      } else if (q.pairs.some((p) => !p.left.trim() || !p.right.trim())) {
        errors.push(
          `questions[${i}]: every pair needs both the question side and the answer side filled in.`,
        );
      } else if (new Set(q.pairs.map((p) => p.left.trim().toLowerCase())).size !== q.pairs.length) {
        errors.push(`questions[${i}]: matching pairs must have unique question sides.`);
      } else if (
        new Set(q.pairs.map((p) => p.right.trim().toLowerCase())).size !== q.pairs.length
      ) {
        errors.push(`questions[${i}]: matching pairs must have unique answer sides.`);
      } else {
        answer = serializeMatching(q.pairs);
      }
      break;
    }
    case "fill-blank": {
      if (countBlanks(q.question) === 0) {
        errors.push(
          `questions[${i}]: fill-blank questions must include at least one ${BLANK_TOKEN} placeholder in the question text.`,
        );
      }
      break;
    }
    case "word-bank": {
      const slots = countBlanks(q.question);
      if (!q.blanks || !q.blanks.length) {
        errors.push(
          `questions[${i}]: word-bank questions need the correct word for each ${BLANK_TOKEN} blank.`,
        );
      } else if (slots === 0) {
        errors.push(
          `questions[${i}]: word-bank questions must include at least one ${BLANK_TOKEN} placeholder in the question text.`,
        );
      } else if (slots !== q.blanks.length) {
        errors.push(
          `questions[${i}]: there are ${slots} ${BLANK_TOKEN} blank(s) in the question but ${q.blanks.length} answer word(s).`,
        );
      } else if (q.blanks.some((blank) => !blank.trim())) {
        errors.push(`questions[${i}]: word-bank blanks cannot be blank.`);
      } else if (
        new Set(q.blanks.map((blank) => blank.trim().toLowerCase())).size !== q.blanks.length
      ) {
        errors.push(`questions[${i}]: word-bank blanks must be unique.`);
      } else {
        answer = serializeWordBank(q.blanks);
        if (!q.wordBank || q.wordBank.length <= q.blanks.length) {
          warnings.push(
            `questions[${i}]: no extra wrong words in "wordBank" — the blanks will be easy to guess.`,
          );
        }
      }
      break;
    }
    case "passage-set":
    case "case-set":
    case "source-analysis":
    case "multi-part": {
      if (!q.parts || q.parts.length < 2)
        errors.push(`questions[${i}]: ${q.type} questions need at least 2 parts.`);
      if (
        (q.type === "passage-set" || q.type === "source-analysis" || q.type === "case-set") &&
        !q.stimulus?.trim()
      )
        errors.push(`questions[${i}]: ${q.type} questions need a stimulus (passage/source/case).`);
      (q.parts ?? []).forEach((part, pi) => {
        if (!part.answer.trim())
          errors.push(
            `questions[${i}]: part ${part.label || pi + 1} is missing its correct answer.`,
          );
        else if (part.options?.length && !part.options.includes(part.answer))
          errors.push(
            `questions[${i}]: part ${part.label || pi + 1}'s correct answer isn't one of its options.`,
          );
        assertUniqueOptions(part.options, `part ${part.label || pi + 1}`, i, errors);
      });
      answer = (q.parts ?? []).map((part) => part.answer).join(" | ");
      break;
    }
    case "cloze-passage": {
      const slots = countBlanks(q.stimulus ?? q.question);
      if (!q.blanks?.length || slots !== q.blanks.length)
        errors.push(
          `questions[${i}]: cloze-passage needs one blank answer per ___ (${slots} blanks, ${q.blanks?.length ?? 0} answers).`,
        );
      else answer = serializeWordBank(q.blanks);
      break;
    }
    case "table-interpretation":
    case "chart-reading":
    case "error-spotting":
    case "odd-one-out":
    case "confidence-mc": {
      if (!q.options || q.options.length < 2)
        errors.push(`questions[${i}]: ${q.type} questions need at least 2 options.`);
      else if (!q.options.includes(answer))
        errors.push(`questions[${i}]: the correct answer isn't one of the options you listed.`);
      if (q.type === "table-interpretation" && !q.stimulusTable)
        errors.push(`questions[${i}]: table-interpretation needs a stimulusTable.`);
      if (q.type === "chart-reading" && !q.stimulusChart)
        errors.push(`questions[${i}]: chart-reading needs a stimulusChart.`);
      // error-spotting options are sentence segments: still keyed by text
      // for grading, so case-variant duplicates are just as ambiguous.
      assertUniqueOptions(q.options, q.type, i, errors);
      break;
    }
    case "computation": {
      if (!q.numeric)
        errors.push(
          `questions[${i}]: computation questions need numeric {value, tolerance, unit}.`,
        );
      else answer = String(q.numeric.value);
      break;
    }
    case "assertion-reason": {
      if (!q.assertion?.trim() || !q.reason?.trim())
        errors.push(`questions[${i}]: assertion-reason needs both assertion and reason.`);
      if (!ASSERTION_REASON_VERDICTS.includes(answer as (typeof ASSERTION_REASON_VERDICTS)[number]))
        errors.push(
          `questions[${i}]: assertion-reason answer must be exactly one of: ${ASSERTION_REASON_VERDICTS.join(" / ")}.`,
        );
      break;
    }
    case "diagram-labelling": {
      if (!q.pairs || q.pairs.length < 2)
        errors.push(`questions[${i}]: diagram-labelling needs at least 2 label pairs.`);
      else if (q.pairs.some((p) => !p.left.trim() || !p.right.trim()))
        errors.push(
          `questions[${i}]: every diagram label needs both the prompt side and the label filled in.`,
        );
      else if (new Set(q.pairs.map((p) => p.left.trim().toLowerCase())).size !== q.pairs.length)
        errors.push(
          `questions[${i}]: diagram-labelling pairs must have unique prompt sides — responses are keyed by them.`,
        );
      else if (new Set(q.pairs.map((p) => p.right.trim().toLowerCase())).size !== q.pairs.length)
        errors.push(`questions[${i}]: diagram-labelling pairs must have unique labels.`);
      else answer = serializeMatching(q.pairs);
      break;
    }
    case "ranking": {
      if (!q.items || q.items.length < 3)
        errors.push(`questions[${i}]: ranking needs at least 3 items in correct order.`);
      else if (q.items.some((item) => !item.trim()))
        errors.push(`questions[${i}]: ranking items cannot be blank.`);
      else if (new Set(q.items.map((item) => item.trim().toLowerCase())).size !== q.items.length)
        errors.push(
          `questions[${i}]: ranking items must be unique — a repeated item can never earn full marks.`,
        );
      else answer = serializeOrdering(q.items);
      break;
    }
    case "two-tier": {
      if (!q.options || q.options.length < 2 || !q.options.includes(answer))
        errors.push(`questions[${i}]: two-tier tier 1 needs options containing the answer.`);
      if (!q.tier2 || !q.tier2.options.includes(q.tier2.answer))
        errors.push(`questions[${i}]: two-tier needs tier2 with its answer among its options.`);
      assertUniqueOptions(q.options, "two-tier tier 1", i, errors);
      assertUniqueOptions(q.tier2?.options, "two-tier tier 2", i, errors);
      break;
    }
    case "grid-selection": {
      if (!q.grid?.rows.length || !q.grid.columns.length || !q.grid.correct.length)
        errors.push(`questions[${i}]: grid-selection needs grid rows, columns and correct cells.`);
      else if (
        [...q.grid.rows, ...q.grid.columns].some((label) => !label.trim()) ||
        new Set(q.grid.rows.map((r) => r.trim().toLowerCase())).size !== q.grid.rows.length ||
        new Set(q.grid.columns.map((c) => c.trim().toLowerCase())).size !== q.grid.columns.length
      )
        errors.push(`questions[${i}]: grid rows and columns must be non-blank and unique.`);
      else if (new Set(q.grid.correct).size !== q.grid.correct.length)
        errors.push(`questions[${i}]: grid correct cells must not contain duplicates.`);
      else {
        // Correct cells are "Row × Column" strings the grid UI generates
        // verbatim; one outside rows × columns can never be ticked.
        const cells = new Set(
          q.grid.rows.flatMap((row) => q.grid!.columns.map((col) => `${row} × ${col}`)),
        );
        const outside = q.grid.correct.filter((cell) => !cells.has(cell));
        if (outside.length)
          errors.push(
            `questions[${i}]: grid correct cell(s) ${outside.map((c) => `"${c}"`).join(", ")} aren't in the grid — use "Row × Column" with a listed row and column.`,
          );
        else answer = JSON.stringify(q.grid.correct);
      }
      break;
    }
    case "short-response":
    case "essay": {
      if (!q.rubric?.length)
        warnings.push(`questions[${i}]: ${q.type} should carry a rubric for self-marking.`);
      break;
    }
    case "practical-task": {
      if (!q.checklist?.length)
        errors.push(`questions[${i}]: practical-task needs a checklist of observable steps.`);
      break;
    }
    case "sentence-correction":
      break;
    default:
      break;
  }

  if (
    !answer &&
    q.type !== "multiple-select" &&
    q.type !== "ordering" &&
    q.type !== "matching" &&
    q.type !== "word-bank" &&
    q.type !== "passage-set" &&
    q.type !== "case-set" &&
    q.type !== "source-analysis" &&
    q.type !== "multi-part" &&
    q.type !== "cloze-passage" &&
    q.type !== "diagram-labelling" &&
    q.type !== "ranking" &&
    q.type !== "grid-selection" &&
    q.type !== "practical-task"
  ) {
    errors.push(`questions[${i}]: this ${q.type} question is missing its correct answer.`);
  }
  if (q.type !== "multiple-choice" && q.type !== "multiple-select" && q.type !== "true-false") {
    if (!q.incorrectExplanation?.trim()) {
      warnings.push(
        `questions[${i}]: add an incorrectExplanation describing common mistakes or misconceptions.`,
      );
    }
  }

  const built: Question = {
    id,
    type: q.type,
    question: q.question,
    answer,
    options: q.options,
    correctOptions: q.correctOptions,
    explanation: q.explanation,
    incorrectExplanation: q.incorrectExplanation,
    difficulty: q.difficulty,
    concept: q.concept,
    hint: q.hint,
    tags: q.tags,
    tutor: q.tutor,
    items: q.items,
    pairs: q.pairs,
    blanks: q.blanks,
    wordBank: q.wordBank,
    stimulus: q.stimulus,
    stimulusTable: q.stimulusTable,
    stimulusChart: q.stimulusChart,
    numeric: q.numeric,
    rubric: q.rubric,
    parts: q.parts?.map((part, pi) => ({ ...part, id: part.id ?? `${id}-part-${pi + 1}` })),
    points: q.points,
    assertion: q.assertion,
    reason: q.reason,
    diagram: q.diagram,
    grid: q.grid,
    checklist: q.checklist,
    tier2: q.tier2,
  };
  built.answer = canonicalAnswer(built);
  return built;
}

/**
 * Validates a raw question list through the same schema + per-type rules as
 * deck import. Exam import uses this so untrusted exam JSON meets the same
 * trust boundary as decks (allowlisted fields, caps, canonical answers).
 */
export function validateQuestionList(rawQuestions: unknown[]): {
  questions: Question[];
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const questions: Question[] = [];
  rawQuestions.forEach((raw, i) => {
    const parsed = questionSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        errors.push(`questions[${i}].${issue.path.join(".")}: ${issue.message}`);
      return;
    }
    questions.push(buildQuestion(parsed.data, i, errors, warnings, parsed.data.id || uid()));
  });
  return { questions, errors, warnings };
}

export const deckSchema = z.object({
  title: z.string().min(1, "Deck title is required").max(500),
  subject: z.string().default("General"),
  description: z.string().max(10000).optional(),
  tags: z.array(z.string().max(200)).max(100).default([]),
  isSTEM: z.boolean().optional(),
  needsEquations: z.boolean().optional(),
  needsGraphs: z.boolean().optional(),
  questions: z.array(questionSchema).min(1, "A deck needs at least one question").max(10000),
  /** Optional AI-planned Learning Path; a deterministic one is built when absent. */
  learningPath: z.unknown().optional(),
  /** Shared length/detail setting used to plan the path. */
  lengthPreset: z.enum(["shorter", "short", "regular", "long", "longer"]).optional(),
});

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  deck?: Deck;
}

const uid = () => createId();

export function validateDeckJson(raw: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }

  if (Array.isArray(data)) {
    data = { title: "Imported Deck", subject: "General", questions: data };
    warnings.push(
      "You pasted a plain list of questions — we made a new deck named “Imported Deck” for them.",
    );
  }

  const parsed = deckSchema.safeParse(data);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join(".") || "root"}: ${issue.message}`);
    }
    return { ok: false, errors, warnings };
  }

  // A deck that repeats the same question would study it twice and count
  // it twice in due totals, so a repeated question text fails the import
  // instead of landing as a second card.
  const seenDeckText = new Set<string>();
  const questions: Question[] = parsed.data.questions.map((q, i) => {
    const text = q.question.trim().toLowerCase();
    if (seenDeckText.has(text)) {
      errors.push(
        `questions[${i}]: this question is a duplicate of an earlier question in this deck.`,
      );
    }
    seenDeckText.add(text);
    if (!q.explanation)
      warnings.push(`questions[${i}]: no explanation given — adding one makes review stronger.`);
    if (!q.concept)
      warnings.push(`questions[${i}]: no topic tag — your weak-topic page has less to work with.`);
    return buildQuestion(q, i, errors, warnings, q.id || uid());
  });

  if (errors.length) return { ok: false, errors, warnings };

  const deck: Deck = {
    id: uid(),
    title: parsed.data.title,
    subject: parsed.data.subject,
    description: parsed.data.description,
    color: DECK_COLORS[Math.floor(Math.random() * DECK_COLORS.length)],
    tags: parsed.data.tags,
    isSTEM: parsed.data.isSTEM,
    needsEquations: parsed.data.needsEquations,
    needsGraphs: parsed.data.needsGraphs,
    createdAt: Date.now(),
    favorite: false,
    questions,
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };

  if (parsed.data.learningPath) {
    deck.learningPath = parseLearningPath(parsed.data.learningPath, deck, {
      lengthPreset: parsed.data.lengthPreset,
      source: "imported",
    });
  } else {
    deck.learningPath = buildLearningPath(deck, {
      source: "imported",
      lengthPreset: parsed.data.lengthPreset ?? "regular",
    });
    warnings.push(
      "No learning path was supplied — we planned one automatically from the questions.",
    );
  }

  return { ok: true, errors, warnings, deck };
}

export const SAMPLE_DECK_JSON = `{
  "title": "Cell Biology — Membranes & Transport",
  "subject": "Biology",
  "description": "Core concepts on membrane structure and transport mechanisms.",
  "tags": ["biology", "cells", "exam-prep"],
  "lengthPreset": "regular",
  "questions": [
    {
      "type": "multiple-choice",
      "question": "Which model best describes the plasma membrane?",
      "options": [
        "Fluid mosaic model",
        "Rigid lattice model",
        "Static bilayer model",
        "Protein shell model"
      ],
      "answer": "Fluid mosaic model",
      "explanation": "Lipids and proteins move laterally, forming a fluid mosaic.",
      "difficulty": "easy",
      "concept": "Membrane structure",
      "hint": "The name describes proteins drifting in a sea of lipid.",
      "tutor": {
        "simple": "The membrane is not a wall. It is a moving soup of fat with protein chunks floating around in it, so it can bend, seal and let things through.",
        "whyCorrect": "The fluid mosaic model explains both the flexible lipid bilayer and the proteins that move within it.",
        "mnemonic": "MOSAIC = Molecules On the Surface And Inside Constantly — the pieces are always shuffling.",
        "example": "Think of oil and water in a jar that never fully settles: the oil slides around, and little protein droplets travel through it.",
        "whyWrong": [
          {
            "option": "Rigid lattice model",
            "why": "A lattice cannot bend, but membranes must flex to pinch off vesicles and let cells change shape."
          },
          {
            "option": "Static bilayer model",
            "why": "A static bilayer denies the lateral movement proved by FRAP experiments, where labelled proteins spread across the membrane."
          },
          {
            "option": "Protein shell model",
            "why": "Proteins are scattered through the bilayer, not a shell around it; the lipid is the continuous part."
          }
        ]
      },
      "tags": ["membranes", "models"]
    },
    {
      "type": "true-false",
      "question": "Facilitated diffusion requires ATP.",
      "answer": "false",
      "explanation": "It is passive; it uses the concentration gradient, not ATP.",
      "difficulty": "medium",
      "concept": "Passive transport",
      "hint": "The word 'facilitated' means helped, not powered.",
      "tutor": {
        "simple": "Facilitated diffusion means a channel protein helps a molecule cross the membrane, but the molecule still goes downhill — following the concentration gradient. No energy is paid.",
        "whyCorrect": "Facilitated diffusion follows the concentration gradient, so it does not spend ATP.",
        "mnemonic": "Facilitated = helped by a channel. Diffusion = still goes downhill. No ATP paid.",
        "example": "Glucose entering a red blood cell through GLUT1 is facilitated diffusion: the channel helps it cross, but glucose flows from high concentration outside the cell to low concentration inside.",
        "whyWrong": [
          {
            "option": "True",
            "why": "Active transport requires ATP because it works uphill. Facilitated diffusion is passive and always follows the gradient."
          }
        ]
      },
      "tags": ["passive transport", "diffusion"]
    },
    {
      "type": "fill-blank",
      "question": "The sodium-potassium pump moves ___ sodium ions out per cycle.",
      "answer": "3",
      "explanation": "3 Na+ out, 2 K+ in, per ATP hydrolysed.",
      "incorrectExplanation": "A common mistake is reversing the 3:2 ratio or assuming the same number of each ion moves. The pump exports three sodium ions and imports two potassium ions per ATP.",
      "difficulty": "medium",
      "concept": "Active transport",
      "hint": "Think about why it is called the sodium-potassium pump: how many sodiums versus how many potassiums?",
      "tutor": {
        "simple": "Every time the pump uses one ATP, it moves 3 sodium ions OUT of the cell and 2 potassium ions IN. The numbers are hardwired into the pump's structure.",
        "mnemonic": "3 Na OUT, 2 K IN, per ATP spent.",
        "example": "In each cycle: 3 Na+ leave, 2 K+ enter. The pump is never 1-to-1 — it always favours sodium export.",
        "whyWrong": []
      },
      "tags": ["active transport", "ion pumps"]
    },
    {
      "type": "short-answer",
      "question": "Define osmosis in one sentence.",
      "answer": "The movement of water across a semipermeable membrane from low to high solute concentration.",
      "explanation": "Water follows the solute gradient.",
      "incorrectExplanation": "A common misconception is that water moves toward the lower solute concentration. It moves toward the side with more solute, where water concentration is lower.",
      "difficulty": "medium",
      "concept": "Osmosis",
      "tutor": {
        "simple": "Osmosis is water moving to the crowded side. The water goes where there is more dissolved stuff, trying to even things out.",
        "mnemonic": "Water follows salt.",
        "example": "Put a raisin in water: the inside is saltier, so water moves in and the raisin plumps up."
      }
    },
    {
      "type": "flashcard",
      "question": "Hypertonic solution",
      "answer": "A solution with higher solute concentration than the cell, causing water to leave the cell.",
      "difficulty": "easy",
      "concept": "Tonicity",
      "hint": "Hyper- means more; tonic means solute concentration.",
      "tutor": {
        "simple": "Hypertonic means the solution around the cell has MORE dissolved stuff than inside the cell. Water always moves toward the higher salt concentration, so water leaves the cell and it shrivels.",
        "mnemonic": "HYPERtonic = solution has a HYPERamount of salt. Water leaves = cell shrinks.",
        "example": "Putting a cell in salt water (hypertonic) makes it shrivel, like a raisin. The water inside moves out toward the salty outside.",
        "whyWrong": []
      },
      "explanation": "Hypertonic solutions have more dissolved particles outside the cell than inside, causing water to move out by osmosis.",
      "incorrectExplanation": "A common mix-up is reversing hypertonic and hypotonic. Hypertonic means more solute outside the cell, so water leaves the cell.",
      "tags": ["tonicity", "osmosis"]
    },
    {
      "type": "ordering",
      "question": "Arrange the steps of the sodium-potassium pump cycle.",
      "items": [
        "3 Na+ bind to the pump inside the cell",
        "ATP is hydrolysed and the pump is phosphorylated",
        "The pump changes shape and releases Na+ outside",
        "2 K+ bind and the phosphate is released",
        "The pump returns to its original shape, releasing K+ inside"
      ],
      "explanation": "Each conformational change is driven by phosphorylation then dephosphorylation.",
      "incorrectExplanation": "A common mistake is placing potassium binding before sodium is released. The pump first binds and exports sodium, then binds potassium and resets.",
      "difficulty": "hard",
      "concept": "Active transport",
      "hint": "ATP binding and hydrolysis cause the shape changes; potassium comes in after sodium goes out.",
      "tutor": {
        "simple": "The pump is a shape-shifter. When ATP sticks and breaks, it triggers shape changes that move ions. Sodium escapes on one conformation, potassium enters on the next.",
        "mnemonic": "Bind Na+ → zap ATP → pump flips → Na+ out → K+ in → pump flips back.",
        "example": "Like a turnstile that takes a coin (ATP), rotates (shape change), lets 3 people out one side and 2 people in from the other.",
        "whyWrong": []
      },
      "tags": ["active transport", "mechanism"]
    },
    {
      "type": "matching",
      "question": "Match each transport process with its description.",
      "pairs": [
        { "left": "Osmosis", "right": "Water moves down its own gradient" },
        { "left": "Facilitated diffusion", "right": "Solutes cross via proteins, no ATP" },
        { "left": "Active transport", "right": "Solutes move against a gradient using ATP" },
        { "left": "Endocytosis", "right": "Material enters the cell in a vesicle" }
      ],
      "difficulty": "medium",
      "concept": "Transport mechanisms",
      "explanation": "Each mechanism has a distinct energy requirement and purpose.",
      "incorrectExplanation": "A common mistake is treating all transport as passive. Active transport spends energy to move substances against a gradient, while osmosis and facilitated diffusion follow gradients.",
      "hint": "Two are passive, one uses ATP, one uses vesicles. Look for keywords like 'water', 'protein', 'ATP', 'vesicle'.",
      "tutor": {
        "simple": "Osmosis is water following salt. Facilitated diffusion is molecules following their gradient through a channel (passive, no energy). Active transport is molecules being pushed against their gradient (costs ATP). Endocytosis is a vesicle engulfing material (also costs ATP).",
        "mnemonic": "Osmosis = water moves. Facilitated = passive, with help. Active = costs ATP. Endocytosis = vesicle eats.",
        "example": "A cell swelling in pure water is osmosis. Glucose entering through GLUT1 is facilitated diffusion. The Na+ gradient built by the pump is active transport. Eating bacteria is endocytosis.",
        "whyWrong": []
      },
      "tags": ["transport mechanisms", "comparison"]
    },
    {
      "type": "word-bank",
      "question": "In a ___ solution the cell swells, while in a ___ solution it shrinks.",
      "blanks": ["hypotonic", "hypertonic"],
      "wordBank": ["hypotonic", "hypertonic", "isotonic", "amphipathic"],
      "explanation": "Water always moves toward the higher solute concentration.",
      "incorrectExplanation": "A common misconception is that water moves away from solute. Water moves toward the higher solute concentration, so the cell swells in hypotonic solution and shrinks in hypertonic solution.",
      "difficulty": "medium",
      "concept": "Tonicity",
      "hint": "Hypo- means less salt (cell swells as water enters), hyper- means more salt (cell shrinks as water leaves).",
      "tutor": {
        "simple": "Hypotonic = fewer dissolved particles outside, so water enters the cell and it swells. Hypertonic = more dissolved particles outside, so water leaves the cell and it shrinks.",
        "mnemonic": "Hypotonic = cell swells. Hypertonic = cell shrinks. Water always follows the salt.",
        "example": "Put a cell in pure water (hypotonic): it balloons. Put a cell in salt water (hypertonic): it shrivels like a raisin.",
        "whyWrong": []
      },
      "tags": ["tonicity", "osmosis", "solutions"]
    }
  ],
  "learningPath": {
    "title": "Membranes & Transport",
    "description": "From membrane structure to transport mechanisms, then a mixed mastery check.",
    "stages": [
      {
        "title": "Foundations: Membrane structure",
        "description": "Meet the fluid mosaic model and the molecules that make up the membrane.",
        "purpose": "concept-exposure",
        "objectives": ["Describe the fluid mosaic model in your own words.", "Recognise the roles of lipids and proteins."],
        "concepts": ["Membrane structure"],
        "prerequisiteConcepts": [],
        "difficultyTarget": "easy",
        "estimatedMinutes": 8,
        "activities": [
          {
            "type": "concept-introduction",
            "title": "Meet the membrane",
            "description": "A first pass over the model and its components.",
            "objective": "Build a first mental model of membrane structure.",
            "estimatedMinutes": 8,
            "questions": [1, 2]
          }
        ]
      },
      {
        "title": "Apply membrane transport",
        "description": "Use the transport mechanisms on new situations.",
        "purpose": "application",
        "objectives": ["Choose the right transport mechanism for a scenario.", "Explain why a cell swells or shrinks."],
        "concepts": ["Transport mechanisms", "Tonicity"],
        "prerequisiteConcepts": ["Membrane structure"],
        "difficultyTarget": "medium",
        "estimatedMinutes": 10,
        "activities": [
          {
            "type": "application-exercises",
            "title": "Apply it",
            "description": "Put the transport ideas to work.",
            "objective": "Use the concepts in new situations.",
            "estimatedMinutes": 10,
            "questions": [3, 4, 5]
          }
        ]
      },
      {
        "title": "Mastery check",
        "description": "A mixed set covering structure, transport and tonicity.",
        "purpose": "mastery",
        "objectives": ["Answer harder mixed questions without support."],
        "concepts": ["Membrane structure", "Transport mechanisms", "Tonicity"],
        "prerequisiteConcepts": ["Membrane structure", "Transport mechanisms"],
        "difficultyTarget": "hard",
        "estimatedMinutes": 8,
        "activities": [
          {
            "type": "mastery-check",
            "title": "Mastery check",
            "description": "Confirm the whole journey holds together.",
            "objective": "Meet the stage's mastery bar.",
            "estimatedMinutes": 8,
            "questions": [2, 4, 5]
          }
        ]
      }
    ],
    "estimatedMinutes": 26,
    "conceptsCovered": ["Membrane structure", "Transport mechanisms", "Tonicity"]
  }
}`;

export const FIELD_DOCS: { field: string; type: string; required: boolean; note: string }[] = [
  { field: "title", type: "string", required: true, note: "Deck name shown in your library." },
  { field: "subject", type: "string", required: false, note: "Used for grouping and filtering." },
  { field: "description", type: "string", required: false, note: "Short summary of the deck." },
  { field: "tags", type: "string[]", required: false, note: "Free-form tags for search." },
  {
    field: "lengthPreset",
    type: '"shorter" | "short" | "regular" | "long" | "longer"',
    required: false,
    note: "The shared Learning Path depth setting used when this deck was generated.",
  },
  {
    field: "learningPath",
    type: "LearningPath",
    required: false,
    note: "Progressive stages and activities; built automatically from questions when omitted.",
  },
  { field: "questions", type: "Question[]", required: true, note: "At least one question." },
  {
    field: "questions[].type",
    type: '"flashcard" | "multiple-choice" | "multiple-select" | "true-false" | "fill-blank" | "short-answer" | "ordering" | "matching" | "word-bank"',
    required: true,
    note: "Determines how the question is presented.",
  },
  { field: "questions[].question", type: "string", required: true, note: "The prompt shown." },
  {
    field: "questions[].answer",
    type: "string",
    required: true,
    note: 'Correct answer. Must match an option for multiple-choice; "true"/"false" for true-false. Not needed for multiple-select, ordering, matching or word-bank.',
  },
  {
    field: "questions[].options",
    type: "string[]",
    required: false,
    note: "Required for multiple-choice (2–6 entries) and multiple-select (3–6 entries).",
  },
  {
    field: "questions[].correctOptions",
    type: "string[]",
    required: false,
    note: "Required for multiple-select — at least two exact option texts; include at least one distractor in options. Answers require the exact set.",
  },
  {
    field: "questions[].items",
    type: "string[]",
    required: false,
    note: "Required for ordering — the items listed in their correct sequence (they are shuffled for the learner).",
  },
  {
    field: "questions[].pairs",
    type: "{ left: string; right: string }[]",
    required: false,
    note: "Required for matching — 2+ couples; the right-hand answers are shuffled.",
  },
  {
    field: "questions[].blanks",
    type: "string[]",
    required: false,
    note: "Required for word-bank — the correct word for each ___ placeholder, in order.",
  },
  {
    field: "questions[].wordBank",
    type: "string[]",
    required: false,
    note: "Word-bank pool: the blank answers plus distractor words.",
  },
  {
    field: "questions[].explanation",
    type: "string",
    required: false,
    note: "Shown after answering. Strongly recommended.",
  },
  {
    field: "questions[].incorrectExplanation",
    type: "string",
    required: false,
    note: "Common wrong answers and the misconceptions behind them for single-answer questions.",
  },
  {
    field: "questions[].tutor.whyCorrect",
    type: "string",
    required: false,
    note: "For multiple-choice, multiple-select or true/false, explain why the correct option(s) are right.",
  },
  {
    field: "questions[].tutor.whyWrong",
    type: "{ option: string; why: string }[]",
    required: false,
    note: "One entry per incorrect multiple-choice, multiple-select or true/false option.",
  },
  {
    field: "questions[].difficulty",
    type: '"easy" | "medium" | "hard"',
    required: false,
    note: "Defaults to medium. Powers difficulty filters and analytics.",
  },
  {
    field: "questions[].concept",
    type: "string",
    required: false,
    note: "Topic label — powers weak/strong topic analytics.",
  },
  { field: "questions[].hint", type: "string", required: false, note: "Optional nudge." },
];
/* ------------------------------------------------------------------ *
 * Additional questions (question-pack) schema
 * Used when expanding an existing deck instead of creating a new one.
 * ------------------------------------------------------------------ */

export const questionPackSchema = z.object({
  deckTitle: z.string().optional(),
  questions: z
    .array(questionSchema)
    .min(1, "A question pack needs at least one question")
    .max(10000),
});

export interface QuestionsValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  questions?: Question[];
  deckTitle?: string;
}

/** Validates a questions-only JSON payload (object with `questions`, or a bare array). */
export function validateQuestionsJson(
  raw: string,
  existing: Question[] = [],
): QuestionsValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }

  if (Array.isArray(data)) data = { questions: data };
  if (data && typeof data === "object" && !("questions" in data)) {
    warnings.push("We couldn't find the list of questions — check the paste starts with them.");
  }

  const parsed = questionPackSchema.safeParse(data);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join(".") || "root"}: ${issue.message}`);
    }
    return { ok: false, errors, warnings };
  }

  const existingText = new Set(existing.map((q) => q.question.trim().toLowerCase()));

  // A question repeated inside the paste itself would land twice, so the
  // second copy is dropped (with a warning) instead of doubling the card.
  // Duplicates against the existing deck stay warnings — addQuestions
  // dedupes those by normalised text as well.
  const seenPackText = new Set<string>();
  const questions: Question[] = [];
  parsed.data.questions.forEach((q, i) => {
    const text = q.question.trim().toLowerCase();
    if (seenPackText.has(text)) {
      warnings.push(
        `questions[${i}]: this question appears more than once in the paste — keeping only the first copy.`,
      );
      return;
    }
    seenPackText.add(text);
    if (existingText.has(text)) {
      warnings.push(`questions[${i}]: looks like a duplicate of a question already in this deck.`);
    }
    if (!q.explanation)
      warnings.push(`questions[${i}]: no explanation given — adding one makes review stronger.`);
    questions.push(buildQuestion(q, i, errors, warnings, q.id || uid()));
  });

  if (errors.length) return { ok: false, errors, warnings };
  return {
    ok: true,
    errors,
    warnings,
    questions,
    deckTitle: parsed.data.deckTitle,
  };
}

export const SAMPLE_QUESTIONS_JSON = `{
  "deckTitle": "Cell Biology — Membranes & Transport",
  "questions": [
    {
      "type": "multiple-choice",
      "question": "Which transport protein moves ions against their gradient?",
      "options": ["Pump", "Channel", "Carrier (facilitated)", "Aquaporin"],
      "answer": "Pump",
      "explanation": "Pumps hydrolyse ATP to move ions up a gradient.",
      "difficulty": "medium",
      "concept": "Active transport",
      "hint": "Channels let ions fall down their gradient; this one spends energy to push back.",
      "tutor": {
        "simple": "A pump is the only transport protein that pays ATP to shove ions the wrong way — uphill, against their gradient.",
        "whyCorrect": "A pump hydrolyses ATP to move ions against their concentration or electrical gradient.",
        "mnemonic": "Pumps PUSH and PAY.",
        "example": "The sodium-potassium pump spends one ATP to push 3 Na+ out and 2 K+ in, both against their gradients.",
        "whyWrong": [
          {
            "option": "Channel",
            "why": "Channels are passive pores: ions only flow through them downhill, never against the gradient."
          },
          {
            "option": "Carrier (facilitated)",
            "why": "Carriers change shape but still follow the gradient; no ATP is spent, so they cannot go uphill."
          },
          {
            "option": "Aquaporin",
            "why": "Aquaporins transport water only, and passively at that."
          }
        ]
      },
      "tags": ["transport", "atp"]
    },
    {
      "type": "short-answer",
      "question": "What drives secondary active transport?",
      "answer": "The electrochemical gradient created by primary active transport.",
      "explanation": "It borrows energy stored in an existing ion gradient.",
      "incorrectExplanation": "A common misconception is that secondary active transport uses ATP directly. It actually uses the stored energy in an ion gradient created by primary active transport.",
      "difficulty": "hard",
      "concept": "Active transport",
      "hint": "Think about what primary active transport creates that secondary active transport can use.",
      "tutor": {
        "simple": "Primary active transport uses ATP to build a gradient of ions. Secondary active transport uses that gradient as an energy source, like a power plant using a dam.",
        "mnemonic": "Primary = builds the gradient (costs ATP). Secondary = coasts on it (free energy).",
        "example": "The Na+ gradient the pump builds can then drive glucose INTO a cell via secondary active transport, piggy-backing on the sodium flow.",
        "whyWrong": []
      },
      "tags": ["active transport", "energy"]
    },
    {
      "type": "word-bank",
      "question": "In a ___ solution the cell swells, while in a ___ solution it shrinks.",
      "blanks": ["hypotonic", "hypertonic"],
      "wordBank": ["hypotonic", "hypertonic", "isotonic", "amphipathic"],
      "explanation": "Water always moves toward the higher solute concentration.",
      "incorrectExplanation": "A common mistake is to reverse hypotonic and hypertonic. Less solute outside makes water enter and the cell swell; more solute outside makes water leave and the cell shrink.",
      "difficulty": "medium",
      "concept": "Tonicity",
      "hint": "Hypo- means less dissolved particles outside (water enters), hyper- means more (water leaves).",
      "tutor": {
        "simple": "Hypotonic solution has fewer dissolved particles outside the cell than inside, so water enters and the cell swells. Hypertonic has more outside, so water leaves and the cell shrinks.",
        "mnemonic": "Hypotonic swells. Hypertonic shrinks. Water follows salt.",
        "example": "Red blood cells in pure water swell and burst (hypotonic). Red blood cells in concentrated salt water shrivel (hypertonic).",
        "whyWrong": []
      },
      "tags": ["tonicity", "osmosis"]
    }
  ]
}`;

/**
 * Sample course JSON with modules, lessons, checkpoints, and final exam.
 */
export const SAMPLE_COURSE_JSON = `{
  "title": "Plant Biology Fundamentals",
  "subject": "Biology",
  "description": "A comprehensive introduction to plant structure, function, and ecology.",
  "level": "Grade 11",
  "color": "var(--deck-3)",
  "emoji": "🌱",
  "tags": ["biology", "plants", "ecology"],
  "isSTEM": true,
  "needsEquations": false,
  "needsGraphs": true,
  "objectives": [
    "Understand plant cell structure and function",
    "Learn about photosynthesis and respiration",
    "Explore plant growth and reproduction",
    "Analyze plant ecology and adaptation"
  ],
  "modules": [
    {
      "id": "module-1",
      "title": "Plant Cell Structure",
      "summary": "Learn about the unique structures found in plant cells.",
      "objectives": ["Identify plant cell organelles", "Understand cell wall function"],
      "lessons": [
        {
          "id": "lesson-1",
          "title": "Introduction to Plant Cells",
          "summary": "Overview of plant cell components.",
          "objectives": ["Define plant cells", "List key organelles"],
          "blocks": [
            {
              "id": "block-1",
              "type": "markdown",
              "markdown": "## What is a Plant Cell?\\n\\nPlant cells are eukaryotic cells found in plants. They have a **cell wall**, **large vacuole**, and **chloroplasts** that animal cells lack.\\n\\n### Key Features:\\n- Cell wall provides structure\\n- Vacuole stores water and maintains turgor pressure\\n- Chloroplasts conduct photosynthesis"
            },
            {
              "id": "block-2",
              "type": "checkpoint",
              "questionId": "q-checkpoint-1"
            }
          ],
          "questions": [
            {
              "id": "q-checkpoint-1",
              "type": "multiple-choice",
              "question": "Which organelle is unique to plant cells?",
              "options": ["Mitochondria", "Chloroplast", "Nucleus", "Ribosome"],
              "answer": "Chloroplast",
              "explanation": "Chloroplasts capture light energy and carry out photosynthesis.",
              "tutor": {
                "whyCorrect": "Chloroplasts contain chlorophyll and are the site of photosynthesis in plant cells.",
                "whyWrong": [
                  { "option": "Mitochondria", "why": "Mitochondria are found in both plant and animal cells." },
                  { "option": "Nucleus", "why": "Both plant and animal cells have a nucleus to hold their DNA." },
                  { "option": "Ribosome", "why": "Ribosomes make proteins and are present in both plant and animal cells." }
                ]
              },
              "difficulty": "easy",
              "concept": "Plant Cell Structure"
            }
          ],
          "linkedDeckIds": []
        }
      ]
    }
  ],
  "finalExam": {
    "id": "final-exam",
    "title": "Plant Biology Final Exam",
    "passingScore": 70,
    "timeLimitMinutes": 90,
    "questions": [
      {
        "id": "q-final-1",
        "type": "multiple-choice",
        "question": "What is the primary function of chloroplasts?",
        "options": ["Energy production", "Photosynthesis", "Protein synthesis", "Water storage"],
        "answer": "Photosynthesis",
        "explanation": "Chloroplasts convert light energy into chemical energy during photosynthesis.",
        "tutor": {
          "whyCorrect": "Chloroplasts contain chlorophyll and the membrane systems that carry out photosynthesis.",
          "whyWrong": [
            { "option": "Energy production", "why": "This is too broad; chloroplasts specifically capture light to build sugars." },
            { "option": "Protein synthesis", "why": "Ribosomes assemble proteins; that is not the chloroplast's primary role." },
            { "option": "Water storage", "why": "The large central vacuole stores water in plant cells." }
          ]
        },
        "difficulty": "medium",
        "concept": "Photosynthesis"
      }
    ]
  },
  "linkedDeckIds": [],
  "createdAt": 1699564800000,
  "updatedAt": 1699564800000
}`;

/**
 * Sample module JSON with blocks, questions, and linked decks.
 */
export const SAMPLE_MODULE_JSON = `{
  "id": "module-photosynthesis",
  "title": "Photosynthesis: Light and Dark Reactions",
  "subject": "Biology",
  "color": "var(--deck-2)",
  "emoji": "☀️",
  "tags": ["photosynthesis", "energy", "biology"],
  "isSTEM": true,
  "needsEquations": true,
  "needsGraphs": true,
  "difficulty": 2,
  "objectives": [
    "Understand the light-dependent reactions",
    "Learn the Calvin cycle (light-independent reactions)",
    "Compare C3 and C4 photosynthesis"
  ],
  "estimatedMinutes": 45,
  "blocks": [
    {
      "id": "block-1",
      "type": "markdown",
      "markdown": "# Photosynthesis Overview\\n\\nPhotosynthesis is the process by which plants convert light energy into chemical energy. The overall equation is:\\n\\n$$6CO_2 + 6H_2O + \\\\text{light energy} \\\\rightarrow C_6H_{12}O_6 + 6O_2$$"
    },
    {
      "id": "block-2",
      "type": "markdown",
      "markdown": "## Light-Dependent Reactions\\n\\nThese occur in the **thylakoid membranes** and produce ATP and NADPH:\\n\\n- **Photolysis**: Water is split, releasing $O_2$\\n- **Electron Transport**: High-energy electrons move through the chain\\n- **Chemiosmosis**: Creates a proton gradient for ATP synthesis"
    },
    {
      "id": "block-3",
      "type": "checkpoint",
      "questionId": "q-1"
    }
  ],
  "questions": [
    {
      "id": "q-1",
      "type": "multiple-choice",
      "question": "Where do the light-dependent reactions occur?",
      "options": ["Stroma", "Thylakoid membrane", "Grana", "Chloroplast matrix"],
      "answer": "Thylakoid membrane",
      "explanation": "The light-dependent reactions take place in the thylakoid membranes.",
      "tutor": {
        "whyCorrect": "Chlorophyll and the electron transport chain are embedded in thylakoid membranes.",
        "whyWrong": [
          { "option": "Stroma", "why": "The stroma is where the Calvin cycle takes place." },
          { "option": "Grana", "why": "Grana are stacks of thylakoids, not the membrane location itself." },
          { "option": "Chloroplast matrix", "why": "Chloroplasts have stroma rather than a matrix; the reactions occur in thylakoid membranes." }
        ]
      },
      "difficulty": "medium",
      "concept": "Light-Dependent Reactions"
    },
    {
      "id": "q-2",
      "type": "short-answer",
      "question": "What are the two products of the light-dependent reactions?",
      "answer": "ATP and NADPH",
      "explanation": "The light reactions produce ATP and NADPH to power the Calvin cycle.",
      "incorrectExplanation": "A common mistake is including oxygen as an energy carrier. Oxygen is released as a by-product, while ATP and NADPH carry energy to the Calvin cycle.",
      "difficulty": "medium",
      "concept": "Light-Dependent Reactions"
    }
  ],
  "linkedDeckIds": ["deck-photosynthesis"],
  "createdAt": 1699564800000,
  "updatedAt": 1699564800000
}`;

/**
 * Validates a course JSON payload.
 */
export function validateCourseJson(raw: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }

  if (!data || typeof data !== "object") {
    return {
      ok: false,
      errors: ["Course data must be a JSON object."],
      warnings,
    };
  }

  const obj = data as Record<string, unknown>;

  // Required fields
  if (!obj.title || typeof obj.title !== "string") {
    errors.push("title: Course must have a title (string).");
  }
  if (!obj.subject || typeof obj.subject !== "string") {
    errors.push("subject: Course must have a subject (string).");
  }
  if (!obj.color || typeof obj.color !== "string") {
    errors.push("color: Course must have a color (string, hex or CSS var).");
  }
  if (!Array.isArray(obj.objectives) || obj.objectives.length === 0) {
    errors.push("objectives: Course must have at least one learning objective.");
  }
  if (!Array.isArray(obj.modules) || obj.modules.length === 0) {
    errors.push("modules: Course must have at least one module.");
  }

  if (errors.length) return { ok: false, errors, warnings };

  return {
    ok: true,
    errors,
    warnings,
    deck: undefined, // Courses don't map to deck structure
  };
}

/**
 * Validates a module JSON payload.
 */
export function validateModuleJson(raw: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      errors: [`That text isn't valid JSON — ${(e as Error).message}`],
      warnings,
    };
  }

  if (!data || typeof data !== "object") {
    return {
      ok: false,
      errors: ["Module data must be a JSON object."],
      warnings,
    };
  }

  const obj = data as Record<string, unknown>;

  // Required fields
  if (!obj.id || typeof obj.id !== "string") {
    errors.push("id: Module must have a unique ID (string).");
  }
  if (!obj.title || typeof obj.title !== "string") {
    errors.push("title: Module must have a title (string).");
  }
  if (!obj.subject || typeof obj.subject !== "string") {
    errors.push("subject: Module must have a subject (string).");
  }
  if (!obj.color || typeof obj.color !== "string") {
    errors.push("color: Module must have a color (string, hex or CSS var).");
  }
  if (!obj.emoji || typeof obj.emoji !== "string") {
    errors.push("emoji: Module must have an emoji (string).");
  }
  if (!Array.isArray(obj.blocks) || obj.blocks.length === 0) {
    errors.push("blocks: Module must have at least one content block.");
  }
  if (!Array.isArray(obj.questions)) {
    errors.push("questions: Module must have a questions array.");
  }
  if (!Array.isArray(obj.objectives) || obj.objectives.length === 0) {
    errors.push("objectives: Module must have at least one learning objective.");
  }

  if (errors.length) return { ok: false, errors, warnings };

  return {
    ok: true,
    errors,
    warnings,
    deck: undefined, // Modules don't map to deck structure
  };
}

/**
 * Field documentation for courses.
 */
export const COURSE_FIELD_DOCS: { field: string; type: string; required: boolean; note: string }[] =
  [
    { field: "title", type: "string", required: true, note: "Course name shown in your library." },
    {
      field: "subject",
      type: "string",
      required: true,
      note: "Subject area for organization (e.g., 'Biology', 'Mathematics').",
    },
    {
      field: "description",
      type: "string",
      required: false,
      note: "Detailed description of the course.",
    },
    {
      field: "level",
      type: "string",
      required: false,
      note: "Grade or proficiency level (e.g., 'Grade 11', 'Advanced').",
    },
    {
      field: "color",
      type: "string (hex or CSS var)",
      required: true,
      note: "Color for the course card. Use hex (#FF5733) or CSS variable (var(--deck-3)).",
    },
    {
      field: "emoji",
      type: "string",
      required: false,
      note: "Single emoji to display on the course card.",
    },
    {
      field: "tags",
      type: "array<string>",
      required: false,
      note: "Array of tags for filtering (e.g., ['biology', 'ecology']).",
    },
    {
      field: "isSTEM",
      type: "boolean",
      required: false,
      note: "Set to true for STEM subjects; shows math helpers.",
    },
    {
      field: "needsEquations",
      type: "boolean",
      required: false,
      note: "Set to true if content includes LaTeX equations ($...$).",
    },
    {
      field: "needsGraphs",
      type: "boolean",
      required: false,
      note: "Set to true if content includes diagrams or graphs.",
    },
    {
      field: "objectives",
      type: "array<string>",
      required: true,
      note: "Learning objectives for the course.",
    },
    {
      field: "modules",
      type: "array<CourseModule>",
      required: true,
      note: "Array of course modules.",
    },
    {
      field: "finalExam",
      type: "CourseAssessment",
      required: false,
      note: "Final exam assessment.",
    },
    {
      field: "linkedDeckIds",
      type: "array<string>",
      required: false,
      note: "IDs of decks linked to this course.",
    },
    {
      field: "createdAt",
      type: "number (timestamp)",
      required: true,
      note: "Unix timestamp when course was created.",
    },
    {
      field: "updatedAt",
      type: "number (timestamp)",
      required: true,
      note: "Unix timestamp when course was last updated.",
    },
  ];

/**
 * Field documentation for modules.
 */
export const MODULE_FIELD_DOCS: { field: string; type: string; required: boolean; note: string }[] =
  [
    { field: "id", type: "string", required: true, note: "Unique identifier for the module." },
    { field: "title", type: "string", required: true, note: "Module title." },
    { field: "subject", type: "string", required: true, note: "Subject area (e.g., 'Biology')." },
    {
      field: "color",
      type: "string (hex or CSS var)",
      required: true,
      note: "Color for the module card.",
    },
    { field: "emoji", type: "string", required: true, note: "Single emoji for the module." },
    {
      field: "tags",
      type: "array<string>",
      required: false,
      note: "Array of tags for categorization.",
    },
    { field: "isSTEM", type: "boolean", required: true, note: "Whether this is a STEM module." },
    {
      field: "needsEquations",
      type: "boolean",
      required: true,
      note: "Whether content includes LaTeX.",
    },
    {
      field: "needsGraphs",
      type: "boolean",
      required: true,
      note: "Whether content includes graphs/diagrams.",
    },
    {
      field: "difficulty",
      type: "number (1-3)",
      required: true,
      note: "Difficulty level: 1=easy, 2=medium, 3=hard.",
    },
    { field: "objectives", type: "array<string>", required: true, note: "Learning objectives." },
    {
      field: "estimatedMinutes",
      type: "number",
      required: true,
      note: "Estimated time to complete in minutes.",
    },
    {
      field: "blocks",
      type: "array<CourseBlock>",
      required: true,
      note: "Array of content blocks (markdown, callouts, checkpoints, etc.).",
    },
    {
      field: "questions",
      type: "array<Question>",
      required: true,
      note: "Array of questions in the module.",
    },
    {
      field: "linkedDeckIds",
      type: "array<string>",
      required: false,
      note: "IDs of related decks.",
    },
    { field: "notes", type: "string", required: false, note: "Additional notes about the module." },
    {
      field: "notebookId",
      type: "string",
      required: false,
      note: "ID of associated notebook if applicable.",
    },
    {
      field: "createdAt",
      type: "number (timestamp)",
      required: true,
      note: "Unix timestamp when module was created.",
    },
    {
      field: "updatedAt",
      type: "number (timestamp)",
      required: true,
      note: "Unix timestamp when module was last updated.",
    },
  ];
