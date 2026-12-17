import { useCallback, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Device-local preference for the collapsible right rail in course views.
 * Hidden by default so lesson/course content gets the full width; the
 * choice persists on this device only, never in the account.
 */
export function readRightRailPreference(
  storage:
    | Pick<Storage, "getItem">
    | null
    | undefined
    | (() => Pick<Storage, "getItem"> | null | undefined),
  storageKey: string,
): boolean {
  try {
    // Resolve inside the try: even reading window.localStorage can throw
    // (blocked storage), and that must default to hidden, not crash render.
    const resolved = typeof storage === "function" ? storage() : storage;
    return resolved?.getItem(storageKey) === "open";
  } catch {
    return false;
  }
}

export function useRightRail(storageKey: string) {
  const [open, setOpen] = useState<boolean>(() =>
    readRightRailPreference(
      () => (typeof window === "undefined" ? null : window.localStorage),
      storageKey,
    ),
  );
  const toggle = useCallback(() => {
    // Side effect outside the state updater: updaters must stay pure
    // (StrictMode double-invokes them in dev).
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(storageKey, next ? "open" : "closed");
    } catch {
      // Storage unavailable (private mode etc.) — preference just won't stick.
    }
  }, [open, storageKey]);
  return { open, toggle };
}

/**
 * Toggle + rail behaviour below xl: the rail stacks below the content
 * (the xl two-column grid simply does not apply), and this labelled
 * toggle stays visible at every width. Hiding the toggle and always
 * showing the rail on small screens would defeat the hidden-by-default
 * preference exactly where width is scarcest; a labelled "Panel" button
 * keeps the stacked rail discoverable and collapsible instead.
 */
export function RightRailToggle({
  open,
  onToggle,
  label,
  controlsId,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  controlsId: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="press min-h-11 shrink-0"
      onClick={onToggle}
      aria-expanded={open}
      // The rail only exists in the DOM while open; pointing
      // aria-controls at a missing id when closed is invalid.
      aria-controls={open ? controlsId : undefined}
      aria-label={open ? `Hide ${label}` : `Show ${label}`}
      title={open ? `Hide ${label}` : `Show ${label}`}
    >
      <span>Panel</span>
      {open ? (
        <ChevronRight className="size-5" aria-hidden />
      ) : (
        <ChevronLeft className="size-5" aria-hidden />
      )}
    </Button>
  );
}
