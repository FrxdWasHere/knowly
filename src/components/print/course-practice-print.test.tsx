/**
 * Course print practice sections (#130) — when a course lesson has an
 * activity block, course print renders the linked deck's questions inline
 * as a "Practice · {deck}" section (instead of just a square), and the
 * practice answers flow into the answer key.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CoursePaper } from "./course-paper";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import type { Course, Deck, Question } from "@/lib/types";

function practiceQuestion(): Question {
  return {
    id: "q-practice",
    type: "short-answer",
    question: "What is the powerhouse of the cell?",
    answer: "Mitochondrion",
    difficulty: "easy",
    concept: "Cells",
  };
}

function practiceDeck(): Deck {
  return {
    id: "deck-practice",
    title: "Cell Practice",
    subject: "Biology",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions: [practiceQuestion()],
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

function courseWithActivity(): Course {
  return {
    id: "course",
    title: "Biology 101",
    subject: "Biology",
    color: "#3b5bdb",
    tags: [],
    objectives: [],
    sources: [],
    modules: [
      {
        id: "module-one",
        title: "Cells",
        objectives: [],
        lessons: [
          {
            id: "lesson-alpha",
            title: "Cell basics",
            objectives: [],
            blocks: [
              {
                id: "block-activity",
                type: "activity",
                markdown: "deck-practice",
              },
            ],
            questions: [],
            linkedDeckIds: [],
          },
        ],
        linkedDeckIds: [],
      },
    ],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("course print practice sections (#130)", () => {
  it("renders the activity deck's questions inline as a Practice section", () => {
    const html = renderToStaticMarkup(
      <CoursePaper
        course={courseWithActivity()}
        decks={[practiceDeck()]}
        progress={undefined}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(html).toContain("Practice · Cell Practice");
    expect(html).toContain("What is the powerhouse of the cell?");
    // The practice answer flows into the answer key.
    expect(html).toContain("Mitochondrion");
  });

  it("renders nothing extra when the activity deck is missing", () => {
    const html = renderToStaticMarkup(
      <CoursePaper
        course={courseWithActivity()}
        decks={[]}
        progress={undefined}
        options={defaultCoursePrintOptions}
      />,
    );
    expect(html).not.toContain("Practice ·");
    expect(html).not.toContain("What is the powerhouse of the cell?");
  });
});
