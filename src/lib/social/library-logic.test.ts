/**
 * Public deck library — pure-rule tests (Knowly 5.2).
 *
 * Covers the publish guard, remix attribution (title / description, with
 * and without a resolvable owner), payload parsing, preview sampling and
 * pagination. No Supabase, no I/O.
 */
import { describe, expect, it } from "vitest";
import { buildDeckShareSnapshot } from "../share-content";
import type { Deck } from "../types";
import {
  buildLibrarySearchOr,
  buildRemixDescription,
  buildRemixTitle,
  distinctLibrarySubjects,
  escapeLibrarySearchTerm,
  libraryPageCount,
  normalizeLibrarySearch,
  normalizeLibrarySubject,
  ownerDisplayLabel,
  ownerLabelForRemix,
  parsePublishedDeckPayload,
  samplePublishedQuestions,
  validatePublishInput,
} from "./library-logic";
import type { PublishedDeck, PublicProfileSummary } from "./types";

function makeDeck(overrides: Partial<Deck> = {}): Deck {
  return {
    id: "deck-1",
    title: "AP Biology Review",
    subject: "Science",
    description: "Cells, genetics, evolution.",
    color: "#5477e8",
    tags: ["ap", "bio"],
    createdAt: 1700000000000,
    favorite: false,
    questions: [
      {
        id: "q-1",
        type: "flashcard",
        question: "What is the powerhouse of the cell?",
        answer: "Mitochondria",
        difficulty: "easy",
      },
      {
        id: "q-2",
        type: "flashcard",
        question: "What carries genetic information?",
        answer: "DNA",
        difficulty: "easy",
      },
      {
        id: "q-3",
        type: "flashcard",
        question: "What is photosynthesis?",
        answer: "Converting light to chemical energy",
        difficulty: "medium",
      },
      {
        id: "q-4",
        type: "flashcard",
        question: "Name a nucleotide base.",
        answer: "Adenine",
        difficulty: "easy",
      },
    ],
    masteredIds: [],
    bookmarks: [],
    notes: {},
    ...overrides,
  };
}

function makePublishedDeck(overrides: Partial<PublishedDeck> = {}): PublishedDeck {
  const deck = makeDeck();
  return {
    id: "pub-1",
    owner_id: "user-1",
    title: deck.title,
    subject: deck.subject,
    description: deck.description ?? "",
    tags: [...deck.tags],
    question_count: deck.questions.length,
    payload: buildDeckShareSnapshot(deck) as unknown as PublishedDeck["payload"],
    source_deck_id: deck.id,
    remixed_from: null,
    remix_count: 7,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const owner = (overrides: Partial<PublicProfileSummary> = {}): PublicProfileSummary => ({
  id: "user-1",
  username: "jade_10",
  display_name: "Jade",
  avatar_emoji: "🌊",
  avatar_image: null,
  is_verified: false,
  total_xp: 120,
  current_streak: 5,
  longest_streak: 9,
  grade_level: "Grade 10",
  school: "",
  ...overrides,
});

describe("validatePublishInput", () => {
  it("accepts a normal deck", () => {
    expect(
      validatePublishInput({
        title: "AP Biology Review",
        description: "Cells.",
        tags: ["ap"],
        questionCount: 10,
      }),
    ).toEqual({ ok: true });
  });

  it("rejects a blank title", () => {
    const result = validatePublishInput({
      title: "   ",
      tags: [],
      questionCount: 5,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a title over 200 characters (the DB CHECK)", () => {
    const result = validatePublishInput({
      title: "x".repeat(201),
      tags: [],
      questionCount: 5,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a deck with no questions", () => {
    const result = validatePublishInput({
      title: "Empty deck",
      tags: [],
      questionCount: 0,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects an over-long description and too many tags", () => {
    expect(
      validatePublishInput({
        title: "T",
        description: "x".repeat(1001),
        tags: [],
        questionCount: 1,
      }).ok,
    ).toBe(false);
    expect(
      validatePublishInput({
        title: "T",
        tags: Array.from({ length: 11 }, (_, i) => `t${i}`),
        questionCount: 1,
      }).ok,
    ).toBe(false);
  });
});

describe("remix attribution", () => {
  it("names the owner in the title when their profile resolves", () => {
    expect(buildRemixTitle("AP Biology Review", "@jade_10")).toBe(
      "AP Biology Review (remix of @jade_10)",
    );
  });

  it("falls back to a bare (remix) when the owner is a stranger RLS hides", () => {
    expect(buildRemixTitle("AP Biology Review", null)).toBe("AP Biology Review (remix)");
  });

  it("prefers the username, then the display name, for the owner label", () => {
    expect(ownerLabelForRemix(owner())).toBe("@jade_10");
    expect(ownerLabelForRemix(owner({ username: null }))).toBe("Jade");
    expect(ownerLabelForRemix(null)).toBeNull();
  });

  it("credits the original in the description, keeping the original text", () => {
    expect(
      buildRemixDescription("AP Biology Review", "Cells, genetics, evolution.", "@jade_10"),
    ).toBe('Remixed from "AP Biology Review" by @jade_10. Cells, genetics, evolution.');
    expect(buildRemixDescription("AP Biology Review", "", null)).toBe(
      'Remixed from "AP Biology Review".',
    );
  });

  it("falls back to 'A Knowly student' for display when no profile resolves", () => {
    expect(ownerDisplayLabel(owner())).toBe("@jade_10");
    expect(ownerDisplayLabel(null)).toBe("A Knowly student");
  });
});

describe("published payload + preview", () => {
  it("parses a real deck snapshot and rejects damaged payloads", () => {
    const deck = makePublishedDeck();
    const parsed = parsePublishedDeckPayload(deck.payload);
    expect(parsed?.title).toBe("AP Biology Review");
    expect(parsed?.questions).toHaveLength(4);
    expect(parsePublishedDeckPayload({ version: 99 })).toBeNull();
    expect(parsePublishedDeckPayload(null)).toBeNull();
  });

  it("samples the first 3 question prompts, without answers", () => {
    const samples = samplePublishedQuestions(makePublishedDeck(), 3);
    expect(samples).toHaveLength(3);
    expect(samples[0]).toEqual({
      question: "What is the powerhouse of the cell?",
      type: "flashcard",
    });
    expect(samples.every((s) => !("answer" in s))).toBe(true);
  });

  it("samples nothing from a damaged payload", () => {
    expect(samplePublishedQuestions(makePublishedDeck({ payload: null }), 3)).toEqual([]);
  });
});

describe("pagination + subject filter", () => {
  it("counts pages, with 1 page for an empty library", () => {
    expect(libraryPageCount(0, 20)).toBe(1);
    expect(libraryPageCount(20, 20)).toBe(1);
    expect(libraryPageCount(21, 20)).toBe(2);
    expect(libraryPageCount(41, 20)).toBe(3);
  });

  it("trims the subject filter; blank means all subjects", () => {
    expect(normalizeLibrarySubject("  Science ")).toBe("Science");
    expect(normalizeLibrarySubject("   ")).toBe("");
  });
});

describe("library text search (item 94)", () => {
  it("trims the search term; blank means no search", () => {
    expect(normalizeLibrarySearch("  biology ")).toBe("biology");
    expect(normalizeLibrarySearch("   ")).toBe("");
    expect(buildLibrarySearchOr("   ")).toBeNull();
  });

  it("searches title and description with a substring ilike", () => {
    expect(buildLibrarySearchOr("biology")).toBe(
      'title.ilike."%biology%",description.ilike."%biology%"',
    );
  });

  it("escapes LIKE wildcards so they match literally", () => {
    expect(escapeLibrarySearchTerm("100%_sure")).toBe("100\\%\\_sure");
    // The LIKE escapes are doubled again by the PostgREST quoting layer:
    // PostgREST unescapes `\\` back to `\` before Postgres sees the pattern.
    expect(buildLibrarySearchOr("100%_sure")).toBe(
      'title.ilike."%100\\\\%\\\\_sure%",description.ilike."%100\\\\%\\\\_sure%"',
    );
  });

  it("quotes the pattern so a comma in the term cannot split the .or() grammar", () => {
    // The comma is PostgREST's .or() separator: unquoted, "Last, First"
    // would split into extra conditions and silently match nothing.
    expect(buildLibrarySearchOr("Last, First")).toBe(
      'title.ilike."%Last, First%",description.ilike."%Last, First%"',
    );
  });

  it("escapes quotes and backslashes inside the quoted pattern", () => {
    expect(buildLibrarySearchOr('say "hi" \\ now')).toBe(
      'title.ilike."%say \\"hi\\" \\\\\\\\ now%",description.ilike."%say \\"hi\\" \\\\\\\\ now%"',
    );
  });
});

describe("distinct library subjects (item 94)", () => {
  it("dedupes, drops blanks and sorts", () => {
    expect(
      distinctLibrarySubjects(["Science", null, "Math", "Science", "  ", undefined, "Art"]),
    ).toEqual(["Art", "Math", "Science"]);
    expect(distinctLibrarySubjects([])).toEqual([]);
  });
});
