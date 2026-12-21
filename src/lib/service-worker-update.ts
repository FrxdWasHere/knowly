/**
 * Service-worker update watcher (#114).
 *
 * The worker calls `skipWaiting()` + `clients.claim()` as soon as it
 * installs, but the already-open tab keeps running its old JavaScript
 * bundle — with no prompt, a user can study for hours on stale code
 * after a deploy. This watcher tells the app the moment a new worker is
 * ready to take over, so the UI can offer a reload.
 *
 * Kept in a lib module (instead of inline in `__root.tsx`) so the
 * state-machine is unit-testable without a browser: the only browser
 * globals it touches are `navigator.serviceWorker` and the registration
 * passed in.
 */

/**
 * Whether the idle runtime-cache fill should run (Wave D): install
 * precaches only the shell, so the remaining chunks fill in at idle
 * for offline completeness — unless the user asked the browser to
 * save data or is on a 2g-class connection, where downloading the
 * whole app unprompted is exactly what they opted out of. Those
 * chunks still runtime-cache on first real use.
 */
export function shouldFillRuntimeCache(
  connection: { saveData?: boolean; effectiveType?: string } | undefined,
): boolean {
  if (!connection) return true;
  if (connection.saveData) return false;
  return connection.effectiveType !== "slow-2g" && connection.effectiveType !== "2g";
}

export type ServiceWorkerUpdateHandlers = {
  /** A new worker is installed and ready — prompt the user to reload. */
  onUpdateReady: () => void;
};

/**
 * Watches `registration` for an update. Notifies at most once, via
 * `updatefound` (a new worker reaching "installed" while this tab
 * already has a controller) or via `controllerchange` (the new worker
 * already took over while the tab was in the background, or
 * `updatefound` fired before this listener attached). First installs
 * never notify: there is no old code to replace.
 *
 * Returns a cleanup function that removes both listeners.
 */
export function watchServiceWorkerUpdates(
  registration: ServiceWorkerRegistration,
  handlers: ServiceWorkerUpdateHandlers,
): () => void {
  let notified = false;
  const notify = () => {
    if (notified) return;
    notified = true;
    handlers.onUpdateReady();
  };

  // Snapshot at attach time: if a controller already exists, any
  // controllerchange after this point is an update, not a first install.
  const hadController = Boolean(navigator.serviceWorker.controller);

  const trackInstalling = (worker: ServiceWorker) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        notify();
      }
    });
  };

  const onUpdateFound = () => {
    if (registration.installing) trackInstalling(registration.installing);
  };
  registration.addEventListener("updatefound", onUpdateFound);
  if (registration.installing) trackInstalling(registration.installing);
  // An update was already waiting when we attached (installed while the
  // tab was backgrounded, or updatefound fired before this listener).
  if (registration.waiting && navigator.serviceWorker.controller) notify();

  const onControllerChange = () => {
    if (hadController) notify();
  };
  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

  return () => {
    registration.removeEventListener("updatefound", onUpdateFound);
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  };
}
