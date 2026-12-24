import {
  jsonFileRule,
  QUESTION_COMPLETENESS_RULES,
  QUESTION_SCHEMA_TEXT,
  SAMPLE_NOTE,
  STRICT_FORMAT_RULES,
} from "./prompt";
import { QUESTION_TYPE_DEFS } from "./question-types";
import { SAMPLE_EXAM_JSON } from "./exams";
import type { Course, Module } from "./types";
import { forgeBaseSection, type ForgeBaseInput } from "./forge-base";

/**
 * Proper Exam prompts — Prompt Forge output #5. Same contract as every
 * other Knowly artifact: Forge writes a strict prompt, the learner runs it
 * through their own LLM, the JSON returns through the import panel
 * ("exam" kind). Knowly never calls an AI service itself.
 */

export const EXAM_SCHEMA_TEXT = `{
  "title": string,                 // required — exam title, e.g. "Biology — Term Exam"
  "subject": string,               // required
  "description": string,           // optional
  "tags": string[],                // optional
  "instructions": string,          // required — printed at the top of the paper
  "timeLimitMinutes": number,      // optional — omit for untimed
  "passingScore": number,          // optional — percent, default 60
  "sections": [                    // required — at least one
    {
      "title": string,             // e.g. "Section A — Multiple choice"
      "instructions": string,      // optional — section rubric
      "stimulus": string,          // optional — shared passage/source for the section
      "questions": [ Question ]    // see question schema; add "points": number per item
    }
  ]
}`;

export interface ExamPromptOptions {
  topic: string;
  subject?: string;
  level?: string;
  questionCount?: number;
  timeLimitMinutes?: number;
  types?: string[];
  sourceText?: string;
  extra?: string;
  /** shared Prompt Forge base layer (parity across subsections) */
  base?: ForgeBaseInput;
  /** sections count (type-unique) */
  sectionCount?: number;
  /** passing score percent (type-unique) */
  passingScore?: number;
}

export function buildExamPrompt(options: ExamPromptOptions): string {
  const types = options.types?.length
    ? QUESTION_TYPE_DEFS.filter((d) => options.types!.includes(d.id))
    : QUESTION_TYPE_DEFS;
  return [
    `Create a proper exam paper about: ${options.topic}`,
    options.subject ? `Subject: ${options.subject}` : "",
    options.level ? `Level: ${options.level}` : "",
    `Write ${options.questionCount ?? 20} questions across ${
      options.sectionCount && Number.isFinite(options.sectionCount)
        ? Math.min(12, Math.max(1, Math.floor(options.sectionCount)))
        : "2–4"
    } sections, easiest first, with marks ("points") per question.`,
    options.passingScore !== undefined && Number.isFinite(options.passingScore)
      ? `Passing score: ${Math.min(100, Math.max(0, Math.floor(options.passingScore)))}%.`
      : "",
    options.base ? forgeBaseSection(options.base, "exam") : "",
    options.timeLimitMinutes ? `Time allowed: ${options.timeLimitMinutes} minutes.` : "",
    "",
    "Use only these question types:",
    ...types.map((d) => `- "${d.id}" — ${d.label}: ${d.hint}`),
    "",
    "Exam rules:",
    `- Include every requested section. Each section must have a descriptive "title", meaningful "instructions", and a non-empty "questions" array. Do not merge, skip, or leave a requested section unfinished.`,
    "- Every question must include its points and pass the complete-question requirements below; check every applicable property and nested field before returning.",
    '- Every question must be answerable from the paper alone; put any passage, table or data in "stimulus" / "stimulusTable" / "stimulusChart".',
    "- Options must be distinct; the answer must exactly match one option where options exist.",
    "- Include an explanation for every question — it becomes the answer key.",
    "- No duplicate question text.",
    options.sourceText ? `\nSource material:\n${options.sourceText}` : "",
    options.extra ? `\nExtra instructions: ${options.extra}` : "",
    "",
    "Return JSON in exactly this shape:",
    EXAM_SCHEMA_TEXT,
    "",
    "Question schema:",
    QUESTION_SCHEMA_TEXT,
    "",
    QUESTION_COMPLETENESS_RULES,
    "",
    SAMPLE_NOTE,
    SAMPLE_EXAM_JSON,
    "",
    STRICT_FORMAT_RULES,
    "FINAL REQUIREMENTS AUDIT — count all exam sections and questions against the requested totals, then check every section and every question property. Repair all missing titles, instructions, questions, points, answer data, explanations, and nested fields before returning JSON.",
    jsonFileRule("knowly-exam.json"),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Course source adapter — mirrors the cheat-sheet button logic. */
export function examPromptFromCourse(course: Course): string {
  const topics = course.modules.flatMap((m) => [m.title, ...m.lessons.map((l) => l.title)]);
  return buildExamPrompt({
    topic: course.title,
    subject: course.subject,
    level: course.level,
    sourceText: [
      course.description ?? "",
      "Objectives:",
      ...course.objectives.map((o) => `- ${o}`),
      "Topics:",
      ...topics.map((t) => `- ${t}`),
    ]
      .filter(Boolean)
      .join("\n"),
  });
}

export function examPromptFromModule(mod: Module): string {
  return buildExamPrompt({
    topic: mod.title,
    subject: mod.subject,
    sourceText: [
      "Objectives:",
      ...mod.objectives.map((o) => `- ${o}`),
      ...mod.blocks.map((b) => b.markdown ?? "").filter(Boolean),
    ].join("\n"),
  });
}
