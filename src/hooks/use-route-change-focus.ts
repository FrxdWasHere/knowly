import * as React from "react";

/**
 * Route-change focus management (audit D5): SPA navigation remounts
 * <main key={pathname}>, so focus falls to <body> and keyboard/SR
 * users restart from the top with no announcement of the new page.
 * On pathname change (never on first mount) move focus to the new
 * main landmark — unless the user is mid-typing in a field or a
 * dialog is open, where stealing focus would lose their place.
 * preventScroll leaves scroll position to the router's restoration.
 *
 * The last pathname lives at module scope, not in a ref: each
 * authenticated route mounts its own AppPage/AppShell, so a
 * component-local "first render" flag reset on every sibling-route
 * navigation and focus was never moved. Module state survives those
 * remounts (and only resets on a full page load, which is exactly
 * the initial-load case that must not steal focus).
 */
let lastPathname: string | null = null;

export function routeChangeFocusDecision(
  previous: string | null,
  pathname: string,
): "initial" | "same" | "focus" {
  if (previous === null) return "initial";
  return previous === pathname ? "same" : "focus";
}

export function useRouteChangeFocus(pathname: string) {
  React.useEffect(() => {
    const decision = routeChangeFocusDecision(lastPathname, pathname);
    // Consume the navigation even when a guard below blocks the
    // focus move, so a later remount of this same page does not
    // retroactively steal focus.
    lastPathname = pathname;
    if (decision !== "focus") return;
    const active = document.activeElement as HTMLElement | null;
    const typing =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable);
    if (typing || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [pathname]);
}
