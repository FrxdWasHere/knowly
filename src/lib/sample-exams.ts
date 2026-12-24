import { gradeQuestionFraction } from "./answers";
import { encodeCompoundAnswer, encodePairAnswer } from "./compound-answer";
import {
  EXAM_COLORS,
  examPaperFingerprint,
  examQuestions,
  examTotalPoints,
  partitionPersistableExamQuestions,
  type Exam,
  type ExamAttempt,
} from "./exams";
import { validateQuestionList } from "./schema";
import type { Deck, Question } from "./types";

const DAY = 86_400_000;

// Each paper draws from its own subject deck. Spreading selections across the
// source avoids concentrating a paper on the first few concepts in a deck.
const PAPER_PLAN: {
  type: Question["type"];
  count: number;
  section: number;
  points: number;
}[] = [
  { type: "multiple-choice", count: 14, section: 0, points: 1 },
  { type: "multiple-select", count: 6, section: 0, points: 2 },
  { type: "true-false", count: 14, section: 1, points: 1 },
  { type: "matching", count: 4, section: 1, points: 2 },
  { type: "ordering", count: 6, section: 1, points: 2 },
  { type: "short-answer", count: 16, section: 2, points: 3 },
];

const PAPER_THEMES = ["classic", "workbook", "minimalist", "module", "manuscript"] as const;

export function buildSampleExams(decks: readonly Deck[], now: number): Exam[] {
  return decks.map((deck, index) => {
    const usable = partitionPersistableExamQuestions(deck.questions).usable;
    const sections = [
      {
        id: `demo-exam-${index + 1}-a`,
        title: "Section A — Selected response",
        instructions: "Choose the best answer or all correct answers, as directed.",
        questions: [] as Question[],
      },
      {
        id: `demo-exam-${index + 1}-b`,
        title: "Section B — Concepts and sequences",
        instructions: "Judge statements, match pairs, arrange items, or complete the blanks.",
        questions: [] as Question[],
      },
      {
        id: `demo-exam-${index + 1}-c`,
        title: "Section C — Short response",
        instructions: "Answer in your own words. Include working where appropriate.",
        questions: [] as Question[],
      },
    ];
    const used = new Set<string>();
    const promptKey = (q: Question) => q.question.trim().toLowerCase().replace(/\s+/g, " ");
    for (const plan of PAPER_PLAN) {
      const pool = usable.filter((q) => q.type === plan.type && !used.has(promptKey(q)));
      const selected: Question[] = [];
      // Evenly sample the source in order, then fill any gaps caused by
      // duplicate prompts without repeating a question on the same paper.
      const add = (q: Question) => {
        const key = promptKey(q);
        if (used.has(key) || selected.length >= plan.count) return;
        if (validateQuestionList([q]).errors.length) return;
        used.add(key);
        selected.push(q);
      };
      for (let i = 0; i < plan.count && pool.length; i++) {
        add(pool[Math.floor((i * pool.length) / plan.count)]!);
      }
      pool.forEach(add);
      // Some source decks contain matching pairs with repeated answers.
      // Substitute a valid fill-in item when a format has too few usable items.
      if (selected.length < plan.count) {
        usable.filter((q) => q.type === "fill-blank").forEach(add);
      }
      if (selected.length !== plan.count) {
        throw new Error(`Demo deck ${deck.id} needs ${plan.count} unique ${plan.type} questions.`);
      }
      for (const q of selected) {
        const number = sections.reduce((n, section) => n + section.questions.length, 0) + 1;
        sections[plan.section]!.questions.push({
          ...q,
          id: `demo-exam-${index + 1}-q${number}`,
          points: plan.points,
        });
      }
    }
    const createdAt = now - (index + 1) * DAY;
    return {
      id: `demo-exam-${deck.id}`,
      title: `${deck.title} — Practice Exam`,
      subject: deck.subject,
      description: `A 60-item practice paper covering the topics in ${deck.title}.`,
      color: EXAM_COLORS[index % EXAM_COLORS.length]!,
      tags: ["demo", "practice", deck.subject],
      instructions:
        "Answer all 60 questions. Read each section's instructions and show working where appropriate.",
      timeLimitMinutes: 90,
      passingScore: 60,
      theme: PAPER_THEMES[index % PAPER_THEMES.length]!,
      source: { kind: "deck", id: deck.id, title: deck.title },
      favorite: index < 3,
      createdAt,
      updatedAt: createdAt,
      sections,
    };
  });
}

/** A few completed sittings give the demo a useful exam history. */
export function buildSampleExamAttempts(exams: readonly Exam[], now: number): ExamAttempt[] {
  return [0, 3, 4, 7, 9].flatMap((examIndex, sitting) => {
    const exam = exams[examIndex];
    if (!exam) return [];
    const items = examQuestions(exam).map((q, index) => {
      const missed = (index + sitting * 3) % (5 + sitting) === 0;
      let given = q.answer;
      if (q.type === "multiple-select") {
        given = JSON.stringify(
          missed
            ? [q.options?.find((o) => !q.correctOptions?.includes(o)) ?? ""]
            : (q.correctOptions ?? []),
        );
      } else if (q.type === "matching") {
        given = encodePairAnswer(missed ? [] : (q.pairs ?? []));
      } else if (q.type === "ordering") {
        given = encodeCompoundAnswer(missed ? [...(q.items ?? [])].reverse() : (q.items ?? []));
      } else if (missed) {
        given =
          q.type === "true-false"
            ? q.answer === "true"
              ? "false"
              : "true"
            : q.type === "multiple-choice"
              ? (q.options?.find((option) => option !== q.answer) ?? "")
              : "I am not sure.";
      }
      const fraction = gradeQuestionFraction(q, given);
      const possible = q.points ?? 1;
      return {
        questionId: q.id,
        given,
        possible,
        earned: Math.round(fraction * possible * 1e6) / 1e6,
        correct: fraction >= 0.999,
      };
    });
    const score = Math.round(items.reduce((sum, item) => sum + item.earned, 0) * 1e6) / 1e6;
    const total = examTotalPoints(exam);
    const percentage = (score / total) * 100;
    const submittedAt = now - (sitting + 1) * 6 * 3_600_000;
    const durationMs = (54 + sitting * 4) * 60_000;
    return [
      {
        id: `demo-exam-attempt-${sitting + 1}`,
        examId: exam.id,
        paperFingerprint: examPaperFingerprint(exam),
        startedAt: submittedAt - durationMs,
        submittedAt,
        durationMs,
        items,
        score,
        total,
        percentage,
        passed: percentage >= exam.passingScore,
      },
    ];
  });
}
