/**
 * Public Library card + preview tests (Knowly 5.2).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * components are rendered with react-dom/server's renderToStaticMarkup —
 * they read props directly and need no effects to render.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { buildDeckShareSnapshot } from "@/lib/share-content";
import type { Deck } from "@/lib/types";
import { PublishedDeckCard, PublishedDeckPreview } from "./public-library";
import type { PublishedDeck, PublicProfileSummary } from "@/lib/social/types";

function makePublishedDeck(overrides: Partial<PublishedDeck> = {}): PublishedDeck {
  const deck: Deck = {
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
    ],
    masteredIds: [],
    bookmarks: [],
    notes: {},
  };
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

const ownerProfile: PublicProfileSummary = {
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
};

const noop = () => undefined;

describe("PublishedDeckCard", () => {
  it("shows title, subject, question count, owner, remix count and tags", () => {
    const html = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={ownerProfile}
        isMine={false}
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(html).toContain("AP Biology Review");
    expect(html).toContain("Science");
    expect(html).toContain("1 questions");
    expect(html).toContain("7 remixes");
    expect(html).toContain("@jade_10");
    expect(html).toContain("ap");
    expect(html).toContain("Remix into my library");
  });

  it("labels my own deck as mine and falls back when the owner is a stranger", () => {
    const mine = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={null}
        isMine
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(mine).toContain("You");
    expect(mine).toContain("Your published deck");

    const stranger = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={null}
        isMine={false}
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(stranger).toContain("A Knowly student");
  });
  it("shows the verified check next to a verified owner's name, and none when unverified", () => {
    const verified = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={{ ...ownerProfile, is_verified: true }}
        isMine={false}
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(verified).toContain("@jade_10");
    expect(verified).toContain('aria-label="Verified by Knowly&#x27;s operator"');

    const unverified = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={{ ...ownerProfile, is_verified: false }}
        isMine={false}
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(unverified).toContain("@jade_10");
    expect(unverified).not.toContain("Verified by Knowly's operator");
  });

  it("shows no verified check on my own deck", () => {
    const html = renderToStaticMarkup(
      <PublishedDeckCard
        deck={makePublishedDeck()}
        ownerProfile={{ ...ownerProfile, is_verified: true }}
        isMine
        selected={false}
        onSelect={noop}
        onRemix={noop}
        remixBusy={false}
      />,
    );
    expect(html).toContain("You");
    expect(html).not.toContain("Verified by Knowly's operator");
  });
});

describe("PublishedDeckPreview", () => {
  it("shows the full description, tags, and a question teaser without answers", () => {
    const html = renderToStaticMarkup(
      <PublishedDeckPreview
        deck={makePublishedDeck()}
        ownerProfile={ownerProfile}
        isMine={false}
        onRemix={noop}
        remixBusy={false}
        onUnpublish={noop}
        unpublishBusy={false}
        onClose={noop}
      />,
    );
    expect(html).toContain("Cells, genetics, evolution.");
    expect(html).toContain("What is the powerhouse of the cell?");
    expect(html).not.toContain("Mitochondria");
    expect(html).toContain("Showing 1 of 1 questions");
    expect(html).not.toContain("Unpublish");
  });

  it("offers Unpublish only on my own deck", () => {
    const html = renderToStaticMarkup(
      <PublishedDeckPreview
        deck={makePublishedDeck()}
        ownerProfile={null}
        isMine
        onRemix={noop}
        remixBusy={false}
        onUnpublish={noop}
        unpublishBusy={false}
        onClose={noop}
      />,
    );
    expect(html).toContain("Unpublish");
    expect(html).toContain("Published by you");
  });

  it("shows the verified check after a verified publisher's name, and none when unverified", () => {
    const verified = renderToStaticMarkup(
      <PublishedDeckPreview
        deck={makePublishedDeck()}
        ownerProfile={{ ...ownerProfile, is_verified: true }}
        isMine={false}
        onRemix={noop}
        remixBusy={false}
        onUnpublish={noop}
        unpublishBusy={false}
        onClose={noop}
      />,
    );
    expect(verified).toContain("Published by @jade_10");
    expect(verified).toContain('aria-label="Verified by Knowly&#x27;s operator"');

    const unverified = renderToStaticMarkup(
      <PublishedDeckPreview
        deck={makePublishedDeck()}
        ownerProfile={{ ...ownerProfile, is_verified: false }}
        isMine={false}
        onRemix={noop}
        remixBusy={false}
        onUnpublish={noop}
        unpublishBusy={false}
        onClose={noop}
      />,
    );
    expect(unverified).toContain("Published by @jade_10");
    expect(unverified).not.toContain("Verified by Knowly's operator");
  });
});
