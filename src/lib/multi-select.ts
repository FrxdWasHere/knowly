/** Pure selection logic shared by every multi-item library view. */
import { downloadOrShare, type DownloadResult } from "@/lib/download-or-share";

export interface SelectionState {
  selected: ReadonlySet<string>;
  anchorId: string | null;
}

export const emptySelection: SelectionState = { selected: new Set(), anchorId: null };

/**
 * Toggle one id. With `range` (shift-click) and a live anchor, every id
 * between the anchor and the target takes the target's new state, matching
 * desktop file-manager behaviour. Unknown ids are ignored so a stale card
 * can never enter the selection.
 */
export function toggleSelection(
  state: SelectionState,
  id: string,
  orderedIds: readonly string[],
  range = false,
): SelectionState {
  if (!orderedIds.includes(id)) return state;
  const next = new Set(state.selected);
  const turningOn = !next.has(id);
  const anchorIndex = state.anchorId ? orderedIds.indexOf(state.anchorId) : -1;
  if (range && anchorIndex >= 0) {
    const targetIndex = orderedIds.indexOf(id);
    const [from, to] =
      anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
    for (let i = from; i <= to; i += 1) {
      if (turningOn) next.add(orderedIds[i]);
      else next.delete(orderedIds[i]);
    }
    return { selected: next, anchorId: state.anchorId };
  }
  if (turningOn) next.add(id);
  else next.delete(id);
  return { selected: next, anchorId: id };
}

export function selectAll(orderedIds: readonly string[]): SelectionState {
  return { selected: new Set(orderedIds), anchorId: orderedIds[0] ?? null };
}

/** Drop ids that no longer exist (deleted, filtered out by a reload, …). */
export function pruneSelection(
  state: SelectionState,
  orderedIds: readonly string[],
): SelectionState {
  const live = new Set(orderedIds);
  const selected = new Set([...state.selected].filter((id) => live.has(id)));
  const anchorId = state.anchorId && live.has(state.anchorId) ? state.anchorId : null;
  if (selected.size === state.selected.size && anchorId === state.anchorId) return state;
  return { selected, anchorId };
}

/** Selected items in on-screen order, for bulk actions and export. */
export function selectedInOrder<T extends { id: string }>(
  items: readonly T[],
  selected: ReadonlySet<string>,
): T[] {
  return items.filter((item) => selected.has(item.id));
}

/** Ring treatment for a selected card wrapper. */
export function selectionCardClass(
  selection: { selecting: boolean; isSelected: (id: string) => boolean },
  id: string,
): string {
  if (!selection.selecting) return "";
  return selection.isSelected(id) ? "outline outline-[3px] outline-offset-2 outline-primary" : "";
}

/**
 * Download selected items as one JSON file (bulk export). Goes through
 * downloadOrShare like every other export: a bare anchor download is
 * known-broken on iOS Safari / Android WebView, where the share sheet
 * is the working save path.
 */
export function downloadSelectedJson(
  filename: string,
  kind: string,
  items: unknown[],
): Promise<DownloadResult> {
  const envelope = { format: "knowly-selection-export", kind, items };
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
  return downloadOrShare(blob, filename);
}
