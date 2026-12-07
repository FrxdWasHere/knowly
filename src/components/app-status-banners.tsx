/**
 * In-app update prompt (report item 146).
 *
 * Mounted once in the root component. A new service worker taking
 * over (`controllerchange`, only when a worker was already controlling
 * the page — a first install must not prompt) shows a Sonner toast
 * with a Reload action. The state machine lives in
 * `src/lib/app-status.ts` so the transitions are unit-testable
 * without a browser.
 *
 * There used to be an offline banner here too, driven by the
 * browser's `online`/`offline` events. It was removed: the browser
 * flag sticks on "offline" after a brief wifi drop or waking the
 * laptop even while the user is online, so the banner cried wolf.
 */
import { useEffect, useReducer } from "react";
import { toast } from "sonner";
import {
  INITIAL_APP_STATUS,
  appStatusReducer,
  shouldShowUpdateToast,
} from "@/lib/app-status";

export function AppStatusBanners() {
  const [state, dispatch] = useReducer(appStatusReducer, INITIAL_APP_STATUS);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // A first install also fires controllerchange when the worker
    // claims the page — only a worker taking over from a previous one
    // means a *newer* version is ready.
    let hadController = Boolean(navigator.serviceWorker?.controller);
    const onControllerChange = () => {
      if (hadController) dispatch({ type: "update-ready" });
      hadController = true;
    };
    navigator.serviceWorker?.addEventListener("controllerchange", onControllerChange);
    return () => {
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  useEffect(() => {
    if (!shouldShowUpdateToast(state)) return;
    const id = toast("A new version of Knowly is ready", {
      description: "Reload to get the latest fixes and features.",
      duration: Infinity,
      action: {
        label: "Reload",
        onClick: () => window.location.reload(),
      },
      onDismiss: () => dispatch({ type: "update-dismissed" }),
      onAutoClose: () => dispatch({ type: "update-dismissed" }),
    });
    return () => {
      toast.dismiss(id);
    };
  }, [state.updateReady, state.updateDismissed]);

  return null;
}
