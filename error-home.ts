/**
 * Where the shared error page's "Go home" should send the user.
 *
 * A signed-in (or demo / local-account) user who hits a crash inside
 * the app must land back on their dashboard, not the marketing
 * landing page — Fred reported exactly that dead end from Friends
 * (15 Dec 2026). Only a genuinely signed-out visitor on a public
 * page goes to the landing page.
 *
 * This is a pure function over plain signals so it can be unit
 * tested; the error boundary reads the signals synchronously from
 * localStorage because it renders outside the auth provider.
 */
export interface ErrorHomeSignals {
  /** Current pathname, when known. */
  pathname?: string | null;
  /** A Supabase session token is stored on this device. */
  hasSupabaseSession?: boolean;
  /** The offline demo dataset is stored (demo session). */
  hasDemoSession?: boolean;
  /** Local library state exists (local account / returning user). */
  hasLocalState?: boolean;
}

/**
 * Non-sensitive localStorage marker written whenever local library
 * state is saved (see src/lib/storage.ts). The state itself lives in
 * IndexedDB, which the synchronous error-page check cannot read, so
 * this marker is the sync signal that a local account exists here.
 */
export const LOCAL_STATE_MARKER_KEY = "knowly.has-local-state.v1";

/** Public routes where a signed-out visitor belongs on the landing page. */
const PUBLIC_PATHS = new Set(["/", "/login", "/privacy", "/terms"]);

export function resolveErrorHomeHref(signals: ErrorHomeSignals): "/dashboard" | "/" {
  if (signals.hasSupabaseSession || signals.hasDemoSession || signals.hasLocalState) {
    return "/dashboard";
  }
  const pathname = signals.pathname ?? "";
  // A crash on any in-app route means the user was already inside
  // the app (signed in, demo, or local) even if storage reads fail.
  if (pathname && !PUBLIC_PATHS.has(pathname)) return "/dashboard";
  return "/";
}

/**
 * Read the signals from localStorage. Presence of keys only — never
 * parse or expose token values. Any storage failure (private mode,
 * quota, disabled storage) degrades to pathname-only routing.
 */
export function readErrorHomeSignals(): ErrorHomeSignals {
  const signals: ErrorHomeSignals = {
    pathname: typeof window !== "undefined" ? window.location.pathname : null,
  };
  try {
    const storage = window.localStorage;
    signals.hasDemoSession = storage.getItem("knowly.demo-social.v1") !== null;
    signals.hasLocalState =
      storage.getItem("studyforge.state.v1") !== null ||
      storage.getItem(LOCAL_STATE_MARKER_KEY) !== null;
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
        signals.hasSupabaseSession = storage.getItem(key) !== null;
        break;
      }
    }
  } catch {
    // Storage unavailable — pathname signal still applies.
  }
  return signals;
}

/**
 * True when the error looks like a stale-bundle chunk failure: the
 * tab was open across a deploy and a lazy route chunk no longer
 * exists. Reloading once fetches the current bundle and fixes it;
 * showing the generic error page does not.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /chunkloaderror|failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|failed to load module script/i.test(
    message,
  );
}
