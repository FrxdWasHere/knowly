/**
 * Focus management for the hand-rolled overlays (profile popover,
 * forward picker, sticker/reaction pickers, chat search) that do not
 * go through Radix Dialog.
 *
 * Before this hook those surfaces claimed `role="dialog"` but never
 * moved focus into themselves, let Tab wander into the page behind
 * them, ignored Escape (or handled it without returning focus), and
 * dropped keyboard users at <body> on close. The contract here:
 *
 * - On mount, remember the element that had focus (the trigger) and
 *   move focus into the overlay: the `initialFocusSelector` match if
 *   given, else the overlay container itself (give it `tabIndex={-1}`
 *   so screen readers announce the dialog label before its controls).
 * - Escape closes via `onClose` and is not left to bubble into page
 *   shortcuts underneath.
 * - `modal: true` traps Tab / Shift+Tab inside the overlay.
 * - On unmount, focus returns to the trigger when it is still in the
 *   document — unless focus has already moved somewhere deliberate
 *   outside the overlay (e.g. a navigation the pick triggered).
 */

import { useEffect, useRef, type RefObject } from "react";

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Index Tab should land on inside a trap, or null to let it move. */
export function trappedTabIndex(current: number, count: number, shiftKey: boolean): number | null {
  if (count <= 0) return null;
  if (current === -1) return shiftKey ? count - 1 : 0;
  if (!shiftKey && current === count - 1) return 0;
  if (shiftKey && current === 0) return count - 1;
  return null;
}

/**
 * Next index for Arrow/Home/End navigation in a menu or tablist.
 * Returns null for keys the widget does not own.
 */
export function rovingIndex(
  key: string,
  current: number,
  count: number,
  orientation: "vertical" | "horizontal" = "vertical",
): number | null {
  if (count <= 0) return null;
  const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
  const prevKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
  if (key === nextKey) return (current + 1) % count;
  if (key === prevKey) return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function useOverlayFocus<T extends HTMLElement>({
  onClose,
  modal = false,
  initialFocusSelector,
}: {
  onClose: () => void;
  modal?: boolean;
  initialFocusSelector?: string;
}): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initial =
      (initialFocusSelector ? container.querySelector<HTMLElement>(initialFocusSelector) : null) ??
      container;
    initial.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog opened on top of this overlay (e.g. Report from the
      // profile popover) owns the keyboard while it is up: standing
      // down here stops this trap yanking focus out of it, and lets
      // its Escape close it first.
      const activeDialog =
        document.activeElement instanceof Element
          ? document.activeElement.closest('[role="dialog"], [role="alertdialog"]')
          : null;
      if (activeDialog && activeDialog !== container && !container.contains(activeDialog)) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (!modal || event.key !== "Tab") return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      const current = focusable.indexOf(document.activeElement as HTMLElement);
      const target = trappedTabIndex(current, focusable.length, event.shiftKey);
      if (target !== null) {
        event.preventDefault();
        focusable[target]?.focus({ preventScroll: true });
      } else if (focusable.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
      }
    };

    // Capture phase: the overlay is the top layer, so its Escape wins
    // over page-level shortcut handlers registered on window/document.
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const active = document.activeElement;
      const focusStillOurs =
        active === document.body || (active instanceof Node && container.contains(active));
      if (
        focusStillOurs &&
        previouslyFocused &&
        previouslyFocused.isConnected &&
        !container.contains(previouslyFocused)
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
    // Mount-only: the overlay's lifetime is the component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return ref;
}
