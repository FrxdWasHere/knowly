/**
 * `.env.example` guard (#119) + self-hosted fonts guard (#115).
 *
 * Setup used to mean hunting variable names through the README; the
 * template is the copy-one-file path now. The fonts guard pins the
 * offline-fonts change: brand fonts come from @fontsource, and no
 * Google Fonts link may creep back into the document head.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ENV_EXAMPLE = new URL("../.env.example", import.meta.url);
const README = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const STYLES = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const ROOT = readFileSync(new URL("./routes/__root.tsx", import.meta.url), "utf8");

describe(".env.example (#119)", () => {
  it("exists and lists the Supabase vars + dev hatch password, all empty", () => {
    expect(existsSync(ENV_EXAMPLE)).toBe(true);
    const text = readFileSync(ENV_EXAMPLE, "utf8");
    for (const key of [
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_DEV_HATCH_PASSWORD",
      "VITE_ENABLE_DEV_HATCH",
      "VITE_TENOR_API_KEY",
      "VITE_VAPID_PUBLIC_KEY",
    ]) {
      // Empty value, no secret committed.
      expect(text).toMatch(new RegExp(`^${key}=$`, "m"));
    }
  });

  it("has no filled-in values anywhere (SEC-26)", () => {
    const text = readFileSync(ENV_EXAMPLE, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trimEnd();
      if (/^[A-Z_]+=/.test(line)) expect(line).toMatch(/^[A-Z_]+=$/);
    }
  });

  it("is linked from the README's Supabase section", () => {
    expect(README).toContain(".env.example");
  });
});

describe("self-hosted fonts (#115)", () => {
  it("imports the brand fonts from @fontsource (same weights as before)", () => {
    for (const weightFile of [
      "@fontsource/space-grotesk/500.css",
      "@fontsource/space-grotesk/600.css",
      "@fontsource/space-grotesk/700.css",
      "@fontsource/dm-sans/400.css",
      "@fontsource/dm-sans/500.css",
      "@fontsource/dm-sans/700.css",
      "@fontsource/jetbrains-mono/400.css",
      "@fontsource/jetbrains-mono/500.css",
    ]) {
      expect(STYLES).toContain(`@import "${weightFile}"`);
    }
  });

  it("has no Google Fonts link in the document head", () => {
    expect(ROOT).not.toContain("fonts.googleapis.com");
    expect(ROOT).not.toContain("fonts.gstatic.com");
  });
});
