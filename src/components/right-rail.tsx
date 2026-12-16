import { useCallback, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Device-local preference for the collapsible right rail in course views.
 * Hidden by default so lesson/course content gets the full width; the
 * choice persists on this device only, never in the account.
 */
export function readRightRailPreference(
  storage: Pick<Storage, "getItem"> | null | undefined,
  storageKey: string,
): boolean {
  try {
    return storage?.getItem(storageKey) === "open";
  } catch {
    return false;
  }
}

export function useRightRail(storageKey: string) {
  const [open, setOpen] = useState<boolean>(() =>
    readRightRailPreference(
      typeof window === "undefined" ? null : window.localStorage,
      storageKey,
    ),
  );
  const toggle = useCallback(() => {
    setOpen((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(storageKey, next ? "open" : "closed");
      } catch {
        // Storage unavailable (private mode etc.) — preference just won't stick.
      }
      return next;
    });
  }, [storageKey]);
  return { open, toggle };
}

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
      size="icon"
      className="press size-11 shrink-0"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={open ? `Hide ${label}` : `Show ${label}`}
      title={open ? `Hide ${label}` : `Show ${label}`}
    >
      {open ? (
        <ChevronRight className="size-5" aria-hidden />
      ) : (
        <ChevronLeft className="size-5" aria-hidden />
      )}
    </Button>
  );
}
