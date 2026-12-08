/**
 * Print sections restructure (Dec 2026): the four non-exam print tabs no
 * longer have a top "Printing: <title> [Change]" bar. The item picker
 * moved into the sidebar as the first panel of the studio's left rail —
 * like the exam tab's deck picker is the first panel of its rail — and
 * each studio takes it as an optional `sidebarTop` prop. Per-item print
 * routes don't pass it, so they render exactly as before. The print and
 * Word buttons stay in each studio's PageHeader, like exam's.
 *
 * Node-env pattern (renderToStaticMarkup, like the other print tests).
 * There is no DOM runner here, so a click is verified by walking the
 * picker's element tree and invoking the row buttons' onClick handlers
 * directly; the hub's navigation target is pinned by printHubItemSearch.
 */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { printHubItemSearch, PrintHubPickerSection } from "./print";
import { ModulePrintStudio } from "@/components/print/module-print-studio";
import { CoursePrintStudio } from "@/components/print/course-print-studio";
import { DeckFlashcardsStudio } from "@/components/print/deck-flashcards-studio";
import { CheatSheetPrintStudio } from "@/components/print/cheat-sheet-studio";
import { createCheatSheet, type CheatSheet } from "@/lib/cheat-sheets";
import type { Course, CourseModule, Deck, Module, Question } from "@/lib/types";

vi.mock("@/store/knowly", () => ({
  useKnowly: () => ({
    state: {
      settings: { documentTheme: "classic" },
      decks: [],
      modules: [],
      courses: [],
      cheatSheets: [],
      moduleProgress: {},
      courseProgress: {},
    },
    updateSettings: vi.fn(),
  }),
}));

const plainQuestion: Question = {
  id: "q-plain",
  type: "short-answer",
  question: "What is the capital of France?",
  answer: "Paris",
  difficulty: "easy",
};

function testModule(): Module {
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
    blocks: [
      {
        id: "block-markdown",
        type: "markdown",
        markdown: "# First section\n\nSome prose.",
      },
      { id: "block-checkpoint", type: "checkpoint", questionId: "q-plain" },
    ],
    questions: [plainQuestion],
    linkedDeckIds: [],
    estimatedMinutes: 10,
    difficulty: 1,
    createdAt: 0,
    updatedAt: 0,
  } satisfies Module;
}

const courseModuleOne: CourseModule = {
  id: "course-module-one",
  title: "First Module",
  objectives: [],
  lessons: [
    {
      id: "lesson-alpha",
      title: "Alpha",
      objectives: [],
      blocks: [],
      questions: [plainQuestion],
      linkedDeckIds: [],
    },
  ],
  linkedDeckIds: [],
};

function testCourse(): Course {
  return {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [courseModuleOne],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
  } satisfies Course;
}

function testDeck(): Deck {
  return {
    id: "deck-test",
    title: "Test Deck",
    subject: "Test",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions: [plainQuestion],
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

function testSheet(): CheatSheet {
  const sheet = createCheatSheet("Cell membranes", "Biology", "#6d8cff");
  sheet.sections = [
    {
      id: "s1",
      title: "Fluid mosaic model",
      points: [
        { id: "p1", text: "The membrane is a **phospholipid bilayer**." },
        { id: "p2", text: "Proteins drift sideways." },
      ],
    },
  ];
  return sheet;
}

const pickerRows = [
  { id: "mod-1", title: "Biology 10", meta: "Science · 3 blocks", color: "#22c55e" },
  { id: "mod-2", title: "Cells", meta: "Science · 1 block", color: "#3b5bdb" },
  {
    id: "mod-empty",
    title: "Empty deck",
    meta: "Science · 0 questions",
    disabled: true,
    disabledNote: "No questions yet",
  },
];

function pickerProps(overrides: Partial<Parameters<typeof PrintHubPickerSection>[0]> = {}) {
  return {
    rows: pickerRows,
    pickedId: "mod-1",
    query: "",
    onQueryChange: () => {},
    onSelect: () => {},
    singular: "module",
    hint: "One module as a study sheet",
    emptyText: "No modules yet.",
    searchPlaceholder: "Search modules…",
    ...overrides,
  };
}

/** The picker is a hook-free function component, so a click can be
 * verified without a DOM: walk its element tree, find the row buttons,
 * and invoke their onClick handlers. */
function collectButtons(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    node.forEach((child) => collectButtons(child, out));
    return out;
  }
  if (!isValidElement(node)) return out;
  if (node.type === "button") out.push(node);
  const children = (node.props as { children?: ReactNode }).children;
  if (children !== undefined) collectButtons(children, out);
  return out;
}

describe("printHubItemSearch — a sidebar row navigates to that item's studio", () => {
  it("builds /print?type=&id= for each non-exam tab", () => {
    expect(printHubItemSearch("module", "mod-2")).toEqual({ type: "module", id: "mod-2" });
    expect(printHubItemSearch("course", "course-1")).toEqual({
      type: "course",
      id: "course-1",
    });
    expect(printHubItemSearch("cheat-sheet", "sheet-1")).toEqual({
      type: "cheat-sheet",
      id: "sheet-1",
    });
    expect(printHubItemSearch("flashcard", "deck-1")).toEqual({
      type: "flashcard",
      id: "deck-1",
    });
  });
});

describe("PrintHubPickerSection — the sidebar item picker", () => {
  it("renders the search input and one row per item", () => {
    const html = renderToStaticMarkup(<PrintHubPickerSection {...pickerProps()} />);
    expect(html).toContain("Pick a module to print");
    expect(html).toContain("Search modules…");
    expect(html).toContain("Biology 10");
    expect(html).toContain("Cells");
    expect(html).toContain("Science · 3 blocks");
  });

  it("highlights the current item and leaves the others plain", () => {
    const html = renderToStaticMarkup(<PrintHubPickerSection {...pickerProps()} />);
    expect(html).toContain("border-primary bg-primary/10");
    expect(html).toContain('aria-current="true"');
    // The picked row is the only highlighted one.
    expect(html.match(/border-primary bg-primary\/10/g)?.length).toBe(1);
  });

  it("disables empty rows with their note, and never highlights them", () => {
    const html = renderToStaticMarkup(<PrintHubPickerSection {...pickerProps()} />);
    expect(html).toContain("Empty deck");
    expect(html).toContain("No questions yet");
    expect(html).toContain("cursor-not-allowed");
  });

  it("filters rows by the search query", () => {
    const html = renderToStaticMarkup(<PrintHubPickerSection {...pickerProps({ query: "cell" })} />);
    expect(html).toContain("Cells");
    expect(html).not.toContain("Biology 10");
  });

  it("shows the empty text when there is nothing to pick", () => {
    const html = renderToStaticMarkup(
      <PrintHubPickerSection {...pickerProps({ rows: [], pickedId: undefined })} />,
    );
    expect(html).toContain("No modules yet.");
  });

  it("clicking a row selects that item — switching happens from the sidebar", () => {
    const onSelect = vi.fn();
    const tree = PrintHubPickerSection({ ...pickerProps(), onSelect });
    const buttons = collectButtons(tree).filter(
      (button) => !(button.props as { disabled?: boolean }).disabled,
    );
    expect(buttons).toHaveLength(2);
    buttons.forEach((button) => (button.props as { onClick: () => void }).onClick());
    expect(onSelect).toHaveBeenNthCalledWith(1, "mod-1");
    expect(onSelect).toHaveBeenNthCalledWith(2, "mod-2");
  });

  it("a disabled row's button stays disabled, so it cannot be picked", () => {
    const onSelect = vi.fn();
    const tree = PrintHubPickerSection({ ...pickerProps(), onSelect });
    const disabled = collectButtons(tree).filter(
      (button) => (button.props as { disabled?: boolean }).disabled,
    );
    expect(disabled).toHaveLength(1);
    expect((disabled[0]!.props as { children?: ReactNode }).children).toBeDefined();
  });
});

/** The hub passes the picker as `sidebarTop`; the marker stands in for
 * it here, so the test pins where the picker lands in each studio. */
const marker = <section aria-label="sidebar picker">SIDEBAR-PICKER-MARKER</section>;

describe("sidebarTop — the picker is the first item of the left rail", () => {
  it("module: picker above the print options, header buttons untouched", () => {
    const html = renderToStaticMarkup(
      <ModulePrintStudio module={testModule()} sidebarTop={marker} />,
    );
    expect(html).toContain("SIDEBAR-PICKER-MARKER");
    expect(html.indexOf("SIDEBAR-PICKER-MARKER")).toBeLessThan(html.indexOf(">Paper</p>"));
    expect(html).toContain("Module Print Studio");
    expect(html).toContain("Save as Word file");
    expect(html).toContain("Print");
  });

  it("course: picker above the print options, header buttons untouched", () => {
    const html = renderToStaticMarkup(
      <CoursePrintStudio course={testCourse()} sidebarTop={marker} />,
    );
    expect(html).toContain("SIDEBAR-PICKER-MARKER");
    expect(html.indexOf("SIDEBAR-PICKER-MARKER")).toBeLessThan(html.indexOf(">Paper</p>"));
    expect(html).toContain("Course Publishing Studio");
    expect(html).toContain("Save as Word file");
    expect(html).toContain("Print / Save as PDF");
  });

  it("flashcards: picker above the print options, header buttons untouched", () => {
    const html = renderToStaticMarkup(
      <DeckFlashcardsStudio deck={testDeck()} sidebarTop={marker} />,
    );
    expect(html).toContain("SIDEBAR-PICKER-MARKER");
    expect(html.indexOf("SIDEBAR-PICKER-MARKER")).toBeLessThan(html.indexOf(">Paper</p>"));
    expect(html).toContain("Flashcards studio");
    expect(html).toContain("Word (.docx)");
    expect(html).toContain("Print / Save as PDF");
  });

  it("cheat sheet: picker above the print options, header buttons untouched", () => {
    const html = renderToStaticMarkup(
      <CheatSheetPrintStudio sheet={testSheet()} sidebarTop={marker} />,
    );
    expect(html).toContain("SIDEBAR-PICKER-MARKER");
    expect(html.indexOf("SIDEBAR-PICKER-MARKER")).toBeLessThan(
      html.indexOf(">Print options</p>"),
    );
    expect(html).toContain("Cheat Sheet Print Studio");
    expect(html).toContain("Word (.docx)");
    expect(html).toContain("Print / Save as PDF");
  });
});

describe("no sidebarTop — per-item print routes render exactly as before", () => {
  it("module: no picker, options and header intact", () => {
    const html = renderToStaticMarkup(<ModulePrintStudio module={testModule()} />);
    expect(html).not.toContain("SIDEBAR-PICKER-MARKER");
    expect(html).not.toContain("Pick a module to print");
    expect(html).toContain(">Paper</p>");
    expect(html).toContain("Save as Word file");
  });

  it("course: no picker, options and header intact", () => {
    const html = renderToStaticMarkup(<CoursePrintStudio course={testCourse()} />);
    expect(html).not.toContain("SIDEBAR-PICKER-MARKER");
    expect(html).not.toContain("Pick a course to print");
    expect(html).toContain(">Paper</p>");
    expect(html).toContain("Save as Word file");
  });

  it("flashcards: no picker, options and header intact", () => {
    const html = renderToStaticMarkup(<DeckFlashcardsStudio deck={testDeck()} />);
    expect(html).not.toContain("SIDEBAR-PICKER-MARKER");
    expect(html).not.toContain("Pick a deck to print");
    expect(html).toContain(">Paper</p>");
    expect(html).toContain("Word (.docx)");
  });

  it("cheat sheet: no picker, options and header intact", () => {
    const html = renderToStaticMarkup(<CheatSheetPrintStudio sheet={testSheet()} />);
    expect(html).not.toContain("SIDEBAR-PICKER-MARKER");
    expect(html).not.toContain("Pick a cheat sheet to print");
    expect(html).toContain(">Print options</p>");
    expect(html).toContain("Word (.docx)");
  });
});
