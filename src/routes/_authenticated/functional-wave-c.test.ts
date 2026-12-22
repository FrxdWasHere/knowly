/**
 * Wave C functional pass (22 Dec 2026): double-fire guards and
 * route-param stale-state remounts.
 *
 * The bugs: session routes kept their component state when only the
 * route param/search changed (TanStack Router does not remount on a
 * param change), so e.g. /exams/A -> /exams/B showed exam B with exam
 * A's answers and submitted attempt, and /review?deck=A -> ?deck=B
 * kept the old index/answers/done flag over a rebuilt queue. And the
 * review grade handler had no synchronous guard: two calls in the
 * same tick (double-click before re-render, click + key, key repeat)
 * graded the same card twice, advanced the index twice (skipping a
 * card) and could record the session twice on the last card. Arena
 * resolve, exam submit and course-quiz finish shared the same
 * state-only guard shape.
 *
 * These read the route sources — the same pattern as
 * confirm-dialog.test.ts — because the handlers live inside route
 * components that need the full store/router to mount.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const review = read("src/routes/_authenticated/review.tsx");
const arena = read("src/components/arena/deck-arena.tsx");
const exam = read("src/routes/_authenticated/exams.$examId.tsx");
const courseQuiz = read("src/routes/_authenticated/courses.$courseId.quiz.tsx");
const study = read("src/routes/_authenticated/study.$deckId.tsx");

describe("review double-fire", () => {
  it("grade() has a synchronous per-card guard, not just state", () => {
    expect(review).toContain("gradedCardRef");
    expect(review).toContain("if (!item || gradedCardRef.current === item.question.id) return;");
    expect(review).toContain("gradedCardRef.current = item.question.id;");
  });

  it("keyboard grading ignores key repeat", () => {
    expect(review).toContain("e.repeat");
  });

  it("leech drill resets the parallel grades array with the answers", () => {
    const drill = review.slice(
      review.indexOf("startLeechDrill"),
      review.indexOf("const grade = useCallback"),
    );
    expect(drill).toContain("setAnswers([]);");
    expect(drill).toContain("setAnswerGrades([]);");
  });
});

describe("sibling double-fire guards", () => {
  it("arena resolve() guards synchronously per question", () => {
    expect(arena).toContain("resolvedQuestionRef");
    expect(arena).toContain(
      "if (!question || revealed || resolvedQuestionRef.current === question.id) return;",
    );
  });

  it("exam submit() cannot record two attempts from one sitting", () => {
    expect(exam).toContain("submitGuardRef");
    expect(exam).toContain("if (!exam || submitted || submitGuardRef.current) return;");
  });

  it("course quiz finishAssessment() records once per attempt", () => {
    expect(courseQuiz).toContain("finishGuardRef");
    expect(courseQuiz).toContain("if (finishGuardRef.current) return;");
  });

  it("course quiz timer is anchored to the attempt start, not course identity", () => {
    // Answering records stats, which replaces the course object; a
    // deadline derived from effect-run time restarted the clock on
    // every answer.
    expect(courseQuiz).toContain("const deadline = startedAt + timeLimitSeconds * 1000;");
    expect(courseQuiz).not.toContain("const deadline = Date.now() + timeLimitSeconds * 1000;");
  });
});

describe("route-param changes remount session state", () => {
  it("review keys the session by deck filter and mode", () => {
    expect(review).toContain('key={`${deck ?? "all"}:${mode ?? "due"}`}');
  });

  it("study keys the session by deck, part, stage and activity", () => {
    expect(study).toContain('key={`${deckId}:${part ?? ""}:${stageId ?? ""}:${activityId ?? ""}`}');
  });

  it("exam keys the sitting by exam id", () => {
    expect(exam).toContain("<ExamSitting key={examId} />");
  });

  it("course quiz keys the attempt by course and assessment", () => {
    expect(courseQuiz).toContain('key={`${courseId}:${assessment ?? "practice"}`}');
  });

  it("arena keys the round by deck id", () => {
    const route = read("src/routes/_authenticated/arena.$deckId.tsx");
    expect(route).toContain("<DeckArena key={deckId} deckId={deckId} />");
  });

  it("editor/detail routes key by their param", () => {
    expect(read("src/routes/_authenticated/cheat-sheets.$cheatSheetId.tsx")).toContain(
      "key={cheatSheetId}",
    );
    expect(read("src/routes/_authenticated/courses.$courseId.edit.tsx")).toContain(
      "key={courseId}",
    );
    expect(read("src/routes/_authenticated/courses.$courseId.index.tsx")).toContain(
      "key={courseId}",
    );
    expect(read("src/routes/_authenticated/courses.$courseId.lessons.$lessonId.tsx")).toContain(
      "key={`${courseId}:${lessonId}`}",
    );
    expect(read("src/routes/_authenticated/decks.$deckId.tsx")).toContain("key={deckId}");
    expect(read("src/routes/_authenticated/modules.$moduleId.index.tsx")).toContain(
      "key={moduleId}",
    );
    expect(read("src/routes/_authenticated/notes.$notebookId.tsx")).toContain("key={notebookId}");
    expect(read("src/routes/_authenticated/duels.$duelId.tsx")).toContain("key={duelId}");
    expect(read("src/routes/_authenticated/duels.$duelId.play.tsx")).toContain("key={duelId}");
    expect(read("src/routes/_authenticated/live.$code.tsx")).toContain("key={code}");
  });

  it("course editor draft is not clobbered by store updates to the same course", () => {
    const edit = read("src/routes/_authenticated/courses.$courseId.edit.tsx");
    expect(edit).not.toContain("}, [courseId, course]);");
  });
});

describe("hydration stale state (found by click-through)", () => {
  it("cheat-sheet editor re-seeds its draft when the store hydrates", () => {
    // The editor mounts before hydration (AppPage is inside it), so the
    // draft seeds null; an effect keyed only on the id never re-seeded
    // and a direct load/refresh said "Cheat sheet not found" forever.
    const src = read("src/routes/_authenticated/cheat-sheets.$cheatSheetId.tsx");
    expect(src).toContain("current && current.id === cheatSheetId ? current : (stored ?? null)");
  });

  it("cheat-sheet forge picks a source once modules hydrate", () => {
    const src = read("src/routes/_authenticated/cheat-sheets.forge.tsx");
    expect(src).toContain("if (!sourceId && state.modules[0]) setSourceId(state.modules[0].id);");
  });
});
