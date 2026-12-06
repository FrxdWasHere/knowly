import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { markModuleComplete } from "./module-actions";
import type { Module, ModuleProgress } from "./types";
import type { RecordSessionInput } from "@/store/knowly";

function moduleFixture(): Module {
  return {
    id: "module-1",
    title: "Photosynthesis",
    subject: "Biology",
    color: "var(--deck-1)",
    emoji: "🌱",
    tags: [],
    isSTEM: true,
    needsEquations: false,
    needsGraphs: false,
    objectives: ["Explain photosynthesis"],
    blocks: [],
    // Three questions and a 30-minute estimate: the old code turned
    // these into a fabricated 3/3 perfect session lasting 30 minutes.
    questions: [
      {
        id: "q1",
        type: "flashcard",
        question: "What is chlorophyll?",
        answer: "A green pigment",
        difficulty: "easy",
      },
      {
        id: "q2",
        type: "flashcard",
        question: "Where does photosynthesis happen?",
        answer: "In the chloroplast",
        difficulty: "easy",
      },
      {
        id: "q3",
        type: "flashcard",
        question: "What gas is released?",
        answer: "Oxygen",
        difficulty: "easy",
      },
    ],
    linkedDeckIds: ["deck-1"],
    estimatedMinutes: 30,
    difficulty: 1,
    createdAt: 1,
    updatedAt: 1,
  } as unknown as Module;
}

describe("markModuleComplete — report item #15", () => {
  it("marks the module completed", () => {
    const updateModuleProgress = vi.fn(
      (_id: string, updater: (p: ModuleProgress) => ModuleProgress) => {
        const before: ModuleProgress = {
          moduleId: "module-1",
          status: "not-started",
          openedAt: 1,
          questionStats: {},
        };
        expect(updater(before)).toMatchObject({ status: "completed" });
        expect(updater(before).completedAt).toBeTypeOf("number");
      },
    );
    const recordSession = vi.fn((_input: RecordSessionInput) => {});
    markModuleComplete(moduleFixture(), { updateModuleProgress, recordSession });
    expect(updateModuleProgress).toHaveBeenCalledTimes(1);
    expect(updateModuleProgress.mock.calls[0][0]).toBe("module-1");
  });

  it("awards +25 XP without fabricating an answered session", () => {
    const updateModuleProgress = vi.fn(
      (_id: string, updater: (p: ModuleProgress) => ModuleProgress) =>
        updater({
          moduleId: "module-1",
          status: "not-started",
          openedAt: 1,
          questionStats: {},
        }),
    );
    const recordSession = vi.fn((_input: RecordSessionInput) => {});
    markModuleComplete(moduleFixture(), { updateModuleProgress, recordSession });

    expect(recordSession).toHaveBeenCalledTimes(1);
    const input = recordSession.mock.calls[0][0];
    expect(input.xpEarned).toBe(25);
    // XP-only: the store grants the XP and records no history entry,
    // no totals, no accuracy and no streak day.
    expect(input.xpOnly).toBe(true);
    // Nothing answered — the old code claimed 3/3 correct in 30 minutes.
    expect(input.answered).toBe(0);
    expect(input.correct).toBe(0);
    expect(input.durationMs).toBe(0);
    expect(input.skipped).toBe(0);
  });
});
