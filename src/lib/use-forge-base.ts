import { useEffect, useMemo, useState } from "react";
import {
  loadForgeBase,
  resolveForgeSource,
  saveForgeBase,
  type ForgeBaseState,
  type ResolvedForgeSource,
} from "./forge-base";
import { useKnowly } from "@/store/knowly";

/**
 * Prompt Forge parity hooks: the shared base layer answers persist in
 * localStorage, so switching subsection keeps them. Pasted source text
 * is the exception — session memory only, never written to disk, so a
 * shared/classroom device never inherits the previous learner's paste.
 */
let sessionPastedSource = "";

function loadWithSessionPaste(): ForgeBaseState {
  return { ...loadForgeBase(), pastedSource: sessionPastedSource };
}

export function useForgeBase() {
  const [base, setBaseState] = useState<ForgeBaseState>(loadWithSessionPaste);
  const setBase = (patch: Partial<ForgeBaseState>) => {
    if (patch.pastedSource !== undefined) sessionPastedSource = patch.pastedSource;
    setBaseState((current) => {
      const next = { ...current, ...patch };
      saveForgeBase(next);
      return next;
    });
  };
  // Re-read on mount: another subsection may have edited the base layer
  // since this route last rendered.
  useEffect(() => {
    setBaseState(loadWithSessionPaste());
  }, []);
  return { base, setBase };
}

/** Resolve the base layer's source selection against the live library. */
export function useForgeSource(base: ForgeBaseState): ResolvedForgeSource | null {
  const { state } = useKnowly();
  const { sourceKind, sourceId, pastedSource } = base;
  return useMemo(
    () =>
      resolveForgeSource(
        {
          decks: state.decks,
          courses: state.courses,
          modules: state.modules,
          exams: state.exams,
          cheatSheets: state.cheatSheets,
        },
        { sourceKind, sourceId, pastedSource },
      ),
    [
      state.decks,
      state.courses,
      state.modules,
      state.exams,
      state.cheatSheets,
      sourceKind,
      sourceId,
      pastedSource,
    ],
  );
}
