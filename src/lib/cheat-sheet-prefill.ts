import { useSyncExternalStore } from "react";

/**
 * Carries a "make a cheat sheet from this module/course" request from a
 * module or course page into Prompt Forge — the same tiny external-store
 * pattern as `src/lib/import-panel.ts`. The forge reads the request once
 * on open, then clears it so a later visit starts clean.
 */
export interface CheatSheetPrefillRequest {
  sourceType: "module" | "course";
  sourceId: string;
}

let current: CheatSheetPrefillRequest | null = null;
const listeners = new Set<() => void>();

function publish(next: CheatSheetPrefillRequest | null) {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => current;
const getServerSnapshot = () => null;

/** Queue a preset cheat-sheet prompt for this module/course, then navigate to the forge. */
export function requestCheatSheetPrompt(request: CheatSheetPrefillRequest) {
  publish(request);
}

/** Clears a consumed (or abandoned) prefill request. */
export function clearCheatSheetPrefill() {
  if (!current) return;
  publish(null);
}

export function useCheatSheetPrefill() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
