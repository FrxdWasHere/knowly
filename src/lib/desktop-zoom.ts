import { toast } from "sonner";
import { isDesktopApp } from "@/store/auth";

/**
 * Desktop zoom (Fred, 15 Dec 2026, from the old laptop): Ctrl+scroll and
 * Ctrl+plus/minus did nothing in the Tauri app because Tauri ships
 * WebView2 zoom hotkeys disabled and nothing replaced them.
 *
 * Implemented in JS via the webview's native setZoom so the level can
 * persist device-locally (never in the account, like Potato Mode) and
 * show an honest percentage. Native hotkeys stay off, so Windows cannot
 * double-zoom. The web build is untouched: browser zoom keeps working.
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

function isMobileTauri(): boolean {
  return /Android|iPhone|iPad/i.test(navigator.userAgent);
}

export function installDesktopZoom(): () => void {
  if (typeof window === "undefined" || !isDesktopApp() || isMobileTauri()) {
    return () => undefined;
  }
  let zoom = 1;
  try {
    zoom = parseStoredZoom(window.localStorage.getItem(ZOOM_STORAGE_KEY));
  } catch {
    zoom = 1;
  }
  let apply: ((value: number) => Promise<void>) | null = null;
  let disposed = false;
  void import("@tauri-apps/api/webview")
    .then(({ getCurrentWebview }) => {
      if (disposed) return;
      const webview = getCurrentWebview();
      apply = (value: number) => webview.setZoom(value);
      if (zoom !== 1) void apply(zoom).catch(() => undefined);
    })
    .catch(() => undefined);

  let wheelLockUntil = 0;
  const commit = (next: number) => {
    if (next === zoom) return;
    zoom = next;
    try {
      window.localStorage.setItem(ZOOM_STORAGE_KEY, String(zoom));
    } catch {
      // Device storage unavailable: zoom still applies for this session.
    }
    void apply?.(zoom).catch(() => undefined);
    toast(`Zoom ${Math.round(zoom * 100)}%`, { id: "knowly-zoom", duration: 1200 });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = zoomForKey(zoom, event);
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };
  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey || event.defaultPrevented) return;
    event.preventDefault();
    const now = Date.now();
    if (now < wheelLockUntil) return;
    wheelLockUntil = now + 90;
    commit(zoomForWheel(zoom, event.deltaY));
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    disposed = true;
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("wheel", onWheel);
  };
}
