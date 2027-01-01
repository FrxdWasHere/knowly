/**
 * CodeRabbit PR #127, cluster D: report / stats / study route fixes.
 *
 * These read the route sources — the same pattern as
 * functional-wave-c.test.ts — because the handlers live inside route
 * components that need the full store/router to mount. The one piece of
 * arithmetic that is importable (accuracyPercent) is asserted directly.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accuracyPercent } from "@/lib/progress-report";

const read = (path: string) => readFileSync(path, "utf8");
const report = read("src/routes/_authenticated/report.tsx");
const stats = read("src/routes/_authenticated/stats.tsx");
const study = read("src/routes/_authenticated/study.$deckId.tsx");

describe("report presets read the clock once (idx 34)", () => {
  it("both endpoints derive from a single click-time date", () => {
    expect(report).toContain("function presetRange(daysAgo: number)");
    expect(report).toContain("const preset = presetRange(6);");
    expect(report).toContain("const preset = presetRange(29);");
    // The stale render-time `today` / split-clock helpers are gone.
    expect(report).not.toContain("daysAgoIso");
    expect(report).not.toContain("isoDate(today)");
  });
});

describe("report chart spacing fits long ranges (idx 35)", () => {
  it("gap shrinks as the zero-filled daily series grows", () => {
    expect(report).toContain("summary.daily.length <= 31");
    expect(report).toContain('"gap-1"');
    expect(report).toContain('"gap-px"');
    expect(report).toContain('"gap-0"');
    expect(report).not.toContain('className="mt-3 flex h-28 items-end gap-1"');
  });
});

describe("stats history keeps the quiz-score denominator (idx 36)", () => {
  it("1 correct + 9 skips scores 10%, and no questions stays null", () => {
    expect(accuracyPercent(1, 1 + 9)).toBe(10);
    expect(accuracyPercent(0, 0 + 0)).toBeNull();
  });

  it("history rows divide by answered + skipped, not answered alone", () => {
    expect(stats).toContain("safeCount(h.answered) + safeCount(h.skipped)");
    expect(stats).not.toContain("accuracyPercent(h.correct, h.answered)");
  });
});

describe("study reveal history is separate from visibility (idx 38)", () => {
  it("reveal/explain record history; only question reset clears it", () => {
    expect(study).toContain("const [everRevealed, setEverRevealed] = useState(false);");
    // Set in both reveal() and explain(), cleared in resetQuestionUi.
    expect(study.match(/setEverRevealed\(true\)/g)).toHaveLength(2);
    expect(study.match(/setEverRevealed\(false\)/g)).toHaveLength(1);
    expect(study).toContain(
      'const revealedBeforeSubmit = (revealed || everRevealed) && question.type !== "flashcard";',
    );
  });
});

describe("interactive answers can submit before reveal (idx 39)", () => {
  it("pre-reveal Submit is gated on completeness, Reveal stays available", () => {
    expect(study).toContain(
      "disabled={!isInteractiveComplete(displayQuestion ?? question, input)}",
    );
    const interactiveBlock = study.slice(
      study.indexOf("isInteractive(question.type) && !feedback"),
    );
    const submitAt = interactiveBlock.indexOf("<Check /> Submit");
    const revealAt = interactiveBlock.indexOf("<Eye /> Reveal answer");
    expect(submitAt).toBeGreaterThan(-1);
    expect(revealAt).toBeGreaterThan(submitAt);
  });
});

describe("revealed self-grading shortcuts work (idx 40)", () => {
  it("1/2 dispatch to missed/knew-it for flashcard, MC and true-false when revealed", () => {
    const keyBlock = study.slice(study.indexOf("Revealed self-grading is dispatched first"));
    expect(keyBlock).toContain('question.type === "flashcard" ||');
    expect(keyBlock).toContain('question.type === "multiple-choice" ||');
    expect(keyBlock).toContain('question.type === "true-false")');
    // Self-grading is checked before the unrevealed option shortcuts.
    expect(keyBlock.indexOf('commit(digit === 0 ? "incorrect" : "correct")')).toBeLessThan(
      keyBlock.indexOf('question.type === "multiple-choice" && optionsVisible && !revealed'),
    );
  });
});
