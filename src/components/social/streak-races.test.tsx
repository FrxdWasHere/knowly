/**
 * Streak race winner-line verified-badge tests.
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so the
 * card is rendered with react-dom/server's renderToStaticMarkup — effects
 * (day loading, re-evaluation) never run, but the completed winner line
 * renders from props alone.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RaceCard } from "./streak-races";
import type { SocialProfile, StreakRace } from "@/lib/social/types";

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

const race: StreakRace = {
  id: "race-1",
  player_a_id: "user-a",
  player_b_id: "user-b",
  duration_days: 7,
  status: "completed",
  started_at: "2026-11-24T00:00:00Z",
  ends_at: "2026-12-01T00:00:00Z",
  winner_id: "user-b",
  created_at: "2026-11-24T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const noop = () => undefined;

function badgeCount(html: string): number {
  return html.split('aria-label="Verified by Knowly&#x27;s operator"').length - 1;
}

describe("RaceCard winner line verified badge", () => {
  it("shows the verified check on the winner line when the winner is verified", () => {
    const profiles = new Map([["user-b", profile({ is_verified: true })]]);
    const html = renderToStaticMarkup(
      <RaceCard race={race} myId="user-a" profiles={profiles} onChanged={noop} />,
    );
    expect(html).toContain("Jade");
    expect(html).toContain("won the race.");
    // One badge from the opponent ProfileChip in the header, one from the
    // winner line itself.
    expect(badgeCount(html)).toBe(2);
  });

  it("shows no check when the winner is unverified", () => {
    const profiles = new Map([["user-b", profile({ is_verified: false })]]);
    const html = renderToStaticMarkup(
      <RaceCard race={race} myId="user-a" profiles={profiles} onChanged={noop} />,
    );
    expect(html).toContain("Jade");
    expect(html).toContain("won the race.");
    expect(html).not.toContain("Verified by Knowly's operator");
  });
});
