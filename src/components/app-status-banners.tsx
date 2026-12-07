/**
 * In-app update prompt + offline banner (report item 146).
 *
 * Mounted once in the root component. A new service worker taking
 * over (`controllerchange`, only when a worker was already controlling
 * the page — a first install must not prompt) shows a Sonner toast
 * with a Reload action; the browser's `online`/`offline` events drive
 * the slim banner. The state machine lives in `src/lib/app-status.ts`
 * so the transitions are unit-testable without a browser.
 */
import { useEffect, useReducer } from "react";
import { WifiOff } from "lucide-react";
import { toast } from "sonner";
import {
  INITIAL_APP_STATUS,
  appStatusReducer,
  offlineBannerText,
  shouldShowUpdateToast,
} from "@/lib/app-status";

export function AppStatusBanners() {
  const [state, dispatch] = useReducer(appStatusReducer, {
    ...INITIAL_APP_STATUS,
    offline: typeof navigator !== "undefined" ? !navigator.onLine : false,
  });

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
    const onOffline = () => dispatch({ type: "went-offline" });
    const onOnline = () => dispatch({ type: "went-online" });
    navigator.serviceWorker?.addEventListener("controllerchange", onControllerChange);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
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

  const banner = offlineBannerText(state);
  if (!banner) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-foreground px-4 py-2 text-center text-xs font-semibold text-background"
    >
      <WifiOff className="size-3.5 shrink-0" aria-hidden />
      {banner}
    </div>
  );
}
