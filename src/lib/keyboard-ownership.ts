/**
 * Keyboard ownership for page-level shortcut handlers.
 *
 * The AppShell command palette (and every other Radix dialog) renders
 * above the current route, but the route's window keydown listener
 * still receives keys pressed while the dialog owns focus. Excluding
 * text inputs is not enough: tabbing to the palette's Close button
 * leaves a BUTTON target, so a digit press could grade the card
 * underneath — changing its review schedule and guided stage
 * progress — without activating any grading control.
 *
 * While focus is inside a dialog, the dialog owns the keyboard and
 * page shortcuts must not commit behind it.
 */
export function isInsideDialog(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return Boolean((target as Element).closest('[role="dialog"], [role="alertdialog"]'));
}
