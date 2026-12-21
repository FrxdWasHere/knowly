import { useSyncExternalStore } from "react";

/**
 * Carries a "make an exam from this module/course" request from a
 * module or course page into Prompt Forge — the same tiny external-store
 * pattern as `src/lib/import-panel.ts`. The forge reads the request once
 * on open, then clears it so a later visit starts clean.
 */
export interface ExamPrefillRequest {
  sourceType: "module" | "course";
  sourceId: string;
}

let current: ExamPrefillRequest | null = null;
const listeners = new Set<() => void>();

function publish(next: ExamPrefillRequest | null) {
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

/** Queue a preset exam prompt for this module/course, then navigate to the forge. */
export function requestExamPrompt(request: ExamPrefillRequest) {
  publish(request);
}

/** Clears a consumed (or abandoned) prefill request. */
export function clearExamPrefill() {
  if (!current) return;
  publish(null);
}

export function useExamPrefill() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
