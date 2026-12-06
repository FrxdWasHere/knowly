/**
 * Item 97: the profile sync that onboarding / Chat / Account share.
 *
 * `profileFieldsFromSettings` is the single mapping from local Settings
 * to a server profile row, and `syncProfileFromSettings` is the upsert.
 * No live Supabase is touched: with no env vars in the test run, social
 * is unconfigured and the sync degrades to `{ ok: false }` without ever
 * reaching the network.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/defaults";
import { profileFieldsFromSettings, syncProfileFromSettings } from "./profiles";

describe("profileFieldsFromSettings (item 97)", () => {
  it("maps local Settings to a profile row, with Scholar as the fallback name", () => {
    const fields = profileFieldsFromSettings({
      ...DEFAULT_SETTINGS,
      displayName: "  ",
      gradeLevel: "Grade 10",
      school: "La Salette",
    });
    expect(fields).toEqual({
      display_name: "Scholar",
      avatar_emoji: DEFAULT_SETTINGS.avatarEmoji,
      avatar_image: null,
      grade_level: "Grade 10",
      school: "La Salette",
      study_reason: "",
      focus_subjects: [],
      daily_goal: 20,
    });
  });

  it("keeps a real display name", () => {
    const fields = profileFieldsFromSettings({ ...DEFAULT_SETTINGS, displayName: " Fred " });
    expect(fields.display_name).toBe("Fred");
  });
});

describe("syncProfileFromSettings (item 97)", () => {
  it("degrades to unavailable without Supabase configured, never throws", async () => {
    const result = await syncProfileFromSettings(DEFAULT_SETTINGS, true);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("unavailable");
  });
});
