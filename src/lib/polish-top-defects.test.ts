/**
 * Regression guards for the Ultimate Mission top-defects wave
 * (23 Dec 2026 visual QA). Each assertion pins a root cause that a
 * screenshot proved and a computed-style probe confirmed:
 *
 * 1. Astryx's reset colours headings/paragraphs from
 *    --color-text-primary, so paper scopes must pin that token or a
 *    dark app renders cream text on white paper.
 * 2. Print studio grids need a minmax(0,1fr) single column, or their
 *    min-content inflates the mobile layout viewport (~560px at 390px),
 *    and the studio tab bar must not be a wrapping rounded-full oval.
 * 3. Chat is full-bleed: the shell column needs a definite height or
 *    the thread list stretches the page and the empty state centres
 *    below the fold; chat also carries the page's h1.
 * 4. Mobile bottom-nav pills use short labels that cannot overlap.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getMobilePrimaryNavItems } from "./navigation";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

describe("papers stay light: Astryx text tokens pinned in paper scopes", () => {
  const css = read("../styles.css");

  it("paper-skin pins --color-text-primary to the document ink", () => {
    const block = css.match(/^\.paper-skin \{[^}]*\}/m)![0];
    expect(block).toContain("--color-text-primary: var(--document-ink, #1f2937)");
    expect(block).toContain("--color-text-secondary:");
  });

  it("light-sheet pins --color-text-primary to paper ink", () => {
    const block = css.match(/^\.light-sheet \{[^}]*\}/m)![0];
    expect(block).toContain("--color-text-primary: #1f2937");
  });

  it("document reading follows the document ink", () => {
    expect(css).toContain("--color-text-primary: var(--document-ink);");
  });
});

describe("mobile print: no oval tabs, no viewport inflation", () => {
  it("studio tab bar is a grid on phones, widening from sm up", () => {
    // The tab strip moved into the shared PrintStudioNavigation
    // (Astra redesign, 1f31f7c): a bordered grid, never the wrapping
    // rounded-full oval. It is no longer sticky under the shell header.
    const layout = read("../components/print/print-studio-layout.tsx");
    expect(layout).toContain(
      "grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1.5 sm:grid-cols-3 xl:grid-cols-6",
    );
    expect(layout).not.toContain("rounded-full");
    const print = read("../routes/_authenticated/print.tsx");
    expect(print).toContain("<PrintStudioNavigation>");
    expect(print).not.toContain(
      "flex flex-wrap gap-1.5 rounded-full border border-border bg-surface-2",
    );
  });

  it("every print studio grid caps its single column at minmax(0,1fr)", () => {
    // The workspace grid now lives once in PrintStudioWorkspace;
    // grid-cols-1 is repeat(1, minmax(0, 1fr)), so the single column
    // still cannot be inflated by min-content on phones.
    const layout = read("../components/print/print-studio-layout.tsx");
    expect(layout).toContain(
      "grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]",
    );
    for (const rel of [
      "../routes/_authenticated/print.tsx",
      "../components/print/cheat-sheet-studio.tsx",
      "../components/print/course-print-studio.tsx",
      "../components/print/deck-flashcards-studio.tsx",
      "../components/print/module-print-studio.tsx",
      "../components/print/proper-exam-studio.tsx",
    ]) {
      const source = read(rel);
      expect(source, rel).toContain("<PrintStudioWorkspace>");
      expect(source, rel).not.toContain("grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]");
    }
  });
});

describe("chat: definite height and an h1", () => {
  it("shell gives the full-bleed column h-dvh", () => {
    const shell = read("../components/app-shell.tsx");
    expect(shell).toContain('fullBleed && "h-dvh min-h-0"');
  });

  it("chat route renders an h1 and a real empty state", () => {
    const chat = read("../routes/_authenticated/chat.tsx");
    expect(chat).toContain(">Chat</h1>");
    // Empty state copy after the Astra redesign: a real centred panel
    // when nothing is selected, not a void.
    expect(chat).toContain("Your conversations");
    expect(chat).toContain("Open one, or message a friend to start a new one.");
  });
});

describe("mobile bottom nav: short labels cannot overlap", () => {
  it("primary pills carry compact labels", () => {
    const labels = getMobilePrimaryNavItems().map((item) => item.shortLabel ?? item.label);
    expect(labels).toEqual(["Dashboard", "Review", "Decks", "Chat"]);
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(9);
  });
});

describe("deck header: one primary, overflow menu for the rest", () => {
  it("arena is secondary and secondary actions live in DeckActionsMenu", () => {
    const deck = read("../routes/_authenticated/decks.$deckId.tsx");
    expect(deck).toContain("DeckActionsMenu");
    expect(deck).toContain(
      '<Button variant="secondary" asChild>\n              <Link to="/arena/$deckId"',
    );
    expect(deck).not.toContain(
      '<Button className="press" asChild>\n              <Link to="/arena/$deckId"',
    );
  });
});
