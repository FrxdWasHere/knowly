import { THEME_VAR_NAMES } from "@/lib/themes";
import * as storage from "@/lib/storage";
import type { Settings } from "@/lib/types";

export const THEME_CACHE_KEY = "knowly.theme.v2";
const LEGACY_THEME_CACHE_KEY = "knowly.theme.v1";

interface ResolvedTheme {
  /** Knowly is light-only: dark mode was removed, so this is always "light". */
  mode: "light";
  highContrast: boolean;
  colorblindPalette: boolean;
  reducedMotion: boolean;
  potatoMode: boolean;
  focusIndicators: boolean;
  buttonSize: Settings["buttonSize"];
  fontScale: number;
  radius: number;
  animationSpeed: number;
}

/**
 * Knowly ships one theme: light. Dark mode was removed (there is no setting
 * to turn it on, and no saved value, legacy palette, or system preference
 * can turn it on either). The mode field stays on the resolved theme so the
 * cache shape and the comfort/size plumbing keep working unchanged; the
 * palette, surfaces, rules and shadows are authored in styles.css.
 *
 * Potato Mode is a barebones display mode: it implies reduced motion (motion
 * is decoration it switches off), so the resolved reducedMotion is forced on
 * whenever potatoMode is on, whatever the stored reducedMotion says.
 */
export function resolveTheme(settings: Settings): ResolvedTheme {
  const potatoMode = settings.potatoMode === true;
  return {
    mode: "light",
    highContrast: settings.highContrast,
    colorblindPalette: settings.colorblindPalette,
    reducedMotion: settings.reducedMotion || potatoMode,
    potatoMode,
    focusIndicators: settings.focusIndicators,
    buttonSize: settings.buttonSize,
    fontScale: settings.fontScale,
    radius: settings.radius,
    animationSpeed: settings.animationSpeed,
  };
}

export function applyThemeToRoot(settings: Settings) {
  if (typeof document === "undefined") return;
  const theme = resolveTheme(settings);
  const root = document.documentElement;

  // Light-only, on every route including shared (/share/) views: a shared
  // link used to follow the recipient's system preference, which could turn
  // the page dark. That branch is gone — the light class is always on and
  // the dark class is always off.
  root.classList.toggle("light", true);
  root.classList.toggle("dark", false);
  root.classList.toggle("contrast-high", theme.highContrast);
  root.classList.toggle("colorblind", theme.colorblindPalette);
  root.classList.toggle("reduce-motion", theme.reducedMotion);
  root.classList.toggle("potato-mode", theme.potatoMode);
  root.classList.toggle("focus-strong", theme.focusIndicators);
  root.dataset.btn = theme.buttonSize;
  root.style.setProperty("--font-scale", String(theme.fontScale));
  root.style.setProperty("--radius", `${theme.radius}rem`);
  root.style.setProperty("--speed", String(theme.animationSpeed));

  // Palette tokens are owned by styles.css now. Clear any inline values a
  // previous preset or custom palette left behind, so upgrades settle on the
  // built-in theme instead of carrying stale colours.
  for (const name of THEME_VAR_NAMES) root.style.removeProperty(name);

  void (async () => {
    try {
      await storage.setItem(THEME_CACHE_KEY, JSON.stringify(theme));
      await storage.removeItem(LEGACY_THEME_CACHE_KEY);
    } catch {
      // Theme application still works when browser storage is unavailable.
    }
  })();
}

/**
 * Runs before React paints, using the last safely resolved theme cache.
 * The v1 cache is read only for its comfort flags; its palette variables
 * and its mode are deliberately ignored — a cached dark theme must never
 * paint dark, and shared views no longer follow the system preference.
 *
 * NOTE: This script runs synchronously before React loads, so it checks
 * localStorage only. The async IndexedDB storage is populated after React
 * hydrates, so the bootstrap doesn't wait for IndexedDB. Fallback to localStorage
 * (which contains the last cached theme) is acceptable for the initial paint.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(()=>{try{const r=document.documentElement;r.classList.toggle('light',true);r.classList.toggle('dark',false);const s=localStorage.getItem('${THEME_CACHE_KEY}')||localStorage.getItem('${LEGACY_THEME_CACHE_KEY}')||'null';const t=JSON.parse(s);if(!t)return;r.classList.toggle('contrast-high',!!t.highContrast);r.classList.toggle('colorblind',!!t.colorblindPalette);r.classList.toggle('reduce-motion',!!t.reducedMotion||!!t.potatoMode);r.classList.toggle('potato-mode',!!t.potatoMode);r.classList.toggle('focus-strong',!!t.focusIndicators);if(t.buttonSize)r.dataset.btn=t.buttonSize;if(Number.isFinite(t.fontScale))r.style.setProperty('--font-scale',String(t.fontScale));if(Number.isFinite(t.radius))r.style.setProperty('--radius',t.radius+'rem');if(Number.isFinite(t.animationSpeed))r.style.setProperty('--speed',String(t.animationSpeed));}catch{}})();`;
