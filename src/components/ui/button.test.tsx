/**
 * Button loading-state tests (UI/UX motion audit H2).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * primitive renders with react-dom/server's renderToStaticMarkup and the
 * assertions read the static markup: spinner, aria-busy, disabled.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "./button";

describe("Button loading", () => {
  it("renders plainly when not loading", () => {
    const html = renderToStaticMarkup(<Button>Save</Button>);
    expect(html).toContain("Save");
    expect(html).not.toContain("aria-busy");
    expect(html).not.toMatch(/ disabled(?=[ =>])/);
    expect(html).not.toContain("animate-spin");
  });

  it("shows a spinner, sets aria-busy and disables while loading", () => {
    const html = renderToStaticMarkup(<Button loading>Saving…</Button>);
    expect(html).toContain("Saving…");
    expect(html).toContain('aria-busy="true"');
    expect(html).toMatch(/ disabled(?=[ =>])/);
    expect(html).toContain("animate-spin");
    expect(html).toContain('data-loading="true"');
  });

  it("keeps an explicit disabled state without loading", () => {
    const html = renderToStaticMarkup(<Button disabled>Save</Button>);
    expect(html).toMatch(/ disabled(?=[ =>])/);
    expect(html).not.toContain("aria-busy");
  });

  it("forwards aria-busy to an asChild child without injecting a spinner", () => {
    const html = renderToStaticMarkup(
      <Button asChild loading>
        <a href="/decks">Open decks</a>
      </Button>,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Open decks");
    expect(html).not.toContain("animate-spin");
  });

  it("gives every variant a press state", () => {
    for (const variant of [
      "default",
      "destructive",
      "outline",
      "secondary",
      "ghost",
      "link",
    ] as const) {
      const html = renderToStaticMarkup(<Button variant={variant}>Press</Button>);
      expect(html, variant).toMatch(/active:(translate|scale)/);
    }
  });
});
