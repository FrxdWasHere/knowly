import { toast } from "sonner";
import { isDesktopApp } from "@/store/auth";
import { isZoomResetClaimed } from "@/lib/zoom-reset-claim";

/**
 * Desktop zoom (Fred, 15 Dec 2026, from the old laptop): Ctrl+scroll and
 * Ctrl+plus/minus did nothing in the Tauri app because Tauri ships
 * WebView2 zoom hotkeys disabled and nothing replaced them.
 *
 * Implemented in JS via the webview's native setZoom so the level can
 * persist device-locally (never in the account, like Potato Mode) and
 * show an honest percentage. Native hotkeys stay off, so Windows cannot
 * double-zoom. The web build is untouched: browser zoom keeps working.
 *
 * Requested vs applied (CodeRabbit, PR #78): the controller tracks the
 * level the user asked for separately from the level Tauri confirmed.
 * The preference and the percentage toast are written only when setZoom
 * resolves, so a rejected reset never leaves the webview zoomed while
 * the preference claims 100% — and because the requested level stays
 * unconfirmed, pressing Ctrl/Cmd+0 again retries instead of no-oping.
 * Startup applies the saved level even when it is 100%, for the same
 * reason: a previous session may have left the webview zoomed.
 */
export const ZOOM_STORAGE_KEY = "knowly.zoom.v1";
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

export function parseStoredZoom(raw: string | null): number {
  if (raw === null) return 1;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? clampZoom(parsed) : 1;
}

/** Next zoom for a keydown, or null when the key is not a zoom key. */
export function zoomForKey(
  current: number,
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
): number | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (event.key === "+" || event.key === "=") return clampZoom(current + ZOOM_STEP);
  if (event.key === "-" || event.key === "_") return clampZoom(current - ZOOM_STEP);
  if (event.key === "0") return 1;
  return null;
}

/** Next zoom for a Ctrl+wheel tick (trackpad pinch arrives as Ctrl+wheel). */
export function zoomForWheel(current: number, deltaY: number): number {
  if (deltaY === 0) return current;
  return clampZoom(current + (deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
}

export interface ZoomController {
  /** The level the user last asked for (steps accumulate from here). */
  requested(): number;
  /** The level Tauri last confirmed, or null when none has landed yet. */
  applied(): number | null;
  /** Apply the saved level at startup — including a saved 100%. */
  start(): void;
  /**
   * Ask for a level. No-ops only when that level is already confirmed
   * applied; an unconfirmed request (e.g. a rejected reset) retries.
   */
  commit(next: number): void;
}

export function createZoomController(deps: {
  initial: number;
  apply: (value: number) => Promise<void>;
  persist: (value: number) => void;
  notify: (value: number) => void;
  notifyFailure: (value: number) => void;
}): ZoomController {
  let requested = clampZoom(deps.initial);
  let applied: number | null = null;
  // Serialize setZoom calls so rapid steps land in request order and a
  // slow earlier call can never overwrite a later level.
  let chain: Promise<void> = Promise.resolve();

  const enqueue = (value: number, announce: boolean) => {
    chain = chain.then(async () => {
      try {
        await deps.apply(value);
      } catch {
        // Requested stays unconfirmed: the preference and toast keep
        // describing the applied level, and the same shortcut retries.
        if (announce && requested === value) deps.notifyFailure(value);
        return;
      }
      applied = value;
      deps.persist(value);
      if (announce && requested === value) deps.notify(value);
    });
  };

  return {
    requested: () => requested,
    applied: () => applied,
    start: () => enqueue(requested, false),
    commit: (next) => {
      const value = clampZoom(next);
      if (value === requested && value === applied) return;
      requested = value;
      enqueue(value, true);
    },
  };
}

function isMobileTauri(): boolean {
  return /Android|iPhone|iPad/i.test(navigator.userAgent);
}

export function installDesktopZoom(): () => void {
  if (typeof window === "undefined" || !isDesktopApp() || isMobileTauri()) {
    return () => undefined;
  }
  let initial = 1;
  try {
    initial = parseStoredZoom(window.localStorage.getItem(ZOOM_STORAGE_KEY));
  } catch {
    initial = 1;
  }
  // The Tauri API loads async; commits made before it lands wait on the
  // same promise instead of being dropped, and a failed load rejects so
  // the controller reports the level as unconfirmed rather than applied.
  const ready = import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => {
    const webview = getCurrentWebview();
    return (value: number) => webview.setZoom(value);
  });
  // Avoid an unhandled rejection when no commit ever awaits it.
  void ready.catch(() => undefined);

  const controller = createZoomController({
    initial,
    apply: async (value) => {
      const setZoom = await ready;
      await setZoom(value);
    },
    persist: (value) => {
      try {
        window.localStorage.setItem(ZOOM_STORAGE_KEY, String(value));
      } catch {
        // Device storage unavailable: zoom still applies for this session.
      }
    },
    notify: (value) =>
      toast(`Zoom ${Math.round(value * 100)}%`, { id: "knowly-zoom", duration: 1200 }),
    notifyFailure: (value) =>
      toast(`Zoom ${Math.round(value * 100)}% could not be applied`, {
        id: "knowly-zoom",
        duration: 2000,
      }),
  });
  controller.start();

  let wheelLockUntil = 0;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const next = zoomForKey(controller.requested(), event);
    if (next === null) return;
    // The notebook canvas owns Ctrl/Cmd+0 (fit-width) while a notebook
    // is open — see zoom-reset-claim.ts. Its handler ignores editable
    // targets, so the global reset still works from a notebook input.
    if (event.key === "0" && isZoomResetClaimed()) {
      const target = event.target as HTMLElement | null;
      const editable =
        target instanceof Element && target.matches("input, textarea, [contenteditable=true]");
      if (!editable) return;
    }
    event.preventDefault();
    controller.commit(next);
  };
  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey || event.defaultPrevented) return;
    event.preventDefault();
    const now = Date.now();
    if (now < wheelLockUntil) return;
    wheelLockUntil = now + 90;
    controller.commit(zoomForWheel(controller.requested(), event.deltaY));
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("wheel", onWheel);
  };
}
