/**
 * Demo signed-in mode (Knowly 5.2.4, Dec 2026).
 *
 * The demo session is what the dev hatch / demo login loads: Alex Rivera's
 * sample profile plus the offline demo social dataset
 * (`knowly.demo-social.v1`). While it is active the app presents Alex as
 * the signed-in user — friends, profile and conversations come from the
 * local demo blob, and no login prompt, banner or auth gate appears —
 * without any Supabase session and without a single network call.
 *
 * There is no separate session flag: the session IS the stored demo
 * dataset. `isDemoSessionStored()` is the sync half of the check; the
 * auth layer pairs it with "no real Supabase session" (see
 * `AuthContextValue.isDemoSession`). Ending the session removes the
 * dataset, so the app falls back to the plain signed-out state.
 *
 * Real signed-in users are unaffected: a Supabase session always wins
 * over the demo dataset (the social guards already enforce that), and
 * the demo blob is never uploaded anywhere.
 */
import {
  clearDemoSocial,
  getDemoSocial,
  hasDemoSocial,
} from "./social/demo-social";
import type { SocialProfile } from "./social/types";

/** Fired on `window` whenever the demo session starts or ends in this tab. */
export const DEMO_SESSION_CHANGED_EVENT = "knowly:demo-session-changed";

/** Tell live listeners (notably the AuthProvider) to re-read the demo state. */
export function notifyDemoSessionChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(DEMO_SESSION_CHANGED_EVENT));
}

/** Sync check: is a demo dataset stored? (No session check — pair with the auth session.) */
export function isDemoSessionStored(): boolean {
  return hasDemoSocial();
}

/** The demo user's profile (Alex Rivera), or null when no demo dataset is stored. */
export function getDemoSessionProfile(): SocialProfile | null {
  return getDemoSocial()?.me ?? null;
}

/**
 * End the demo session: remove the demo dataset and notify listeners.
 * The local library (decks, courses, progress) is untouched — exactly
 * like signing out of a real account, the device keeps its local data.
 * A no-op when no demo dataset is stored.
 */
export function exitDemoSession(): void {
  clearDemoSocial();
  notifyDemoSessionChanged();
}
