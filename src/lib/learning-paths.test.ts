import { describe, expect, it } from "vitest";
import type { Deck, LearningPath, Question } from "./types";
import {
  activityRoundEligibility,
  applyLearningPathAnswer,
  auditLearningPath,
  buildLearningPath,
  isStageUnlocked,
  isWellFormedLearningPath,
  mergeQuestionsIntoPath,
  parseLearningPath,
  pathStats,
  rebuildLearningPath,
  recomputeLearningPathProgress,
  repairLearningPath,
  roundEligibleQuestionIds,
  stageRoundEligibility,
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

  it("mergeQuestionsIntoPath batches same-concept inserts without mutating the input (round 5)", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const newQuestions: Question[] = Array.from({ length: 300 }, (_, i) => ({
      id: `bulk-${i}`,
      type: "short-answer",
      question: `Bulk cell question ${i}`,
      answer: "Bulk answer.",
      difficulty: "medium",
      concept: "Cell structure",
    }));
    const mergedDeck: Deck = { ...deck, questions: [...deck.questions, ...newQuestions] };
    const inputRefCount = path.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions),
    ).length;

    const merged = mergeQuestionsIntoPath(path, mergedDeck, newQuestions);
    const mergedIds = new Set(
      merged.stages.flatMap((s) =>
        s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
      ),
    );
    for (const question of newQuestions) expect(mergedIds.has(question.id)).toBe(true);
    // The caller's path keeps its original references and concepts.
    expect(path.stages.flatMap((s) => s.activities.flatMap((a) => a.questions))).toHaveLength(
      inputRefCount,
    );
  });

  it("mergeQuestionsIntoPath keeps first-match semantics for duplicate ids (PR #95)", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    // Same id twice with different types: every other lookup in the app
    // resolves the first, so the estimate must too (flashcard 25s, not
    // essay 900s).
    const duplicates: Question[] = [
      {
        id: "dup-1",
        type: "flashcard",
        question: "New cell flashcard",
        answer: "New answer.",
        difficulty: "medium",
        concept: "Cell structure",
      },
      {
        id: "dup-1",
        type: "essay",
        question: "New cell essay",
        answer: "New answer.",
        difficulty: "medium",
        concept: "Cell structure",
      },
    ];
    const mergedDeck: Deck = { ...deck, questions: [...deck.questions, ...duplicates] };
    const merged = mergeQuestionsIntoPath(path, mergedDeck, duplicates);
    const activity = merged.stages
      .flatMap((stage) => stage.activities)
      .find((candidate) => candidate.questions.some((ref) => ref.questionId === "dup-1"))!;
    expect(activity.questions.filter((ref) => ref.questionId === "dup-1")).toHaveLength(1);
    const existingMinutes = activity.questions
      .filter((ref) => ref.questionId !== "dup-1")
      .reduce((total, ref) => {
        const question = deck.questions.find((candidate) => candidate.id === ref.questionId);
        return total + (question?.type === "short-answer" ? 70 : 25);
      }, 0);
    expect(activity.estimatedMinutes).toBe(Math.max(2, Math.ceil((existingMinutes + 25) / 60)));
  });

  it("mergeQuestionsIntoPath refreshes the path-level estimate (PR #95 round 2)", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const newQuestions: Question[] = ["q5", "q6"].map((id) => ({
      id,
      type: "short-answer",
      question: `Question ${id}?`,
      answer: "Answer.",
      difficulty: "medium",
      concept: "Cell structure",
    }));
    const mergedDeck: Deck = { ...deck, questions: [...deck.questions, ...newQuestions] };
    const merged = mergeQuestionsIntoPath(path, mergedDeck, newQuestions);
    // The displayed path total must follow its stages, not keep the
    // pre-merge value while activities and stages grew.
    expect(merged.estimatedMinutes).toBe(
      merged.stages.reduce((total, stage) => total + stage.estimatedMinutes, 0),
    );
    expect(merged.estimatedMinutes).toBeGreaterThan(path.estimatedMinutes);
  });

  it("mergeQuestionsIntoPath repairs non-finite activity estimates (PR #95 round 3)", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    // An imported 1e400 activity estimate parses to Infinity while the
    // path total stays finite. Adding a question to another activity
    // must not let the stage/path reductions turn the displayed total
    // into Infinity. An absurd finite estimate (1e308) is repaired
    // the same way, before it can overflow a sum.
    const corrupted: LearningPath = {
      ...path,
      stages: path.stages.map((stage, stageIndex) => ({
        ...stage,
        activities: stage.activities.map((activity, activityIndex) =>
          stageIndex === path.stages.length - 1 && activityIndex === 0
            ? { ...activity, estimatedMinutes: Infinity }
            : stageIndex === path.stages.length - 1 && activityIndex === 1
              ? { ...activity, estimatedMinutes: 1e308 }
              : activity,
        ),
      })),
    };
    const newQuestions: Question[] = [
      {
        id: "q5",
        type: "short-answer",
        question: "Question q5?",
        answer: "Answer.",
        difficulty: "medium",
        concept: "Cell structure",
      },
    ];
    const mergedDeck: Deck = { ...deck, questions: [...deck.questions, ...newQuestions] };
    const merged = mergeQuestionsIntoPath(corrupted, mergedDeck, newQuestions);
    for (const stage of merged.stages) {
      expect(Number.isFinite(stage.estimatedMinutes)).toBe(true);
      for (const activity of stage.activities) {
        expect(Number.isFinite(activity.estimatedMinutes)).toBe(true);
      }
    }
    expect(Number.isFinite(merged.estimatedMinutes)).toBe(true);
    expect(merged.estimatedMinutes).toBeLessThan(10_000);
    expect(merged.estimatedMinutes).toBe(
      merged.stages.reduce((total, stage) => total + stage.estimatedMinutes, 0),
    );
  });

  it("parseLearningPath drops non-finite timestamps before history merging (round 5)", () => {
    const deck = makeDeck();
    // An imported 1e400 parses to Infinity: as the first duplicate it
    // must not outrank the later valid answered copy, and the
    // repaired path must pass the finite-timestamp well-formedness
    // check instead of being re-repaired on every load.
    const raw = {
      id: "path-1",
      deckId: deck.id,
      title: "Cells",
      source: "imported",
      createdAt: 1,
      updatedAt: 2,
      stages: [
        {
          id: "stage-1",
          title: "Stage 1",
          purpose: "concept-exposure",
          activities: [
            {
              id: "act-1",
              type: "concept-introduction",
              title: "Intro",
              questions: [
                {
                  questionId: "q1",
                  mastered: true,
                  attempts: 1,
                  correctAttempts: 1,
                  lastAnsweredAt: Number.POSITIVE_INFINITY,
                },
                {
                  questionId: "q1",
                  mastered: false,
                  attempts: 2,
                  correctAttempts: 1,
                  lastAnsweredAt: 5000,
                },
              ],
            },
          ],
        },
      ],
    };
    const parsed = parseLearningPath(raw, deck);
    const refs = parsed.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.filter((r) => r.questionId === "q1")),
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref.lastAnsweredAt).toBe(5000);
      expect(ref.attempts).toBe(2);
      expect(ref.mastered).toBe(false);
    }
    expect(isWellFormedLearningPath(parsed)).toBe(true);
  });
});

describe("malformed saved learning paths (#6)", () => {
  it("isWellFormedLearningPath accepts a path the builder produced", () => {
    expect(isWellFormedLearningPath(buildLearningPath(makeDeck()))).toBe(true);
  });

  it("isWellFormedLearningPath rejects every misshapen form", () => {
    const good = buildLearningPath(makeDeck());
    expect(isWellFormedLearningPath(null)).toBe(false);
    expect(isWellFormedLearningPath("a path")).toBe(false);
    expect(isWellFormedLearningPath({})).toBe(false);
    expect(isWellFormedLearningPath({ stages: "nope" })).toBe(false);
    expect(isWellFormedLearningPath({ stages: [] })).toBe(false);
    expect(isWellFormedLearningPath({ ...good, conceptsCovered: undefined })).toBe(false);
    expect(isWellFormedLearningPath({ ...good, reinforcementQuestionIds: null })).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) => (i === 0 ? { ...s, progress: undefined } : s)),
      }),
    ).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) =>
          i === 0 ? { ...s, progress: { ...s.progress, status: "halfway" } } : s,
        ),
      }),
    ).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) => (i === 0 ? { ...s, activities: "nope" } : s)),
      }),
    ).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) =>
          i === 0 ? { ...s, activities: [{ ...s.activities[0], questions: "nope" }] } : s,
        ),
      }),
    ).toBe(false);
    // Well-formed containers, malformed contents: these used to pass
    // the check and then crash recompute inside deck normalisation,
    // dropping the whole deck.
    const withFirstActivityQuestions = (questions: unknown) => ({
      ...good,
      stages: good.stages.map((s, i) =>
        i === 0 ? { ...s, activities: [{ ...s.activities[0], questions }] } : s,
      ),
    });
    expect(isWellFormedLearningPath(withFirstActivityQuestions([null]))).toBe(false);
    expect(isWellFormedLearningPath(withFirstActivityQuestions(["q1"]))).toBe(false);
    expect(isWellFormedLearningPath(withFirstActivityQuestions([{ mastered: true }]))).toBe(false);
    expect(
      isWellFormedLearningPath(
        withFirstActivityQuestions([{ questionId: "q1", mastered: "yes", attempts: 0 }]),
      ),
    ).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) =>
          i === 0
            ? {
                ...s,
                progress: { ...s.progress, questionsRequiringReinforcement: undefined },
              }
            : s,
        ),
      }),
    ).toBe(false);
    expect(
      isWellFormedLearningPath({
        ...good,
        stages: good.stages.map((s, i) =>
          i === 0
            ? { ...s, progress: { ...s.progress, questionsRequiringReinforcement: [42] } }
            : s,
        ),
      }),
    ).toBe(false);
    expect(isWellFormedLearningPath({ ...good, conceptsCovered: [42] })).toBe(false);
    expect(isWellFormedLearningPath({ ...good, reinforcementQuestionIds: [null] })).toBe(false);
  });

  it("a malformed-but-container-shaped path repairs instead of throwing or dropping the deck", () => {
    const deck = makeDeck();
    const good = buildLearningPath(deck);
    const malformed = {
      ...good,
      stages: good.stages.map((s, i) =>
        i === 0
          ? {
              ...s,
              progress: { ...s.progress, questionsRequiringReinforcement: undefined },
              activities: [{ ...s.activities[0], questions: [null, "q1"] }],
            }
          : s,
      ),
    } as unknown as LearningPath;
    expect(isWellFormedLearningPath(malformed)).toBe(false);
    // Even called directly, recompute degrades instead of throwing.
    expect(() => recomputeLearningPathProgress(malformed, deck)).not.toThrow();
    // The load path: rejected as well-formed, repaired through the
    // guarded parser, deck's cards all back on a well-formed path.
    const repaired = parseLearningPath(malformed, deck);
    expect(isWellFormedLearningPath(repaired)).toBe(true);
    const ids = repaired.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
    );
    expect([...new Set(ids)].sort()).toEqual(["q1", "q2", "q3", "q4"]);
    expect(repaired.reinforcementQuestionIds).not.toContain(undefined);
  });

  it("repair keeps answered history when a later copy is unattempted (round 4)", () => {
    // reinforcementQuestionIds: [null] rejects the stored path as
    // well-formed and routes it through parseLearningPath. q1 appears
    // twice: answered/mastered first (no timestamp), then an
    // unattempted reinforcement copy. The empty copy must not reset
    // attempts or mastery in any occurrence.
    const deck = makeDeck();
    const parsed = parseLearningPath(
      {
        reinforcementQuestionIds: [null],
        stages: [
          {
            id: "s1",
            activities: [
              {
                id: "a1",
                questions: [
                  { questionId: "q1", mastered: true, attempts: 2, correctAttempts: 2 },
                  { questionId: "q2", mastered: false, attempts: 0, correctAttempts: 0 },
                ],
              },
              {
                id: "a2",
                type: "reinforcement-practice",
                questions: [{ questionId: "q1", mastered: false, attempts: 0, correctAttempts: 0 }],
              },
            ],
          },
        ],
      },
      deck,
    );
    const q1Refs = parsed.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.filter((r) => r.questionId === "q1")),
    );
    expect(q1Refs.length).toBeGreaterThanOrEqual(2);
    for (const ref of q1Refs) {
      expect(ref.attempts).toBe(2);
      expect(ref.correctAttempts).toBe(2);
      expect(ref.mastered).toBe(true);
    }
    // A later ANSWERED copy still wins: a miss after mastery clears it.
    const missed = parseLearningPath(
      {
        stages: [
          {
            id: "s1",
            activities: [
              {
                id: "a1",
                questions: [
                  {
                    questionId: "q1",
                    mastered: true,
                    attempts: 1,
                    correctAttempts: 1,
                    lastAnsweredAt: 100,
                  },
                ],
              },
              {
                id: "a2",
                questions: [
                  {
                    questionId: "q1",
                    mastered: false,
                    attempts: 2,
                    correctAttempts: 1,
                    lastAnsweredAt: 200,
                  },
                ],
              },
            ],
          },
        ],
      },
      deck,
    );
    const missedRefs = missed.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.filter((r) => r.questionId === "q1")),
    );
    for (const ref of missedRefs) {
      expect(ref.attempts).toBe(2);
      expect(ref.mastered).toBe(false);
    }
  });

  it("pathStats degrades to empty stats instead of throwing on a misshapen path", () => {
    const stats = pathStats({ stages: "nope" } as unknown as import("./types").LearningPath);
    expect(stats).toMatchObject({
      totalStages: 0,
      completedStages: 0,
      startedStages: 0,
      totalQuestions: 0,
      masteredQuestions: 0,
      masteryPct: 0,
      reinforcementCount: 0,
    });
    expect(stats.nextStage).toBeUndefined();
    expect(stats.currentStage).toBeUndefined();

    const halfBroken = pathStats({
      stages: [{ progress: undefined, activities: "nope" }],
    } as unknown as import("./types").LearningPath);
    expect(halfBroken.totalStages).toBe(1);
    expect(halfBroken.totalQuestions).toBe(0);
    expect(halfBroken.masteryPct).toBe(0);
  });

  it("pathStats still counts a well-formed path with a mastered card", () => {
    const stats = pathStats({
      stages: [
        {
          progress: { status: "completed" },
          activities: [{ questions: [{ questionId: "q1", mastered: true }] }],
        },
      ],
    } as unknown as import("./types").LearningPath);
    expect(stats.totalStages).toBe(1);
    expect(stats.completedStages).toBe(1);
    expect(stats.totalQuestions).toBe(1);
    expect(stats.masteredQuestions).toBe(1);
    expect(stats.masteryPct).toBe(100);
  });
});

describe("paused cards in learning paths (#8)", () => {
  it("buildLearningPath never plans a paused card", () => {
    const deck: Deck = { ...makeDeck(), suspended: ["q2"] };
    const path = buildLearningPath(deck, { stageCount: 2 });
    const ids = path.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
    );
    expect(ids).not.toContain("q2");
    expect([...new Set(ids)].sort()).toEqual(["q1", "q3", "q4"]);
  });

  it("buildLearningPath of an all-paused deck is an empty path, not a throw", () => {
    const deck: Deck = { ...makeDeck(), suspended: ["q1", "q2", "q3", "q4"] };
    const path = buildLearningPath(deck);
    expect(path.stages).toEqual([]);
    expect(pathStats(path).totalQuestions).toBe(0);
  });

  it("parseLearningPath does not append a paused card through coverage", () => {
    const deck: Deck = { ...makeDeck(), suspended: ["q2"] };
    const parsed = parseLearningPath(
      {
        stages: [
          {
            id: "s1",
            activities: [{ id: "a1", type: "practice-quiz", questions: ["q1"] }],
          },
        ],
      },
      deck,
    );
    const ids = parsed.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
    );
    expect(ids).not.toContain("q2");
    expect([...new Set(ids)].sort()).toEqual(["q1", "q3", "q4"]);
  });

  it("parseLearningPath drops a stage that only references paused cards", () => {
    const deck: Deck = { ...makeDeck(), suspended: ["q2"] };
    const parsed = parseLearningPath(
      {
        stages: [
          {
            id: "s1",
            activities: [{ id: "a1", type: "practice-quiz", questions: ["q2"] }],
          },
        ],
      },
      deck,
    );
    const ids = parsed.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
    );
    expect(ids).not.toContain("q2");
  });
});

describe("rebuildLearningPath (#22)", () => {
  const refsOf = (path: LearningPath, questionId: string) =>
    path.stages
      .flatMap((s) => s.activities.flatMap((a) => a.questions))
      .filter((r) => r.questionId === questionId);

  /** A previous path where q1 appears twice: its original plus a reinforcement copy. */
  const previousWithDuplicate = (original: object, copy: object): LearningPath => {
    const previous = buildLearningPath(makeDeck(), { stageCount: 2 });
    const first = refsOf(previous, "q1")[0];
    Object.assign(first, original);
    previous.stages
      .at(-1)!
      .activities.at(-1)!
      .questions.push({
        questionId: "q1",
        isReinforcement: true,
        mastered: false,
        attempts: 0,
        correctAttempts: 0,
        ...copy,
      });
    return previous;
  };

  it("keeps the latest evidence instead of summing attempts and OR-ing mastery", () => {
    // Original mastered (2 attempts, both correct, t=1000); the
    // reinforcement copy was later missed (1 attempt, t=2000). The old
    // merge reported 3 attempts and mastered=true — resurrecting mastery
    // the later miss had cleared.
    const previous = previousWithDuplicate(
      { attempts: 2, correctAttempts: 2, mastered: true, lastAnsweredAt: 1000 },
      { attempts: 1, correctAttempts: 0, mastered: false, lastAnsweredAt: 2000 },
    );
    const rebuilt = rebuildLearningPath(makeDeck(), previous);
    // The fresh build itself places q1 in several activities, and every
    // copy carries the same merged history — so assert the merged values
    // on all of them, not a single copy.
    const merged = refsOf(rebuilt, "q1");
    expect(merged.length).toBeGreaterThan(0);
    for (const ref of merged) {
      expect(ref.attempts).toBe(1);
      expect(ref.correctAttempts).toBe(0);
      expect(ref.mastered).toBe(false);
      expect(ref.lastAnsweredAt).toBe(2000);
    }
  });

  it("keeps the latest evidence when the reinforcement copy was the success", () => {
    // Original missed (1 attempt, t=1000); the reinforcement copy was
    // later answered correctly (1 attempt, t=2000). Attempts must not sum
    // to 2 — the card was answered once per copy, latest wins.
    const previous = previousWithDuplicate(
      { attempts: 1, correctAttempts: 0, mastered: false, lastAnsweredAt: 1000 },
      { attempts: 1, correctAttempts: 1, mastered: true, lastAnsweredAt: 2000 },
    );
    const rebuilt = rebuildLearningPath(makeDeck(), previous);
    const merged = refsOf(rebuilt, "q1")[0];
    expect(merged.attempts).toBe(1);
    expect(merged.correctAttempts).toBe(1);
    expect(merged.mastered).toBe(true);
    expect(merged.lastAnsweredAt).toBe(2000);
  });

  it("an unanswered copy never outranks an answered original", () => {
    const previous = previousWithDuplicate(
      { attempts: 3, correctAttempts: 2, mastered: true, lastAnsweredAt: 1000 },
      { attempts: 0, correctAttempts: 0, mastered: false, lastAnsweredAt: undefined },
    );
    const rebuilt = rebuildLearningPath(makeDeck(), previous);
    const merged = refsOf(rebuilt, "q1")[0];
    expect(merged.attempts).toBe(3);
    expect(merged.correctAttempts).toBe(2);
    expect(merged.mastered).toBe(true);
    expect(merged.lastAnsweredAt).toBe(1000);
  });
});

describe("auditLearningPath + repairLearningPath (#123)", () => {
  it("reports a healthy path as healthy", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const audit = auditLearningPath(path, deck);
    expect(audit.healthy).toBe(true);
    expect(audit.issues).toEqual([]);
  });

  it("finds uncovered questions, dangling refs, duplicates and stale minutes", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const stale = structuredClone(path);
    // Uncovered: drop q4 from every activity.
    for (const stage of stale.stages) {
      for (const activity of stage.activities) {
        activity.questions = activity.questions.filter((ref) => ref.questionId !== "q4");
      }
    }
    // Dangling: point one ref at a question that no longer exists.
    stale.stages[0].activities[0].questions[0] = {
      ...stale.stages[0].activities[0].questions[0],
      questionId: "gone",
    };
    // Duplicate: list q1 twice inside the SAME activity (the builder
    // never does this — a question taught in several activities is normal).
    outer: for (const stage of stale.stages) {
      for (const activity of stage.activities) {
        const q1Ref = activity.questions.find((ref) => ref.questionId === "q1");
        if (q1Ref) {
          activity.questions.push({ ...q1Ref });
          break outer;
        }
      }
    }
    // Stale minutes: lie about the first activity and stage.
    stale.stages[0].activities[0].estimatedMinutes = 999;
    stale.stages[0].estimatedMinutes = 999;

    const audit = auditLearningPath(stale, deck);
    expect(audit.healthy).toBe(false);
    expect(audit.uncovered).toBe(1);
    expect(audit.dangling).toBe(1);
    expect(audit.duplicates).toBe(1);
    expect(audit.staleMinutes).toBeGreaterThanOrEqual(2);
    expect(audit.issues.map((i) => i.kind)).toContain("uncovered");
  });

  it("repair covers the uncovered question, drops the dangling and duplicate refs, and fixes the estimates — keeping progress", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    // Give q1 real progress, then stale the path around it.
    const answered = applyLearningPathAnswer(path, "q1", true, {
      stageId: path.stages[0].id,
      activityId: path.stages[0].activities[0].id,
    });
    const stale = structuredClone(answered);
    for (const stage of stale.stages) {
      for (const activity of stage.activities) {
        activity.questions = activity.questions.filter((ref) => ref.questionId !== "q4");
      }
    }
    stale.stages[0].activities[0].questions.push({
      questionId: "gone",
      isReinforcement: false,
      mastered: false,
      attempts: 0,
      correctAttempts: 0,
    });
    stale.stages[0].activities[0].estimatedMinutes = 999;

    const { path: repaired, fixed, remaining } = repairLearningPath(stale, deck);
    expect(remaining).toEqual([]);
    expect(fixed.length).toBeGreaterThan(0);
    expect(auditLearningPath(repaired, deck).healthy).toBe(true);
    // q1's recorded answer survives the repair — every copy of q1 on the
    // rebuilt path carries the same latest evidence.
    const q1Refs = repaired.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.filter((r) => r.questionId === "q1")),
    );
    expect(q1Refs.length).toBeGreaterThan(0);
    for (const ref of q1Refs) {
      expect(ref.attempts).toBe(1);
      expect(ref.correctAttempts).toBe(1);
    }
    // q4 is back on the path and the dangling ref is gone.
    const allIds = repaired.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.map((r) => r.questionId)),
    );
    expect(allIds).toContain("q4");
    expect(allIds).not.toContain("gone");
  });

  it("repair leaves a healthy path untouched", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const { path: repaired, fixed } = repairLearningPath(path, deck);
    expect(fixed).toEqual([]);
    expect(repaired).toBe(path);
  });

  it("repair keeps the latest evidence when a card appears twice", () => {
    const deck = makeDeck();
    const path = buildLearningPath(deck, { stageCount: 2 });
    const stale = structuredClone(path);
    // q1 mastered in the first activity, then missed later in a second
    // copy: the latest evidence (miss) must win, not the sticky OR.
    const first = stale.stages[0].activities[0].questions.find((r) => r.questionId === "q1");
    if (first) {
      first.mastered = true;
      first.attempts = 1;
      first.correctAttempts = 1;
      first.lastAnsweredAt = 100;
    }
    const secondActivity = stale.stages[1]?.activities[0];
    if (secondActivity && first) {
      secondActivity.questions.push({
        ...first,
        mastered: false,
        attempts: 2,
        correctAttempts: 1,
        lastAnsweredAt: 200,
      });
    }
    const { path: repaired } = repairLearningPath(stale, deck);
    const q1Refs = repaired.stages.flatMap((s) =>
      s.activities.flatMap((a) => a.questions.filter((r) => r.questionId === "q1")),
    );
    // Every copy of q1 on the rebuilt path carries the latest evidence:
    // the later miss (attempts 2, not mastered), never the stale
    // mastered=true from the earlier copy.
    expect(q1Refs.length).toBeGreaterThan(0);
    for (const ref of q1Refs) {
      expect(ref.mastered).toBe(false);
      expect(ref.attempts).toBe(2);
    }
  });
});

describe("self-marked cards in learning-path mastery (PR #94 round 3)", () => {
  const mixedDeck = (): Deck => ({
    ...makeDeck(),
    questions: [
      {
        id: "sa",
        type: "short-answer",
        question: "Define osmosis",
        answer: "Water movement",
        difficulty: "easy",
        concept: "Cells",
      },
      {
        id: "essay-1",
        type: "essay",
        question: "Discuss osmosis",
        answer: "",
        difficulty: "hard",
        concept: "Cells",
      },
      {
        id: "essay-2",
        type: "essay",
        question: "Evaluate osmosis evidence",
        answer: "",
        difficulty: "hard",
        concept: "Cells",
      },
      {
        id: "sa-2",
        type: "short-answer",
        question: "Define diffusion",
        answer: "Particle movement",
        difficulty: "easy",
        concept: "Cells",
      },
    ],
  });

  const storedPath = (saMastered: boolean) => ({
    id: "path",
    stages: [
      {
        id: "stage-1",
        title: "Stage 1",
        masteryPct: saMastered ? 33 : 0,
        progress: {
          status: "in-progress",
          totalQuestionsAnswered: saMastered ? 1 : 0,
          correctAnswers: saMastered ? 1 : 0,
          questionsRequiringReinforcement: [],
        },
        activities: [
          {
            id: "act-1",
            type: "practice-quiz",
            title: "Practice",
            masteryPct: saMastered ? 33 : 0,
            completed: false,
            questions: [
              {
                questionId: "sa",
                mastered: saMastered,
                attempts: saMastered ? 1 : 0,
                correctAttempts: saMastered ? 1 : 0,
              },
              { questionId: "essay-1", mastered: false, attempts: 0, correctAttempts: 0 },
              { questionId: "essay-2", mastered: false, attempts: 0, correctAttempts: 0 },
            ],
          },
        ],
      },
      {
        id: "stage-2",
        title: "Stage 2",
        masteryPct: 0,
        progress: {
          status: "not-started",
          totalQuestionsAnswered: 0,
          correctAnswers: 0,
          questionsRequiringReinforcement: [],
        },
        activities: [
          {
            id: "act-2",
            type: "practice-quiz",
            title: "Practice 2",
            masteryPct: 0,
            completed: false,
            questions: [{ questionId: "sa-2", mastered: false, attempts: 0, correctAttempts: 0 }],
          },
        ],
      },
    ],
  });

  it("a stage of 1 short-answer + 2 essays completes when the eligible card is mastered", () => {
    const deck = mixedDeck();
    expect([...roundEligibleQuestionIds(deck)].sort()).toEqual(["sa", "sa-2"]);
    const path = parseLearningPath(storedPath(true), deck);
    // Not 33%: the essays rounds never serve are out of the denominator,
    // so the activity and stage complete and the next stage unlocks.
    expect(path.stages[0].activities[0].masteryPct).toBe(100);
    expect(path.stages[0].activities[0].completed).toBe(true);
    expect(path.stages[0].masteryPct).toBe(100);
    expect(path.stages[0].progress.status).toBe("completed");
    expect(isStageUnlocked(path, "stage-2")).toBe(true);
    // References are kept, not deleted: eligibility is a denominator
    // rule, so recorded material survives a type edit or future
    // self-marking flow.
    expect(path.stages[0].activities[0].questions.map((ref) => ref.questionId)).toEqual([
      "sa",
      "essay-1",
      "essay-2",
    ]);
    const stats = pathStats(path, roundEligibleQuestionIds(deck));
    expect(stats.totalQuestions).toBe(2);
    expect(stats.masteredQuestions).toBe(1);
    expect(stats.masteryPct).toBe(50);
  });

  it("answering the only eligible card completes the stage (applyLearningPathAnswer)", () => {
    const deck = mixedDeck();
    const path = parseLearningPath(storedPath(false), deck);
    expect(path.stages[0].progress.status).not.toBe("completed");
    const after = applyLearningPathAnswer(path, "sa", true, {
      stageId: "stage-1",
      activityId: "act-1",
      deck,
    });
    expect(after.stages[0].masteryPct).toBe(100);
    expect(after.stages[0].progress.status).toBe("completed");
    expect(isStageUnlocked(after, "stage-2")).toBe(true);
  });

  it("normalises a stored path's stale denominators without churn", () => {
    const deck = mixedDeck();
    const parsed = parseLearningPath(storedPath(true), deck);
    // Simulate the pre-fix persisted shape: 33% everywhere, in-progress.
    const stale = structuredClone(parsed);
    stale.stages[0].masteryPct = 33;
    stale.stages[0].progress.status = "in-progress";
    stale.stages[0].activities[0].masteryPct = 33;
    stale.stages[0].activities[0].completed = false;
    stale.totalMasteryPct = 25;
    const fixed = recomputeLearningPathProgress(stale, deck);
    expect(fixed.stages[0].masteryPct).toBe(100);
    expect(fixed.stages[0].progress.status).toBe("completed");
    expect(fixed.totalMasteryPct).toBe(50);
    expect(fixed.stages[0].activities[0].questions).toHaveLength(3);
    // Idempotent: a second pass returns the same reference, so load-time
    // normalisation does not churn updatedAt/sync.
    expect(recomputeLearningPathProgress(fixed, deck)).toBe(fixed);
  });

  it("an essay-only stage is vacuously complete, not a locked door", () => {
    const deck = mixedDeck();
    const raw = storedPath(false);
    raw.stages[0].activities[0].questions = [
      { questionId: "essay-1", mastered: false, attempts: 0, correctAttempts: 0 },
      { questionId: "essay-2", mastered: false, attempts: 0, correctAttempts: 0 },
    ];
    // sa is uncovered, so parse appends it to the last activity; move it
    // out of stage 1's way by checking stage 1 only.
    const path = parseLearningPath(raw, deck);
    expect(path.stages[0].activities[0].completed).toBe(true);
    expect(path.stages[0].progress.status).toBe("completed");
    expect(isStageUnlocked(path, "stage-2")).toBe(true);
    // But vacuous completion earns nothing: mastery reads 0% at
    // activity, stage and overall level (never 100% stages next to a
    // 0% overall chip), and no completedAt is stamped.
    expect(path.stages[0].activities[0].masteryPct).toBe(0);
    expect(path.stages[0].activities[0].completedAt).toBeUndefined();
    expect(path.stages[0].masteryPct).toBe(0);
    expect(path.stages[0].progress.completedAt).toBeUndefined();
    const eligible = roundEligibleQuestionIds(deck);
    expect(stageRoundEligibility(path.stages[0], eligible)).toEqual({
      totalRefs: 2,
      eligibleRefs: 0,
      vacuous: true,
    });
    expect(activityRoundEligibility(path.stages[0].activities[0], eligible).vacuous).toBe(true);
    const stats = pathStats(path, eligible);
    expect(stats.vacuousStages).toBe(1);
    expect(stats.masteryPct).toBe(0);
  });

  it("all-paused and dangling-reference stages unlock without earned completion", () => {
    const deck = makeDeck();
    const built = buildLearningPath(deck, { stageCount: 2 });
    // Every card paused: rounds serve nothing, yet later stages must
    // not stay locked behind an unpause, and nothing reads mastered.
    const pausedDeck: Deck = { ...deck, suspended: deck.questions.map((q) => q.id) };
    const paused = recomputeLearningPathProgress(built, pausedDeck);
    expect(paused.stages.every((s) => s.progress.status === "completed")).toBe(true);
    expect(paused.stages.every((s) => s.masteryPct === 0)).toBe(true);
    expect(paused.stages.every((s) => s.progress.completedAt === undefined)).toBe(true);
    expect(paused.completedAt).toBeUndefined();
    expect(paused.totalMasteryPct).toBe(0);
    expect(isStageUnlocked(paused, paused.stages[1].id)).toBe(true);
    const pausedStats = pathStats(paused, roundEligibleQuestionIds(pausedDeck));
    expect(pausedStats.totalQuestions).toBe(0);
    expect(pausedStats.masteryPct).toBe(0);
    expect(pausedStats.vacuousStages).toBe(paused.stages.length);

    // References to deleted cards: same unlock, same honesty — a
    // dangling ref must never trap progression or fake mastery.
    const dangling = structuredClone(built);
    dangling.stages.forEach((stage) =>
      stage.activities.forEach((activity) =>
        activity.questions.forEach((ref, i) => {
          ref.questionId = `deleted-${stage.id}-${activity.id}-${i}`;
          ref.mastered = true;
        }),
      ),
    );
    const recomputed = recomputeLearningPathProgress(dangling, deck);
    expect(recomputed.stages.every((s) => s.progress.status === "completed")).toBe(true);
    expect(recomputed.stages.every((s) => s.masteryPct === 0)).toBe(true);
    expect(recomputed.completedAt).toBeUndefined();
    expect(pathStats(recomputed, roundEligibleQuestionIds(deck)).masteryPct).toBe(0);
  });

  it("roundEligibleQuestionIds excludes paused and every self-marked type", () => {
    const deck: Deck = {
      ...makeDeck(),
      suspended: ["paused-sa"],
      questions: [
        { id: "active-sa", type: "short-answer", question: "?", answer: "a", difficulty: "easy" },
        { id: "paused-sa", type: "short-answer", question: "?", answer: "a", difficulty: "easy" },
        { id: "sr", type: "short-response", question: "?", answer: "", difficulty: "easy" },
        { id: "essay", type: "essay", question: "?", answer: "", difficulty: "easy" },
        { id: "practical", type: "practical-task", question: "?", answer: "", difficulty: "easy" },
        { id: "card", type: "flashcard", question: "?", answer: "a", difficulty: "easy" },
      ],
    };
    expect([...roundEligibleQuestionIds(deck)].sort()).toEqual(["active-sa", "card"]);
  });
});
