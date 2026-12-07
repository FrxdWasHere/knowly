/**
 * In-app update prompt + offline banner (report item 146).
 *
 * Open tabs used to run stale code forever, and there was no visible
 * offline state — the app just quietly stopped syncing when the network
 * dropped. This module is the state machine behind both: a new service
 * worker taking over (`controllerchange`) means a new version is ready,
 * and the browser's `online`/`offline` events drive the banner.
 *
 * Kept as a pure reducer so the transitions are unit-testable; the
 * component in `src/components/app-status-banners.tsx` wires the real
 * browser events into it.
 */
export interface AppStatusState {
  /** True while the browser reports no network. */
  offline: boolean;
  /** True once a newer service worker has taken control. */
  updateReady: boolean;
  /** Set when the user dismisses the update toast without reloading. */
  updateDismissed: boolean;
}

export const INITIAL_APP_STATUS: AppStatusState = {
  offline: false,
  updateReady: false,
  updateDismissed: false,
};

export type AppStatusEvent =
  | { type: "went-offline" }
  | { type: "went-online" }
  | { type: "update-ready" }
  | { type: "update-dismissed" }
  | { type: "reloaded" };

export function appStatusReducer(state: AppStatusState, event: AppStatusEvent): AppStatusState {
  switch (event.type) {
    case "went-offline":
      return { ...state, offline: true };
    case "went-online":
      return { ...state, offline: false };
    case "update-ready":
      // A fresh install also fires controllerchange with no previous
      // worker; the component only dispatches this when a worker was
      // already controlling the page, so "ready" always means "newer".
      return { ...state, updateReady: true, updateDismissed: false };
    case "update-dismissed":
      return { ...state, updateDismissed: true };
    case "reloaded":
      return { ...INITIAL_APP_STATUS };
  }
}

/** The offline banner line, or null when the app is online. */
export function offlineBannerText(state: AppStatusState): string | null {
  return state.offline ? "You're offline — changes will sync when you're back." : null;
}

/** True when the "new version is ready" toast should be showing. */
export function shouldShowUpdateToast(state: AppStatusState): boolean {
  return state.updateReady && !state.updateDismissed;
}
