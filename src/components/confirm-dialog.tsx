import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { AlertDialog as AstryxAlertDialog } from "@astryxdesign/core/AlertDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Themed replacement for `window.confirm`. Controlled via `open` / `onOpenChange`
 * so callers keep their existing imperative flow (open, then act on confirm).
 *
 * Busy state: when `onConfirm` returns a promise, the dialog stays open
 * with both actions disabled (and `aria-busy` set) until it settles, so a
 * destructive confirm cannot double-fire while the first attempt is in
 * flight. Callers whose work is synchronous keep the old behaviour: the
 * dialog closes immediately. A caller may also drive `busy` itself.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  busy: busyProp = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm action as a destructive action. */
  destructive?: boolean;
  /** Externally driven busy state; OR-ed with the internal async state. */
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const busy = busyProp || pending;
  // Guards against a second click landing before React re-renders the
  // disabled state (double-fire on destructive confirms).
  const inFlightRef = useRef(false);

  // Reset internal state whenever the dialog closes so a reopened
  // dialog never inherits a stale spinner.
  useEffect(() => {
    if (!open) {
      setPending(false);
      inFlightRef.current = false;
    }
  }, [open]);

  const handleConfirm = (event: React.MouseEvent) => {
    if (busy || inFlightRef.current) {
      event.preventDefault();
      return;
    }
    const result = onConfirm();
    if (result && typeof result.then === "function") {
      // Keep the dialog open until the work settles; closing here
      // would let the user re-trigger the same action elsewhere with
      // no sign anything is happening.
      event.preventDefault();
      inFlightRef.current = true;
      setPending(true);
      void result
        .catch(() => undefined)
        .finally(() => {
          inFlightRef.current = false;
          setPending(false);
          onOpenChange(false);
        });
    }
  };

  // Plain-text confirms use the Astryx AlertDialog (Paper & Ink themed
  // via the shim); rich descriptions keep the Radix dialog below, which
  // can render arbitrary nodes. Busy/async semantics are identical.
  if (description === undefined || typeof description === "string") {
    return (
      <AstryxAlertDialog
        isOpen={open}
        onOpenChange={(next) => {
          if (busy && !next) return;
          onOpenChange(next);
        }}
        title={title}
        description={description ?? ""}
        cancelLabel={cancelLabel}
        actionLabel={busy ? "Working…" : confirmLabel}
        actionVariant={destructive ? "destructive" : "primary"}
        isActionLoading={busy}
        onAction={() => {
          if (busy || inFlightRef.current) return;
          const result = onConfirm();
          if (result && typeof result.then === "function") {
            inFlightRef.current = true;
            setPending(true);
            void result
              .catch(() => undefined)
              .finally(() => {
                inFlightRef.current = false;
                setPending(false);
                onOpenChange(false);
              });
          } else {
            onOpenChange(false);
          }
        }}
      />
    );
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        // No dismissing mid-flight: Escape / overlay clicks wait for
        // the confirm to settle.
        if (busy && !next) return;
        onOpenChange(next);
      }}
    >
      <AlertDialogContent aria-busy={busy || undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
            className={
              destructive
                ? "bg-destructive text-destructive-foreground hover:bg-destructive-hover"
                : undefined
            }
          >
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Working…
              </>
            ) : (
              confirmLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
