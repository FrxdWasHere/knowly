/**
 * Shared-view leak audit: no authenticated route or tool may branch on a
 * `shared-` deck id prefix. A library copy from a share link
 * (`shared-<token>`) is just a deck in the library, so quiz, exam, cram
 * and review must behave identically for it and for any other deck.
 *
 * The components cannot be rendered here — this repo's vitest setup is
 * node-only, no jsdom — so, in the style of quiz-grading-fixes.test.ts,
 * the wiring is asserted by reading the real source files at test time.
 * `src/components/app-page.tsx` is deliberately NOT covered here: the
 * shared-view detection there is owned by a separate worker.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function readSource(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

const AUDITED_FILES = [
  "../components/quiz/quiz-engine.tsx",
  "../lib/review-navigation.ts",
  "../routes/_authenticated/cram.tsx",
  "../routes/_authenticated/review.tsx",
] as const;

describe("shared-id leak audit — no shared- prefix checks in authenticated tools", () => {
  it.each(AUDITED_FILES)("has no startsWith(\"shared-\") check in %s", (file) => {
    const source = readSource(file);
    expect(source).not.toContain('startsWith("shared-")');
    expect(source).not.toContain("startsWith('shared-')");
  });

  it("quiz-engine routes quit and save-and-exit through the prefix-free helpers", () => {
    const source = readSource("../components/quiz/quiz-engine.tsx");
    expect(source).toContain("deckToolReturnDestination(lockedDeckId)");
    expect(source).toContain("quizSaveExitDestination(lockedDeckId)");
  });

  it("cram routes home through the prefix-free helper", () => {
    const source = readSource("../routes/_authenticated/cram.tsx");
    expect(source).toContain("deckToolReturnDestination(deckId)");
  });

  it("review renders its empty state for any deck filter, not just shared- ones", () => {
    const source = readSource("../routes/_authenticated/review.tsx");
    expect(source).toContain("reviewEmptyStateMessage(deckFilter, weakMode)");
    expect(source).toContain("{deckFilter ? (");
  });
});
