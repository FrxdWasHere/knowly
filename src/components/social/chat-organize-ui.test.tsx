/**
 * Organisation UI tests (theme D): the markdown renderer and the
 * cross-thread search panel. No jsdom in this repo — components render
 * with react-dom/server's renderToStaticMarkup, prop-driven, no effects.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "./chat-markdown";
import { ChatSearchPanel, type ChatSearchHit } from "./chat-search";
import { profilesByUsername } from "./chat-view";
import type { ChatMessage, SocialProfile } from "@/lib/social/types";

const noop = () => {};

function profile(overrides: Partial<SocialProfile> = {}): SocialProfile {
  return {
    id: "user-b",
    username: "jade",
    display_name: "Jade",
    avatar_emoji: "🌊",
    avatar_image: null,
    is_verified: false,
    total_xp: 0,
    current_streak: 0,
    longest_streak: 0,
    grade_level: "",
    school: "",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const byUsername = profilesByUsername([
  profile(),
  profile({ id: "user-a", username: "me", display_name: "Me", avatar_emoji: "🧑" }),
]);

function renderMarkdown(body: string): string {
  return renderToStaticMarkup(
    <ChatMarkdown body={body} profilesByUsername={byUsername} onMentionClick={noop} />,
  );
}

describe("ChatMarkdown", () => {
  it("renders bold, italic and inline code", () => {
    const html = renderMarkdown("this is **bold** and *italic* and `code`");
    expect(html).toContain("<strong");
    expect(html).toContain("bold");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code");
    expect(html).toContain("code</code>");
  });

  it("renders fenced code blocks without formatting inside", () => {
    const html = renderMarkdown("```\n**not bold** and @jade\n```");
    expect(html).toContain("<pre");
    expect(html).toContain("**not bold**");
    expect(html).not.toContain("<strong");
  });

  it("renders unordered and ordered lists", () => {
    const html = renderMarkdown("- one\n- two\n\n1. first\n2. second");
    expect(html).toContain("<ul");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<ol");
    expect(html).toContain("<li>first</li>");
  });

  it("renders markdown links and autolinks http(s) URLs only", () => {
    const html = renderMarkdown(
      "see [the docs](https://example.com/guide) and https://example.com/raw",
    );
    expect(html).toContain('href="https://example.com/guide"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer noopener"');
    expect(html).toContain('href="https://example.com/raw"');
  });

  it("never renders a javascript: link or raw HTML", () => {
    const html = renderMarkdown(
      '[click](javascript:alert(1)) and <script>alert(1)</script>',
    );
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps @mention chips working alongside markdown", () => {
    const html = renderMarkdown("hey **@jade** check this");
    expect(html).toContain("<strong");
    expect(html).toContain("@jade");
    expect(html).toContain("View Jade");
  });

  it("leaves mentions literal inside code spans", () => {
    const html = renderMarkdown("type `@jade` in the box");
    expect(html).toContain("@jade");
    expect(html).not.toContain("View Jade");
  });

  it("does not turn snake_case into italics", () => {
    const html = renderMarkdown("the total_count variable");
    expect(html).not.toContain("<em>");
    expect(html).toContain("total_count");
  });
});

function hit(overrides: Partial<ChatMessage> = {}): ChatSearchHit {
  return {
    message: {
      id: "m-1",
      thread_id: "thread-1",
      sender_id: "user-b",
      body: "bio quiz is friday",
      created_at: "2026-12-01T10:00:00Z",
      ...overrides,
    },
    threadName: "Maya",
    senderName: "Maya",
    snippet: { before: "bio quiz is ", match: "friday", after: "" },
  };
}

describe("ChatSearchPanel", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <ChatSearchPanel
        open={false}
        query=""
        onQueryChange={noop}
        loading={false}
        error={null}
        hits={[]}
        contacts={[]}
        onSelectHit={noop}
        onSelectContact={noop}
        onClose={noop}
      />,
    );
    expect(html).toBe("");
  });

  it("renders people and message hits with a highlighted snippet", () => {
    const html = renderToStaticMarkup(
      <ChatSearchPanel
        open
        query="friday"
        onQueryChange={noop}
        loading={false}
        error={null}
        hits={[hit()]}
        contacts={[{ id: "user-b", displayName: "Jade", handle: "@jade" }]}
        onSelectHit={noop}
        onSelectContact={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain("People");
    expect(html).toContain("Jade");
    expect(html).toContain("Messages");
    expect(html).toContain("Maya · Maya");
    expect(html).toContain("<mark");
    expect(html).toContain("friday");
  });

  it("shows the empty state when a query matches nothing", () => {
    const html = renderToStaticMarkup(
      <ChatSearchPanel
        open
        query="zzzzqqq"
        onQueryChange={noop}
        loading={false}
        error={null}
        hits={[]}
        contacts={[]}
        onSelectHit={noop}
        onSelectContact={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain("No messages or people match");
  });
});
