/**
 * In-app update prompt (report item 146).
 *
 * Open tabs used to run stale code forever. This module is the state
 * machine behind the "new version is ready" toast: a new service
 * worker taking over (`controllerchange`) means a new version is
 * ready.
 *
 * Kept as a pure reducer so the transitions are unit-testable; the
 * component in `src/components/app-status-banners.tsx` wires the real
 * browser events into it.
 */
export interface AppStatusState {
  /** True once a newer service worker has taken control. */
  updateReady: boolean;
  /** Set when the user dismisses the update toast without reloading. */
  updateDismissed: boolean;
}

export const INITIAL_APP_STATUS: AppStatusState = {
  updateReady: false,
  updateDismissed: false,
};

export type AppStatusEvent =
  | { type: "update-ready" }
  | { type: "update-dismissed" }
  | { type: "reloaded" };

export function appStatusReducer(state: AppStatusState, event: AppStatusEvent): AppStatusState {
  switch (event.type) {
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

/** True when the "new version is ready" toast should be showing. */
export function shouldShowUpdateToast(state: AppStatusState): boolean {
  return state.updateReady && !state.updateDismissed;
}
