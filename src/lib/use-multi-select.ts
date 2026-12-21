import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import {
  emptySelection,
  pruneSelection,
  selectAll,
  toggleSelection,
  type SelectionState,
} from "@/lib/multi-select";

/**
 * Shared multi-select for every library/list view: a Select toggle, tap or
 * click cards to pick them (shift-click for a range), then bulk actions in
 * one toolbar. Selection only ever holds ids currently on screen.
 */
export function useMultiSelect(orderedIds: readonly string[]) {
  const [selecting, setSelecting] = useState(false);
  const [state, setState] = useState<SelectionState>(emptySelection);
  const idsKey = orderedIds.join("\0");

  useEffect(() => {
    setState((prev) => pruneSelection(prev, idsKey ? idsKey.split("\0") : []));
  }, [idsKey]);

  const toggle = useCallback(
    (id: string, event?: MouseEvent) => {
      setState((prev) => toggleSelection(prev, id, orderedIds, Boolean(event?.shiftKey)));
    },
    [orderedIds],
  );
  const selectEvery = useCallback(() => setState(selectAll(orderedIds)), [orderedIds]);
  const clear = useCallback(() => setState(emptySelection), []);
  const exit = useCallback(() => {
    setSelecting(false);
    setState(emptySelection);
    window.setTimeout(() => {
      document.querySelector<HTMLElement>("[data-multi-select-toggle]")?.focus();
    }, 0);
  }, []);
  const enter = useCallback(() => setSelecting(true), []);

  return useMemo(
    () => ({
      selecting,
      enter,
      exit,
      selected: state.selected,
      count: state.selected.size,
      isSelected: (id: string) => state.selected.has(id),
      toggle,
      selectEvery,
      clear,
    }),
    [selecting, enter, exit, state.selected, toggle, selectEvery, clear],
  );
}

export type MultiSelect = ReturnType<typeof useMultiSelect>;
