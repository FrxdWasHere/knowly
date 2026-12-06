/**
 * Course print — activity blocks (#40): a lesson's activity square used
 * to vanish from course print (module print and the DOCX both render it),
 * taking its deck's questions and answer-key entries with it.
 *
 * Node-env pattern (renderToStaticMarkup, like classic-revamp.test.tsx).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CoursePaper } from "./course-paper";
import { defaultCoursePrintOptions } from "@/lib/print-options";
import type { Course, Deck, Question } from "@/lib/types";

function q(id: string, question: string, answer: string): Question {
  return { id, type: "short-answer", question, answer, difficulty: "easy" };
}

function deck(id: string, title: string, questions: Question[]): Deck {
  return {
    id,
    title,
    subject: "Math",
    color: "#3b5bdb",
    tags: [],
    createdAt: 0,
    favorite: false,
    questions,
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
}

function courseWithActivity(): { course: Course; activityDeck: Deck; linkedDeck: Deck } {
  const activityDeck = deck("deck-activity", "Activity Deck", [
    q("q-act-1", "What is 2 + 2?", "4"),
  ]);
  const linkedDeck = deck("deck-linked", "Linked Deck", [q("q-link-1", "What is 3 + 3?", "6")]);
  const course: Course = {
    id: "course",
    title: "Course",
    subject: "Math",
    color: "#123456",
    tags: [],
    objectives: [],
    sources: [],
    modules: [
      {
        id: "module-one",
        title: "First Module",
        objectives: [],
        lessons: [
          {
            id: "lesson-alpha",
            title: "Alpha",
            objectives: [],
            blocks: [
              { id: "block-md", type: "markdown", markdown: "Some prose." },
              {
                id: "block-activity",
                type: "activity",
                title: "Drill the basics",
                markdown: "deck-activity",
              },
            ],
            questions: [q("q-lesson-1", "What is 1 + 1?", "2")],
            linkedDeckIds: ["deck-linked"],
          },
        ],
        linkedDeckIds: [],
      },
    ],
    linkedDeckIds: [],
    createdAt: 0,
    updatedAt: 0,
  };
  return { course, activityDeck, linkedDeck };
}

function render(course: Course, decks: Deck[]): string {
  return renderToStaticMarkup(
    <CoursePaper
      course={course}
      progress={undefined}
      decks={decks}
      options={defaultCoursePrintOptions}
    />,
  );
}

describe("course print — activity blocks (#40)", () => {
  it("renders the activity square with its deck, like module print does", () => {
    const { course, activityDeck, linkedDeck } = courseWithActivity();
    const markup = render(course, [activityDeck, linkedDeck]);
    expect(markup).toContain("Practice ·");
    expect(markup).toContain("Drill the basics");
    expect(markup).toContain("Activity Deck");
    expect(markup).toContain("1 cards ready to study");
  });

  it("prints the activity deck's questions in the practice section", () => {
    const { course, activityDeck, linkedDeck } = courseWithActivity();
    const markup = render(course, [activityDeck, linkedDeck]);
    expect(markup).toContain("What is 2 + 2?");
    // The lesson's own checkpoint question and its linked deck print too.
    expect(markup).toContain("What is 1 + 1?");
    expect(markup).toContain("What is 3 + 3?");
  });

  it("prints the activity deck's answers in the answer key", () => {
    const { course, activityDeck, linkedDeck } = courseWithActivity();
    const markup = render(course, [activityDeck, linkedDeck]);
    expect(markup).toContain("Answer key");
    // Slice from the answer-key header ("Answers" eyebrow — the contents
    // row says "Answer key", so that label alone can't bound the slice).
    const keyStart = markup.indexOf(">Answers<");
    expect(keyStart).toBeGreaterThan(-1);
    const key = markup.slice(keyStart);
    expect(key).toContain("Activity Deck");
    expect(key).toContain(">4<");
    // Lesson linked decks were missing from the key entirely; they print now.
    expect(key).toContain("Linked Deck");
    expect(key).toContain(">6<");
    // Keys list answers, not questions: the question text belongs in the
    // practice section, not the key.
    expect(key).not.toContain("What is 2 + 2?");
    expect(key).not.toContain("What is 3 + 3?");
  });

  it("prints an activity deck only once even when it is also linked", () => {
    const { course, activityDeck, linkedDeck } = courseWithActivity();
    const courseDup: Course = {
      ...course,
      modules: [
        {
          ...course.modules[0],
          lessons: [
            {
              ...course.modules[0].lessons[0],
              linkedDeckIds: ["deck-linked", "deck-activity"],
            },
          ],
        },
      ],
    };
    const markup = render(courseDup, [activityDeck, linkedDeck]);
    // The title appears once as the practice deck header, once as the
    // practice question's context, and once in the answer key — one per
    // place, not one per reference.
    expect(markup.split("Activity Deck").length - 1).toBe(3);
  });

  it("shows the relink note when the activity deck is missing", () => {
    const { course, linkedDeck } = courseWithActivity();
    const markup = render(course, [linkedDeck]);
    expect(markup).toContain("Practice ·");
    expect(markup).toContain("Relink this activity to a deck in the module editor.");
    expect(markup).not.toContain("What is 2 + 2?");
  });
});
