import { useSyncExternalStore } from "react";
import { THEME_CHANGE_EVENT } from "@/lib/theme-dom";

/**
 * Whether the APPLIED theme (the root `dark` class) is dark right now,
 * re-rendering when it changes (CodeRabbit, PR #78).
 *
 * Document palettes are derived from the applied mode at render time
 * (`documentThemeStyle(..., { appDark })`), but the shared-view theme
 * toggle changes the root class without touching any store state — so a
 * course body that read the class once kept its dark inline palette
 * after switching to light. Subscribing to THEME_CHANGE_EVENT (dispatched
 * by applyThemeToRoot on every apply, shared toggle included) keeps
 * document consumers in step with the chrome around them.
 */
function subscribe(onChange: () => void): () => void {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}

function snapshot(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

export function useAppliedDark(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
