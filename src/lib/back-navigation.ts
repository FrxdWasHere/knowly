/**
 * Bug-bash-1 bug 7: the "Back to Knowly" button must return to the last
 * page in router history, falling back to /dashboard when there is no
 * previous in-app page (e.g. the user landed directly on the page).
 *
 * The decision is a pure function of `router.history.canGoBack()` so it
 * can be unit-tested without a router harness. The caller is responsible
 * for performing the navigation: `router.history.back()` for "back", or
 * `navigate({ to })` for the fallback.
 */
export type BackNavigationTarget = { kind: "back" } | { kind: "fallback"; to: "/dashboard" };

export const BACK_TO_KNOWLY_FALLBACK = "/dashboard" as const;

export function resolveBackNavigation(canGoBack: boolean): BackNavigationTarget {
  return canGoBack ? { kind: "back" } : { kind: "fallback", to: BACK_TO_KNOWLY_FALLBACK };
}
