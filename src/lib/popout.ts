/**
 * Pop-out windows: open the current page in a small standalone browser
 * window (`?popup=1`), whose shell is stripped down to just the page
 * (see AppShell's popup carve-out in `src/components/app-shell.tsx`).
 *
 * Many routes whitelist search params via TanStack Router
 * `validateSearch`, so unknown keys are dropped from parsed search —
 * the popup flag is therefore read from RAW `window.location.search`,
 * never from the router's parsed search.
 */
import { isDesktopApp } from "@/store/auth";

/** Search-param key marking a window as a pop-out. */
export const POPUP_SEARCH_PARAM = "popup";
/** Search-param value marking a window as a pop-out. */
export const POPUP_SEARCH_VALUE = "1";

/** Features string for the pop-out `window.open` call. */
export const POPUP_WINDOW_FEATURES = "popup=1,width=1100,height=800";

/**
 * Desktop pop-out is DISABLED by default pending native-window work.
 * Spike verdict (8 Dec 2026): Tauri 2.11.3 denies `window.open` by
 * default with no `on_new_window` handler (deny is the default; 2.13
 * added the `onNewWindow` config option, which Knowly doesn't have), so
 * on desktop the call returns `null` and nothing opens — a dead button.
 * The system-browser fallback isn't wired (no frontend shell-plugin
 * import) and would be a dead `tauri://localhost` link anyway, since
 * desktop serves from the asset protocol. The only good outcome
 * (shared-profile in-app window) needs native work (`@tauri-apps/api`
 * WebviewWindow + capability entries) — a follow-up, not this PR.
 * Flip this to `true` once that native work lands.
 */
export const POPOUT_DESKTOP_ENABLED = false;

/**
 * Whether the app is running inside the Tauri desktop webview.
 * Delegates to the strict check in `src/store/auth.tsx` — deliberately
 * NOT the looser `isDesktopEnvironment` from `src/lib/share-url.ts`,
 * which also treats a plain localhost browser as desktop and would
 * wrongly disable pop-out there.
 */
export function isTauriDesktop(): boolean {
  return isDesktopApp();
}

/**
 * Whether popping the current page out into its own window is
 * supported in this environment. Desktop is gated off by
 * `POPOUT_DESKTOP_ENABLED` (see above); the web always supports it.
 */
export function isPopoutSupported(): boolean {
  return POPOUT_DESKTOP_ENABLED || !isDesktopApp();
}

/** Whether this window is a pop-out (`?popup=1` in the raw query string). */
export function isPopupWindow(): boolean {
  if (typeof window === "undefined") return false;
  return (
    new URLSearchParams(window.location.search).get(POPUP_SEARCH_PARAM) === POPUP_SEARCH_VALUE
  );
}

/**
 * Absolute URL for the pop-out of the current page (or of `href`,
 * resolved against the current origin), with `popup=1` added to its
 * search params. Returns "" when there is no window (SSR/tests).
 */
export function buildPopupUrl(href?: string): string {
  if (typeof window === "undefined") return "";
  const url = href ? new URL(href, window.location.origin) : new URL(window.location.href);
  url.searchParams.set(POPUP_SEARCH_PARAM, POPUP_SEARCH_VALUE);
  return url.toString();
}

/**
 * Open the current page (or `href`) in a pop-out window. Must be called
 * from a click handler or the browser may block it. Returns the window
 * ref, or `null` when pop-out is unsupported here (desktop) or the
 * browser blocked the popup. This is the choke point: no caller can
 * bypass the desktop gate.
 */
export function openPopupWindow(href?: string): Window | null {
  if (!isPopoutSupported()) return null;
  if (typeof window === "undefined") return null;
  return window.open(buildPopupUrl(href), "_blank", POPUP_WINDOW_FEATURES);
}
