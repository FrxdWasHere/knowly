import { useEffect, type ReactNode } from "react";
import type { MultiSelect } from "@/lib/use-multi-select";
import { Check, CheckSquare, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SelectToggleButton({
  selection,
  label = "Select",
  total,
}: {
  selection: MultiSelect;
  label?: string;
  total?: number;
}) {
  if (total === 0) return null;
  return (
    <Button
      variant="outline"
      className="press min-h-11"
      aria-pressed={selection.selecting}
      data-multi-select-toggle
      onClick={() => (selection.selecting ? selection.exit() : selection.enter())}
    >
      <CheckSquare aria-hidden /> {selection.selecting ? "Done selecting" : label}
    </Button>
  );
}

export interface BulkAction {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export function MultiSelectToolbar({
  selection,
  noun,
  total,
  actions,
  busy = false,
}: {
  selection: MultiSelect;
  /** Plural noun for the items, e.g. "decks". */
  noun: string;
  total: number;
  actions: BulkAction[];
  /** An async bulk action is in flight: freeze the whole toolbar. */
  busy?: boolean;
}) {
  useEffect(() => {
    if (!selection.selecting || busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape belongs to whatever is on top: an open dialog (bulk
      // delete confirm) or the field being typed in. Exiting selection
      // as well would clear the picks the user only meant to keep.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      )
        return;
      selection.exit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selection, busy]);
  if (!selection.selecting) return null;
  const { count } = selection;
  return (
    <div
      role="group"
      aria-label={`Bulk actions for selected ${noun}`}
      className="sticky top-2 z-30 mb-5 flex flex-wrap items-center gap-2 rounded-[calc(var(--radius)+2px)] border-[1.5px] border-border bg-surface p-3 shadow-sheet dark:border-transparent"
    >
      <span className="font-mono text-sm font-semibold tabular-nums" aria-live="polite">
        {count} of {total} selected
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="press min-h-11"
        onClick={selection.selectEvery}
        disabled={busy || count === total}
      >
        Select all
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="press min-h-11"
        onClick={selection.clear}
        disabled={busy || count === 0}
      >
        Clear
      </Button>
      <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
      {actions.map((action) => (
        <Button
          key={action.label}
          size="sm"
          variant={action.destructive ? "destructive" : "secondary"}
          className="press min-h-11"
          onClick={action.onClick}
          disabled={busy || count === 0 || action.disabled}
        >
          {action.icon}
          {action.label}
          {count > 0 ? ` (${count})` : ""}
        </Button>
      ))}
      <Button
        size="sm"
        variant="ghost"
        className="press ml-auto min-h-11"
        onClick={selection.exit}
        disabled={busy}
      >
        <X aria-hidden /> Done
      </Button>
    </div>
  );
}

/**
 * Checkbox hit-target overlaid on a card while selecting. 44px minimum,
 * real button semantics, shift-click range via the click event.
 */
export function SelectionCheckbox({
  selection,
  id,
  label,
  className,
}: {
  selection: MultiSelect;
  id: string;
  label: string;
  className?: string;
}) {
  if (!selection.selecting) return null;
  const checked = selection.isSelected(id);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`Select ${label}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        selection.toggle(id, event);
      }}
      className={cn(
        "press absolute left-2 top-2 z-20 grid size-11 place-items-center rounded-full border-2 transition-colors",
        checked
          ? "border-foreground bg-primary text-primary-foreground"
          : "border-border bg-surface text-muted-foreground hover:border-foreground",
        className,
      )}
    >
      {checked ? (
        <Check className="size-5" aria-hidden />
      ) : (
        <Square className="size-5" aria-hidden />
      )}
    </button>
  );
}

/**
 * Full-card click layer while selecting: tapping anywhere on the card
 * toggles it (shift-click range via the click event), so selection does
 * not require hitting the checkbox exactly. Sits below the checkbox
 * (z-20) and above card content; the selected ring itself comes from
 * selectionCardClass on the card. Mouse/touch only: the checkbox is
 * the one keyboard/screen-reader control per card, so this layer is
 * hidden from assistive tech and out of the tab order instead of
 * duplicating the checkbox's name, role and state.
 */
export function SelectionOverlay({
  selection,
  id,
}: {
  selection: MultiSelect;
  id: string;
  /** Kept for call-site symmetry with SelectionCheckbox; not rendered. */
  label: string;
}) {
  if (!selection.selecting) return null;
  return (
    // Pointer-only layer: a div, not an aria-hidden button (which stays
    // focusable and trips aria-hidden-focus). The SelectionCheckbox is
    // the keyboard/screen-reader control for the card.
    <div
      aria-hidden="true"
      data-selection-overlay
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        selection.toggle(id, event);
      }}
      className="absolute inset-0 z-10 cursor-pointer rounded-[inherit]"
    />
  );
}
