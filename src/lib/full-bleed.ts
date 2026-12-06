/**
 * Full-bleed routes — pages that take over the whole content area.
 *
 * A full-bleed route renders edge-to-edge: the app shell gives its
 * `<main>` no padding and skips the footer, so the page itself owns
 * the entire area below the header (and the mobile nav). Chat is the
 * first one: its message list, thread list and room panes already
 * scroll internally, so the page fills the viewport exactly by flex
 * instead of approximating it with negative margins and a
 * viewport-height calc (the old approach — it never quite reached the
 * edges, and the footer + un-cancelled bottom padding framed it).
 */
export const FULL_BLEED_ROUTES = ["/chat"] as const;

export function isFullBleedRoute(pathname: string): boolean {
  return (FULL_BLEED_ROUTES as readonly string[]).includes(pathname);
}
