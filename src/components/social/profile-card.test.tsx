/**
 * Discord-style profile card tests (Knowly 5.2.1).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * card is rendered with react-dom/server's renderToStaticMarkup — the
 * card reads its props directly and needs no effects to render.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileCard } from "./profile-card";
import type { SocialProfile } from "@/lib/social/types";

const profile = (overrides: Partial<SocialProfile> = {}): SocialProfile => ({
  id: "user-a",
  username: "fred",
  display_name: "Fred",
  avatar_emoji: "🌊",
  avatar_image: null,
  is_verified: false,
  total_xp: 1250,
  current_streak: 12,
  longest_streak: 30,
  grade_level: "Grade 10",
  school: "La Salette",
  created_at: "2026-11-30T00:00:00Z",
  updated_at: "2026-11-30T00:00:00Z",
  ...overrides,
});

describe("ProfileCard", () => {
  it("renders the Discord-style layout: names, About Me, member since, showcase", () => {
    const html = renderToStaticMarkup(
      <ProfileCard profile={profile({ bio: "Spelling nerd." })} status="online" friendsCount={7} />,
    );
    expect(html).toContain("Fred");
    expect(html).toContain("@fred");
    expect(html).toContain("About Me");
    expect(html).toContain("Spelling nerd.");
    expect(html).toContain("Member Since");
    expect(html).toContain("Nov 30, 2026");
    expect(html).toContain("7 friends");
    expect(html).toContain("Showcase");
    expect(html).toContain("1,250");
    expect(html).toContain("Online");
    expect(html).not.toContain("Verified by Knowly's operator");
  });

  it("shows the verified badge and the default banner when nothing is customized", () => {
    const html = renderToStaticMarkup(<ProfileCard profile={profile({ is_verified: true })} />);
    expect(html).toContain('aria-label="Verified by Knowly&#x27;s operator"');
    // Default banner is a flat Paper & Ink block with a dot pattern
    // (Unslop: no hue gradients in profile defaults).
    expect(html).toContain("#e0522e");
    expect(html).not.toContain("linear-gradient");
    expect(html).toContain("No bio yet");
    // No status passed = presence unknown: neither Online nor Offline
    // is fabricated.
    expect(html).not.toContain("Online");
    expect(html).not.toContain("Offline");
    // No activity section when nothing is genuinely known.
    expect(html).not.toContain("Current Activity");
    expect(html).not.toContain("Recent Activity");
  });

  it("renders a live study-room activity with the accent colour, and mutual friends", () => {
    const startedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const html = renderToStaticMarkup(
      <ProfileCard
        profile={profile({ theme_color: "#2563eb", nameplate: "tint" })}
        activity={{
          kind: "study-room",
          title: "Studying in Math grind",
          detail: "Quadratic equations",
          startedAt,
        }}
        mutualFriends={3}
      />,
    );
    expect(html).toContain("Current Activity");
    expect(html).toContain("Studying in Math grind");
    expect(html).toContain("Quadratic equations");
    expect(html).toContain("5m elapsed");
    expect(html).toContain("3 mutual friends");
    expect(html).toContain("#2563eb");
  });

  it("renders a recent activity instead of a live one, and a custom banner image", () => {
    const html = renderToStaticMarkup(
      <ProfileCard
        profile={profile({ banner: "https://example.com/banner.png", avatar_frame: "gold" })}
        activity={{ kind: "recent", title: "Finished Biology deck", detail: "18/20 correct" }}
      />,
    );
    expect(html).toContain("Recent Activity");
    expect(html).toContain("Finished Biology deck");
    expect(html).toContain("https://example.com/banner.png");
    expect(html).toContain("#d4a017");
    expect(html).not.toContain("Current Activity");
  });

  it("renders the emoji avatar as a circle when there is no uploaded image", () => {
    const html = renderToStaticMarkup(<ProfileCard profile={profile()} />);
    expect(html).toContain("🌊");
    expect(html).toContain("rounded-full");
  });

  it("renders the uploaded avatar image when one is passed", () => {
    const html = renderToStaticMarkup(
      <ProfileCard profile={profile()} avatarUrl="data:image/png;base64,abc" />,
    );
    expect(html).toContain("data:image/png;base64,abc");
  });
});
