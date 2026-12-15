/**
 * Shared-course lessons must render in the author's document theme, like
 * the authenticated lesson view does. This was a live bug: the lesson
 * <article> carried data-document-theme but no documentThemeStyle, so the
 * .document-reading chrome (header, panel, callouts) silently fell back
 * to app colours — masked only because the default "classic" theme looks
 * like the app. A terminal/neon course proved it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(): string {
  return readFileSync(
    fileURLToPath(new URL("./shared-resource-view.tsx", import.meta.url)),
    "utf8",
  );
}

describe("shared resource view: document-reading articles are themed", () => {
  it("every document-reading article sets documentThemeStyle", () => {
    const source = read();
    expect(source).toContain("documentThemeStyle");
    const articles = source.split("<article").slice(1);
    expect(articles.length).toBeGreaterThan(0);
    for (const chunk of articles) {
      const openTag = chunk.slice(0, chunk.indexOf(">"));
      if (!openTag.includes("document-reading")) continue;
      expect(openTag).toContain("documentThemeStyle(");
    }
  });

  it("the lesson article passes the course accent, like the auth lesson view", () => {
    const source = read();
    expect(source).toContain('documentThemeStyle(theme, "screen", courseAccent, { appDark })');
  });
});

describe("shared resource view: lesson and cheat-sheet branches", () => {
  it("renders a view-only lesson branch with blocks and checkpoints", () => {
    const source = read();
    expect(source).toContain('resourceType === "lesson"');
    expect(source).toContain("{isLesson && (");
    expect(source).toContain("Check your understanding");
    // Lessons have no standalone library home, so there is no lesson
    // copy helper and no save button for them.
    expect(source).not.toContain("createViewerLessonCopy");
    expect(source).toContain("no copy function, no save button");
  });

  it("renders cheat-sheet sections with bold/LaTeX points and an add-to-library button", () => {
    const source = read();
    expect(source).toContain('resourceType === "cheat_sheet"');
    expect(source).toContain("{isCheatSheet && (");
    expect(source).toContain("CheatSheetPointText");
    expect(source).toContain("createViewerCheatSheetCopy");
    expect(source).toContain("saveCheatSheet");
    expect(source).toContain("Add to my library");
  });

  it("labels both new types in the shared header", () => {
    const source = read();
    expect(source).toContain('lesson: "Shared lesson"');
    expect(source).toContain('cheat_sheet: "Shared cheat sheet"');
  });
});

describe("shared resource view: the recipient picks light/dark explicitly", () => {
  it("both headers render the shared theme toggle", () => {
    const source = read();
    // Deck/module header (PageHeader action) and course header.
    expect(source.match(/<SharedThemeToggle/g)?.length).toBe(2);
  });

  it("the toggle reads the applied theme and writes the shared override", () => {
    const toggle = readFileSync(
      fileURLToPath(new URL("./shared-theme-toggle.tsx", import.meta.url)),
      "utf8",
    );
    expect(toggle).toContain('document.documentElement.classList.contains("dark")');
    expect(toggle).toContain("setSharedThemeOverride");
    expect(toggle).toContain("applyThemeToRoot(state.settings)");
    expect(toggle).toContain("THEME_CHANGE_EVENT");
  });
});

describe("shared resource view: document palette follows the applied theme (PR #78)", () => {
  it("the view subscribes to the applied theme and passes it through appDark", () => {
    const source = read();
    expect(source).toContain('import { useAppliedDark } from "@/hooks/use-applied-dark";');
    expect(source).toContain("const appDark = useAppliedDark();");
    // Both document articles (course lessons + single lesson) pass it;
    // Prettier wraps one of the two calls across lines.
    expect(source.match(/documentThemeStyle\(theme, "screen", courseAccent,/g)?.length).toBe(2);
    expect(source.match(/appDark/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("the hook listens for the theme-change event the shared toggle dispatches", () => {
    const hook = readFileSync(
      fileURLToPath(new URL("../../hooks/use-applied-dark.ts", import.meta.url)),
      "utf8",
    );
    expect(hook).toContain("THEME_CHANGE_EVENT");
    expect(hook).toContain("useSyncExternalStore");
    expect(hook).toContain('classList.contains("dark")');
  });
});
