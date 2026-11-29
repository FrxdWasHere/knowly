import { describe, expect, it } from "vitest";
import type { Deck, Question } from "./types";
import {
  applyLearningPathAnswer,
  buildLearningPath,
  isStageUnlocked,
  mergeQuestionsIntoPath,
  parseLearningPath,
} from "./learning-paths";

function makeDeck(): Deck {
  const questions: Question[] = [
    {
      id: "q1",
      type: "flashcard",
      question: "Cell structure",
      answer: "A cell has a membrane.",
      difficulty: "easy",
      concept: "Cell structure",
    },
    {
      id: "q2",
      type: "flashcard",
      question: "Cell function",
      answer: "Cells carry out life processes.",
      difficulty: "medium",
      concept: "Cell structure",
    },
    {
      id: "q3",
      type: "flashcard",
      question: "Tissue structure",
      answer: "A tissue is a group of similar cells.",
      difficulty: "easy",
      concept: "Tissues",
    },
    {
      id: "q4",
      type: "flashcard",
      question: "Tissue function",
      answer: "Tissues perform a shared role.",
      difficulty: "medium",
      concept: "Tissues",
    },
  ];

  return {
    id: "deck",
    title: "Cells",
    subject: "Biology",
    color: "#000",
    tags: [],
    createdAt: 1,
    favorite: false,
    questions,
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

describe("Learning Path progression", () => {
  it("does not unlock the next stage after a single attempt", () => {
    const path = buildLearningPath(makeDeck(), { stageCount: 2 });
    const firstStage = path.stages[0];
    const firstActivity = firstStage.activities[0];
    const firstQuestionId = firstActivity.questions[0].questionId;

    const afterOneCorrectAnswer = applyLearningPathAnswer(path, firstQuestionId, true, {
      stageId: firstStage.id,
      activityId: firstActivity.id,
    });

    expect(isStageUnlocked(afterOneCorrectAnswer, path.stages[1].id)).toBe(false);
  });

  it("schedules missed questions for later reinforcement and clears them after recall", () => {
    const path = buildLearningPath(makeDeck(), { stageCount: 2 });
    const firstStage = path.stages[0];
    const firstActivity = firstStage.activities[0];
    const missedQuestionId = firstActivity.questions[0].questionId;

    const afterMiss = applyLearningPathAnswer(path, missedQuestionId, false, {
      stageId: firstStage.id,
      activityId: firstActivity.id,
    });
    const reinforcementStage = afterMiss.stages.find((stage) =>
      stage.activities.some(
        (activity) =>
          activity.type === "reinforcement-practice" &&
          activity.questions.some((reference) => reference.questionId === missedQuestionId),
      ),
    );
    const reinforcementActivity = reinforcementStage?.activities.find(
      (activity) =>
        activity.type === "reinforcement-practice" &&
        activity.questions.some((reference) => reference.questionId === missedQuestionId),
    );

    expect(afterMiss.reinforcementQuestionIds).toContain(missedQuestionId);
    expect(
      reinforcementActivity?.questions.find((ref) => ref.questionId === missedQuestionId)
        ?.isReinforcement,
    ).toBe(true);
    expect(reinforcementStage).toBeDefined();

    const afterRecall = applyLearningPathAnswer(afterMiss, missedQuestionId, true, {
      stageId: reinforcementStage!.id,
      activityId: reinforcementActivity!.id,
    });

    expect(afterRecall.reinforcementQuestionIds).not.toContain(missedQuestionId);
    expect(
      afterRecall.stages.every(
        (stage) => !stage.progress.questionsRequiringReinforcement.includes(missedQuestionId),
      ),
    ).toBe(true);
  });
});

describe("bug bash 2", () => {
  it("#18: a later miss un-masters a card and un-completes its stage", () => {
    const path = buildLearningPath(makeDeck(), { stageCount: 1 });
    const stage = path.stages[0];
    const questionIds = [
      ...new Set(stage.activities.flatMap((a) => a.questions.map((r) => r.questionId))),
    ];
    expect(questionIds).toHaveLength(4);

    let current = path;
    for (const id of questionIds) current = applyLearningPathAnswer(current, id, true);
    expect(current.totalMasteryPct).toBe(100);
    expect(current.stages[0].progress.status).toBe("completed");

    const missedId = questionIds[0];
    const afterMiss = applyLearningPathAnswer(current, missedId, false);
    const ref = afterMiss.stages[0].activities
      .flatMap((a) => a.questions)
      .find((r) => r.questionId === missedId);
    expect(ref?.mastered).toBe(false);
    expect(afterMiss.totalMasteryPct).toBe(75);
    expect(afterMiss.stages[0].progress.status).not.toBe("completed");
  });

  it("#38: parseLearningPath recomputes the activity estimate from all its questions", () => {
    const deck: Deck = {
      ...makeDeck(),
      questions: ["q1", "q2", "q3"].map((id) => ({
        id,
        type: "short-answer" as const,
        question: id,
        answer: id,
        difficulty: "medium" as const,
        concept: "General",
      })),
    };
    const parsed = parseLearningPath(
      {
        stages: [
          {
            id: "s1",
            activities: [
              { id: "a1", type: "practice-quiz", questions: ["q1"], estimatedMinutes: 1 },
            ],
          },
        ],
      },
      deck,
    );
    const activity = parsed.stages[0].activities.find((a) => a.id === "a1");
    expect(activity?.questions).toHaveLength(3);
    // 3 short-answer questions at 70s each = 210s -> 4 min (not
    // Math.max(1, minutes(uncovered 2)) = 3).
    expect(activity?.estimatedMinutes).toBe(4);
    expect(parsed.stages[0].estimatedMinutes).toBe(4);
  });

  it("#38: mergeQuestionsIntoPath grows the activity estimate when questions are added", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const newQuestions: Question[] = ["q5", "q6"].map((id) => ({
      id,
      type: "short-answer",
      question: `New cell question ${id}`,
      answer: "New answer.",
      difficulty: "medium",
      concept: "Cell structure",
    }));
    const mergedDeck: Deck = { ...deck, questions: [...deck.questions, ...newQuestions] };

    // The activity that will receive q5/q6: its stage matches the concept, and
    // merge prefers the practice-quiz activity, else the first activity.
    const targetStage = path.stages.find((s) => s.concepts.includes("Cell structure"))!;
    const targetActivity =
      targetStage.activities.find((a) => a.type === "practice-quiz") ?? targetStage.activities[0];
    const before = targetActivity.estimatedMinutes;

    const merged = mergeQuestionsIntoPath(path, mergedDeck, newQuestions);
    const after = merged.stages
      .flatMap((s) => s.activities)
      .find((a) => a.id === targetActivity.id);
    expect(after?.questions.some((r) => r.questionId === "q5")).toBe(true);
    expect(after?.questions.some((r) => r.questionId === "q6")).toBe(true);
    // Two 70s questions must add minutes; Math.max would leave it flat.
    expect(after?.estimatedMinutes).toBeGreaterThan(before);
  });
});
