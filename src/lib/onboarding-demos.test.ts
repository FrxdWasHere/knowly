import { describe, expect, it } from "vitest";
import {
  addNotebookMark,
  advanceStudyCard,
  answerArena,
  answerStudyCard,
  clearNotebookMarks,
  createArenaState,
  createFlashcardState,
  createHeatmapState,
  createNotebookState,
  createPromptForgeState,
  createSrsRingsState,
  createStudyRoundState,
  createSuperappTableState,
  DEMO_ARENA_QUESTIONS,
  DEMO_STUDY_CARDS,
  drillHeatmapCell,
  flipFlashcard,
  heatmapEffectiveAccuracy,
  heatmapLevel,
  HEATMAP_CELLS,
  markPromptForgeCopied,
  markSrsReviewed,
  resetArena,
  resetStudyRound,
  revealStudyCard,
  selectHeatmapCell,
  selectNotebookTool,
  selectSrsRing,
  showStudyExplanation,
  showStudyHint,
  srsRemaining,
  srsVisibleQueue,
  SRS_QUEUE,
  studyRoundRecap,
  SUPERAPP_ROWS,
  toggleNotebookTape,
  togglePromptForgeStep,
  toggleSuperappRow,
  validatePromptForge,
} from "./onboarding-demos";

describe("flashcard", () => {
  it("flips front to back and back again", () => {
    const start = createFlashcardState();
    expect(start.flipped).toBe(false);
    expect(flipFlashcard(start).flipped).toBe(true);
    expect(flipFlashcard(flipFlashcard(start)).flipped).toBe(false);
  });

  it("does not mutate the input state", () => {
    const start = createFlashcardState();
    flipFlashcard(start);
    expect(start.flipped).toBe(false);
  });
});

describe("study round", () => {
  it("starts with 5 hearts and no answers", () => {
    const state = createStudyRoundState();
    expect(state.hearts).toBe(5);
    expect(state.phase).toBe("answering");
    expect(state.cardIndex).toBe(0);
  });

  it("a correct answer pays XP and does not cost a heart", () => {
    const card = DEMO_STUDY_CARDS[0];
    const next = answerStudyCard(createStudyRoundState(), card, card.correctIndex);
    expect(next.lastCorrect).toBe(true);
    expect(next.xp).toBe(10);
    expect(next.hearts).toBe(5);
    expect(next.correct).toBe(1);
    expect(next.phase).toBe("feedback");
  });

  it("a wrong answer costs exactly one heart and no XP", () => {
    const card = DEMO_STUDY_CARDS[0];
    const wrong = (card.correctIndex + 1) % card.options.length;
    const next = answerStudyCard(createStudyRoundState(), card, wrong);
    expect(next.lastCorrect).toBe(false);
    expect(next.hearts).toBe(4);
    expect(next.xp).toBe(0);
    expect(next.correct).toBe(0);
  });

  it("hearts never drop below zero", () => {
    const card = DEMO_STUDY_CARDS[0];
    const wrong = (card.correctIndex + 1) % card.options.length;
    let state = { ...createStudyRoundState(), hearts: 1 };
    state = answerStudyCard(state, card, wrong);
    expect(state.hearts).toBe(0);
    state = advanceStudyCard(state, DEMO_STUDY_CARDS.length);
    state = answerStudyCard(state, DEMO_STUDY_CARDS[1], wrong);
    expect(state.hearts).toBe(0);
  });

  it("ignores answers once the card is in feedback", () => {
    const card = DEMO_STUDY_CARDS[0];
    const answered = answerStudyCard(
      createStudyRoundState(),
      card,
      card.correctIndex,
    );
    const again = answerStudyCard(answered, card, 0);
    expect(again).toEqual(answered);
  });

  it("reveal shows the answer without costing a heart", () => {
    const next = revealStudyCard(createStudyRoundState());
    expect(next.revealed).toBe(true);
    expect(next.phase).toBe("feedback");
    expect(next.hearts).toBe(5);
    expect(next.answered).toBe(1);
    expect(next.correct).toBe(0);
  });

  it("hint only works while answering, explain only after answering", () => {
    const start = createStudyRoundState();
    expect(showStudyHint(start).hintShown).toBe(true);
    expect(showStudyExplanation(start).explained).toBe(false);
    const answered = answerStudyCard(start, DEMO_STUDY_CARDS[0], 0);
    expect(showStudyExplanation(answered).explained).toBe(true);
    expect(showStudyHint(answered).hintShown).toBe(false);
  });

  it("advances through cards and finishes with a recap", () => {
    let state = createStudyRoundState();
    // Card 1 correct, card 2 wrong, card 3 correct.
    state = answerStudyCard(state, DEMO_STUDY_CARDS[0], DEMO_STUDY_CARDS[0].correctIndex);
    state = advanceStudyCard(state, DEMO_STUDY_CARDS.length);
    expect(state.cardIndex).toBe(1);
    expect(state.phase).toBe("answering");
    const wrong2 =
      (DEMO_STUDY_CARDS[1].correctIndex + 1) % DEMO_STUDY_CARDS[1].options.length;
    state = answerStudyCard(state, DEMO_STUDY_CARDS[1], wrong2);
    state = advanceStudyCard(state, DEMO_STUDY_CARDS.length);
    state = answerStudyCard(state, DEMO_STUDY_CARDS[2], DEMO_STUDY_CARDS[2].correctIndex);
    state = advanceStudyCard(state, DEMO_STUDY_CARDS.length);
    expect(state.phase).toBe("done");
    const recap = studyRoundRecap(state, DEMO_STUDY_CARDS.length);
    expect(recap.correct).toBe(2);
    expect(recap.accuracy).toBe(67);
    expect(recap.xp).toBe(20);
    expect(recap.heartsLeft).toBe(4);
  });

  it("reset starts a fresh round", () => {
    const card = DEMO_STUDY_CARDS[0];
    const played = answerStudyCard(createStudyRoundState(), card, 0);
    expect(resetStudyRound()).toEqual(createStudyRoundState());
    expect(played.xp).toBe(10);
  });
});

describe("SRS rings", () => {
  it("starts on the 'today' ring", () => {
    expect(createSrsRingsState().selected).toBe("today");
  });

  it("selecting a ring switches the visible queue", () => {
    let state = createSrsRingsState();
    expect(srsVisibleQueue(state, SRS_QUEUE).map((i) => i.id)).toEqual([
      "q-pomme",
      "q-chat",
      "q-osmosis",
    ]);
    state = selectSrsRing(state, "week");
    expect(srsVisibleQueue(state, SRS_QUEUE).map((i) => i.id)).toEqual([
      "q-pain",
      "q-chien",
      "q-diffusion",
    ]);
  });

  it("reviewing an item drops it from its ring and lowers the count", () => {
    let state = createSrsRingsState();
    expect(srsRemaining(state, SRS_QUEUE, "today")).toBe(3);
    state = markSrsReviewed(state, "q-pomme");
    expect(srsRemaining(state, SRS_QUEUE, "today")).toBe(2);
    expect(srsVisibleQueue(state, SRS_QUEUE).map((i) => i.id)).toEqual([
      "q-chat",
      "q-osmosis",
    ]);
  });

  it("reviewing the same item twice is a no-op", () => {
    const once = markSrsReviewed(createSrsRingsState(), "q-pomme");
    expect(markSrsReviewed(once, "q-pomme")).toEqual(once);
  });
});

describe("notebook", () => {
  it("starts with the pen selected and no marks", () => {
    const state = createNotebookState();
    expect(state.tool).toBe("pen");
    expect(state.marks).toHaveLength(0);
    expect(state.tapeRevealed).toBe(false);
  });

  it("switching tools changes the tool used for the next mark", () => {
    let state = selectNotebookTool(createNotebookState(), "highlighter");
    state = addNotebookMark(state, 20, 30);
    expect(state.marks[0].tool).toBe("highlighter");
    state = selectNotebookTool(state, "lasso");
    state = addNotebookMark(state, 50, 50);
    expect(state.marks[1].tool).toBe("lasso");
    expect(state.marks).toHaveLength(2);
  });

  it("clamps marks to the page bounds", () => {
    const state = addNotebookMark(createNotebookState(), 150, -10);
    expect(state.marks[0].x).toBe(100);
    expect(state.marks[0].y).toBe(0);
  });

  it("toggles the study tape and clears marks", () => {
    let state = addNotebookMark(createNotebookState(), 10, 10);
    state = toggleNotebookTape(state);
    expect(state.tapeRevealed).toBe(true);
    expect(toggleNotebookTape(state).tapeRevealed).toBe(false);
    expect(clearNotebookMarks(state).marks).toHaveLength(0);
  });
});

describe("arena", () => {
  it("starts with 3 lives, ×1 combo, and a full boss bar", () => {
    const state = createArenaState();
    expect(state.lives).toBe(3);
    expect(state.combo).toBe(1);
    expect(state.bossHp).toBe(5);
    expect(state.phase).toBe("playing");
  });

  it("builds the combo ×1 → ×1.5 → ×2 and banks XP per step", () => {
    let state = createArenaState();
    state = answerArena(state, DEMO_ARENA_QUESTIONS[0], DEMO_ARENA_QUESTIONS[0].correctIndex);
    expect(state.combo).toBe(1);
    expect(state.xp).toBe(10);
    expect(state.bossHp).toBe(4);
    state = answerArena(state, DEMO_ARENA_QUESTIONS[1], DEMO_ARENA_QUESTIONS[1].correctIndex);
    expect(state.combo).toBe(1.5);
    expect(state.xp).toBe(25);
    expect(state.bossHp).toBe(3);
    state = answerArena(state, DEMO_ARENA_QUESTIONS[2], DEMO_ARENA_QUESTIONS[2].correctIndex);
    expect(state.combo).toBe(2);
    expect(state.xp).toBe(45);
    expect(state.bestCombo).toBe(2);
  });

  it("caps the combo at ×2", () => {
    let state = createArenaState();
    for (const q of DEMO_ARENA_QUESTIONS.slice(0, 4)) {
      state = answerArena(state, q, q.correctIndex);
    }
    expect(state.combo).toBe(2);
    expect(state.xp).toBe(65);
  });

  it("a wrong answer loses a life and resets the combo", () => {
    let state = createArenaState();
    state = answerArena(state, DEMO_ARENA_QUESTIONS[0], DEMO_ARENA_QUESTIONS[0].correctIndex);
    state = answerArena(state, DEMO_ARENA_QUESTIONS[1], DEMO_ARENA_QUESTIONS[1].correctIndex);
    expect(state.combo).toBe(1.5);
    const wrong =
      (DEMO_ARENA_QUESTIONS[2].correctIndex + 1) %
      DEMO_ARENA_QUESTIONS[2].options.length;
    state = answerArena(state, DEMO_ARENA_QUESTIONS[2], wrong);
    expect(state.lives).toBe(2);
    expect(state.combo).toBe(1);
    expect(state.streak).toBe(0);
    expect(state.phase).toBe("playing");
  });

  it("loses the run at zero lives and ignores further answers", () => {
    let state = createArenaState();
    for (const q of DEMO_ARENA_QUESTIONS.slice(0, 3)) {
      const wrong = (q.correctIndex + 1) % q.options.length;
      state = answerArena(state, q, wrong);
    }
    expect(state.phase).toBe("lost");
    expect(state.lives).toBe(0);
    const frozen = answerArena(state, DEMO_ARENA_QUESTIONS[3], 0);
    expect(frozen).toEqual(state);
  });

  it("wins when the boss HP hits zero", () => {
    let state = createArenaState();
    for (const q of DEMO_ARENA_QUESTIONS) {
      state = answerArena(state, q, q.correctIndex);
    }
    expect(state.bossHp).toBe(0);
    expect(state.phase).toBe("won");
  });

  it("reset restores a fresh run", () => {
    const played = answerArena(
      createArenaState(),
      DEMO_ARENA_QUESTIONS[0],
      DEMO_ARENA_QUESTIONS[0].correctIndex,
    );
    expect(played.xp).toBe(10);
    expect(resetArena()).toEqual(createArenaState());
  });
});

describe("heatmap", () => {
  it("classifies cold, warm, and hot cells by accuracy", () => {
    expect(heatmapLevel(95)).toBe("hot");
    expect(heatmapLevel(80)).toBe("hot");
    expect(heatmapLevel(66)).toBe("warm");
    expect(heatmapLevel(55)).toBe("warm");
    expect(heatmapLevel(48)).toBe("cold");
    expect(heatmapLevel(29)).toBe("cold");
  });

  it("selecting a cell shows its detail", () => {
    const state = selectHeatmapCell(createHeatmapState(), "osmosis-w4");
    expect(state.selectedId).toBe("osmosis-w4");
  });

  it("drilling warms a cell by 15 and can move it up a band", () => {
    const cold = HEATMAP_CELLS.find((c) => c.id === "osmosis-w4")!;
    expect(heatmapLevel(cold.accuracy)).toBe("cold");
    let state = createHeatmapState();
    expect(heatmapEffectiveAccuracy(state, cold)).toBe(33);
    state = drillHeatmapCell(state, "osmosis-w4");
    expect(heatmapEffectiveAccuracy(state, cold)).toBe(48);
    expect(heatmapLevel(heatmapEffectiveAccuracy(state, cold))).toBe("cold");
    const warmEdge = HEATMAP_CELLS.find((c) => c.id === "osmosis-w3")!;
    // 41% + 15 = 56% crosses from cold into warm.
    state = drillHeatmapCell(state, "osmosis-w3");
    expect(heatmapEffectiveAccuracy(state, warmEdge)).toBe(56);
    expect(heatmapLevel(heatmapEffectiveAccuracy(state, warmEdge))).toBe("warm");
  });

  it("drilling the same cell twice only counts once", () => {
    const once = drillHeatmapCell(createHeatmapState(), "osmosis-w4");
    expect(drillHeatmapCell(once, "osmosis-w4")).toEqual(once);
  });

  it("drilling never pushes accuracy past 100", () => {
    const hot = HEATMAP_CELLS.find((c) => c.id === "cells-w1")!;
    const state = drillHeatmapCell(createHeatmapState(), "cells-w1");
    expect(heatmapEffectiveAccuracy(state, hot)).toBe(100);
  });
});

describe("prompt forge", () => {
  it("expands one step at a time and closes on a second tap", () => {
    let state = createPromptForgeState();
    state = togglePromptForgeStep(state, 1);
    expect(state.expandedStep).toBe(1);
    state = togglePromptForgeStep(state, 3);
    expect(state.expandedStep).toBe(3);
    state = togglePromptForgeStep(state, 3);
    expect(state.expandedStep).toBeNull();
  });

  it("tracks copy and validation state", () => {
    let state = createPromptForgeState();
    expect(state.copied).toBe(false);
    expect(state.validated).toBe(false);
    state = markPromptForgeCopied(state);
    expect(state.copied).toBe(true);
    state = validatePromptForge(state);
    expect(state.validated).toBe(true);
  });
});

describe("superapp table", () => {
  it("has exactly the 10 README rows in order", () => {
    expect(SUPERAPP_ROWS.map((r) => r.title)).toEqual([
      "Memorize",
      "Understand",
      "Write it out",
      "Remember long-term",
      "Stay motivated",
      "See what's weak",
      "Focus",
      "Plan",
      "Print",
      "Sync (optional)",
    ]);
  });

  it("wires demos to the right rows", () => {
    const byId = new Map(SUPERAPP_ROWS.map((r) => [r.id, r.demo]));
    expect(byId.get("memorize")).toBe("flashcard");
    expect(byId.get("remember")).toBe("srs-rings");
    expect(byId.get("write")).toBe("notebook");
    expect(byId.get("motivated")).toBe("arena");
    expect(byId.get("weak")).toBe("heatmap");
    expect(byId.get("understand")).toBeNull();
    expect(byId.get("sync")).toBeNull();
  });

  it("keeps only one row expanded at a time", () => {
    let state = createSuperappTableState();
    state = toggleSuperappRow(state, "memorize");
    expect(state.expandedId).toBe("memorize");
    state = toggleSuperappRow(state, "weak");
    expect(state.expandedId).toBe("weak");
    state = toggleSuperappRow(state, "weak");
    expect(state.expandedId).toBeNull();
  });
});
