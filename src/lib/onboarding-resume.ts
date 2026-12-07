/**
 * Onboarding resume (report item 144, part 1).
 *
 * Onboarding used to restart at step 1 after a refresh — "the app
 * forgot where I was". The current step is now persisted to
 * localStorage on every step change and restored on mount, and cleared
 * by `finish()` or skip, so a refresh resumes where the learner left
 * off. The key is per-device and holds only a step index: nothing
 * personal, and a stale index (e.g. after the step list changes) is
 * clamped by the caller.
 */
export const ONBOARDING_STEP_KEY = "knowly.onboarding-step.v1";

/** Reads the saved step, or null when onboarding was never started or was finished. */
export function readOnboardingStep(): number | null {
  try {
    const raw = localStorage.getItem(ONBOARDING_STEP_KEY);
    if (raw === null) return null;
    const step = Number(raw);
    return Number.isInteger(step) && step >= 0 ? step : null;
  } catch {
    return null;
  }
}

/** Persists the current step (best-effort; storage can be unavailable). */
export function saveOnboardingStep(step: number): void {
  try {
    localStorage.setItem(ONBOARDING_STEP_KEY, String(step));
  } catch {
    /* storage disabled — onboarding just won't resume */
  }
}

/** Clears the saved step: called by `finish()` and by skip. */
export function clearOnboardingStep(): void {
  try {
    localStorage.removeItem(ONBOARDING_STEP_KEY);
  } catch {
    /* best-effort */
  }
}
