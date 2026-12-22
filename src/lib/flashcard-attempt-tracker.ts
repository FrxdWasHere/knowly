import { GRADE_META, STAGE_META, type SrsGrade } from "./srs";

export const FLASHCARD_ATTEMPT_NUMBERS = [1, 2, 3, 4, 5] as const;

const GRADE_CODES: Record<SrsGrade, string> = {
  again: "A",
  hard: "H",
  good: "G",
  easy: "E",
};

const GRADE_DETAILS: Record<SrsGrade, string> = {
  again: "wrong",
  hard: "",
  good: "right",
  easy: "",
};

export const FLASHCARD_ATTEMPT_CODES = [
  ...GRADE_META.map(({ id, label }) => ({
    code: GRADE_CODES[id],
    label,
    detail: GRADE_DETAILS[id],
  })),
  { code: "S", label: STAGE_META.mature.label, detail: "mastered" },
] as const;

export const FLASHCARD_ATTEMPT_LEGEND = FLASHCARD_ATTEMPT_CODES.map(
  ({ code, label, detail }) => `${code} ${label}${detail ? ` (${detail})` : ""}`,
).join(" · ");

export function flashcardAttemptTrackerLines(): string[] {
  return [
    FLASHCARD_ATTEMPT_NUMBERS.join(" | "),
    FLASHCARD_ATTEMPT_NUMBERS.map(() => "[  ]").join(" | "),
    `Recall codes: ${FLASHCARD_ATTEMPT_LEGEND}`,
  ];
}
