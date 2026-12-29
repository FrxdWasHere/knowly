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
  hasStoredAuthSession,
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

/**
 * Demo network gate: a stored demo dataset with no stored Supabase
 * session must not connect to the internet at all. While this holds,
 * the auth layer skips Supabase init entirely (no getSession, no
 * onAuthStateChange, no token refresh) and social guards answer
 * synchronously from localStorage. A stored session (even expired)
 * disables the gate: the real account takes precedence and the demo
 * blob is cleared on the resulting auth event. Residual network the
 * gate does not cover: the app shell itself (service-worker update
 * checks / idle fill, navigation) and surfaces with no demo mirror
 * (public library, live rooms) — those keep their graceful-offline
 * behaviour.
 */
export function isDemoNetworkGateActive(): boolean {
  return hasDemoSocial() && !hasStoredAuthSession();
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

/**
 * Item 96: a demo dataset must never survive a real account event. The
 * blob is only dormant while a Supabase session exists
 * (`isDemoSocialActive()` is false then), so without this it comes back
 * the moment the real account signs out — Alex's fake friends and chats
 * reappearing after real use, and leaking across accounts on a shared
 * device. Called from the AuthProvider's auth-state listener:
 *
 * - SIGNED_IN: a real session just appeared; any stored demo dataset
 *   is stale demo data from before the sign-in — drop it.
 * - SIGNED_OUT: the real session just ended; a dataset stored while
 *   signed in (for example loaded from the dev hatch mid-session)
 *   would otherwise resurrect the demo on the next load.
 *
 * Other events (INITIAL_SESSION, TOKEN_REFRESHED, PASSWORD_RECOVERY,
 * USER_UPDATED) leave the dataset alone: a returning signed-out user
 * with a demo dataset is still in their demo session, and a token
 * refresh is not an account change.
 */
export function clearDemoSocialOnRealAuthEvent(event: "SIGNED_IN" | "SIGNED_OUT" | string): void {
  if (event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
  if (hasDemoSocial()) exitDemoSession();
}
