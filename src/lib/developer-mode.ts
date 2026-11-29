let unlocked = false;

/**
 * The dev hatch is available in dev builds, or in any build where the
 * build-time flag VITE_ENABLE_DEV_HATCH is set to "true".
 * Without the flag, production builds behave exactly as before.
 */
export function isDevHatchEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_HATCH === "true";
}

export function unlockDeveloperMode(): void {
  if (isDevHatchEnabled()) unlocked = true;
}

export function lockDeveloperMode(): void {
  unlocked = false;
}

export function isDeveloperModeUnlocked(): boolean {
  return isDevHatchEnabled() && unlocked;
}
