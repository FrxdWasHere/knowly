import { describe, expect, it } from "vitest";
import {
  amendSrsGrade,
  buildDailyReviewQueue,
  capRetryGrade,
  cardStage,
  clampSrsConfig,
  clampDailyNewCardCap,
  collectDue,
  collectLeeches,
  collectWeak,
  DAY_MS,
  deckSrs,
  examReadiness,
  forecast,
  gradeFromOutcome,
  isCardActive,
  isDue,
  leechDrill,
  newCard,
  previewInterval,
  schedule,
} from "./srs";
import type { Deck, Question } from "./types";

const q = (id: string): Question => ({
  id,
  type: "short-answer",
  question: id,
  answer: id,
  difficulty: "medium",
});

const deck = (id: string, questions: Question[], over: Partial<Deck> = {}): Deck => ({
  id,
  title: id,
  subject: "General",
  color: "#000",
  tags: [],
  createdAt: 0,
  favorite: false,
  questions,
  masteredIds: [],
  bookmarks: [],
  notes: {},
  ...over,
});

const NOW = new Date(2026, 0, 1, 12, 0, 0).getTime();

describe("newCard / cardStage", () => {
  it("starts as a new card", () => {
    const c = newCard(NOW);
    expect(c.reps).toBe(0);
    expect(cardStage(c)).toBe("new");
    expect(isDue(c, NOW)).toBe(true);
  });

  it("classifies stages by interval", () => {
    expect(cardStage({ ...newCard(), reps: 1, interval: 0 })).toBe("learning");
    expect(cardStage({ ...newCard(), reps: 1, interval: 5 })).toBe("young");
    expect(cardStage({ ...newCard(), reps: 1, interval: 30 })).toBe("mature");
  });

  it("treats a missing card as due", () => {
    expect(isDue(undefined, NOW)).toBe(true);
  });
});

describe("previewInterval", () => {
  it("resets to 0 on 'again'", () => {
    expect(previewInterval(undefined, "again")).toBe(0);
  });

  it("gives 1 day for a first 'good' and 3 for a first 'easy'", () => {
    expect(previewInterval(undefined, "good")).toBe(1);
    expect(previewInterval(undefined, "easy")).toBe(3);
  });

  it("grows intervals for scheduled cards", () => {
    const card = { ...newCard(), reps: 2, interval: 10, ease: 2.5 };
    expect(previewInterval(card, "good")).toBeGreaterThan(10);
  });
});

describe("schedule", () => {
  it("schedules a relearn in ~10 minutes on 'again'", () => {
    const next = schedule(undefined, "again", NOW);
    expect(next.lapses).toBe(1);
    expect(next.due).toBe(NOW + 10 * 60_000);
    expect(next.streak).toBe(0);
  });

  it("increments reps and pushes the due date out on 'good'", () => {
    const next = schedule(undefined, "good", NOW);
    expect(next.reps).toBe(1);
    expect(next.due).toBe(NOW + DAY_MS);
  });

  it("clamps the ease factor within 1.3–3.0", () => {
    let card = newCard(NOW);
    for (let i = 0; i < 20; i++) card = schedule(card, "again", NOW);
    expect(card.ease).toBeGreaterThanOrEqual(1.3);
    for (let i = 0; i < 40; i++) card = schedule(card, "easy", NOW);
    expect(card.ease).toBeLessThanOrEqual(3);
  });
});

describe("deckSrs / collectDue", () => {
  const d = deck("d1", [q("a"), q("b"), q("c")], {
    srs: {
      a: { ...newCard(NOW), reps: 1, interval: 5, due: NOW + 5 * DAY_MS },
      b: { ...newCard(NOW), reps: 1, interval: 0, due: NOW - 1000 },
    },
  });

  it("counts never-seen and overdue cards as due", () => {
    const stats = deckSrs(d, NOW);
    expect(stats.total).toBe(3);
    expect(stats.due).toBe(2); // b (overdue) + c (new)
    expect(stats.dueReview).toBe(1); // b
    expect(stats.fresh).toBe(1); // c
  });

  it("excludes suspended cards everywhere", () => {
    const paused = deck("d2", [q("a"), q("b")], { suspended: ["a"] });
    expect(deckSrs(paused, NOW).total).toBe(1);
    expect(collectDue([paused], NOW).map((i) => i.question.id)).toEqual(["b"]);
  });

  it("collects due items oldest-due first (new cards sort first)", () => {
    const due = collectDue([d], NOW);
    expect(due.map((i) => i.question.id)).toEqual(["c", "b"]);
  });
});

describe("weak & leech collection", () => {
  it("flags lapsed cards as weak", () => {
    const d = deck("d1", [q("a"), q("b")], {
      srs: {
        a: { ...newCard(NOW), reps: 3, interval: 1, ease: 1.9, lapses: 2, streak: 0 },
        b: { ...newCard(NOW), reps: 3, interval: 30, ease: 2.6, lapses: 0, streak: 4 },
      },
    });
    expect(collectWeak([d]).map((i) => i.question.id)).toEqual(["a"]);
  });

  it("includes suspended leeches so they can be un-paused", () => {
    const d = deck("d1", [q("a")], {
      suspended: ["a"],
      srs: { a: { ...newCard(NOW), reps: 5, interval: 1, ease: 1.5, lapses: 4, streak: 0 } },
    });
    const leeches = collectLeeches([d]);
    expect(leeches).toHaveLength(1);
    expect(leeches[0].suspended).toBe(true);
  });
});

describe("forecast", () => {
  it("buckets every card into the next 7 days", () => {
    const d = deck("d1", [q("a"), q("b")], {
      srs: {
        a: { ...newCard(NOW), reps: 1, interval: 1, due: NOW + DAY_MS },
        b: { ...newCard(NOW), reps: 1, interval: 3, due: NOW + 3 * DAY_MS },
      },
    });
    const days = forecast([d], 7, NOW);
    expect(days).toHaveLength(7);
    expect(days.reduce((n, day) => n + day.count, 0)).toBe(2);
    expect(days[0].isToday).toBe(true);
  });
});

describe("srs config", () => {
  it("uses the configured relearn step for 'again'", () => {
    const next = schedule(undefined, "again", NOW, { learningStepMinutes: 30 });
    expect(next.due).toBe(NOW + 30 * 60_000);
  });

  it("applies the interval modifier", () => {
    const card = { ...newCard(), reps: 3, interval: 10, ease: 2.5 };
    expect(previewInterval(card, "good", { intervalModifier: 2 })).toBe(50);
    expect(previewInterval(card, "good")).toBe(25);
  });

  it("applies the easy bonus", () => {
    const card = { ...newCard(), reps: 3, interval: 10, ease: 2 };
    // 1.6 is the slider max (#27 clamps anything above it).
    expect(previewInterval(card, "easy", { easyBonus: 1.6 })).toBe(32);
    expect(previewInterval(card, "easy")).toBe(25); // default 1.25
  });

  it("caps intervals at maxIntervalDays", () => {
    const card = { ...newCard(), reps: 3, interval: 100, ease: 2.5 };
    // 30 is the slider min (#27 clamps anything below it); 250 still caps.
    expect(previewInterval(card, "good", { maxIntervalDays: 30 })).toBe(30);
  });

  it("keeps the defaults when no config is supplied", () => {
    expect(previewInterval(undefined, "good")).toBe(1);
    expect(schedule(undefined, "again", NOW).due).toBe(NOW + 10 * 60_000);
  });
});

describe("gradeFromOutcome", () => {
  it("maps outcomes to grades", () => {
    expect(gradeFromOutcome("skip")).toBeNull();
    expect(gradeFromOutcome("incorrect")).toBe("again");
    expect(gradeFromOutcome("correct", 20_000)).toBe("good");
  });

  it("only treats fast recall as easy (#28)", () => {
    // Speed signals recall only where the learner produced the answer
    // from memory: a recalled flashcard or a typed short answer.
    expect(gradeFromOutcome("correct", 3000, { type: "flashcard" })).toBe("easy");
    expect(gradeFromOutcome("correct", 3000, { type: "short-answer" })).toBe("easy");
    expect(gradeFromOutcome("correct", 20_000, { type: "flashcard" })).toBe("good");
    // A fast multiple-choice pick is as likely a lucky guess.
    expect(gradeFromOutcome("correct", 3000, { type: "multiple-choice" })).toBe("good");
    expect(gradeFromOutcome("correct", 3000, { type: "multiple-select" })).toBe("good");
    expect(gradeFromOutcome("correct", 3000, { type: "ordering" })).toBe("good");
    // No type given: conservative "good", never "easy".
    expect(gradeFromOutcome("correct", 3000)).toBe("good");
  });

  it("never grades a hinted answer as easy (#28)", () => {
    expect(gradeFromOutcome("correct", 3000, { type: "flashcard", hintUsed: true })).toBe("good");
    expect(gradeFromOutcome("correct", 3000, { type: "short-answer", hintUsed: true })).toBe(
      "good",
    );
  });
});

describe("clampSrsConfig (#27)", () => {
  it("clamps out-of-range knobs to the slider ranges", () => {
    const clamped = clampSrsConfig({
      learningStepMinutes: 0,
      easyBonus: 5,
      intervalModifier: 0,
      maxIntervalDays: 0,
    });
    expect(clamped).toEqual({
      learningStepMinutes: 1,
      easyBonus: 1.6,
      intervalModifier: 0.5,
      maxIntervalDays: 30,
      dailyNewCardCap: 20,
    });
    expect(
      clampSrsConfig({
        learningStepMinutes: 999,
        easyBonus: 0.1,
        intervalModifier: 99,
        maxIntervalDays: 9999,
      }),
    ).toEqual({
      learningStepMinutes: 60,
      easyBonus: 1,
      intervalModifier: 2,
      maxIntervalDays: 730,
      dailyNewCardCap: 20,
    });
  });

  it("falls back to the default for non-finite values and keeps valid ones", () => {
    const clamped = clampSrsConfig({
      learningStepMinutes: Number.NaN,
      easyBonus: 1.25,
      intervalModifier: Number.POSITIVE_INFINITY,
      maxIntervalDays: undefined,
    });
    expect(clamped.learningStepMinutes).toBe(10);
    expect(clamped.easyBonus).toBe(1.25);
    expect(clamped.intervalModifier).toBe(1);
    expect(clamped.maxIntervalDays).toBe(365);
    expect(clampSrsConfig()).toEqual({
      learningStepMinutes: 10,
      easyBonus: 1.25,
      intervalModifier: 1,
      maxIntervalDays: 365,
      dailyNewCardCap: 20,
    });
  });

  it("a corrupt config can no longer collapse every interval (#27)", () => {
    const card = { ...newCard(NOW), reps: 2, interval: 10, ease: 2.5 };
    // maxIntervalDays 0 used to clamp every interval to 0 (every card
    // always due); intervalModifier 0 used to collapse them to 1 day.
    // Clamped to the slider floors (30 days, 0.5×) the intervals stay sane.
    expect(previewInterval(card, "good", { maxIntervalDays: 0 })).toBe(25);
    expect(previewInterval(card, "good", { intervalModifier: 0 })).toBe(13);
    expect(previewInterval(card, "easy", { maxIntervalDays: 0 })).toBe(30);
  });
});

describe("bug bash 2", () => {
  it("#6: a correct retry must not re-grade a card already graded 'again' this round", () => {
    // Missed, then answered correctly seconds later when it comes back.
    const afterMiss = schedule(undefined, "again", NOW);
    expect(afterMiss.interval).toBe(0);
    expect(afterMiss.due).toBe(NOW + 10 * 60_000);
    // The retry grade is capped away entirely, so the card keeps interval 0
    // (a "good" here would otherwise schedule it 3 days out).
    expect(capRetryGrade("good", true)).toBeNull();
    expect(capRetryGrade("easy", true)).toBeNull();
    expect(capRetryGrade("again", true)).toBeNull();
    // Cards not graded "again" this round grade normally.
    expect(capRetryGrade("good", false)).toBe("good");
    expect(capRetryGrade("easy", false)).toBe("easy");
    expect(capRetryGrade("again", false)).toBe("again");
  });

  it("#19: a suspended card with no lapses is not a leech", () => {
    const d = deck("d1", [q("a"), q("b")], {
      suspended: ["a"],
      srs: {
        a: { ...newCard(NOW), reps: 3, interval: 1, ease: 2.5, lapses: 0, streak: 2 },
        b: { ...newCard(NOW), reps: 5, interval: 1, ease: 1.5, lapses: 4, streak: 0 },
      },
    });
    expect(collectLeeches([d]).map((i) => i.question.id)).toEqual(["b"]);
    const onlyPaused = deck("d2", [q("a")], {
      suspended: ["a"],
      srs: { a: { ...newCard(NOW), reps: 3, interval: 1, ease: 2.5, lapses: 0, streak: 2 } },
    });
    expect(collectLeeches([onlyPaused])).toHaveLength(0);
  });

  it("#20: the 7-day forecast excludes suspended cards", () => {
    const d = deck("d1", [q("a"), q("b")], {
      suspended: ["a"],
      srs: {
        a: { ...newCard(NOW), reps: 1, interval: 2, due: NOW + 2 * DAY_MS },
        b: { ...newCard(NOW), reps: 1, interval: 1, due: NOW + DAY_MS },
      },
    });
    const days = forecast([d], 7, NOW);
    expect(days.reduce((n, day) => n + day.count, 0)).toBe(1);
    expect(days[1].count).toBe(1); // only b, due tomorrow
    expect(days[2].count).toBe(0); // a is suspended
  });

  it("#21: health counts young cards in full, matching the dashboard widget", () => {
    const allYoung = deck("d1", [q("a"), q("b")], {
      srs: {
        a: { ...newCard(NOW), reps: 1, interval: 5, due: NOW + 5 * DAY_MS },
        b: { ...newCard(NOW), reps: 1, interval: 10, due: NOW + 10 * DAY_MS },
      },
    });
    expect(deckSrs(allYoung, NOW).health).toBe(100);
    const mixed = deck("d2", [q("a"), q("b"), q("c"), q("d")], {
      srs: {
        a: { ...newCard(NOW), reps: 1, interval: 5, due: NOW + 5 * DAY_MS },
        b: { ...newCard(NOW), reps: 1, interval: 30, due: NOW + 30 * DAY_MS },
      },
    });
    // (young 1 + mature 1) / total 4 = 50%
    expect(deckSrs(mixed, NOW).health).toBe(50);
  });
});

describe("isCardActive (#8)", () => {
  it("is true for a normal card and false for a paused one", () => {
    const d = deck("d1", [q("a"), q("b")], { suspended: ["b"] });
    expect(isCardActive(d, "a")).toBe(true);
    expect(isCardActive(d, "b")).toBe(false);
  });

  it("is true for every card when nothing is suspended", () => {
    const d = deck("d1", [q("a"), q("b")]);
    expect(isCardActive(d, "a")).toBe(true);
    expect(isCardActive(d, "b")).toBe(true);
  });

  it("is true when the suspended list is missing entirely", () => {
    const d = deck("d1", [q("a")]);
    delete (d as Partial<Deck>).suspended;
    expect(isCardActive(d, "a")).toBe(true);
  });
});

describe("buildDailyReviewQueue (#121)", () => {
  it("puts overdue reviews before brand-new cards", () => {
    const d = deck("d1", [q("new-1"), q("new-2"), q("old")], {
      srs: {
        old: { ...newCard(NOW), reps: 3, interval: 5, due: NOW - DAY_MS, ease: 2.5 },
      },
    });
    const built = buildDailyReviewQueue([d], NOW, 20);
    expect(built.queue.map((item) => item.question.id)).toEqual(["old", "new-1", "new-2"]);
    expect(built.overdueReviews).toBe(1);
    expect(built.newIncluded).toBe(2);
    expect(built.deferredNew).toBe(0);
  });

  it("caps new cards and reports the deferred remainder", () => {
    const questions = Array.from({ length: 25 }, (_, i) => q(`new-${i}`));
    const d = deck("d1", questions);
    const built = buildDailyReviewQueue([d], NOW, 20);
    expect(built.queue).toHaveLength(20);
    expect(built.newIncluded).toBe(20);
    expect(built.deferredNew).toBe(5);
    expect(built.overdueReviews).toBe(0);
  });

  it("never caps overdue reviews, even with a zero cap", () => {
    const d = deck("d1", [q("new-1"), q("old")], {
      srs: {
        old: { ...newCard(NOW), reps: 2, interval: 3, due: NOW - DAY_MS, ease: 2.5 },
      },
    });
    const built = buildDailyReviewQueue([d], NOW, 0);
    expect(built.queue.map((item) => item.question.id)).toEqual(["old"]);
    expect(built.deferredNew).toBe(1);
  });

  it("orders overdue reviews oldest-due first", () => {
    const d = deck("d1", [q("a"), q("b")], {
      srs: {
        a: { ...newCard(NOW), reps: 1, interval: 2, due: NOW - DAY_MS, ease: 2.5 },
        b: { ...newCard(NOW), reps: 1, interval: 2, due: NOW - 3 * DAY_MS, ease: 2.5 },
      },
    });
    const built = buildDailyReviewQueue([d], NOW, 20);
    expect(built.queue.map((item) => item.question.id)).toEqual(["b", "a"]);
  });
});

describe("forecast with a new-card cap (#121)", () => {
  it("carries capped-out new cards to tomorrow", () => {
    const questions = Array.from({ length: 25 }, (_, i) => q(`new-${i}`));
    const d = deck("d1", questions);
    const days = forecast([d], 7, NOW, 20);
    expect(days[0].count).toBe(20);
    expect(days[1].count).toBe(5);
    expect(days.slice(2).reduce((n, day) => n + day.count, 0)).toBe(0);
  });

  it("is unchanged without a cap", () => {
    const d = deck("d1", [q("a"), q("b")]);
    const days = forecast([d], 7, NOW);
    expect(days[0].count).toBe(2);
  });
});

describe("clampDailyNewCardCap (#121)", () => {
  it("clamps to 0–100 and falls back to the default", () => {
    expect(clampDailyNewCardCap(-5)).toBe(0);
    expect(clampDailyNewCardCap(500)).toBe(100);
    expect(clampDailyNewCardCap("nope")).toBe(20);
    expect(clampDailyNewCardCap(undefined)).toBe(20);
    expect(clampDailyNewCardCap(7.9)).toBe(7);
  });
});

describe("amendSrsGrade (#125)", () => {
  it("a corrected retry clears the lapse and adds no extra rep", () => {
    const before = { ...newCard(NOW), reps: 2, interval: 4, ease: 2.5, lapses: 0, streak: 2 };
    const afterMiss = schedule(before, "again", NOW);
    expect(afterMiss.lapses).toBe(1);
    expect(afterMiss.reps).toBe(3);
    const amended = amendSrsGrade(afterMiss, "again", "good", NOW);
    expect(amended.lapses).toBe(0);
    expect(amended.reps).toBe(3);
    // Restored to a learning card (interval 0), so "good" schedules the
    // standard 3-day step — shorter than the 4 days it had before the miss.
    expect(amended.interval).toBe(3);
  });

  it("a second miss after an amend still counts as a lapse", () => {
    const before = { ...newCard(NOW), reps: 1, interval: 1, ease: 2.5, lapses: 0 };
    const afterMiss = schedule(before, "again", NOW);
    const amended = amendSrsGrade(afterMiss, "again", "again", NOW);
    expect(amended.lapses).toBe(1);
    expect(amended.reps).toBe(2);
    expect(amended.interval).toBe(0);
  });

  it("reverses the ease delta of the previous grade", () => {
    const before = { ...newCard(NOW), reps: 2, interval: 4, ease: 2.5 };
    const afterEasy = schedule(before, "easy", NOW);
    expect(afterEasy.ease).toBe(2.62);
    const amended = amendSrsGrade(afterEasy, "easy", "good", NOW);
    expect(amended.ease).toBe(2.5);
  });
});

describe("leechDrill (#122)", () => {
  it("returns at most 5 of the weakest cards, weakest first", () => {
    const questions = Array.from({ length: 8 }, (_, i) => q(`q${i}`));
    const srs: Record<string, ReturnType<typeof newCard>> = {};
    questions.forEach((question, i) => {
      srs[question.id] = {
        ...newCard(NOW),
        reps: 2,
        interval: 1,
        due: NOW - DAY_MS,
        ease: 2.5 - i * 0.1,
        lapses: i,
      };
    });
    const d = deck("d1", questions, { srs });
    const drill = leechDrill([d], 5);
    expect(drill).toHaveLength(5);
    expect(drill[0]?.question.id).toBe("q7");
  });

  it("returns nothing when nothing is weak", () => {
    const d = deck("d1", [q("a")]);
    expect(leechDrill([d])).toHaveLength(0);
  });
});

describe("examReadiness (#128)", () => {
  it("spreads the workload over the days left", () => {
    const questions = Array.from({ length: 10 }, (_, i) => q(`q${i}`));
    const d = deck("d1", questions);
    const exam = NOW + 4 * DAY_MS;
    const plan = examReadiness([d], exam, NOW, 30);
    expect(plan.daysLeft).toBe(4);
    expect(plan.workload).toBe(10);
    expect(plan.cardsPerDay).toBe(2);
    expect(plan.onTrack).toBe(true);
    expect(plan.perDeck[0]?.cardsPerDay).toBe(2);
  });

  it("flags a deck that cannot clear by exam day at the planned pace", () => {
    const questions = Array.from({ length: 100 }, (_, i) => q(`q${i}`));
    const d = deck("d1", questions);
    const plan = examReadiness([d], NOW + DAY_MS, NOW, 10);
    expect(plan.onTrack).toBe(false);
    expect(plan.perDeck[0]?.onTrack).toBe(false);
  });

  it("ignores cards due after the exam and ranks dragging concepts", () => {
    const weak: Question = {
      id: "w1",
      type: "short-answer",
      question: "weak one",
      answer: "a",
      difficulty: "hard",
      concept: "Cells",
    };
    const d = deck("d1", [q("future"), weak], {
      srs: {
        future: {
          ...newCard(NOW),
          reps: 2,
          interval: 30,
          due: NOW + 30 * DAY_MS,
          ease: 2.5,
          streak: 3,
        },
        w1: { ...newCard(NOW), reps: 3, interval: 1, due: NOW - DAY_MS, ease: 1.8, lapses: 2 },
      },
    });
    const plan = examReadiness([d], NOW + 7 * DAY_MS, NOW, 30);
    expect(plan.workload).toBe(1);
    expect(plan.perDeck[0]?.draggingConcepts).toEqual([{ concept: "Cells", weakCards: 1 }]);
  });

  it("reports zero workload for an empty library", () => {
    const plan = examReadiness([], NOW + 7 * DAY_MS, NOW, 30);
    expect(plan.workload).toBe(0);
    expect(plan.onTrack).toBe(true);
  });
});
