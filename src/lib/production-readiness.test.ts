/**
 * Production-readiness guards (audit 13 Dec 2026): the public surface
 * stays exactly `/`, `/privacy`, `/terms`; auth/account/share/app routes
 * stay noindex; social previews use the absolute 1200×630 card; the
 * unconfirmed @knowlyapp handle stays out of metadata; reduced motion
 * actually stops infinite animations.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONTACT_ISSUES_URL,
  NOINDEX_META,
  OG_IMAGE_URL,
  SITE_ORIGIN,
  canonicalUrl,
  socialImageMeta,
} from "@/lib/site-metadata";

const read = (path: string) => readFileSync(path, "utf8");

describe("site metadata constants", () => {
  it("uses absolute URLs for canonical and social image", () => {
    expect(canonicalUrl("/")).toBe(`${SITE_ORIGIN}/`);
    expect(canonicalUrl("/privacy")).toBe(`${SITE_ORIGIN}/privacy`);
    expect(OG_IMAGE_URL).toBe(`${SITE_ORIGIN}/og-image.png`);
    const meta = socialImageMeta();
    expect(meta).toContainEqual({ property: "og:image", content: OG_IMAGE_URL });
    expect(meta).toContainEqual({ property: "og:image:width", content: "1200" });
    expect(meta).toContainEqual({ property: "og:image:height", content: "630" });
    expect(meta.some((m) => "property" in m && m.property === "og:image:alt")).toBe(true);
  });

  it("noindex directive keeps routes out of indexes but followable", () => {
    expect(NOINDEX_META).toEqual({ name: "robots", content: "noindex, follow" });
  });

  it("contact channel is the public GitHub issue tracker", () => {
    expect(CONTACT_ISSUES_URL).toBe("https://github.com/FrxdWasHere/knowly/issues");
  });
});

describe("robots.txt and sitemap.xml", () => {
  const robots = read("public/robots.txt");
  const sitemap = read("public/sitemap.xml");

  it("sitemap lists only the three public pages", () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      `${SITE_ORIGIN}/`,
      `${SITE_ORIGIN}/privacy`,
      `${SITE_ORIGIN}/terms`,
    ]);
  });

  it("robots allows public pages and disallows auth/account/share/app", () => {
    expect(robots).toContain("Allow: /$");
    expect(robots).toContain("Allow: /privacy");
    expect(robots).toContain("Allow: /terms");
    for (const path of [
      "/login",
      "/auth/",
      "/account",
      "/share/",
      "/share-preview/",
      "/dashboard",
      "/chat",
      "/settings",
    ]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
  });
});

describe("route heads", () => {
  it("root head has no stale positioning, relative og:image, or @knowlyapp", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).not.toContain("AI-generated JSON question banks");
    expect(root).not.toContain('content: "@knowlyapp"');
    expect(root).not.toContain('"/favicon.png"');
    expect(root).toContain("og:site_name");
    expect(root).toContain("socialImageMeta()");
    expect(root).toContain('href: "/apple-touch-icon.png"');
    expect(root).toContain('sizes: "180x180"');
  });

  it("public pages declare canonical URLs", () => {
    expect(read("src/routes/index.tsx")).toContain('canonicalUrl("/")');
    expect(read("src/routes/privacy.tsx")).toContain('canonicalUrl("/privacy")');
    expect(read("src/routes/terms.tsx")).toContain('canonicalUrl("/terms")');
  });

  it("login, auth, account, share, and app routes are noindex", () => {
    for (const path of [
      "src/routes/login.tsx",
      "src/routes/account.tsx",
      "src/routes/auth.callback.tsx",
      "src/routes/auth.reset-password.tsx",
      "src/routes/share.$token.tsx",
      "src/routes/share-preview.$previewId.tsx",
      "src/routes/_authenticated/route.tsx",
    ]) {
      expect(read(path), path).toContain("NOINDEX_META");
    }
  });

  it("auth callback has a title", () => {
    expect(read("src/routes/auth.callback.tsx")).toContain("Signing you in — Knowly");
  });
});

describe("reduced motion", () => {
  it("CSS rule stops infinite animations instead of flicker-looping them", () => {
    const css = read("src/styles.css");
    const block = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toContain("animation-iteration-count: 1 !important");
    expect(block).toContain("scroll-behavior: auto !important");
  });

  it("no imperative smooth scroll bypasses the preference helper", () => {
    for (const path of [
      "src/routes/_authenticated/chat.tsx",
      "src/components/social/chat-view.tsx",
      "src/components/app-shell.tsx",
    ]) {
      const src = read(path);
      expect(src, path).not.toContain('behavior: "smooth"');
      expect(src, path).toContain("smoothScrollBehavior()");
    }
  });
});

describe("feedback states", () => {
  it("hydration gate announces itself", () => {
    const src = read("src/components/app-page.tsx");
    expect(src).toContain('role="status"');
    expect(src).toContain("Loading your study space");
  });

  it("chat attach failure preserves the typed caption", () => {
    const src = read("src/routes/_authenticated/chat.tsx");
    expect(src).toContain("if (sent) {");
  });

  it("settings name/school inputs are labelled with a focus ring", () => {
    const src = read("src/routes/_authenticated/settings.tsx");
    expect(src).toContain('htmlFor="settings-display-name"');
    expect(src).toContain('htmlFor="settings-school"');
    expect(src).toContain("focus-visible:ring-2");
  });

  it("contact link appears in landing, login, and legal footers", () => {
    for (const path of [
      "src/routes/index.tsx",
      "src/routes/login.tsx",
      "src/components/legal-page.tsx",
    ]) {
      expect(read(path), path).toContain("CONTACT_ISSUES_URL");
    }
  });
});
