/**
 * Phase 7 functionality/codebase bug sweep — regression tests.
 * Each case reproduced a real defect on base 1278dce before its fix:
 * merge dropping notes, split losing/duplicating cards, corrupt
 * persisted deck fields reaching renderers/graders, empty structured
 * questions auto-passing, a backup preview trusting its manifest,
 * and levelFromXp hanging on absurd imported XP.
 */
import { describe, expect, it } from "vitest";
import { gradeQuestionFraction, checkAnswer } from "./answers";
import { parseBackupBundle } from "./backup-v2";
import { levelFromXp } from "./gamification";
import { checkInteractive } from "./interactive";
import { mergeDecks } from "./merge-decks";
import { splitDeckGroups } from "./split-decks";
import { normalizeState } from "@/store/knowly";
import type { Deck, Question } from "./types";

const q = (id: string, over: Partial<Question> = {}): Question => ({
  id,
  type: "flashcard",
  question: `Question ${id}?`,
  answer: `Answer ${id}`,
  difficulty: "medium",
  ...over,
});

const deck = (id: string, over: Partial<Deck> = {}): Deck => ({
  id,
  title: id,
  subject: "Biology",
  color: "#000",
  tags: [],
  createdAt: 0,
  favorite: false,
  questions: [],
  masteredIds: [],
  bookmarks: [],
  notes: {},
  ...over,
});

describe("mergeDecks keeps per-question notes", () => {
  it("carries notes for surviving questions, first deck wins a shared id", () => {
    const a = deck("a", {
      questions: [q("q1"), q("q2")],
      notes: { q1: "note from a", gone: "stale" },
    });
    const b = deck("b", {
      questions: [q("q2"), q("q3")],
      notes: { q2: "note from b", q3: "note three" },
    });
    const merged = mergeDecks([a, b], { title: "M", subject: "Bio", color: "#111" });
    expect(merged.notes).toEqual({ q1: "note from a", q2: "note from b", q3: "note three" });
  });

  it("drops SRS cards whose scheduling fields are not finite numbers", () => {
    const a = deck("a", {
      questions: [q("q1")],
      srs: {
        q1: {
          ease: Number.NaN,
          interval: 1,
          due: Number.NaN,
          reps: 1,
          lapses: 0,
          lastReviewed: 0,
          streak: 1,
        },
      },
    });
    const merged = mergeDecks([a], { title: "M", subject: "Bio", color: "#111" });
    expect(merged.srs?.q1).toBeUndefined();
  });
});

describe("splitDeckGroups partitions every question exactly once", () => {
  it("keeps duplicate-id questions instead of dropping the second copy", () => {
    const d = deck("d", {
      questions: [q("q1", { tags: ["cells"] }), q("q1", { tags: ["cells"] }), q("q2")],
    });
    const groups = splitDeckGroups(d, "tags", 10, ["cells"]);
    expect(groups.flatMap((g) => g.questions)).toHaveLength(3);
  });

  it("floors a fractional size instead of duplicating cards across pieces", () => {
    const d = deck("d", { questions: [q("q1"), q("q2"), q("q3"), q("q4"), q("q5")] });
    const groups = splitDeckGroups(d, "size", 2.5, []);
    expect(groups.map((g) => g.questions.map((x) => x.id))).toEqual([
      ["q1", "q2"],
      ["q3", "q4"],
      ["q5"],
    ]);
  });

  it("treats a NaN size as the smallest sane chunk, never an empty piece", () => {
    const d = deck("d", { questions: [q("q1"), q("q2")] });
    const groups = splitDeckGroups(d, "size", Number.NaN, []);
    expect(groups.flatMap((g) => g.questions.map((x) => x.id))).toEqual(["q1", "q2"]);
    expect(groups.every((g) => g.questions.length > 0)).toBe(true);
  });
});

describe("normalizeState repairs corrupt deck fields", () => {
  it("sanitises SRS cards, notes, tags and duplicate id lists", () => {
    const state = normalizeState({
      decks: [
        {
          id: "d1",
          title: "Bio",
          subject: "Science",
          color: "#123456",
          tags: ["cells", 42, null],
          createdAt: Number.NaN,
          favorite: false,
          questions: [
            { id: "q1", type: "flashcard", question: "Q?", answer: "A", difficulty: "easy" },
          ],
          masteredIds: ["q1", "q1", "q1"],
          bookmarks: ["q1", "q1"],
          suspended: ["q1", "q1"],
          notes: { q1: { not: "a string" }, q2: "stale" },
          srs: {
            q1: {
              ease: "high",
              interval: -4,
              due: "tomorrow",
              reps: -2,
              lapses: Number.NaN,
              lastReviewed: null,
              streak: 1.5,
            },
          },
        },
      ],
    } as never);
    const d = state.decks[0];
    expect(d.tags).toEqual(["cells"]);
    expect(Number.isFinite(d.createdAt)).toBe(true);
    expect(d.masteredIds).toEqual(["q1"]);
    expect(d.bookmarks).toEqual(["q1"]);
    expect(d.suspended).toEqual(["q1"]);
    expect(d.notes).toEqual({});
    const card = d.srs?.q1;
    expect(card).toBeDefined();
    expect(Number.isFinite(card?.ease)).toBe(true);
    expect(card?.ease).toBeGreaterThanOrEqual(1.3);
    expect(card?.ease).toBeLessThanOrEqual(3);
    expect(card?.interval).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(card?.due)).toBe(true);
    expect(card?.reps).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(card?.lapses)).toBe(true);
  });

  it("drops negative points/tolerance so exact answers still grade correct", () => {
    const state = normalizeState({
      decks: [
        {
          id: "d1",
          title: "Maths",
          subject: "Maths",
          color: "#123456",
          tags: [],
          createdAt: 1,
          favorite: false,
          questions: [
            {
              id: "q1",
              type: "computation",
              question: "6*7?",
              answer: "42",
              difficulty: "easy",
              points: -5,
              numeric: { value: 42, tolerance: -1 },
              rubric: [{ criterion: "working", points: -2 }],
              checklist: [{ step: "draw", points: 0 }],
              parts: [{ label: "a", question: "?", answer: "1", points: -3 }],
            },
          ],
          masteredIds: [],
          bookmarks: [],
          notes: {},
        },
      ],
    } as never);
    const question = state.decks[0].questions[0];
    expect(question.points).toBeUndefined();
    expect(question.numeric?.tolerance).toBeUndefined();
    expect(question.rubric).toBeUndefined();
    expect(question.checklist).toBeUndefined();
    expect(question.parts?.[0].points).toBeUndefined();
    expect(checkAnswer(question, "42")).toBe(true);
  });

  it("clamps negative progress numbers instead of persisting them", () => {
    const state = normalizeState({
      progress: { xp: -500, totalAnswered: -3, streak: -1, bestAccuracy: 250 },
    } as never);
    expect(state.progress.xp).toBe(0);
    expect(state.progress.totalAnswered).toBe(0);
    expect(state.progress.streak).toBe(0);
    expect(state.progress.bestAccuracy).toBeLessThanOrEqual(100);
  });
});

describe("empty structured questions never auto-pass", () => {
  it("grid-selection with no correct cells fails closed", () => {
    const question = q("g", { type: "grid-selection", answer: "", grid: undefined });
    expect(checkInteractive(question, "[]")).toBe(false);
    expect(gradeQuestionFraction(question, "[]")).toBe(0);
  });

  it("practical-task with no checklist fails closed", () => {
    const question = q("p", { type: "practical-task", answer: "", checklist: undefined });
    expect(checkInteractive(question, "[]")).toBe(false);
    expect(gradeQuestionFraction(question, "[]")).toBe(0);
  });

  it("odd-one-out with an empty answer earns nothing for an empty choice", () => {
    const question = q("o", { type: "odd-one-out", answer: "" });
    expect(checkInteractive(question, " | because")).toBe(false);
    expect(gradeQuestionFraction(question, " | because")).toBe(0);
  });

  it("confidence-mc with an empty answer fails closed", () => {
    const question = q("c", { type: "confidence-mc", answer: "" });
    expect(checkInteractive(question, " | 3")).toBe(false);
  });
});

describe("parseBackupBundle preview reflects the actual bundle", () => {
  const bundleText = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      kind: "knowly-backup",
      version: 2,
      manifest: {
        version: 2,
        appVersion: "6.0.0",
        createdAt: "2026-12-23T00:00:00.000Z",
        owner: "Fred",
        counts: {
          decks: 0,
          cards: 0,
          courses: 0,
          modules: 0,
          sessions: 0,
          notebooks: 0,
          notebookPages: 0,
          restorePoints: 0,
          modulePrintPages: 0,
        },
        byteSize: 1,
      },
      state: {
        decks: [{ id: "d1", questions: [{}, {}] }],
        courses: [{}],
        modules: [],
        history: [{}],
      },
      notes: { notebooks: [{}], pages: [{}, {}] },
      localContent: { restorePoints: [{}], modulePrintPages: { m1: [] } },
      avatar: null,
      wallpaper: null,
      ...over,
    });

  it("recomputes counts and byte size instead of trusting the manifest", () => {
    const text = bundleText();
    const parsed = parseBackupBundle(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.counts.decks).toBe(1);
    expect(parsed.preview.counts.cards).toBe(2);
    expect(parsed.preview.counts.notebooks).toBe(1);
    expect(parsed.preview.byteSize).toBe(new TextEncoder().encode(text).length);
  });

  it("refuses an unsupported bundle version and non-string avatar", () => {
    expect(parseBackupBundle(bundleText({ version: 1 })).ok).toBe(false);
    expect(parseBackupBundle(bundleText({ version: 1.5 })).ok).toBe(false);
    expect(parseBackupBundle(bundleText({ avatar: { evil: true } })).ok).toBe(false);
  });

  it("does not throw when optional state collections are missing", () => {
    const text = bundleText({ state: { decks: [] }, manifest: {} });
    expect(() => parseBackupBundle(text)).not.toThrow();
    expect(parseBackupBundle(text).ok).toBe(true);
  });
});

describe("levelFromXp survives absurd imported XP", () => {
  it("clamps negative and non-finite XP to level 1", () => {
    expect(levelFromXp(-100)).toMatchObject({ level: 1, intoLevel: 0, pct: 0 });
    expect(levelFromXp(Number.NaN).level).toBe(1);
    expect(levelFromXp(Number.POSITIVE_INFINITY).level).toBe(1);
  });

  it("returns promptly for astronomically large finite XP", () => {
    const result = levelFromXp(1e30);
    expect(Number.isFinite(result.level)).toBe(true);
    expect(result.pct).toBeGreaterThanOrEqual(0);
    expect(result.pct).toBeLessThan(100);
  });
});
