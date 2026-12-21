import type { QuestionType } from "./types";

/**
 * Registry of every question type Knowly knows, old and new.
 *
 * Proper Exams (21 Dec 2026) introduces exam-grade types, and Fred's rule is
 * that whatever is introduced in exams is introduced across the app: decks,
 * course/module quizzes, checkpoints, final exams, the quiz engine, import
 * validation, Prompt Forge and print. This registry is the single place a
 * type is declared; surfaces read labels/flags from here instead of keeping
 * their own lists, so an approved type drops in everywhere at once.
 *
 * The approved new-type set is Fred's call — add entries here (and to the
 * QuestionType union) as he approves them; grading lives in answers.ts,
 * rendering in components/questions, print in components/print.
 */
export interface QuestionTypeDef {
  id: QuestionType;
  label: string;
  /** one line for pickers and Prompt Forge */
  hint: string;
  /** true when the app can mark it without the learner self-marking */
  autoGraded: boolean;
  /** options are shuffled wherever the question is shown, print included */
  shuffleOptions: boolean;
  /** answer is a serialised structure, never a raw text box */
  structuredAnswer: boolean;
  /** introduced with Proper Exams rather than the original nine */
  examGrade?: boolean;
}

export const QUESTION_TYPE_DEFS: QuestionTypeDef[] = [
  {
    id: "flashcard",
    label: "Flashcard",
    hint: "Front/back recall, self-graded",
    autoGraded: false,
    shuffleOptions: false,
    structuredAnswer: false,
  },
  {
    id: "multiple-choice",
    label: "Multiple Choice",
    hint: "One correct option",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
  },
  {
    id: "multiple-select",
    label: "Select All That Apply",
    hint: "Every correct option",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
  },
  {
    id: "true-false",
    label: "True / False",
    hint: "Judge the statement",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: false,
  },
  {
    id: "fill-blank",
    label: "Fill in the Blank",
    hint: "Type the missing word",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: false,
  },
  {
    id: "short-answer",
    label: "Short Answer",
    hint: "Brief typed answer",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: false,
  },
  {
    id: "ordering",
    label: "Ordering",
    hint: "Put items in sequence",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
  },
  {
    id: "matching",
    label: "Matching",
    hint: "Pair prompts with answers",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
  },
  {
    id: "word-bank",
    label: "Word Bank",
    hint: "Fill blanks from a word pool",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
  },
  {
    id: "passage-set",
    label: "Passage Set",
    hint: "Several questions on one passage",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "cloze-passage",
    label: "Cloze Passage",
    hint: "Fill every blank in a passage",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "table-interpretation",
    label: "Table Interpretation",
    hint: "Read data from a table",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "chart-reading",
    label: "Chart / Graph Reading",
    hint: "Read values and trends from a chart",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "multi-part",
    label: "Multi-Part Structured",
    hint: "Linked parts (a), (b), (c) with partial credit",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "computation",
    label: "Computation",
    hint: "Numeric answer with unit and tolerance",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: false,
    examGrade: true,
  },
  {
    id: "error-spotting",
    label: "Error Spotting",
    hint: "Find the segment with the error",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "sentence-correction",
    label: "Sentence Correction",
    hint: "Rewrite the sentence correctly",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: false,
    examGrade: true,
  },
  {
    id: "assertion-reason",
    label: "Assertion–Reason",
    hint: "Judge assertion, reason, and whether it explains",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "case-set",
    label: "Case / Scenario Set",
    hint: "Several questions on one case",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "source-analysis",
    label: "Source Analysis",
    hint: "Analyse a primary source extract",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "diagram-labelling",
    label: "Diagram Labelling",
    hint: "Label the parts of a described diagram",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "odd-one-out",
    label: "Odd One Out",
    hint: "Pick the odd one and justify it",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "ranking",
    label: "Ranking by Criteria",
    hint: "Order by a criterion, partial credit",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "two-tier",
    label: "Two-Tier Diagnostic",
    hint: "Answer, then the reason for it",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "confidence-mc",
    label: "Confidence-Weighted MC",
    hint: "Answer plus how sure you are",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "grid-selection",
    label: "Grid / Matrix Selection",
    hint: "Tick every correct cell",
    autoGraded: true,
    shuffleOptions: false,
    structuredAnswer: true,
    examGrade: true,
  },
  {
    id: "short-response",
    label: "Short Constructed Response",
    hint: "Short written answer, rubric self-mark",
    autoGraded: false,
    shuffleOptions: false,
    structuredAnswer: false,
    examGrade: true,
  },
  {
    id: "essay",
    label: "Essay / Long Answer",
    hint: "Extended writing, rubric self-mark",
    autoGraded: false,
    shuffleOptions: false,
    structuredAnswer: false,
    examGrade: true,
  },
  {
    id: "practical-task",
    label: "Practical / Performance Task",
    hint: "Do the task, self-check the checklist",
    autoGraded: false,
    shuffleOptions: false,
    structuredAnswer: true,
    examGrade: true,
  },
];

export const QUESTION_TYPE_IDS = QUESTION_TYPE_DEFS.map((d) => d.id);

export const questionTypeDef = (id: QuestionType): QuestionTypeDef =>
  QUESTION_TYPE_DEFS.find((d) => d.id === id) ?? {
    id,
    label: id,
    hint: "",
    autoGraded: true,
    shuffleOptions: true,
    structuredAnswer: false,
  };

export const questionTypeLabel = (id: QuestionType): string => questionTypeDef(id).label;
