/**
 * Print items 2 + 4 (Dec 2026): margins that stick, custom paper sizes.
 *
 * Item 2 — margins were dropped or overridden in every mode that had no
 * margin control at all: course and module papers hardcoded a 0.5in margin
 * (PRINT_MARGIN_PX), and the exam paper hardcoded A4 with a 0.5in padding
 * in styles.css. Flashcards and cheat sheets had a uniform margin only.
 * Every mode now stores per-side margins and prints exactly those.
 *
 * Item 4 — a custom paper size (width × height, mm or in) plus per-side
 * margins, on the shared option plumbing, available in every print mode.
 * The paper components and the @page rules honour it; the Word export
 * keeps A4 for a custom size (it calls getPaperDims without one).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { CoursePaper, SheetShell } from "./course-paper";
import { ModulePaper } from "./module-paper";
import { ExamPaper } from "./exam-paper";
import {
  DeckFlashcardsPaper,
  defaultDeckFlashcardsOptions,
} from "./deck-flashcards";
import {
  CheatSheetSheet,
  loadStoredCheatSheetPrint,
  CHEAT_SHEET_PRINT_STORAGE_KEY,
} from "@/components/cheat-sheet/cheat-sheet-sheet";
import {
  CUSTOM_PAPER_DEFAULT,
  cssPadding,
  defaultCoursePrintOptions,
  getPaperDims,
  loadExamPrintPrefs,
  marginsAreUniform,
  normalizeCustomPaperSize,
  normalizePrintMargins,
  printMarginsToPx,
  PRINT_MARGIN_HALF_INCH_MM,
  resolvePrintMargins,
  saveExamPrintPrefs,
  STORAGE_KEY_EXAM_PRINT,
} from "@/lib/print-options";
import { defaultModulePrintOptions } from "./module-paper";
import { defaultExamOptions } from "@/lib/exam-print";
import { createCheatSheet } from "@/lib/cheat-sheets";
import type { Course, CourseModule, Module, Question } from "@/lib/types";

const A4 = { width: 794, height: 1123 };

function q(overrides: Partial<Question> & { id: string }): Question {
  return {
    type: "short-answer",
    question: "Question?",
    answer: "Answer",
    difficulty: "easy",
    ...overrides,
  } satisfies Question;
}

const plainQuestion = q({
  id: "q-plain",
  type: "short-answer",
  question: "What is the capital of France?",
  answer: "Paris",
});

function testModule(overrides: Partial<Module> = {}): Module {
  return {
    id: "module",
    title: "Module",
    subject: "Math",
    color: "#123456",
    emoji: "📘",
    tags: [],
    isSTEM: false,
    needsEquations: false,
    needsGraphs: false,
    objectives: [],
    blocks: [{ id: "block-markdown", type: "markdown", markdown: "Some prose." }],
    questions: [plainQuestion],
    linkedDeckIds: [],
    estimatedMinutes: 10,
    difficulty: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Module;
}

function testCourse(overrides: Partial<Course> = {}): Course {
  const courseModule: CourseModule = {
    id: "course-module",
    title: "Course Module",
    objectives: [],
    lessons: [
      {
        id: "lesson",
        title: "Lesson",
        objectives: [],
        blocks: [{ id: "block", type: "markdown", markdown: "Some prose." }],
        questions: [plainQuestion],
        linkedDeckIds: [],
      },
    ],
    linkedDeckIds: [],
  };
  return {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [courseModule],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  } satisfies Course;
}

describe("normalizeCustomPaperSize", () => {
  it("passes a valid mm size through", () => {
    expect(normalizeCustomPaperSize({ width: 200, height: 250, unit: "mm" })).toEqual({
      width: 200,
      height: 250,
      unit: "mm",
    });
  });

  it("passes a valid inches size through, rounded to 2dp", () => {
    expect(normalizeCustomPaperSize({ width: 8.274, height: 11.693, unit: "in" })).toEqual({
      width: 8.27,
      height: 11.69,
      unit: "in",
    });
  });

  it("falls back to A4 for garbage, and clamps out-of-range sides", () => {
    expect(normalizeCustomPaperSize(undefined)).toEqual(CUSTOM_PAPER_DEFAULT);
    expect(normalizeCustomPaperSize("a4")).toEqual(CUSTOM_PAPER_DEFAULT);
    expect(normalizeCustomPaperSize({ width: 10, height: 5000, unit: "mm" })).toEqual({
      width: 50,
      height: 1200,
      unit: "mm",
    });
    expect(normalizeCustomPaperSize({ width: 1, height: 99, unit: "in" })).toEqual({
      width: 2,
      height: 47,
      unit: "in",
    });
    // A missing unit is millimetres, not an error.
    expect(normalizeCustomPaperSize({ width: 200, height: 250 })).toEqual({
      width: 200,
      height: 250,
      unit: "mm",
    });
  });
});

describe("per-side margins", () => {
  it("normalizePrintMargins: a number is uniform, a partial object fills from the fallback", () => {
    expect(normalizePrintMargins(6, 12.7)).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
    expect(normalizePrintMargins({ top: 10 }, 12.7)).toEqual({
      top: 10,
      right: 12.7,
      bottom: 12.7,
      left: 12.7,
    });
    expect(normalizePrintMargins("wide", 6)).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
  });

  it("normalizePrintMargins clamps each side to 0–50mm", () => {
    expect(normalizePrintMargins({ top: -4, right: 99, bottom: 10, left: 10 }, 6)).toEqual({
      top: 0,
      right: 50,
      bottom: 10,
      left: 10,
    });
  });

  it("resolvePrintMargins: per-side wins, then the uniform margin, then the default", () => {
    const perSide = { top: 10, right: 6, bottom: 10, left: 19 };
    expect(resolvePrintMargins(perSide, 19, 6)).toEqual(perSide);
    expect(resolvePrintMargins(undefined, 19, 6)).toEqual({
      top: 19,
      right: 19,
      bottom: 19,
      left: 19,
    });
    expect(resolvePrintMargins(undefined, undefined, 6)).toEqual({
      top: 6,
      right: 6,
      bottom: 6,
      left: 6,
    });
  });

  it("marginsAreUniform reports the value only when all four sides agree", () => {
    expect(marginsAreUniform({ top: 6, right: 6, bottom: 6, left: 6 })).toBe(6);
    expect(marginsAreUniform({ top: 10, right: 6, bottom: 6, left: 6 })).toBeNull();
  });

  it("printMarginsToPx converts each side — 6mm is 23px, 12.7mm is 48px", () => {
    expect(printMarginsToPx({ top: 6, right: 6, bottom: 6, left: 6 })).toEqual({
      top: 23,
      right: 23,
      bottom: 23,
      left: 23,
    });
    expect(
      printMarginsToPx({
        top: PRINT_MARGIN_HALF_INCH_MM,
        right: PRINT_MARGIN_HALF_INCH_MM,
        bottom: PRINT_MARGIN_HALF_INCH_MM,
        left: PRINT_MARGIN_HALF_INCH_MM,
      }),
    ).toEqual({ top: 48, right: 48, bottom: 48, left: 48 });
  });

  it("cssPadding stays three-valued while the sides match, four-valued once they differ", () => {
    expect(cssPadding(38, 23, 38, 23)).toBe("38px 23px 38px");
    expect(cssPadding(38, 23, 70, 72)).toBe("38px 23px 70px 72px");
  });
});

describe("getPaperDims with a custom size", () => {
  it("a custom mm size resolves to its exact px dims", () => {
    // 200 × 250 mm at 96dpi: 756 × 945 px.
    expect(getPaperDims("custom", "portrait", { width: 200, height: 250, unit: "mm" })).toEqual({
      width: 756,
      height: 945,
    });
  });

  it("a custom inches size resolves too, and landscape swaps the sides", () => {
    expect(getPaperDims("custom", "portrait", { width: 8.5, height: 11, unit: "in" })).toEqual({
      width: 816,
      height: 1056,
    });
    expect(getPaperDims("custom", "landscape", { width: 200, height: 250, unit: "mm" })).toEqual({
      width: 945,
      height: 756,
    });
  });

  it("a custom size with no usable value is A4 — the Word export's path", () => {
    expect(getPaperDims("custom", "portrait")).toEqual(A4);
    expect(getPaperDims("custom", "portrait", { width: NaN, height: 0, unit: "mm" } as never)).toEqual(
      A4,
    );
  });

  it("named sizes are unchanged", () => {
    expect(getPaperDims("a4", "portrait")).toEqual(A4);
    expect(getPaperDims("a4", "landscape")).toEqual({ width: 1123, height: 794 });
  });
});

describe("defaults keep the old margins", () => {
  it("course / module / exam default to the old 0.5in on every side", () => {
    const halfInch = {
      top: PRINT_MARGIN_HALF_INCH_MM,
      right: PRINT_MARGIN_HALF_INCH_MM,
      bottom: PRINT_MARGIN_HALF_INCH_MM,
      left: PRINT_MARGIN_HALF_INCH_MM,
    };
    expect(defaultCoursePrintOptions.margins).toEqual(halfInch);
    expect(defaultModulePrintOptions.margins).toEqual(halfInch);
    expect(defaultExamOptions().margins).toEqual(halfInch);
    expect(defaultExamOptions().paper).toBe("a4");
    expect(defaultExamOptions().orientation).toBe("portrait");
  });

  it("flashcards default to the old Small 6mm on every side", () => {
    expect(defaultDeckFlashcardsOptions.marginMm).toBe(6);
    // No explicit `margins` in the defaults: the resolver falls through
    // to `marginMm`, so an old save's uniform margin still wins on load.
    expect(defaultDeckFlashcardsOptions.margins).toBeUndefined();
    expect(
      resolvePrintMargins(
        defaultDeckFlashcardsOptions.margins,
        defaultDeckFlashcardsOptions.marginMm,
        6,
      ),
    ).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
  });
});

describe("course paper honours margins and custom sizes", () => {
  it("the default options still print the old 48px margin", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper course={testCourse()} progress={undefined} decks={[]} options={defaultCoursePrintOptions} />,
    );
    expect(markup).toContain("padding:48px 48px 48px");
    expect(markup).toContain("@page { size: 794px 1123px; margin: 0; }");
  });

  it("custom per-side margins reach the sheet, and a custom size reaches @page", () => {
    const markup = renderToStaticMarkup(
      <CoursePaper
        course={testCourse()}
        progress={undefined}
        decks={[]}
        options={{
          ...defaultCoursePrintOptions,
          paper: "custom",
          customPaper: { width: 200, height: 250, unit: "mm" },
          margins: { top: 10, right: 6, bottom: 10, left: 19 },
        }}
      />,
    );
    expect(markup).toContain("@page { size: 756px 945px; margin: 0; }");
    // 10mm top/bottom is 38px, 6mm right is 23px, 19mm left is 72px.
    expect(markup).toContain("padding:38px 23px 38px 72px");
  });

  it("SheetShell honours asymmetric sides on the header and footer too", () => {
    const markup = renderToStaticMarkup(
      <SheetShell
        dims={A4}
        scale={1}
        padding={{ padLeft: 72, padRight: 23, padTop: 38, padBottom: 38 }}
        headerText="Course"
        footer={{ left: "Course", text: "2 / 5" }}
      >
        <p>body</p>
      </SheetShell>,
    );
    expect(markup).toContain("padding:38px 23px 38px 72px");
    expect(markup).toContain("padding-left:72px");
    expect(markup).toContain("padding-right:23px");
  });
});

describe("module paper honours margins and custom sizes", () => {
  it("the default options still print the old 48px margin", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper module={testModule()} decks={[]} options={defaultModulePrintOptions} />,
    );
    expect(markup).toContain("padding-left:48px");
    expect(markup).toContain("@page { size: 794px 1123px; margin: 0; }");
  });

  it("custom per-side margins reach the sheet, and a custom size reaches @page", () => {
    const markup = renderToStaticMarkup(
      <ModulePaper
        module={testModule()}
        decks={[]}
        options={{
          ...defaultModulePrintOptions,
          paper: "custom",
          customPaper: { width: 200, height: 250, unit: "mm" },
          margins: { top: 10, right: 6, bottom: 10, left: 19 },
        }}
      />,
    );
    expect(markup).toContain("@page { size: 756px 945px; margin: 0; }");
    expect(markup).toContain("padding-left:72px");
    expect(markup).toContain("padding-right:23px");
    expect(markup).toContain("padding-top:38px");
    expect(markup).toContain("padding-bottom:38px");
  });
});

describe("exam paper honours margins and custom sizes", () => {
  it("the default options still print A4 with the old 0.5in margins", () => {
    const markup = renderToStaticMarkup(
      <ExamPaper questions={[plainQuestion]} options={defaultExamOptions()} />,
    );
    expect(markup).toContain("@page { size: 794px 1123px; margin: 0; }");
    expect(markup).toContain("--exam-pad-top:12.7mm");
    expect(markup).toContain("--exam-pad-left:12.7mm");
  });

  it("custom per-side margins reach the CSS vars, and a custom size reaches @page", () => {
    const markup = renderToStaticMarkup(
      <ExamPaper
        questions={[plainQuestion]}
        options={{
          ...defaultExamOptions(),
          paper: "custom",
          customPaper: { width: 8.5, height: 11, unit: "in" },
          margins: { top: 10, right: 6, bottom: 10, left: 19 },
        }}
      />,
    );
    expect(markup).toContain("@page { size: 816px 1056px; margin: 0; }");
    expect(markup).toContain("--exam-pad-top:10mm");
    expect(markup).toContain("--exam-pad-right:6mm");
    expect(markup).toContain("--exam-pad-bottom:10mm");
    expect(markup).toContain("--exam-pad-left:19mm");
  });
});

describe("flashcards honour per-side margins and custom sizes", () => {
  const deck = {
    id: "deck",
    title: "Deck",
    subject: "Math",
    color: "#123456",
    tags: [],
    questions: [q({ id: "q-1", type: "flashcard", question: "Q?", answer: "A" })],
    favorite: false,
    masteredIds: [],
    bookmarks: [],
    notes: {},
    createdAt: 0,
    updatedAt: 0,
  };

  it("asymmetric sides reach the face padding (four-valued), uniform stays three-valued", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...defaultDeckFlashcardsOptions,
          margins: { top: 10, right: 6, bottom: 10, left: 19 },
        }}
      />,
    );
    // 10mm top is 38px, 6mm right is 23px, bottom is the 70px footer
    // floor, 19mm left is 72px.
    expect(markup).toContain("padding:38px 23px 70px 72px");
  });

  it("a custom size reaches the sheet and @page", () => {
    const markup = renderToStaticMarkup(
      <DeckFlashcardsPaper
        deck={deck}
        options={{
          ...defaultDeckFlashcardsOptions,
          paper: "custom",
          customPaper: { width: 200, height: 250, unit: "mm" },
        }}
      />,
    );
    expect(markup).toContain("@page { size: 756px 945px; margin: 0; }");
    expect(markup).toContain("width:756px");
  });
});

describe("cheat sheet honours per-side margins and custom sizes", () => {
  const sheet = createCheatSheet("Photosynthesis", "Biology");

  it("asymmetric sides reach the grid padding", () => {
    const markup = renderToStaticMarkup(
      <CheatSheetSheet
        sheet={sheet}
        margins={{ top: 10, right: 6, bottom: 10, left: 19 }}
      />,
    );
    expect(markup).toContain("padding-top:38px");
    expect(markup).toContain("padding-right:23px");
    expect(markup).toContain("padding-bottom:38px");
    expect(markup).toContain("padding-left:72px");
  });

  it("a custom size reaches the sheet and @page", () => {
    const markup = renderToStaticMarkup(
      <CheatSheetSheet
        sheet={sheet}
        paper="custom"
        customPaper={{ width: 200, height: 250, unit: "mm" }}
      />,
    );
    expect(markup).toContain("@page { size: 756px 945px; margin: 0; }");
    expect(markup).toContain("width:756px");
  });

  it("the legacy uniform margin still applies when no per-side setting exists", () => {
    const markup = renderToStaticMarkup(<CheatSheetSheet sheet={sheet} marginMm={19} />);
    expect(markup).toContain("padding-top:72px");
    expect(markup).toContain("padding-left:72px");
  });
});

describe("print choices survive a reload", () => {
  const values = new Map<string, string>();
  const localStorageMock = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
  };

  beforeEach(() => {
    values.clear();
    vi.stubGlobal("window", { localStorage: localStorageMock });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cheat-sheet margins and custom size round-trip through localStorage", () => {
    localStorageMock.setItem(
      CHEAT_SHEET_PRINT_STORAGE_KEY,
      JSON.stringify({
        marginMm: 6,
        margins: { top: 10, right: 6, bottom: 10, left: 19 },
        customPaper: { width: 200, height: 250, unit: "mm" },
        paper: "custom",
      }),
    );
    const loaded = loadStoredCheatSheetPrint("classic");
    expect(loaded.margins).toEqual({ top: 10, right: 6, bottom: 10, left: 19 });
    expect(loaded.customPaper).toEqual({ width: 200, height: 250, unit: "mm" });
    expect(loaded.paper).toBe("custom");
  });

  it("a cheat-sheet save with only the old uniform margin maps it to all four sides", () => {
    localStorageMock.setItem(
      CHEAT_SHEET_PRINT_STORAGE_KEY,
      JSON.stringify({ marginMm: 19 }),
    );
    const loaded = loadStoredCheatSheetPrint("classic");
    expect(loaded.margins).toEqual({ top: 19, right: 19, bottom: 19, left: 19 });
    expect(loaded.marginMm).toBe(19);
  });

  it("a corrupt cheat-sheet save falls back to the defaults, not a crash", () => {
    localStorageMock.setItem(
      CHEAT_SHEET_PRINT_STORAGE_KEY,
      JSON.stringify({ margins: { top: -9, right: "wide", bottom: 999, left: null } }),
    );
    const loaded = loadStoredCheatSheetPrint("classic");
    expect(loaded.margins).toEqual({ top: 0, right: 6, bottom: 50, left: 6 });
  });

  it("exam paper choices round-trip through their own key", () => {
    saveExamPrintPrefs({
      paper: "custom",
      orientation: "landscape",
      margins: { top: 10, right: 6, bottom: 10, left: 19 },
      customPaper: { width: 200, height: 250, unit: "mm" },
    });
    expect(localStorageMock.getItem(STORAGE_KEY_EXAM_PRINT)).toContain('"paper":"custom"');
    const loaded = loadExamPrintPrefs();
    expect(loaded.paper).toBe("custom");
    expect(loaded.orientation).toBe("landscape");
    expect(loaded.margins).toEqual({ top: 10, right: 6, bottom: 10, left: 19 });
    expect(loaded.customPaper).toEqual({ width: 200, height: 250, unit: "mm" });
  });

  it("exam prefs ignore corrupt values instead of crashing", () => {
    localStorageMock.setItem(STORAGE_KEY_EXAM_PRINT, "{not json");
    expect(loadExamPrintPrefs()).toEqual({});
    localStorageMock.setItem(
      STORAGE_KEY_EXAM_PRINT,
      JSON.stringify({ paper: "poster", margins: { top: -5 } }),
    );
    const loaded = loadExamPrintPrefs();
    expect(loaded.paper).toBeUndefined();
    expect(loaded.margins).toEqual({
      top: 0,
      right: PRINT_MARGIN_HALF_INCH_MM,
      bottom: PRINT_MARGIN_HALF_INCH_MM,
      left: PRINT_MARGIN_HALF_INCH_MM,
    });
  });
});
