import { SquareArrowOutUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPopupWindow, isPopoutSupported, openPopupWindow } from "@/lib/popout";

/**
 * Pop-out button: opens the current page in a small standalone window
 * (`?popup=1`, shell stripped to just the page). Mirrors ShareButton's
 * shape — outline `Button size="sm"` with a lucide icon — and belongs
 * in a page's existing `PageHeader` action slot, never a new global
 * toolbar. Renders nothing where pop-out is unsupported (desktop:
 * Tauri denies `window.open`, so the button would be dead), and nothing
 * inside a popup window itself (popping a popup out again is pointless).
 */
export function PopoutButton({
  className,
  label = "Pop out",
}: {
  className?: string;
  label?: string;
}) {
  if (!isPopoutSupported() || isPopupWindow()) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className={className}
      onClick={() => openPopupWindow()}
      aria-label={`${label} in a popup window`}
      title="Open in popup window"
    >
      <SquareArrowOutUpRight className="size-4" aria-hidden />
      {label}
    </Button>
  );
}
