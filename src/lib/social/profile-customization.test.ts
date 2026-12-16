/**
 * Profile customization logic tests (Knowly 5.2.1).
 *
 * Pure module, node environment — no DOM, no Supabase. Covers defaults
 * and validation: a pre-migration row (columns absent) must degrade to
 * defaults, and hostile or out-of-range values must never reach a style.
 */
import { describe, expect, it } from "vitest";
import {
  ACCENT_PRESETS,
  AVATAR_FRAMES,
  BANNER_PRESETS,
  BIO_MAX_LENGTH,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_CUSTOMIZATION,
  NAMEPLATES,
  PROFILE_EFFECTS,
  isValidBannerValue,
  isValidHexColor,
  normalizeBio,
  normalizeProfileCustomization,
  resolveAvatarFrameStyle,
  resolveBannerBackground,
  resolveNameplateStyle,
  resolveProfileEffectClass,
} from "./profile-customization";

describe("normalizeProfileCustomization", () => {
  it("returns defaults for a null row (pre-migration: columns do not exist yet)", () => {
    expect(normalizeProfileCustomization(null)).toEqual(DEFAULT_CUSTOMIZATION);
    expect(normalizeProfileCustomization(undefined)).toEqual(DEFAULT_CUSTOMIZATION);
    expect(normalizeProfileCustomization({})).toEqual(DEFAULT_CUSTOMIZATION);
  });

  it("keeps a fully valid row verbatim", () => {
    const row = {
      bio: "Spelling nerd, Grade 10.",
      banner: "ocean",
      theme_color: "#2563EB",
      avatar_frame: "gold",
      nameplate: "gradient",
      profile_effect: "shimmer",
    };
    expect(normalizeProfileCustomization(row)).toEqual({
      bio: "Spelling nerd, Grade 10.",
      banner: "ocean",
      themeColor: "#2563eb",
      avatarFrame: "gold",
      nameplate: "gradient",
      profileEffect: "shimmer",
    });
  });

  it("falls back per field when a value is unknown or mistyped", () => {
    const row = {
      bio: 42,
      banner: "not-a-preset",
      theme_color: "red",
      avatar_frame: "diamond",
      nameplate: "glitter",
      profile_effect: "fireworks",
    };
    expect(normalizeProfileCustomization(row)).toEqual(DEFAULT_CUSTOMIZATION);
  });

  it("accepts a banner image URL but rejects non-http schemes", () => {
    expect(normalizeProfileCustomization({ banner: "https://example.com/banner.png" }).banner).toBe(
      "https://example.com/banner.png",
    );
    expect(normalizeProfileCustomization({ banner: "javascript:alert(1)" }).banner).toBe(
      DEFAULT_CUSTOMIZATION.banner,
    );
    expect(normalizeProfileCustomization({ banner: "data:image/png;base64,aaaa" }).banner).toBe(
      DEFAULT_CUSTOMIZATION.banner,
    );
  });
});

describe("bio", () => {
  it("trims and caps at 190 characters, like Discord's About Me", () => {
    expect(BIO_MAX_LENGTH).toBe(190);
    expect(normalizeBio("  hello  ")).toBe("hello");
    expect(normalizeBio("x".repeat(250)).length).toBe(190);
    expect(normalizeBio(null)).toBe("");
    expect(normalizeBio(undefined)).toBe("");
  });
});

describe("validators", () => {
  it("accepts only #rrggbb hex colours", () => {
    expect(isValidHexColor("#e0522e")).toBe(true);
    expect(isValidHexColor("#E0522E")).toBe(true);
    expect(isValidHexColor("red")).toBe(false);
    expect(isValidHexColor("#fff")).toBe(false);
    expect(isValidHexColor("#e0522e00")).toBe(false);
    expect(isValidHexColor(null)).toBe(false);
  });

  it("accepts preset ids and http(s) banner URLs only", () => {
    expect(isValidBannerValue("aurora")).toBe(true);
    expect(isValidBannerValue("https://example.com/b.png")).toBe(true);
    expect(isValidBannerValue("http://example.com/b.png")).toBe(true);
    expect(isValidBannerValue("ftp://example.com/b.png")).toBe(false);
    expect(isValidBannerValue("")).toBe(false);
    expect(isValidBannerValue("x".repeat(501))).toBe(false);
  });
});

describe("resolvers", () => {
  it("resolves a preset banner to a flat block + pattern and a URL banner to a cover image", () => {
    expect(resolveBannerBackground("ocean").background).toContain("#60a5fa");
    expect(resolveBannerBackground("ocean").background).not.toContain("120deg");
    const url = resolveBannerBackground("https://example.com/b.png");
    expect(url.backgroundImage).toContain("https://example.com/b.png");
    expect(url.backgroundSize).toBe("cover");
    expect(resolveBannerBackground("nope").background).toBe(
      BANNER_PRESETS.find((p) => p.id === DEFAULT_CUSTOMIZATION.banner)!.background,
    );
  });

  it("returns null styles for 'none' frame / nameplate / effect", () => {
    expect(resolveAvatarFrameStyle("none", "#e0522e")).toBeNull();
    expect(resolveNameplateStyle("none", "#e0522e")).toBeNull();
    expect(resolveProfileEffectClass("none")).toBeNull();
  });

  it("builds a frame from the accent colour and falls back on a bad accent", () => {
    const ring = resolveAvatarFrameStyle("ring", "#2563eb");
    expect(ring?.border).toContain("#2563eb");
    expect(resolveAvatarFrameStyle("ring", "not-a-colour")?.border).toContain(DEFAULT_ACCENT_COLOR);
    expect(resolveAvatarFrameStyle("gold", "#2563eb")?.border).toContain("#d4a017");
    expect(resolveNameplateStyle("tint", "#2563eb")?.backgroundColor).toContain("#2563eb");
    expect(resolveProfileEffectClass("sparkles")).toContain("profile-effect-sparkles");
    expect(resolveProfileEffectClass("aurora")).toContain("profile-effect-aurora");
  });
});

describe("option catalogues", () => {
  it("ships a small fixed set of free options with unique ids", () => {
    for (const list of [
      BANNER_PRESETS,
      ACCENT_PRESETS,
      AVATAR_FRAMES,
      NAMEPLATES,
      PROFILE_EFFECTS,
    ]) {
      const ids = list.map((o) => o.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBeGreaterThan(1);
    }
    expect(BANNER_PRESETS).toHaveLength(8);
    expect(ACCENT_PRESETS).toHaveLength(8);
    expect(AVATAR_FRAMES).toHaveLength(6);
    expect(NAMEPLATES).toHaveLength(4);
    expect(PROFILE_EFFECTS).toHaveLength(4);
    expect(ACCENT_PRESETS[0].value).toBe(DEFAULT_ACCENT_COLOR);
  });
});
