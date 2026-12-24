import { describe, expect, it } from "vitest";
import { buildSampleProfile } from "./sample-profile";
import { examQuestions, normalizeExam, validateExamJson } from "./exams";
import type { CourseBlock, Question } from "./types";

describe("buildSampleProfile", () => {
  const profile = buildSampleProfile(new Date("2026-11-16T00:00:00").getTime());

  it("includes the main learning surfaces with usable progress", () => {
    expect(profile.decks.length).toBeGreaterThanOrEqual(5);
    expect(profile.courses.length).toBeGreaterThanOrEqual(3);
    expect(profile.modules.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(profile.moduleProgress)).toHaveLength(profile.modules.length);
    expect(profile.savedQuizSessions).toHaveLength(6);
    expect(profile.history.length).toBeGreaterThanOrEqual(20);
    expect(profile.results.length).toBeGreaterThanOrEqual(5);
    expect(profile.journal.length).toBeGreaterThanOrEqual(5);
    expect(profile.timetable.length).toBeGreaterThanOrEqual(7);
    expect(profile.papers.length).toBeGreaterThanOrEqual(2);
  });

  it("seeds 25 complete, usable subject practice exams", () => {
    expect(profile.exams).toHaveLength(25);
    expect(new Set(profile.exams.map((exam) => exam.id)).size).toBe(25);
    for (const exam of profile.exams) {
      const questions = examQuestions(exam);
      expect(questions).toHaveLength(60);
      expect(new Set(questions.map((q) => q.id)).size).toBe(60);
      expect(
        new Set(questions.map((q) => q.question.trim().toLowerCase().replace(/\s+/g, " "))).size,
      ).toBe(60);
      expect(profile.decks.some((deck) => deck.id === exam.source?.id)).toBe(true);
      expect(examQuestions(normalizeExam(exam)!)).toHaveLength(60);
      const validation = validateExamJson(JSON.stringify(exam));
      expect(validation.errors, exam.title).toEqual([]);
      expect(validation.ok).toBe(true);
    }
    expect(profile.examAttempts).toHaveLength(5);
    for (const attempt of profile.examAttempts) {
      const exam = profile.exams.find((paper) => paper.id === attempt.examId)!;
      expect(attempt.items).toHaveLength(60);
      expect(attempt.items.map((item) => item.questionId)).toEqual(
        examQuestions(exam).map((q) => q.id),
      );
      expect(attempt.score).toBeLessThanOrEqual(attempt.total);
      expect(attempt.submittedAt).toBeGreaterThan(attempt.startedAt);
      expect(attempt.startedAt).toBeGreaterThan(exam.createdAt);
    }
  });

  it("has long-form course and standalone lesson content", () => {
    const courseText = profile.courses.flatMap((course) =>
      course.modules.flatMap((module) => module.lessons.flatMap((lesson) => lesson.blocks)),
    );
    const moduleText = profile.modules.flatMap((module) => module.blocks);
    const allBlocks: CourseBlock[] = [...courseText, ...moduleText];
    const textLength = allBlocks.reduce((sum, block) => sum + (block.markdown?.length ?? 0), 0);

    expect(textLength).toBeGreaterThan(6000);
    expect(
      profile.courses.every((course) =>
        course.sources.some((source) => source.content.length > 100),
      ),
    ).toBe(true);
  });

  it("covers every question type and keeps module activities linked", () => {
    const questionTypes = new Set<Question["type"]>(
      [
        ...profile.decks.flatMap((deck) => deck.questions),
        ...profile.courses.flatMap((course) =>
          course.modules.flatMap((module) => module.lessons.flatMap((lesson) => lesson.questions)),
        ),
        ...profile.modules.flatMap((module) => module.questions),
      ].map((question) => question.type),
    );

    expect(questionTypes).toEqual(
      new Set([
        "flashcard",
        "multiple-choice",
        "multiple-select",
        "true-false",
        "fill-blank",
        "short-answer",
        "ordering",
        "matching",
        "word-bank",
      ]),
    );

    const deckIds = new Set(profile.decks.map((deck) => deck.id));
    for (const module of profile.modules) {
      expect(module.linkedDeckIds.every((id) => deckIds.has(id))).toBe(true);
      for (const block of module.blocks) {
        if (block.type === "checkpoint") {
          expect(module.questions.some((question) => question.id === block.questionId)).toBe(true);
        }
        if (block.type === "activity") {
          expect(deckIds.has(block.markdown ?? "")).toBe(true);
        }
      }
    }
  });

  it("demonstrates answer rationales for choices and common single-answer mistakes", () => {
    const questions = profile.decks.flatMap((deck) => deck.questions);
    const multipleChoice = questions.find((question) => question.type === "multiple-choice");
    const singleAnswer = questions.find((question) => question.type === "short-answer");

    expect(multipleChoice?.tutor?.whyCorrect).toBeTruthy();
    expect(multipleChoice?.options).toBeDefined();
    expect(multipleChoice?.tutor?.whyWrong?.map(({ option }) => option)).toEqual(
      multipleChoice?.options?.filter((option) => option !== multipleChoice?.answer),
    );
    expect(singleAnswer?.incorrectExplanation).toBeTruthy();
  });

  it("provides a resumable quiz checkpoint with a valid next question", () => {
    const saved = profile.savedQuizSessions[0];
    expect(saved.currentIndex).toBe(saved.answers.length);
    expect(saved.pool[saved.currentIndex]?.id).toBe("q-bio-03");
    expect(
      saved.answers.every((answer) =>
        saved.pool.some((question) => question.id === answer.questionId),
      ),
    ).toBe(true);
  });
});
