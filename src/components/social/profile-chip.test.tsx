/**
 * Verified-badge chip tests.
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * chip is rendered with react-dom/server's renderToStaticMarkup — the
 * chip reads its `profiles` prop directly and needs no effects to render.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileChip } from "./profile-chip";
import type { SocialProfile } from "@/lib/social/types";

const profile = (overrides: Partial<SocialProfile> = {}): SocialProfile => ({
  id: "user-b",
  username: "jade",
  display_name: "Jade",
  avatar_emoji: "🌊",
  avatar_image: null,
  is_verified: false,
  total_xp: 120,
  current_streak: 5,
  longest_streak: 9,
  grade_level: "Grade 10",
  school: "",
  created_at: "2026-11-30T00:00:00Z",
  updated_at: "2026-11-30T00:00:00Z",
  ...overrides,
});

describe("ProfileChip verified badge", () => {
  it("shows the verified check next to the name for a verified profile", () => {
    const profiles = new Map([["user-b", profile({ is_verified: true })]]);
    const html = renderToStaticMarkup(<ProfileChip profiles={profiles} userId="user-b" />);
    expect(html).toContain("Jade");
    expect(html).toContain('aria-label="Verified by Knowly&#x27;s operator"');
    expect(html).toContain("Verified by Knowly&#x27;s operator");
  });

  it("shows no check for an unverified profile", () => {
    const profiles = new Map([["user-b", profile({ is_verified: false })]]);
    const html = renderToStaticMarkup(<ProfileChip profiles={profiles} userId="user-b" />);
    expect(html).toContain("Jade");
    expect(html).not.toContain("Verified by Knowly's operator");
  });

  it("shows no check while the profile row has not loaded", () => {
    const html = renderToStaticMarkup(<ProfileChip profiles={new Map()} userId="user-b" />);
    expect(html).toContain("Someone");
    expect(html).not.toContain("Verified by Knowly's operator");
  });
});
