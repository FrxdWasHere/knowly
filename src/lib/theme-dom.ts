import { THEME_VAR_NAMES } from "@/lib/themes";
import * as storage from "@/lib/storage";
import type { Settings, ThemeMode } from "@/lib/types";

export const THEME_CACHE_KEY = "knowly.theme.v2";
const LEGACY_THEME_CACHE_KEY = "knowly.theme.v1";
/**
 * Anonymous shared-view theme choice. Written only by the in-page
 * light/dark toggle on shared views — never by the app theme setting.
 */
export const SHARED_THEME_CACHE_KEY = "knowly.share-theme.v1";

/**
 * Device-local theme choice (Fred, 16 Dec 2026): landing and login
 * rendered light for a signed-out visitor who had chosen dark, because
 * the choice lived only in account settings and there was no toggle
 * signed-out. Like Potato Mode, the choice now also lives in its own
 * device-local key: it applies on this device whoever is signed in (or
 * nobody), survives sign-out, and a "system" choice follows the OS.
 * The account setting remains as the fallback for a device that has
 * never chosen, and every explicit choice (Settings, landing/login
 * toggle) writes both.
 *
 * The two values are kept apart on purpose (CodeRabbit, PR #78):
 * `settings.theme` always holds the ACCOUNT value — it is what
 * serialises into the blob, backups and the cloud snapshot — while
 * this device key holds the display override. Display code reads the
 * effective theme (`effectiveThemeMode`: device choice, else account),
 * never a mirrored copy, so a device preference by itself can never
 * dirty the account snapshot, trigger a whole-account upload at
 * startup, or write itself back over the account's theme on load.
 */
export const DEVICE_THEME_KEY = "knowly.theme-mode.v1";

/**
 * One-time migration marker for the device theme. Before the device key
 * existed, the choice lived only in this device's own state blob; the
 * store adopts that value into the device key exactly once. The marker
 * records that the adoption decision has been made — including the
 * fresh-device decision NOT to adopt (a default "light" must not be
 * sealed in as if chosen, or it would block the account fallback) —
 * so later loads never re-adopt an account theme that merely landed
 * in the blob via cloud download or backup import.
 */
export const DEVICE_THEME_MIGRATED_KEY = "knowly.theme-mode.migrated.v1";

let sessionDeviceTheme: ThemeMode | null = null;
let sessionDeviceThemeMigrated = false;

function readStoredDeviceThemeMode(): ThemeMode | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const value = localStorage.getItem(DEVICE_THEME_KEY);
    return value === "light" || value === "dark" || value === "system" ? value : null;
  } catch {
    return null;
  }
}

export function getDeviceThemeMode(): ThemeMode | null {
  if (sessionDeviceTheme) return sessionDeviceTheme;
  return readStoredDeviceThemeMode();
}

/**
 * Re-read the stored device choice into the session copy. Called on
 * the `storage` event so a theme choice (or a reset/wipe clearing it)
 * in another tab of this browser takes effect here too — without it
 * this tab kept displaying its cached choice until a full reload
 * (CodeRabbit, PR #78). The migration marker is re-read alongside, so
 * a clear-plus-remark in the other tab settles here as well. Account
 * settings are untouched: this is the device override only.
 */
export function refreshDeviceThemeMode(): ThemeMode | null {
  sessionDeviceTheme = readStoredDeviceThemeMode();
  try {
    sessionDeviceThemeMigrated =
      typeof localStorage !== "undefined" &&
      localStorage.getItem(DEVICE_THEME_MIGRATED_KEY) === "true";
  } catch {
    sessionDeviceThemeMigrated = false;
  }
  return sessionDeviceTheme;
}

/**
 * Forget this device's theme choice AND the migration marker, back to
 * "never chosen here". For a deliberate reset of the device choice the
 * caller re-marks the migration (see `markDeviceThemeMigrated`) so the
 * next load does not re-adopt the account value it just reset away
 * from. Sign-out and account switch must never call this.
 */
export function clearDeviceThemeMode(): void {
  sessionDeviceTheme = null;
  sessionDeviceThemeMigrated = false;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(DEVICE_THEME_KEY);
    localStorage.removeItem(DEVICE_THEME_MIGRATED_KEY);
  } catch {
    // Storage unavailable — the session copies are already cleared.
  }
}

/** Whether the one-time device-theme adoption decision has been made. */
export function hasDeviceThemeMigrationRun(): boolean {
  if (sessionDeviceThemeMigrated) return true;
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(DEVICE_THEME_MIGRATED_KEY) === "true"
    );
  } catch {
    return false;
  }
}

/** Record that the one-time device-theme adoption decision has been made. */
export function markDeviceThemeMigrated(): void {
  sessionDeviceThemeMigrated = true;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(DEVICE_THEME_MIGRATED_KEY, "true");
  } catch {
    // Storage unavailable — the session copy still holds for this load.
  }
}

export function setDeviceThemeMode(mode: ThemeMode): void {
  sessionDeviceTheme = mode;
  // An explicit choice (or an adopted one) settles the migration: a
  // later clear must not resurrect adoption from the account value.
  markDeviceThemeMigrated();
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(DEVICE_THEME_KEY, mode);
  } catch {
    // Storage unavailable — the session copy still holds the choice
    // for this page load.
  }
}

/**
 * Potato Mode is a property of this device, not of the account (Fred,
 * 15 Dec 2026): a slow laptop stays barebones whoever signs in, and a fast
 * phone never inherits it. It therefore lives in its own device-local
 * localStorage key — outside the app-state blob, so it is never uploaded
 * with the account snapshot, never overwritten by one, and survives
 * sign-out, account switch and demo mode on this device/browser. The
 * store mirrors it into `state.settings.potatoMode` so existing readers
 * (Settings toggle, homepage button, app shell) keep working unchanged;
 * see the Potato Mode helpers in `src/store/knowly.tsx`.
 *
 * Stored as the plain strings "true" / "false" so the pre-paint bootstrap
 * script can read it without parsing. Absent = never set on this device
 * (the store then runs its one-time migration from a pre-existing local
 * settings value).
 */
export const POTATO_MODE_KEY = "knowly.potato-mode.v1";

/**
 * Session copy of the device value. Set by setDevicePotatoMode so a toggle
 * still sticks for this page load when the localStorage write fails
 * (private mode, quota) — without it the store's device-wins guard would
 * immediately revert the toggle to the stale stored value.
 */
let sessionPotatoMode: boolean | null = null;

/**
 * Whether the session value is confirmed in the device key. False only
 * when a write was attempted and could not be verified (quota, private
 * mode, a throwing localStorage getter): the store then retains the
 * value in the device-local state blob — stripped at every sync/export
 * boundary — so a reload re-runs the migration instead of losing it.
 */
let sessionPotatoModePersisted = false;

function readStoredPotatoMode(): boolean | null {
  // The localStorage *getter itself* can throw SecurityError (sandboxed
  // frames, blocked cookies), so even the typeof check must sit inside
  // the try — the provider calls this during render.
  try {
    if (typeof localStorage === "undefined") return null;
    const value = localStorage.getItem(POTATO_MODE_KEY);
    return value === "true" ? true : value === "false" ? false : null;
  } catch {
    return null;
  }
}

/**
 * This device's Potato Mode choice, or null when it has never been set on
 * this device. Null is meaningful: it is what lets the store run the
 * one-time migration from an older local settings value instead of
 * treating "unset" as "off".
 */
export function getDevicePotatoMode(): boolean | null {
  return sessionPotatoMode ?? readStoredPotatoMode();
}

/**
 * Record this device's Potato Mode choice. The session copy always
 * updates first; returns whether the device key write was verified, so
 * callers (the legacy migration) can retain the value elsewhere until
 * it is confirmed instead of assuming it persisted.
 */
export function setDevicePotatoMode(enabled: boolean): boolean {
  sessionPotatoMode = enabled;
  sessionPotatoModePersisted = false;
  try {
    if (typeof localStorage === "undefined") return false;
    const serialized = enabled ? "true" : "false";
    localStorage.setItem(POTATO_MODE_KEY, serialized);
    // Read back: a write that silently did not land must not be treated
    // as confirmed migration.
    sessionPotatoModePersisted = localStorage.getItem(POTATO_MODE_KEY) === serialized;
  } catch {
    // Storage unavailable — the choice still holds for this page load via
    // the session copy, and the store retains it in the local blob (see
    // buildAutosaveSnapshot) so it can be retried after a reload.
    sessionPotatoModePersisted = false;
  }
  return sessionPotatoModePersisted;
}

/**
 * True when this device has a Potato Mode value that is NOT confirmed in
 * the device key (the write failed). The store keeps such a value in the
 * device-local state blob as the migration source of last resort; it is
 * still stripped from cloud snapshots, backups and restore points.
 */
export function hasUnpersistedDevicePotatoMode(): boolean {
  return sessionPotatoMode !== null && !sessionPotatoModePersisted;
}

/**
 * Re-read the stored value into the session copy. Called on the `storage`
 * event so a toggle in another tab of this browser takes effect here too.
 */
export function refreshDevicePotatoMode(): boolean | null {
  sessionPotatoMode = readStoredPotatoMode();
  sessionPotatoModePersisted = sessionPotatoMode !== null;
  return sessionPotatoMode;
}

/**
 * Forget this device's Potato Mode choice entirely (back to "never set").
 * For a deliberate device wipe only — sign-out, account switch and demo
 * mode must never call this.
 */
export function clearDevicePotatoMode(): void {
  sessionPotatoMode = null;
  sessionPotatoModePersisted = false;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(POTATO_MODE_KEY);
  } catch {
    // Nothing else to do; the session copy is already cleared.
  }
}

/** Dispatched on window by applyThemeToRoot after every theme change. */
export const THEME_CHANGE_EVENT = "knowly:themechange";

export const THEME_MODES: ThemeMode[] = ["light", "dark", "system"];

/**
 * App UI font size, as a multiplier of the base size. The Settings slider
 * and the mobile-menu stepper both write `settings.fontScale` inside this
 * range; anything outside it (an imported backup, a stale cache, a hand-
 * edited value) is clamped back on load and on apply, so a bad value can
 * never blow the layout out. Default 1 = 100%.
 *
 * Applied as `--font-scale` on `<html>`; styles.css scales the root font
 * size from it (`html { font-size: calc(1rem * var(--font-scale, 1)) }`),
 * so every rem-based UI text scales together. This is the APP UI size —
 * print has its own per-paper fontScale and never reads this one.
 */
export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.3;
export const FONT_SCALE_STEP = 0.05;
export const FONT_SCALE_DEFAULT = 1;

/** Coerce any value to a usable font scale: non-finite falls back to 1, out-of-range clamps to the slider range. */
export function clampFontScale(value: unknown, fallback: number = FONT_SCALE_DEFAULT): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value));
}

/** One stepper tap from the mobile menu: ±5%, rounded to two decimals so repeated taps never drift (1.05, 1.10, …), then clamped. */
export function stepFontScale(value: number, direction: 1 | -1): number {
  const next = Math.round((value + direction * FONT_SCALE_STEP) * 100) / 100;
  return clampFontScale(next);
}

/** Whole-percent label for a scale, e.g. 1.15 → "115%". */
export function fontScalePercent(value: number): string {
  return `${Math.round(clampFontScale(value) * 100)}%`;
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

/** Next mode in the Light → Dark → System cycle (command palette). */
export function nextThemeMode(mode: ThemeMode): ThemeMode {
  if (mode === "light") return "dark";
  if (mode === "dark") return "system";
  return "light";
}

export function themeModeLabel(mode: ThemeMode): string {
  return mode === "light" ? "Light" : mode === "dark" ? "Dark" : "System";
}

/**
 * Shared-view paths follow the shared-view theme rule, never the viewer's
 * app setting or OS preference: default light, with an explicit in-page
 * toggle (see resolveSharedTheme). The share preview renders as a
 * recipient would see it, so it follows the same rule.
 */
export function isSharedPath(pathname: string): boolean {
  return pathname.startsWith("/share/") || pathname.startsWith("/share-preview/");
}

function prefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/** The recipient's explicit shared-view choice, if they ever toggled it. */
export function getSharedThemeOverride(): "light" | "dark" | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const value = localStorage.getItem(SHARED_THEME_CACHE_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

export function setSharedThemeOverride(mode: "light" | "dark"): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SHARED_THEME_CACHE_KEY, mode);
  } catch {
    // The toggle still works for this page load; the choice just won't persist.
  }
}

/** The theme a shared view renders in: the recipient's toggle, else light. */
export function resolveSharedTheme(): "light" | "dark" {
  return getSharedThemeOverride() ?? "light";
}

interface ResolvedTheme {
  /**
   * The mode actually applied to the page. "system" is resolved here via
   * matchMedia, so this is always "light" or "dark".
   */
  mode: "light" | "dark";
  /**
   * The setting the user chose. Persisted alongside the resolved mode so a
   * "system" choice survives reloads (the bootstrap re-resolves it against
   * the OS preference instead of freezing the last resolved value).
   */
  theme: ThemeMode;
  highContrast: boolean;
  colorblindPalette: boolean;
  reducedMotion: boolean;
  /**
   * Whether the user explicitly enabled the Reduced motion setting, kept
   * separate from the combined `reducedMotion` above (which Potato Mode
   * also forces on). The Potato spinner exception in styles.css keys off
   * this: a frozen spinner reads as hung for Potato-only users, but an
   * explicit Reduced motion choice must still stop the loop.
   */
  explicitReducedMotion: boolean;
  potatoMode: boolean;
  focusIndicators: boolean;
  buttonSize: Settings["buttonSize"];
  fontScale: number;
  radius: number;
  animationSpeed: number;
}

/**
 * The theme this device actually displays: its own explicit choice when
 * it has one, otherwise the account setting. `settings.theme` itself is
 * never overwritten with the device value — see DEVICE_THEME_KEY.
 */
export function effectiveThemeMode(settings: Settings): ThemeMode {
  return getDeviceThemeMode() ?? (isThemeMode(settings.theme) ? settings.theme : "light");
}

/**
 * Resolve the app theme from settings. "system" follows the OS preference
 * at resolve time; a missing or garbage setting falls back to light (the
 * default for new installs). The device choice wins over the account
 * setting (see `effectiveThemeMode`). Shared views never use this — see
 * resolveSharedTheme.
 *
 * Potato Mode is a barebones display mode: it implies reduced motion (motion
 * is decoration it switches off), so the resolved reducedMotion is forced on
 * whenever potatoMode is on, whatever the stored reducedMotion says.
 */
export function resolveTheme(settings: Settings): ResolvedTheme {
  const potatoMode = settings.potatoMode === true;
  const theme: ThemeMode = effectiveThemeMode(settings);
  const mode: "light" | "dark" =
    theme === "dark" ? "dark" : theme === "system" ? (prefersDark() ? "dark" : "light") : "light";
  return {
    mode,
    theme,
    highContrast: settings.highContrast,
    colorblindPalette: settings.colorblindPalette,
    reducedMotion: settings.reducedMotion === true || potatoMode,
    explicitReducedMotion: settings.reducedMotion === true,
    potatoMode,
    focusIndicators: settings.focusIndicators,
    buttonSize: settings.buttonSize,
    fontScale: clampFontScale(settings.fontScale),
    radius: settings.radius,
    animationSpeed: settings.animationSpeed,
  };
}

export function applyThemeToRoot(settings: Settings) {
  if (typeof document === "undefined") return;
  const theme = resolveTheme(settings);
  const root = document.documentElement;

  // Shared views follow the shared-view rule (toggle, else light) — never
  // the viewer's app setting or OS preference, which is how the old
  // OS-driven leak turned shared chrome dark around fixed-light paper.
  const shared = typeof window !== "undefined" && isSharedPath(window.location.pathname);
  // This device's explicit choice wins over the account setting, so a
  // signed-out landing/login honours dark (or system) exactly as the
  // signed-in app does on this device.
  const deviceMode = shared ? null : getDeviceThemeMode();
  const mode = shared
    ? resolveSharedTheme()
    : deviceMode === "dark"
      ? "dark"
      : deviceMode === "light"
        ? "light"
        : deviceMode === "system"
          ? prefersDark()
            ? "dark"
            : "light"
          : theme.mode;
  root.classList.toggle("light", mode === "light");
  root.classList.toggle("dark", mode === "dark");
  // Browser chrome follows the applied theme, not the OS preference.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", mode === "dark" ? "#151310" : "#FCF9F3");
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    // Toasts (and anything else that reads the applied theme without a
    // store subscription) follow the actually-applied mode — including
    // the shared-view toggle, which changes no setting.
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode } }));
  }
  root.classList.toggle("contrast-high", theme.highContrast);
  root.classList.toggle("colorblind", theme.colorblindPalette);
  root.classList.toggle("reduce-motion", theme.reducedMotion);
  root.classList.toggle("reduce-motion-explicit", theme.explicitReducedMotion);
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

  // A shared view must never overwrite the owner's cached theme with the
  // shared default — the next app load would flash the wrong theme.
  if (shared) return;

  // Mirror synchronously to localStorage: the pre-paint bootstrap script
  // reads the cache from localStorage only, while @/lib/storage writes to
  // IndexedDB whenever it is available — without this mirror the cache
  // the bootstrap looks for is never written and dark users flash light
  // on every load. The async IndexedDB write below stays for other
  // readers that scan both stores.
  const mirror = JSON.stringify(deviceMode ? { ...theme, mode, theme: deviceMode } : theme);
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, mirror);
    window.localStorage.removeItem(LEGACY_THEME_CACHE_KEY);
  } catch {
    // Storage unavailable (private mode, quota) — the async write below
    // may still land, and theme application itself is unaffected.
  }

  void (async () => {
    try {
      await storage.setItem(THEME_CACHE_KEY, JSON.stringify(theme));
      await storage.removeItem(LEGACY_THEME_CACHE_KEY);
      // A successful IndexedDB write removes the localStorage shadow
      // (storage split-brain coherence), which would delete the mirror
      // above — re-assert it so the pre-paint bootstrap still finds it.
      try {
        window.localStorage.setItem(THEME_CACHE_KEY, mirror);
      } catch {
        /* ignore */
      }
    } catch {
      // Theme application still works when browser storage is unavailable.
    }
  })();
}

/**
 * Runs before React paints, using the last safely resolved theme cache.
 * The v1 cache is read only for its comfort flags; its mode is deliberately
 * ignored. The v2 cache carries both the resolved `mode` and the chosen
 * `theme` setting, so a "system" choice is re-resolved against the OS
 * preference on every load instead of freezing the last resolved value.
 *
 * Shared paths (/share/, /share-preview/) resolve the mode from the
 * recipient's explicit toggle (knowly.share-theme.v1), defaulting to light
 * — never from the app cache or the OS preference.
 *
 * Potato Mode is read from its device-local key (knowly.potato-mode.v1)
 * first, so a barebones device paints barebones on the first frame — no
 * flash of animation while React hydrates, and no dependence on the theme
 * cache existing at all. Only when that key has never been set (a device
 * from before Potato Mode went device-local, awaiting the store's
 * one-time migration) does it fall back to the cached theme's potatoMode.
 *
 * The explicit Reduced motion class is painted from the cache's
 * explicitReducedMotion; a cache written before that field existed only
 * has the combined reducedMotion, so it is treated as explicit (still
 * spinner for at most the pre-hydration paint, corrected by the first
 * applyThemeToRoot) rather than spinning against a possible explicit
 * preference. With no cache at all the class stays off until hydration —
 * the same gap .reduce-motion itself has without a cache.
 *
 * NOTE: This script runs synchronously before React loads, so it checks
 * localStorage only and never waits for IndexedDB. applyThemeToRoot
 * mirrors the cache to localStorage synchronously on every apply, so
 * localStorage holds the last cached theme for the initial paint.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(()=>{try{var r=document.documentElement;var shared=location.pathname.indexOf('/share/')===0||location.pathname.indexOf('/share-preview/')===0;var s='null';try{s=localStorage.getItem('${THEME_CACHE_KEY}')||localStorage.getItem('${LEGACY_THEME_CACHE_KEY}')||'null';}catch(e){}var t=null;try{t=JSON.parse(s);}catch(e){}var praw=null;try{praw=localStorage.getItem('${POTATO_MODE_KEY}');}catch(e){}var potato=praw==='true'?true:praw==='false'?false:!!(t&&t.potatoMode);var dark=false;var dev=null;try{dev=localStorage.getItem('${DEVICE_THEME_KEY}');}catch(e){}if(shared){try{dark=localStorage.getItem('${SHARED_THEME_CACHE_KEY}')==='dark';}catch(e){}}else if(dev==='dark'){dark=true;}else if(dev==='system'&&window.matchMedia){try{dark=window.matchMedia('(prefers-color-scheme: dark)').matches;}catch(e){}}else if(dev==='light'){dark=false;}else if(t){var v2raw=null;try{v2raw=localStorage.getItem('${THEME_CACHE_KEY}');}catch(e){}var setting=v2raw?(t.theme||t.mode||'light'):'light';if(setting==='dark'){dark=true;}else if(setting==='system'&&window.matchMedia){try{dark=window.matchMedia('(prefers-color-scheme: dark)').matches;}catch(e){}}}r.classList.toggle('light',!dark);r.classList.toggle('dark',dark);var tc=document.querySelector('meta[name="theme-color"]');if(tc)tc.setAttribute('content',dark?'#151310':'#FCF9F3');r.classList.toggle('potato-mode',potato);if(potato)r.classList.toggle('reduce-motion',true);r.classList.toggle('reduce-motion-explicit',!!(t&&(t.explicitReducedMotion===undefined?!!t.reducedMotion:!!t.explicitReducedMotion)));if(!t)return;r.classList.toggle('contrast-high',!!t.highContrast);r.classList.toggle('colorblind',!!t.colorblindPalette);r.classList.toggle('reduce-motion',!!t.reducedMotion||potato);r.classList.toggle('focus-strong',!!t.focusIndicators);if(t.buttonSize)r.dataset.btn=t.buttonSize;if(Number.isFinite(t.fontScale))r.style.setProperty('--font-scale',String(t.fontScale));if(Number.isFinite(t.radius))r.style.setProperty('--radius',t.radius+'rem');if(Number.isFinite(t.animationSpeed))r.style.setProperty('--speed',String(t.animationSpeed));}catch{}})();`;
