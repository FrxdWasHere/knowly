import * as React from "react";

/**
 * Route-change focus management (audit D5): SPA navigation remounts
 * <main key={pathname}>, so focus falls to <body> and keyboard/SR
 * users restart from the top with no announcement of the new page.
 * On pathname change (never on first mount) move focus to the new
 * main landmark — unless the user is mid-typing in a field or a
 * dialog is open, where stealing focus would lose their place.
 * preventScroll leaves scroll position to the router's restoration.
 */
export function useRouteChangeFocus(pathname: string) {
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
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
