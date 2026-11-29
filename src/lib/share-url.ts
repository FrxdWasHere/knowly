/**
 * Share-link base URL resolution.
 *
 * Bug-bash-1 bug 4: sharing from the desktop app produces broken links
 * because the app is served from localhost, so `window.location.origin`
 * is not a URL anyone else can open. Desktop shares must use the
 * hardcoded production base URL instead. Web sharing keeps using
 * `window.location.origin` (preservation requirement 3.3).
 */

/** Production base URL used for share links generated in the desktop app. */
export const DESKTOP_SHARE_BASE_URL = "https://sols-knowly.vercel.app";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether the app is running as the Tauri desktop app (or otherwise on a
 * local origin). Detection mirrors the codebase's existing desktop check
 * (`window.__TAURI_INTERNALS__` in `src/components/app-install.tsx`) and
 * additionally treats loopback hostnames as desktop/local, since the
 * desktop app is served from localhost and a localhost share link is
 * broken for everyone else regardless of how the app was launched.
 */
export function isDesktopEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  const tauriWindow = window as Window & { __TAURI_INTERNALS__?: unknown };
  if (Boolean(tauriWindow.__TAURI_INTERNALS__)) return true;
  return LOCAL_HOSTNAMES.has(window.location.hostname);
}

/** Base URL share links should be built on: hardcoded for desktop, current origin for web. */
export function getShareBaseUrl(): string {
  if (typeof window === "undefined") return "";
  return isDesktopEnvironment() ? DESKTOP_SHARE_BASE_URL : window.location.origin;
}

/** Full `/share/<identifier>` URL, or "" when there is no identifier (or no window). */
export function buildShareUrl(identifier: string | null | undefined): string {
  if (!identifier) return "";
  const baseUrl = getShareBaseUrl();
  if (!baseUrl) return "";
  return `${baseUrl}/share/${identifier}`;
}
