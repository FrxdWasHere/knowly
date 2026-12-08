import { SquareArrowOutUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPopoutSupported, openPopupWindow } from "@/lib/popout";

/**
 * Pop-out button: opens the current page in a small standalone window
 * (`?popup=1`, shell stripped to just the page). Mirrors ShareButton's
 * shape — outline `Button size="sm"` with a lucide icon — and belongs
 * in a page's existing `PageHeader` action slot, never a new global
 * toolbar. Renders nothing where pop-out is unsupported (desktop:
 * Tauri denies `window.open`, so the button would be dead).
 */
export function PopoutButton({
  className,
  label = "Pop out",
}: {
  className?: string;
  label?: string;
}) {
  if (!isPopoutSupported()) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      onClick={() => openPopupWindow()}
      aria-label="Open in popup window"
      title="Open in popup window"
    >
      <SquareArrowOutUpRight className="size-4" />
      {label}
    </Button>
  );
}
