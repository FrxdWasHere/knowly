/**
 * Skip link (WCAG 2.4.1 Bypass Blocks): first tab stop on a page,
 * visible only on focus, jumps keyboard/screen-reader users past the
 * navigation straight to <main id="main-content" tabIndex={-1}>.
 *
 * AppShell mounts this for authenticated routes. Public routes that
 * render outside AppShell (landing, login, account, legal, share)
 * should mount it as their first element too, with their <main>
 * carrying id="main-content" and tabIndex={-1} — see the mount
 * snippet in the accessibility implementer report; __root.tsx is
 * owned by another implementer in this wave, so it is not wired
 * there from here.
 */
export function SkipLink({ targetId = "main-content" }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:border focus:border-border focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:shadow-float"
    >
      Skip to main content
    </a>
  );
}
