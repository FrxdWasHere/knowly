/**
 * Discord-style profile customization (Knowly 5.2.1) — pure logic.
 *
 * References (layout inspiration only, no Discord branding or assets):
 * - Discord support, "Custom Profiles"
 *   (support.discord.com/hc/en-us/articles/4403147417623-Custom-Profiles):
 *   banner across the top, circular avatar overlapping it, display name +
 *   username + badges below, an About Me section (max 190 characters), a
 *   profile theme of primary + accent colours, avatar decorations (a frame
 *   around the avatar), profile effects (an animation covering the whole
 *   profile when viewed), and nameplates (art behind the display name).
 * - Discord's full-profile layout as documented by Drexel CCI and profile
 *   mockups: banner → avatar with status dot → display name / username /
 *   badges → ABOUT ME → current-activity card → MEMBER SINCE → mutual
 *   friends.
 *
 * Knowly differences, all deliberate: every option is FREE for everyone
 * (no Nitro-style paywall, no tiers), the palette is Knowly's own coral /
 * grape theme tokens, and the field set is small — six nullable text
 * columns on `profiles` (see the 5.2.1 migration SQL in the worker
 * report). Nothing here touches the network or the DOM, so it is unit
 * tested in node like the other `*-logic` modules.
 *
 * Graceful degradation: `normalizeProfileCustomization` accepts a partial
 * row (or null) and returns sane defaults for anything missing or
 * invalid, so the card renders fine before the 5.2.1 columns exist.
 */
import type { CSSProperties } from "react";

/** Discord caps About Me at 190 characters; Knowly matches it. */
export const BIO_MAX_LENGTH = 190;

/** A banner image URL must be http(s) and short — no data: / javascript:. */
export const BANNER_URL_MAX_LENGTH = 500;

/** Knowly coral — the default accent, matching the app's primary. */
export const DEFAULT_ACCENT_COLOR = "#e0522e";

export type AvatarFrameId = "none" | "ring" | "gold" | "glow" | "dashed" | "prism";
export type NameplateId = "none" | "tint" | "gradient" | "outline";
export type ProfileEffectId = "none" | "sparkles" | "shimmer" | "aurora";

export interface ProfileCustomization {
  /** About Me bio, "" when unset. Already trimmed, ≤ BIO_MAX_LENGTH. */
  bio: string;
  /**
   * Banner: a preset id from BANNER_PRESETS, or an http(s) image URL.
   * Defaults to "aurora".
   */
  banner: string;
  /** Accent / theme colour, a #rrggbb hex string. */
  themeColor: string;
  avatarFrame: AvatarFrameId;
  nameplate: NameplateId;
  profileEffect: ProfileEffectId;
}

export const DEFAULT_CUSTOMIZATION: ProfileCustomization = {
  bio: "",
  banner: "aurora",
  themeColor: DEFAULT_ACCENT_COLOR,
  avatarFrame: "none",
  nameplate: "none",
  profileEffect: "none",
};

export interface BannerPreset {
  id: string;
  label: string;
  /** CSS background value (flat block + static pattern overlay). */
  background: string;
}

/** Free banner presets (Unslop): flat Paper & Ink blocks with a static
 * pattern overlay — dot grid, margin rules or block stripes. Ids are
 * unchanged so stored profiles keep their pick; only the paint changed.
 * User-uploaded banner images are untouched. */
const dots = (ink: string) => `radial-gradient(${ink} 1.5px, transparent 1.6px) 0 0 / 22px 22px, `;
const rules = (ink: string) =>
  `repeating-linear-gradient(90deg, ${ink} 0 2px, transparent 2px 28px), `;
const stripes = (ink: string) =>
  `repeating-linear-gradient(0deg, ${ink} 0 10px, transparent 10px 26px), `;
const W = "rgba(255,255,255,0.35)";
const K = "rgba(0,0,0,0.18)";

export const BANNER_PRESETS: BannerPreset[] = [
  { id: "aurora", label: "Coral dots", background: `${dots(W)}#e0522e` },
  { id: "sunset", label: "Lemon rules", background: `${rules(K)}#ffe66d` },
  { id: "ocean", label: "Sky dots", background: `${dots(W)}#60a5fa` },
  { id: "forest", label: "Mint stripes", background: `${stripes(K)}#35d399` },
  { id: "berry", label: "Grape dots", background: `${dots(W)}#a855f7` },
  { id: "midnight", label: "Ink rules", background: `${rules(W)}#1b1610` },
  { id: "lemon", label: "Pink stripes", background: `${stripes(W)}#ec4899` },
  { id: "ink", label: "Paper dots", background: `${dots(K)}#f2ede2` },
];

export interface AccentPreset {
  id: string;
  label: string;
  value: string;
}

/** Free theme / accent colours — Knowly coral first, then the set. */
export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "coral", label: "Coral", value: "#e0522e" },
  { id: "grape", label: "Grape", value: "#7c3aed" },
  { id: "ocean", label: "Ocean", value: "#2563eb" },
  { id: "teal", label: "Teal", value: "#0d9488" },
  { id: "leaf", label: "Leaf", value: "#16a34a" },
  { id: "sun", label: "Sun", value: "#d97706" },
  { id: "rose", label: "Rose", value: "#e11d48" },
  { id: "ink", label: "Ink", value: "#57534e" },
];

export interface AvatarFrameOption {
  id: AvatarFrameId;
  label: string;
  description: string;
}

/** Small fixed set of CSS-only avatar frames — no images, no uploads. */
export const AVATAR_FRAMES: AvatarFrameOption[] = [
  { id: "none", label: "None", description: "Plain circular avatar." },
  { id: "ring", label: "Accent ring", description: "A ring in your theme colour." },
  { id: "gold", label: "Gold ring", description: "A double gold ring." },
  { id: "glow", label: "Offset ring", description: "A hard offset ring in your theme colour." },
  { id: "dashed", label: "Dashed ring", description: "A dashed ring in your theme colour." },
  { id: "prism", label: "Segmented ring", description: "Flat colour segments around your avatar." },
];

export interface NameplateOption {
  id: NameplateId;
  label: string;
  description: string;
}

export const NAMEPLATES: NameplateOption[] = [
  { id: "none", label: "None", description: "Plain display name." },
  { id: "tint", label: "Tint", description: "A soft wash of your theme colour behind your name." },
  {
    id: "gradient",
    label: "Block bar",
    description: "A flat block bar in your theme colour behind your name.",
  },
  {
    id: "outline",
    label: "Outline",
    description: "An outlined pill in your theme colour behind your name.",
  },
];

export interface ProfileEffectOption {
  id: ProfileEffectId;
  label: string;
  description: string;
}

export const PROFILE_EFFECTS: ProfileEffectOption[] = [
  { id: "none", label: "None", description: "No effect — a calm, still card." },
  { id: "sparkles", label: "Dot grid", description: "A static dot grid across the banner." },
  { id: "shimmer", label: "Margin rules", description: "Static margin rules across the banner." },
  { id: "aurora", label: "Block stripes", description: "Static block stripes across the banner." },
];

/* ------------------------------------------------------------------ */
/* Validation / normalization                                         */
/* ------------------------------------------------------------------ */

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

/** A banner value is valid when it names a preset or is an http(s) URL. */
export function isValidBannerValue(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (BANNER_PRESETS.some((p) => p.id === value)) return true;
  if (value.length > BANNER_URL_MAX_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeBio(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, BIO_MAX_LENGTH);
}

function isAvatarFrameId(value: unknown): value is AvatarFrameId {
  return (
    typeof value === "string" && (AVATAR_FRAMES as { id: string }[]).some((f) => f.id === value)
  );
}

function isNameplateId(value: unknown): value is NameplateId {
  return typeof value === "string" && (NAMEPLATES as { id: string }[]).some((n) => n.id === value);
}

function isProfileEffectId(value: unknown): value is ProfileEffectId {
  return (
    typeof value === "string" && (PROFILE_EFFECTS as { id: string }[]).some((e) => e.id === value)
  );
}

/**
 * Normalize a (possibly partial, possibly pre-migration) profile row's
 * customization columns into a complete, valid ProfileCustomization.
 * Accepts the snake_case column names; anything missing, mistyped or
 * out of range falls back to the default for that field.
 */
export function normalizeProfileCustomization(
  row:
    | {
        bio?: unknown;
        banner?: unknown;
        theme_color?: unknown;
        avatar_frame?: unknown;
        nameplate?: unknown;
        profile_effect?: unknown;
      }
    | null
    | undefined,
): ProfileCustomization {
  if (!row || typeof row !== "object") return { ...DEFAULT_CUSTOMIZATION };
  return {
    bio: normalizeBio(row.bio),
    banner: isValidBannerValue(row.banner) ? (row.banner as string) : DEFAULT_CUSTOMIZATION.banner,
    themeColor: isValidHexColor(row.theme_color)
      ? (row.theme_color as string).toLowerCase()
      : DEFAULT_CUSTOMIZATION.themeColor,
    avatarFrame: isAvatarFrameId(row.avatar_frame)
      ? row.avatar_frame
      : DEFAULT_CUSTOMIZATION.avatarFrame,
    nameplate: isNameplateId(row.nameplate) ? row.nameplate : DEFAULT_CUSTOMIZATION.nameplate,
    profileEffect: isProfileEffectId(row.profile_effect)
      ? row.profile_effect
      : DEFAULT_CUSTOMIZATION.profileEffect,
  };
}

/* ------------------------------------------------------------------ */
/* Resolvers — customization value -> renderable style                */
/* ------------------------------------------------------------------ */

/**
 * CSS background for the banner: the preset gradient, or the custom
 * image URL (cover, centred). Never returns an attacker-controlled
 * value — anything invalid falls back to the default preset.
 */
export function resolveBannerBackground(banner: string): CSSProperties {
  const preset = BANNER_PRESETS.find((p) => p.id === banner);
  if (preset) return { background: preset.background };
  if (isValidBannerValue(banner)) {
    return {
      backgroundImage: `url("${banner}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  const fallback = BANNER_PRESETS.find((p) => p.id === DEFAULT_CUSTOMIZATION.banner)!;
  return { background: fallback.background };
}

/** Inline style for the display-name nameplate, or null for "none". */
export function resolveNameplateStyle(
  nameplate: NameplateId,
  accent: string,
): CSSProperties | null {
  const color = isValidHexColor(accent) ? accent : DEFAULT_ACCENT_COLOR;
  switch (nameplate) {
    case "tint":
      return {
        backgroundColor: `color-mix(in oklab, ${color} 18%, transparent)`,
        borderRadius: "0.5rem",
        paddingInline: "0.4rem",
        marginInline: "-0.4rem",
      };
    case "gradient":
      // Flat block bar (id kept for stored profiles): solid tint + rule.
      return {
        backgroundColor: `color-mix(in oklab, ${color} 22%, transparent)`,
        boxShadow: `inset 3px 0 0 ${color}`,
        borderRadius: "0.5rem",
        paddingInline: "0.55rem",
        marginInline: "-0.4rem",
      };
    case "outline":
      return {
        border: `1.5px solid ${color}`,
        borderRadius: "9999px",
        paddingInline: "0.5rem",
        marginInline: "-0.5rem",
      };
    case "none":
    default:
      return null;
  }
}

/**
 * Wrapper style for the avatar frame. The wrapper is a padded circle
 * whose own background / border / shadow draws the frame, so the avatar
 * image itself stays a plain circle. Returns null for "none".
 */
export function resolveAvatarFrameStyle(
  frame: AvatarFrameId,
  accent: string,
): CSSProperties | null {
  const color = isValidHexColor(accent) ? accent : DEFAULT_ACCENT_COLOR;
  switch (frame) {
    case "ring":
      return { border: `3px solid ${color}` };
    case "gold":
      return { border: "3px solid #d4a017", outline: "2px solid #f5d76e", outlineOffset: "2px" };
    case "glow":
      // Hard offset ring (id kept): Paper & Ink signature, no glow.
      return { border: `3px solid ${color}`, boxShadow: `3px 3px 0 ${color}` };
    case "dashed":
      return { border: `3px dashed ${color}` };
    case "prism":
      // Segmented flat ring (id kept): hard-stop segments, no blend.
      return {
        background:
          "conic-gradient(#ff6b6b 0 60deg, #ffe66d 60deg 120deg, #35d399 120deg 180deg, #60a5fa 180deg 240deg, #a855f7 240deg 300deg, #ec4899 300deg 360deg)",
        padding: "4px",
      };
    case "none":
    default:
      return null;
  }
}

/** CSS class for the profile-effect overlay, or null for "none". */
export function resolveProfileEffectClass(effect: ProfileEffectId): string | null {
  switch (effect) {
    case "sparkles":
      return "profile-effect profile-effect-sparkles";
    case "shimmer":
      return "profile-effect profile-effect-shimmer";
    case "aurora":
      return "profile-effect profile-effect-aurora";
    case "none":
    default:
      return null;
  }
}
