/**
 * Pure, testable state logic for the onboarding interactive demos.
 *
 * No React, no DOM, no store access: every function takes a plain state
 * object and returns a new one. The demo components in
 * src/components/onboarding/ are thin shells over these reducers.
 *
 * Sample content is a small French-vocabulary deck ("la pomme — the apple")
 * and a Biology deck (osmosis / potato lab) so the demos feel like real
 * Knowly content.
 */

// ---------------------------------------------------------------------------
// Shared sample content
// ---------------------------------------------------------------------------

export interface DemoFlashcard {
  front: string;
  frontHint: string;
  back: string;
  backNote: string;
}

export const DEMO_FLASHCARD: DemoFlashcard = {
  front: "la pomme",
  frontHint: "French · Noun · Deck: French Basics",
  back: "the apple",
  backNote: "la pomme — feminine noun. Plural: les pommes.",
};

// ---------------------------------------------------------------------------
// FlashcardDemo
// ---------------------------------------------------------------------------

export interface FlashcardState {
  flipped: boolean;
}

export function createFlashcardState(): FlashcardState {
  return { flipped: false };
}

export function flipFlashcard(state: FlashcardState): FlashcardState {
  return { flipped: !state.flipped };
}

// ---------------------------------------------------------------------------
// StudyRoundDemo — 3 cards, 5 hearts, Hint / Reveal / Explain
// ---------------------------------------------------------------------------

export interface StudyRoundCard {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  hint: string;
  explanation: string;
}

export const DEMO_STUDY_CARDS: StudyRoundCard[] = [
  {
    id: "fr-apple",
    question: "How do you say “the apple” in French?",
    options: ["la pomme", "le pain"],
    correctIndex: 0,
    hint: "It starts with “pomm-”, like the English word pomme in “pomegranate”.",
    explanation:
      "“La pomme” is feminine, so it takes “la”. “Le pain” means “the bread”.",
  },
  {
    id: "fr-cat",
    question: "How do you say “the cat” in French?",
    options: ["le chien", "le chat"],
    correctIndex: 1,
    hint: "It sounds a lot like the English word “chat”.",
    explanation:
      "“Le chat” is the cat. “Le chien” is the dog — a classic mix-up pair.",
  },
  {
    id: "bio-osmosis",
    question: "In the potato lab, why does the potato strip gain mass in pure water?",
    options: [
      "Water moves in by osmosis",
      "The potato absorbs light",
    ],
    correctIndex: 0,
    hint: "Think about where the water concentration is higher.",
    explanation:
      "Pure water has a higher water concentration than the potato cells, so water moves in by osmosis and the strip gains mass.",
  },
];

export const STUDY_ROUND_HEARTS = 5;
export const STUDY_ROUND_XP_PER_CORRECT = 10;

export type StudyRoundPhase = "answering" | "feedback" | "done";

export interface StudyRoundState {
  cardIndex: number;
  hearts: number;
  xp: number;
  correct: number;
  answered: number;
  phase: StudyRoundPhase;
  selected: number | null;
  lastCorrect: boolean | null;
  hintShown: boolean;
  revealed: boolean;
  explained: boolean;
}

export function createStudyRoundState(): StudyRoundState {
  return {
    cardIndex: 0,
    hearts: STUDY_ROUND_HEARTS,
    xp: 0,
    correct: 0,
    answered: 0,
    phase: "answering",
    selected: null,
    lastCorrect: null,
    hintShown: false,
    revealed: false,
    explained: false,
  };
}

/** Answer the current card. Wrong answers cost one heart; correct ones pay XP. */
export function answerStudyCard(
  state: StudyRoundState,
  card: StudyRoundCard,
  optionIndex: number,
): StudyRoundState {
  if (state.phase !== "answering") return state;
  const isCorrect = optionIndex === card.correctIndex;
  return {
    ...state,
    phase: "feedback",
    selected: optionIndex,
    lastCorrect: isCorrect,
    hearts: isCorrect ? state.hearts : Math.max(0, state.hearts - 1),
    xp: isCorrect ? state.xp + STUDY_ROUND_XP_PER_CORRECT : state.xp,
    correct: isCorrect ? state.correct + 1 : state.correct,
    answered: state.answered + 1,
  };
}

/** Give up on the current card: the answer is shown, but no heart is lost. */
export function revealStudyCard(state: StudyRoundState): StudyRoundState {
  if (state.phase !== "answering") return state;
  return {
    ...state,
    phase: "feedback",
    revealed: true,
    lastCorrect: false,
    answered: state.answered + 1,
  };
}

export function showStudyHint(state: StudyRoundState): StudyRoundState {
  if (state.phase !== "answering") return state;
  return { ...state, hintShown: true };
}

export function showStudyExplanation(state: StudyRoundState): StudyRoundState {
  if (state.phase !== "feedback") return state;
  return { ...state, explained: true };
}

/** Move to the next card, or finish the round when the last card is done. */
export function advanceStudyCard(
  state: StudyRoundState,
  totalCards: number,
): StudyRoundState {
  if (state.phase !== "feedback") return state;
  if (state.cardIndex + 1 >= totalCards) {
    return { ...state, phase: "done" };
  }
  return {
    ...state,
    cardIndex: state.cardIndex + 1,
    phase: "answering",
    selected: null,
    lastCorrect: null,
    hintShown: false,
    revealed: false,
    explained: false,
  };
}

export function resetStudyRound(): StudyRoundState {
  return createStudyRoundState();
}

export interface StudyRoundRecap {
  total: number;
  answered: number;
  correct: number;
  accuracy: number;
  xp: number;
  heartsLeft: number;
}

export function studyRoundRecap(
  state: StudyRoundState,
  totalCards: number,
): StudyRoundRecap {
  return {
    total: totalCards,
    answered: state.answered,
    correct: state.correct,
    accuracy:
      state.answered === 0
        ? 0
        : Math.round((state.correct / state.answered) * 100),
    xp: state.xp,
    heartsLeft: state.hearts,
  };
}

// ---------------------------------------------------------------------------
// SrsRingsDemo — due rings + a daily review queue
// ---------------------------------------------------------------------------

export type SrsRingId = "today" | "week" | "mastered";

export interface SrsRing {
  id: SrsRingId;
  label: string;
  blurb: string;
  /** Share of the ring that is "filled" (0–1) for the ring visual. */
  fill: number;
}

export const SRS_RINGS: SrsRing[] = [
  { id: "today", label: "Due today", blurb: "Cards whose interval ends today", fill: 0.75 },
  { id: "week", label: "Due this week", blurb: "Coming up in the next 7 days", fill: 0.45 },
  { id: "mastered", label: "Mastered", blurb: "Burned in — long intervals", fill: 0.9 },
];

export interface SrsQueueItem {
  id: string;
  ring: SrsRingId;
  title: string;
  deck: string;
}

export const SRS_QUEUE: SrsQueueItem[] = [
  { id: "q-pomme", ring: "today", title: "la pomme — the apple", deck: "French Basics" },
  { id: "q-chat", ring: "today", title: "le chat — the cat", deck: "French Basics" },
  { id: "q-osmosis", ring: "today", title: "Osmosis in the potato lab", deck: "Biology" },
  { id: "q-pain", ring: "week", title: "le pain — the bread", deck: "French Basics" },
  { id: "q-chien", ring: "week", title: "le chien — the dog", deck: "French Basics" },
  { id: "q-diffusion", ring: "week", title: "Diffusion vs osmosis", deck: "Biology" },
  { id: "q-bonjour", ring: "mastered", title: "bonjour — hello", deck: "French Basics" },
  { id: "q-merci", ring: "mastered", title: "merci — thank you", deck: "French Basics" },
];

export interface SrsRingsState {
  selected: SrsRingId;
  reviewedIds: string[];
}

export function createSrsRingsState(): SrsRingsState {
  return { selected: "today", reviewedIds: [] };
}

export function selectSrsRing(
  state: SrsRingsState,
  ring: SrsRingId,
): SrsRingsState {
  return { ...state, selected: ring };
}

/** Mark a queue item reviewed. Idempotent — reviewing twice is a no-op. */
export function markSrsReviewed(
  state: SrsRingsState,
  itemId: string,
): SrsRingsState {
  if (state.reviewedIds.includes(itemId)) return state;
  return { ...state, reviewedIds: [...state.reviewedIds, itemId] };
}

export function srsRemaining(
  state: SrsRingsState,
  items: SrsQueueItem[],
  ring: SrsRingId,
): number {
  return items.filter(
    (item) => item.ring === ring && !state.reviewedIds.includes(item.id),
  ).length;
}

export function srsVisibleQueue(
  state: SrsRingsState,
  items: SrsQueueItem[],
): SrsQueueItem[] {
  return items.filter(
    (item) =>
      item.ring === state.selected && !state.reviewedIds.includes(item.id),
  );
}

// ---------------------------------------------------------------------------
// NotebookDemo — pen / highlighter / lasso marks on a lined page
// ---------------------------------------------------------------------------

export type NotebookTool = "pen" | "highlighter" | "lasso";

export const NOTEBOOK_TOOLS: { id: NotebookTool; label: string }[] = [
  { id: "pen", label: "Pen" },
  { id: "highlighter", label: "Highlighter" },
  { id: "lasso", label: "Lasso" },
];

export interface NotebookMark {
  id: number;
  tool: NotebookTool;
  /** Position as a percentage of the page (0–100). */
  x: number;
  y: number;
}

export interface NotebookState {
  tool: NotebookTool;
  marks: NotebookMark[];
  tapeRevealed: boolean;
  nextId: number;
}

export function createNotebookState(): NotebookState {
  return { tool: "pen", marks: [], tapeRevealed: false, nextId: 1 };
}

export function selectNotebookTool(
  state: NotebookState,
  tool: NotebookTool,
): NotebookState {
  return { ...state, tool };
}

export function addNotebookMark(
  state: NotebookState,
  x: number,
  y: number,
): NotebookState {
  const mark: NotebookMark = {
    id: state.nextId,
    tool: state.tool,
    x: Math.min(100, Math.max(0, x)),
    y: Math.min(100, Math.max(0, y)),
  };
  return { ...state, marks: [...state.marks, mark], nextId: state.nextId + 1 };
}

export function toggleNotebookTape(state: NotebookState): NotebookState {
  return { ...state, tapeRevealed: !state.tapeRevealed };
}

export function clearNotebookMarks(state: NotebookState): NotebookState {
  return { ...state, marks: [] };
}

// ---------------------------------------------------------------------------
// ArenaDemo — Deck Arena mini-game: lives, combo, boss HP
// ---------------------------------------------------------------------------

export interface ArenaQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
}

export const DEMO_ARENA_QUESTIONS: ArenaQuestion[] = [
  {
    id: "arena-apple",
    question: "“La pomme” means…",
    options: ["the apple", "the bread"],
    correctIndex: 0,
  },
  {
    id: "arena-cat",
    question: "“Le chat” means…",
    options: ["the dog", "the cat"],
    correctIndex: 1,
  },
  {
    id: "arena-osmosis",
    question: "Water crossing a membrane toward the saltier side is…",
    options: ["osmosis", "photosynthesis"],
    correctIndex: 0,
  },
  {
    id: "arena-bread",
    question: "“Le pain” means…",
    options: ["the bread", "the apple"],
    correctIndex: 0,
  },
  {
    id: "arena-thanks",
    question: "“Merci” means…",
    options: ["hello", "thank you"],
    correctIndex: 1,
  },
];

/** Combo ladder: first correct answer plays at ×1, then ×1.5, then ×2. */
export const ARENA_COMBO_LADDER = [1, 1.5, 2] as const;
export const ARENA_BASE_XP = 10;
export const ARENA_START_LIVES = 3;
export const ARENA_BOSS_MAX_HP = 5;

export type ArenaPhase = "playing" | "won" | "lost";

export interface ArenaState {
  lives: number;
  streak: number;
  combo: number;
  xp: number;
  bossHp: number;
  questionIndex: number;
  phase: ArenaPhase;
  lastResult: "correct" | "wrong" | null;
  bestCombo: number;
}

export function createArenaState(): ArenaState {
  return {
    lives: ARENA_START_LIVES,
    streak: 0,
    combo: 1,
    xp: 0,
    bossHp: ARENA_BOSS_MAX_HP,
    questionIndex: 0,
    phase: "playing",
    lastResult: null,
    bestCombo: 1,
  };
}

export function answerArena(
  state: ArenaState,
  question: ArenaQuestion,
  optionIndex: number,
): ArenaState {
  if (state.phase !== "playing") return state;
  if (optionIndex === question.correctIndex) {
    const streak = state.streak + 1;
    const combo =
      ARENA_COMBO_LADDER[Math.min(streak - 1, ARENA_COMBO_LADDER.length - 1)];
    const bossHp = Math.max(0, state.bossHp - 1);
    return {
      ...state,
      streak,
      combo,
      xp: state.xp + Math.round(ARENA_BASE_XP * combo),
      bossHp,
      questionIndex: state.questionIndex + 1,
      lastResult: "correct",
      bestCombo: Math.max(state.bestCombo, combo),
      phase: bossHp === 0 ? "won" : "playing",
    };
  }
  const lives = Math.max(0, state.lives - 1);
  return {
    ...state,
    lives,
    streak: 0,
    combo: 1,
    questionIndex: state.questionIndex + 1,
    lastResult: "wrong",
    phase: lives === 0 ? "lost" : "playing",
  };
}

export function resetArena(): ArenaState {
  return createArenaState();
}

// ---------------------------------------------------------------------------
// HeatmapDemo — concept × week grid, cold → hot
// ---------------------------------------------------------------------------

export interface HeatmapCell {
  id: string;
  concept: string;
  week: string;
  /** Baseline accuracy (0–100). Drilling warms the cell by +15. */
  accuracy: number;
  due: number;
}

export const HEATMAP_CONCEPTS = ["Vocabulary", "Osmosis", "Verbs", "Cell parts"];
export const HEATMAP_WEEKS = ["Week 1", "Week 2", "Week 3", "Week 4"];

export const HEATMAP_CELLS: HeatmapCell[] = [
  { id: "vocab-w1", concept: "Vocabulary", week: "Week 1", accuracy: 92, due: 2 },
  { id: "vocab-w2", concept: "Vocabulary", week: "Week 2", accuracy: 84, due: 4 },
  { id: "vocab-w3", concept: "Vocabulary", week: "Week 3", accuracy: 71, due: 6 },
  { id: "vocab-w4", concept: "Vocabulary", week: "Week 4", accuracy: 48, due: 9 },
  { id: "osmosis-w1", concept: "Osmosis", week: "Week 1", accuracy: 88, due: 1 },
  { id: "osmosis-w2", concept: "Osmosis", week: "Week 2", accuracy: 66, due: 5 },
  { id: "osmosis-w3", concept: "Osmosis", week: "Week 3", accuracy: 41, due: 11 },
  { id: "osmosis-w4", concept: "Osmosis", week: "Week 4", accuracy: 33, due: 14 },
  { id: "verbs-w1", concept: "Verbs", week: "Week 1", accuracy: 79, due: 3 },
  { id: "verbs-w2", concept: "Verbs", week: "Week 2", accuracy: 58, due: 7 },
  { id: "verbs-w3", concept: "Verbs", week: "Week 3", accuracy: 62, due: 8 },
  { id: "verbs-w4", concept: "Verbs", week: "Week 4", accuracy: 29, due: 12 },
  { id: "cells-w1", concept: "Cell parts", week: "Week 1", accuracy: 95, due: 0 },
  { id: "cells-w2", concept: "Cell parts", week: "Week 2", accuracy: 81, due: 2 },
  { id: "cells-w3", concept: "Cell parts", week: "Week 3", accuracy: 54, due: 6 },
  { id: "cells-w4", concept: "Cell parts", week: "Week 4", accuracy: 44, due: 10 },
];

export const HEATMAP_DRILL_BONUS = 15;

export type HeatLevel = "cold" | "warm" | "hot";

export function heatmapLevel(accuracy: number): HeatLevel {
  if (accuracy >= 80) return "hot";
  if (accuracy >= 55) return "warm";
  return "cold";
}

export interface HeatmapState {
  selectedId: string | null;
  drilledIds: string[];
}

export function createHeatmapState(): HeatmapState {
  return { selectedId: null, drilledIds: [] };
}

export function selectHeatmapCell(
  state: HeatmapState,
  cellId: string,
): HeatmapState {
  return { ...state, selectedId: cellId };
}

/** Drill a cell: it warms by +15 accuracy. Idempotent per cell. */
export function drillHeatmapCell(
  state: HeatmapState,
  cellId: string,
): HeatmapState {
  if (state.drilledIds.includes(cellId)) return state;
  return { ...state, drilledIds: [...state.drilledIds, cellId] };
}

export function heatmapEffectiveAccuracy(
  state: HeatmapState,
  cell: HeatmapCell,
): number {
  return state.drilledIds.includes(cell.id)
    ? Math.min(100, cell.accuracy + HEATMAP_DRILL_BONUS)
    : cell.accuracy;
}

// ---------------------------------------------------------------------------
// PromptForgeDemo — the 4-step magic trick
// ---------------------------------------------------------------------------

export interface PromptForgeStep {
  title: string;
  detail: string;
}

export const PROMPT_FORGE_STEPS: PromptForgeStep[] = [
  {
    title: "Open Prompt Forge",
    detail: "Pick a deck or paste your notes — Forge writes the prompt for you.",
  },
  {
    title: "Copy the prompt",
    detail: "One tap copies a prompt tuned for clean, leak-free questions.",
  },
  {
    title: "Paste into your AI",
    detail: "Drop it into ChatGPT, Claude, or any model you like.",
  },
  {
    title: "Bring the JSON back",
    detail: "Paste the model's JSON into Knowly and it validates before import.",
  },
];

export const PROMPT_FORGE_SAMPLE_PROMPT =
  '{\n  "deck": "French Basics",\n  "questions": 12,\n  "type": "flashcard",\n  "rules": ["No answer in the question", "One word per answer"]\n}';

export interface PromptForgeState {
  expandedStep: number | null;
  copied: boolean;
  validated: boolean;
}

export function createPromptForgeState(): PromptForgeState {
  return { expandedStep: null, copied: false, validated: false };
}

/** Only one step is expanded at a time; tapping the open step closes it. */
export function togglePromptForgeStep(
  state: PromptForgeState,
  step: number,
): PromptForgeState {
  return {
    ...state,
    expandedStep: state.expandedStep === step ? null : step,
  };
}

export function markPromptForgeCopied(state: PromptForgeState): PromptForgeState {
  return { ...state, copied: true };
}

export function clearPromptForgeCopied(
  state: PromptForgeState,
): PromptForgeState {
  return { ...state, copied: false };
}

export function validatePromptForge(state: PromptForgeState): PromptForgeState {
  return { ...state, validated: true };
}

// ---------------------------------------------------------------------------
// SuperappTable — README Part 1 superapp table
// ---------------------------------------------------------------------------

export type SuperappDemoKind =
  | "flashcard"
  | "study-round"
  | "srs-rings"
  | "notebook"
  | "arena"
  | "heatmap";

export interface SuperappRow {
  id: string;
  title: string;
  description: string;
  demo: SuperappDemoKind | null;
}

export const SUPERAPP_ROWS: SuperappRow[] = [
  {
    id: "memorize",
    title: "Memorize",
    description:
      "Flip flashcards and run short study rounds with hearts, hints, and instant feedback.",
    demo: "flashcard",
  },
  {
    id: "understand",
    title: "Understand",
    description:
      "Every answer comes with a tutor explanation, so a right guess still teaches you why.",
    demo: null,
  },
  {
    id: "write",
    title: "Write it out",
    description:
      "Handwrite on lined notebook pages with pen, highlighter, and lasso — then pin a study tape.",
    demo: "notebook",
  },
  {
    id: "remember",
    title: "Remember long-term",
    description:
      "Spaced repetition rings bring cards back right before you would forget them.",
    demo: "srs-rings",
  },
  {
    id: "motivated",
    title: "Stay motivated",
    description:
      "Deck Arena turns review into a boss fight: lives, combos, XP, and a Forgetting Curve to beat.",
    demo: "arena",
  },
  {
    id: "weak",
    title: "See what's weak",
    description:
      "A concept heatmap shows exactly which topics are cold, so you drill those first.",
    demo: "heatmap",
  },
  {
    id: "focus",
    title: "Focus",
    description:
      "Timed rounds and a quiet workspace keep each session short and deliberate.",
    demo: null,
  },
  {
    id: "plan",
    title: "Plan",
    description:
      "A timetable and daily queue lay out what to study and when — no deciding, just doing.",
    demo: null,
  },
  {
    id: "print",
    title: "Print",
    description:
      "Turn any deck or notebook into clean, printable pages for offline revision.",
    demo: null,
  },
  {
    id: "sync",
    title: "Sync (optional)",
    description:
      "Everything works offline first; sign in only if you want your library on another device.",
    demo: null,
  },
];

export interface SuperappTableState {
  expandedId: string | null;
}

export function createSuperappTableState(): SuperappTableState {
  return { expandedId: null };
}

/** Only one row is expanded at a time; tapping the open row closes it. */
export function toggleSuperappRow(
  state: SuperappTableState,
  rowId: string,
): SuperappTableState {
  return { expandedId: state.expandedId === rowId ? null : rowId };
}
