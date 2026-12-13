/**
 * Public-site metadata constants (production-readiness audit, 13 Dec 2026).
 *
 * One home for the canonical origin, the social-preview image, and the
 * noindex directive so route heads cannot drift apart. The public,
 * indexable surface is exactly `/`, `/privacy`, and `/terms` (mirrored in
 * `public/sitemap.xml` and `public/robots.txt`); everything else —
 * login, auth, account, share links, and the app subtree — is noindex.
 * Indexing hygiene is not access control: share tokens stay secret
 * because they are unguessable, not because crawlers are told to skip.
 */

export const SITE_ORIGIN = "https://sols-knowly.vercel.app";
export const SITE_NAME = "Knowly";

/** Branded 1200×630 social card in `public/`, generated from the logo. */
export const OG_IMAGE_PATH = "/og-image.png";
export const OG_IMAGE_URL = `${SITE_ORIGIN}${OG_IMAGE_PATH}`;
export const OG_IMAGE_WIDTH = "1200";
export const OG_IMAGE_HEIGHT = "630";
export const OG_IMAGE_ALT = "Knowly — a study app that gets you. Free, with no subscription.";

/** Public contact channel: the project's GitHub issue tracker. */
export const CONTACT_ISSUES_URL = "https://github.com/FrxdWasHere/knowly/issues";

/**
 * Meta entry that keeps a route out of search indexes while still
 * letting crawlers follow links out of it (e.g. to /privacy).
 */
export const NOINDEX_META = { name: "robots", content: "noindex, follow" } as const;

/** Absolute canonical URL for a public path such as `/privacy`. */
export function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;
}

/**
 * Shared Open Graph / Twitter image entries. Absolute URLs are required:
 * several preview scrapers ignore relative `og:image` values.
 */
export function socialImageMeta() {
  return [
    { property: "og:image", content: OG_IMAGE_URL },
    { property: "og:image:width", content: OG_IMAGE_WIDTH },
    { property: "og:image:height", content: OG_IMAGE_HEIGHT },
    { property: "og:image:alt", content: OG_IMAGE_ALT },
    { name: "twitter:image", content: OG_IMAGE_URL },
    { name: "twitter:image:alt", content: OG_IMAGE_ALT },
  ];
}
